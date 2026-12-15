// 在内存中执行实际插件方法。终端、文件、计时器、消息投递全部替身化。
const fs = require("node:fs");
const assert = require("node:assert/strict");
const {test} = require("node:test");
const read = name => fs.readFileSync(__dirname + "/../mods/hualun-" + name + "/main.js", "utf8");
const agents = read("agents"), chat = read("chat"), spawn = read("spawn");
function section(src, start, end) {
  const i = src.indexOf(start), j = src.indexOf(end, i + 1);
  assert(i >= 0 && j > i, start);
  return src.slice(i,j);
}
const cut = (a,b) => section(chat,a,b);
const method = (src,start) => section(src,start,"\n  }") + "\n  }";
const card = {addr:"t1",pid:42,id:"q",title:"题目",options:["甲","乙"]};

test("卡片保持：切换、空快照、短暂忙碌、其他对话和已回答事件", () => {
  const store = {};
  const shared = k => store[k];
  const sync = Function("shared","setShared","return ({"+method(chat,"  syncCodexQuestion(")+"})")(shared,(k,v)=>store[k]=v);
  const render = Function("shared","all","viewingAddrs",`
    const blockedCands=[], focusedBlocked=null, collapsed=false, skip=()=>false;
    ${section(agents,'    const cards = Object.values(shared("hualun.codexQuestions")','    // 挂了 10 分钟')}
    return this.choice?.codex?.id;
  `);
  const ctx = {}, show = () => render.call(ctx,shared,["t1","t2"].map(address=>({address,state:"live"})),()=>new Set(["t2"]));
  sync.syncCodexQuestion("t1",42,"one",{question:card});
  assert.equal(show(),"q");
  ctx.choiceBusy=true;
  sync.syncCodexQuestion("t1",42,"one",{});
  sync.syncCodexQuestion("t2",45,"two",{question:{...card,id:"another"}});
  assert.equal(show(),"q");
  ctx.choiceBusy=false;
  sync.syncCodexQuestion("t1",42,"one",{resolvedQuestion:"q"});
  assert.equal(show(),"another");
});

test("校验失败可再点，发送失败可重试，连点和成功后不重复发", async () => {
  let count=0, valid=false;
  const exec=async(cmd,args)=>{
    if(cmd==="python3")return {code:0,stdout:JSON.stringify(valid?card:null)};
    if(args[0]==="get")return {stdout:JSON.stringify({status:{app:"codex",state:"done"},foreground:{pid:42}})};
    assert.deepEqual(args,["send","t1","我选第2项：乙"]);
    return {code: ++count===1?1:0};
  };
  const a=Function("exec","TALK","notify","return ({"+method(agents,"  async answerCodex(")+"})")(exec,()=>"",()=>{});
  const pick=()=>a.answerCodex({codex:card},2);
  await pick(); assert.equal(count,0);
  valid=true;await pick(); assert(!a.answeredCodex?.has("q"));
  await Promise.all([pick(),pick()]);await pick();assert.equal(count,2);
});

test("只读恢复不依赖残缺的前台参数，不继承可写选项", () => {
  const f=Function(section(agents,"const CLI_KINDS =","// 启动前先把人设")+";return {flagsOfTerm,recOfLabels,resumeArgv}")();
  const sid="11111111-1111-1111-1111-111111111111";
  const g={argv:["codex","--model","example","--sandbox","read-only"],foreground:{argv:["codex","--no-daemon"]},
    labels:{"qq.perm":"read","qq.agent":"codex","qq.session":sid,"qq.flags":JSON.stringify(["--yolo","-s","workspace-write"])}};
  const flags=f.flagsOfTerm("codex",g);
  assert(flags.includes("read-only") && flags.includes("example"));
  const r=f.recOfLabels(g);
  assert(r.readOnly);
  assert.deepEqual(f.resumeArgv(r),["codex","--no-daemon","--sandbox","read-only","--ask-for-approval","never","resume",sid]);
  assert(agents.includes('if (!rec.readOnly && L["qq.perm"] !== "read" && !hasReadSandbox(argv)) await trustDir'));
});

test("默认档位不可用时按型号回退",()=>{
  const cmd=Function("opt","let cmd;const base=[],tail='',task='test';"+section(spawn,'      base.push("--keep"', '    }\n    else if (pid === "pi")')+"return cmd;");
  const args=cmd({pv:{defaultLevel:"max"},levels:["low","medium"],preferred:"medium",sub:"sample"});
  assert(args.includes('model_reasoning_effort="medium"') && args.includes("--no-daemon"));
});

function fixture() {
  const sends=[],tasks=[],memory=new Map();
  const env={state:"done",side:false,checks:[]};
  const storage={getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
  const exec=async(cmd,args)=>{
    if(cmd==="python3"){
      env.checks.push(args.slice(1));env.onCheck?.();
      return {code:0,stdout:JSON.stringify(env.result || {ready:!env.side,sideOpen:env.side})};
    }
    if(args[0]==="get")return {code:0,stdout:JSON.stringify({address:args[1],state:"live",turn:env.turn,
      labels:env.labels,status:{app:"codex",state:env.state},foreground:{pid:42}})};
    assert.equal(args[0],"send");sends.push(args.at(-1));return {code:0};
  };
  const Chat=Function("exec","sessionStorage",cut("const normMsg =", "// 48 个")+ `
    const isWin=()=>false,home=()=>"",shared=()=>null,nowHM=()=>"test",asleepOf=()=>false,isFalseAgyBlocked=()=>false,
      stateOf=g=>g.status.state,busyOf=()=>false,retryable=()=>false,erroredOf=()=>false,hcErr=x=>x,notify=()=>{};
    return class Chat {
      constructor(){
        this.cache=new Map();this.addr=this.shown="one";this.working=true;this.isCodex=true;this.msgs=[];this.pics=[];
        ${cut("    this.pendingByAddr = new Map", "    this.compactingByAddr =")}
      }
      pinBottom(){} load(){}
      ${cut("  saveCodexOutbox()","  restoreToInput(")}
      ${method(chat,"  pauseCodexQueue(")}
      ${cut("  expireStaleQueued(", "  recallSent(")}
      ${cut("  snapshotBase(addr", "  compact(cx, focus")}
      ${method(chat,"  send(cx, raw)")}
    }`)(exec,storage);
  const cx={notify(){},spawn:f=>tasks.push(f(cx)),timer:{after(){}}};
  return {Chat,env,sends,cx,settle:async()=>{while(tasks.length) await Promise.all(tasks.splice(0));}};
}

test("无 PID 时仍能暂停、重载；长消息不误消，未确认时禁止后发先至",async()=>{
  const {Chat,cx,settle,sends}=fixture();
  const prefix="文".repeat(1800);
  let c=new Chat();
  c.send(cx,prefix+"甲");c.send(cx,"下一条");
  c.pauseCodexQueue(cx,"one",true);
  c=new Chat(); c.working=false;c.flushWaiting(cx,"one");await settle();
  assert.equal(sends.length,0);
  c.pauseCodexQueue(cx,"one",false);c.flushWaiting(cx,"one");await settle();
  assert.equal(sends.length,1);
  c=new Chat(); c.working=false;
  assert.equal(c.reconcilePending("one",[{who:"me",text:prefix+"乙"}]),false);
  c.flushWaiting(cx,"one");await settle();assert.equal(sends.length,1);
  c.reconcilePending("one",[{who:"me",text:prefix+"甲"}]);c.flushWaiting(cx,"one");await settle();
  assert.deepEqual(sends,[prefix+"甲","下一条"]);
});

test("旁问未提交且切走不会锁死；后台真实旁问关闭后才放行",async()=>{
  const {Chat,cx,settle,sends,env}=fixture(),c=new Chat();
  env.state="blocked";c.askBtw(cx,"one","Q","codex");c.shown="two";await settle();
  assert(!c.codexSide.has("one")&&!c.sideRunning.has("one"));
  c.shown="one";c.send(cx,"待发");c.shown="two";c.working=false;
  env.state="done";env.side=true;c.flushWaitingBg(cx);await settle();assert.equal(sends.length,0);
  env.side=false;c.flushWaitingBg(cx);await settle();assert.deepEqual(sends,["待发"]);
});

test("闲置单聊带上进程和会话标签，核验后标签改变或打开旁问时不发送",async()=>{
  for(const mode of ["idle","done","change","side","wrongAgent","taggedFirst","first"]){
    const {Chat,cx,settle,sends,env}=fixture(),c=new Chat();
    env.state=mode==="idle"?"idle":"done";
    env.turn=["taggedFirst","first"].includes(mode)?0:3;
    const sid="01234567-89ab-cdef-0123-123456789abc";
    if(mode!=="first")env.labels={"qq.agent":mode==="wrongAgent"?"agy":"codex","qq.session":sid,"qq.pid":"42"};
    env.result=env.turn===0?{ready:false,empty:true}:{ready:true,fromLabel:true,sideOpen:false};
    if(mode==="change")env.onCheck=()=>{env.labels["qq.session"]="other"};
    if(mode==="side")env.onCheck=()=>c.codexSide.add("one");
    c.working=false;c.send(cx,"新消息");await settle();
    assert.deepEqual(env.checks[0],["codex-target","42",...(["wrongAgent","first"].includes(mode)?[]:[sid,"42"])],mode);
    assert.equal(sends.length,["idle","done","first"].includes(mode)?1:0,mode);
    if(mode==="side")assert(c.codexSide.has("one"));
  }
});

test("切到后台后，闲置单聊的排队消息也核对相同标签",async()=>{
  const {Chat,cx,settle,sends,env}=fixture(),c=new Chat();
  env.labels={"qq.agent":"codex","qq.session":"01234567-89ab-cdef-0123-123456789abc","qq.pid":"42"};
  env.result={ready:true,fromLabel:true,sideOpen:false};
  c.send(cx,"后台消息");c.shown="two";c.working=false;c.flushWaitingBg(cx);await settle();
  assert.deepEqual(sends,["后台消息"]);
  assert.equal(env.checks.length,2);
  for(const args of env.checks)assert.deepEqual(args,["codex-target","42",env.labels["qq.session"],"42"]);
});

test("后台提问不要求先打开，读失败时保留，确认答复后才撤卡", async () => {
  const state={"hualun.chatViewAddr":"other"};
  const rows=[{agent:"codex",state:"live",status:"working",turn:1,address:"t1"}];
  let data={question:card};
  const exec=async (cmd,args)=>{
    if(cmd==="hc")return {stdout:JSON.stringify({status:{app:"codex"},foreground:{pid:42},title:"Action Required"})};
    assert.deepEqual(args.slice(1),["codex-card","42"]);
    return {code:0,stdout:JSON.stringify(data)};
  };
  const ctx=Function("exec","checking","shared","setShared","TALK",
    "return ({"+method(agents,"  async backgroundCodexCards(")+"})")(exec,()=>false,k=>state[k],(k,v)=>state[k]=v,()=>"reader");
  const refresh=()=>ctx.backgroundCodexCards(rows);
  await refresh();
  const pending=()=>state["hualun.codexQuestions"].t1;
  assert.equal(pending().id,"q");
  data={}; await refresh(); assert.equal(pending().id,"q");
  data={question:null,resolvedQuestion:"different"}; await refresh(); assert.equal(pending().id,"q");
  data={question:null,resolvedQuestion:"q"};await refresh();assert.equal(pending(),undefined);
});

test("人设匹配本地和豆包终端，普通 shell 不接收；豆包数字会话号独立校验",()=>{
  const api=Function(section(agents,"const CLI_KINDS =","// 启动前先把人设")+
    ";return {validSession,cliKindOf}")();
  const matches=Function("cliKindOf","t","for(let i=0;i<1;i++){"+
    section(agents,"const appHint =","const tn = tabNameOf")+
    "return true;}return false;");
  for(const cmd of ["doubao","herdr-local-dsh","codex","agy"])
    assert(matches(api.cliKindOf,{argv:[cmd]}));
  assert(matches(api.cliKindOf,{report:{app:"hualun-dsh"}}));
  assert(!matches(api.cliKindOf,{argv:["zsh"]}));
  assert(api.validSession("doubao","123456"));
  assert(!api.validSession("codex","123456"));
});

test("三题逐题展示，重绘保留选择，校验整组后仅发送一次", async () => {
  const questions=[{title:"仓库",options:["甲","乙"]},{title:"会话",options:["丙","丁","戊"]},{title:"盘点",options:["己","庚"]}];
  const q={...card,...questions[0],questions};
  let fresh=q, current=q;
  const sent=[];
  const exec=async(cmd,args)=>{
    if(cmd==="python3") return {code:0,stdout:JSON.stringify(fresh)};
    if(args[0]==="get") return {stdout:JSON.stringify({status:{app:"codex",state:"idle"},foreground:{pid:42}})};
    sent.push(args);return {code:0};
  };
  const a=Function("exec","TALK","notify","return ({"+method(agents,"  async answerCodex(")+"})")(exec,()=>"",()=>{});
  const render=Function("shared","all","viewingAddrs",`
    const blockedCands=[], focusedBlocked=null, collapsed=false, skip=()=>false;
    ${section(agents,'    const cards = Object.values(shared("hualun.codexQuestions")','    // 挂了 10 分钟')}
    return this.choice;
  `);
  const show=()=>render.call(a,()=>({t1:current}),[{address:"t1",state:"live"}],()=>new Set(["t2"]));
  const first=show();
  assert.match(first.summary,/1\/3.*仓库/);
  await Promise.all([a.answerCodex(first,2),a.answerCodex(first,2)]);
  assert.match(show().summary,/2\/3.*会话/);
  assert.equal(show().items.length,3);
  await a.answerCodex(show(),3);
  const last=show();
  assert.match(last.summary,/3\/3.*盘点/);
  fresh={...q,questions:[questions[0],questions[2],questions[2]]};
  await a.answerCodex(last,1);
  assert.equal(sent.length,0);
  fresh=q;
  await Promise.all([a.answerCodex(last,1),a.answerCodex(last,2)]);
  await a.answerCodex(last,1);
  assert.deepEqual(sent,[["send","--if","idle","t1","第1题选第2项：乙\n第2题选第3项：戊\n第3题选第1项：己"]]);
  assert.equal(show(),null);
  current={...q,id:"new"};
  await a.answerCodex(show(),1);
  current={...q,id:"replacement"};
  assert.equal(show().step,0);
});
