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
  const env={state:"done",side:false,checks:[],keys:[],store:{},history:[],term:{address:"one",state:"live",created_ms:7}};
  const storage={getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
  const exec=async(cmd,args)=>{
    if(cmd==="python3"){
      if(args[1]==="close-codex-side"){
        (env.closeCalls??=[]).push(args.slice(2));
        if(env.closed)env.side=false;
        return {code:0,stdout:JSON.stringify({ok:env.closed})};
      }
      env.checks.push(args.slice(1));env.onCheck?.();
      return {code:0,stdout:JSON.stringify(env.result || {ready:!env.side,sideOpen:env.side})};
    }
    if(args[0]==="get")return {code:0,stdout:JSON.stringify({...env.term,address:args[1],turn:env.turn,
      labels:env.labels,status:env.shell||env.noStatus?null:{app:env.app||"codex",state:env.state},foreground:env.shell?{name:"zsh",pid:9}:{pid:env.pid||42,name:env.app||"codex"}})};
    if(args[0]==="read")return {code:env.readError?1:0,stdout:env.screen||""};
    if(args[0]==="keys"){env.keys.push(args.slice(1));return {code:env.keyError?1:0}}
    assert.equal(args[0],"send");sends.push(args.at(-1));return {code:0};
  };
  const Chat=Function("exec","sessionStorage","env",cut("const normMsg =", "// 48 个")+ `
    const isWin=()=>false,home=()=>"",shared=k=>env.store[k],setShared=(k,v)=>env.store[k]=v,
      terminals=()=>[env.term],nowHM=()=>"test",notify=()=>{},
      readTranscript=async()=>({code:0,stdout:JSON.stringify({msgs:env.history,sideOpen:env.side,sideId:env.side?"s":null})});
    ${cut("const bgOnly =", "// 先 hc get 确认在干活")}
    return class Chat {
      constructor(){
        this.cache=new Map();this.addr=this.shown="one";this.working=true;this.isCodex=true;this.msgs=[];this.pics=[];
        this.reqId=0;this.draftAddr=this.addr;
        ${cut("    this.pendingByAddr = new Map", "    this.compactingByAddr =")}
      }
      pinBottom(){} target(){return this.addr} botNameOf(){} syncCodexQuestion(){}
      isNearBottom(){return true} publishFiles(){} autoOpenDoc(){}
      ${method(chat,"  load(cx, force)")}
      ${cut("  saveCodexOutbox()","  restoreToInput(")}
      ${method(chat,"  pauseCodexQueue(")}
      ${cut("  expireStaleQueued(", "  recallSent(")}
      ${cut("  snapshotBase(addr", "  compact(cx, focus")}
      ${method(chat,"  send(cx, raw)")}
    }`)(exec,storage,env);
  const cx={notify(){},spawn:f=>tasks.push(f(cx)),timer:{after(){}}};
  return {Chat,env,sends,cx,settle:async()=>{while(tasks.length) await Promise.all(tasks.splice(0));}};
}

const trustText = [
  "╭────────────────────────────────────────╮",
  "│ Folder access                          │",
  "│ /work/新 项目                          │",
  "│ Trust this folder?                     │",
  "│ › 1. Trust and continue                │",
  "│   2. Back to Agent Command Center      │",
  "╰────────────────────────────────────────╯",
  "  enter continue · esc back",
].join("\n");
function trustFixture() {
  const f=fixture(),c=new f.Chat();
  f.env.term.cwd="/work/新 项目";f.env.turn=0;f.env.screen=trustText;
  c.working=false;
  return {...f,c,wake:()=>f.env.store["hualun.waking"]?.one};
}
test("Codex 无状态时也显示信任卡，双击只按一次 Enter，等正常输入框和主对话核验后自动发",async()=>{
  const {c,env,cx,settle,sends,wake}=trustFixture();
  env.noStatus=true;c.load(cx,true);await settle();
  assert.equal(wake().trust.folder,env.term.cwd);
  assert.equal(wake().trust.agent,"codex");
  c.send(cx,"第一条");c.send(cx,"第二条");c.pollWakes(cx);await settle();
  assert.deepEqual(env.keys,[]);assert.deepEqual(sends,[]);
  const original=wake();
  await Promise.all([true,true].map(allow=>c.answerTrust(cx,"one",original,allow)));
  assert.deepEqual(env.keys,[["one","enter"]]);
  env.noStatus=false;c.shown="two";
  for(const text of [trustText,"初始化中…",""]){
    env.screen=text;c.pollWakes(cx);c.flushWaitingBg(cx);await settle();
    assert.deepEqual(sends,[]);
  }
  env.screen="› Ask anything\n? for shortcuts";env.result={ready:false};
  c.pollWakes(cx);await settle();assert.deepEqual(sends,[]);
  env.result={ready:false,empty:true};c.pollWakes(cx);await settle();
  assert(!wake());assert.deepEqual(sends,["第一条"]);
  c.reconcilePending("one",[{who:"me",text:"第一条"}]);c.flushWaiting(cx,"one");await settle();
  assert.deepEqual(sends,["第一条","第二条"]);
});
test("信任卡显示完整路径，两个按钮分别只发 Enter 和 Esc",async()=>{
  for (const [label,key] of [["信任并继续","enter"],["不信任","esc"]]) {
    const {c,env,cx,settle,wake}=trustFixture();
    c.load(cx,true);await settle();
    const labels=[],clicks={};
    const box=()=>{
      let click;
      const el=new Proxy({}, {get:(_,k)=>(arg,fn)=>{
        if(k==="child" && typeof arg==="string"){labels.push(arg);if(click)clicks[arg]=click}
        if(k==="when" && arg)fn(el);
        if(k==="on_click")click=arg;
        return el;
      }});
      return el;
    };
    const ui=Function("div","h_flex","v_flex","return ({"+method(chat,"  trustCard(")+","+method(chat,"  wakeBanner(")+"})")(box,box,box);
    Object.assign(c,ui);c.wakeBanner("one",wake());
    assert(labels.includes("Codex 要你确认是否信任这个文件夹："+env.term.cwd));
    assert.deepEqual(env.keys,[]);
    clicks[label](null,cx);await settle();assert.deepEqual(env.keys,[["one",key]]);
  }
});
test("信任菜单自行消失不能视为用户点了信任",async()=>{
  const {c,env,cx,settle,sends,wake}=trustFixture();
  c.load(cx,true);await settle();c.send(cx,"不要误发");
  env.screen="› Ask anything";c.pollWakes(cx);await settle();
  assert(!wake());assert.deepEqual(sends,[]);assert.deepEqual(env.keys,[]);
  assert.equal(c.pendingByAddr.get("one")[0].status,"failed");
});
test("第一次刷新前已经发送也会排队，拒绝只发 Esc，所有等待消息标明原因且不被同文历史误消",async()=>{
  const {c,env,cx,settle,sends,wake}=trustFixture();
  env.state="blocked";c.send(cx,"有历史的消息");await settle();
  assert(wake()?.trust);c.send(cx,"新消息");
  assert(c.pendingByAddr.get("one").every(p=>p.status==="waiting"));
  await c.answerTrust(cx,"one",wake(),false);
  assert.deepEqual(env.keys,[["one","esc"]]);assert(!wake());
  c.reconcilePending("one",[{who:"me",text:"有历史的消息"}]);
  c.flushWaiting(cx,"one");await settle();
  const q=c.pendingByAddr.get("one");assert.equal(q.length,2);
  assert(q.every(p=>p.status==="failed" && /不信任/.test(p.error)));
  assert.deepEqual(sends,[]);
});
test("唤醒途中遇到信任卡，保留会话号；进程被替换不能把消息发给新进程",async()=>{
  const {c,env,cx,settle,sends,wake}=trustFixture();
  env.store["hualun.waking"]={one:{at:7,agent:"codex",session:"old",created:7}};
  c.send(cx,"不能发错");c.pollWakes(cx);await settle();
  assert.equal(wake().session,"old");assert(wake().trust);
  await c.answerTrust(cx,"one",wake(),true);env.pid=43;env.screen="› ";
  c.pollWakes(cx);await settle();
  assert.deepEqual(sends,[]);assert.equal(c.pendingByAddr.get("one")[0].status,"failed");
});
test("普通对话引用、无按键提示、其他应用和目录不一致不显示信任卡",async()=>{
  for (const text of ["有人问 Trust this folder?\n1. Trust and continue",trustText+"\n› 输入消息",
    trustText.replace("enter continue · esc back",""),trustText.replace("/work/新 项目","/other"),
    trustText.replace("Folder access","对话中引用 Folder access")]) {
    const {c,env,cx,settle,wake}=trustFixture();
    env.screen=text;c.load(cx,true);await settle();assert(!wake(),text);
  }
  const {c,env,cx,settle,wake}=trustFixture();
  env.app="agy";c.load(cx,true);await settle();assert(!wake());
});
test("点击时复查地址、目录、进程、选中项和实时菜单，旧卡或读屏失败不发按键",async()=>{
  for (const change of [
    e=>e.pid=44,e=>e.term.created_ms++,e=>e.term.cwd="/elsewhere",e=>e.readError=true,
    e=>e.screen="› Ask",e=>e.screen=trustText.replace("› 1.","  1.").replace("  2.","› 2.")]) {
    const {c,env,cx,settle,wake}=trustFixture();
    c.load(cx,true);await settle();const card=wake();change(env);
    await c.answerTrust(cx,"one",card,true);assert.deepEqual(env.keys,[],String(change));
  }
});
test("Claude 明确的信任菜单复用确认和排队，按键失败可重试",async()=>{
  const {c,env,cx,settle,sends,wake}=trustFixture();
  env.app="claude-code";env.state="blocked";
  env.screen="Do you trust the files in this folder?\n/work/新 项目\n❯ 1. Yes, I trust this folder\n  2. No, exit\nEnter to confirm · Esc to cancel";
  c.send(cx,"继续");await settle();assert.equal(wake().trust.agent,"claude");
  env.keyError=true;await c.answerTrust(cx,"one",wake(),true);
  assert(!wake().trust.accepted);assert.deepEqual(sends,[]);
  env.keyError=false;await c.answerTrust(cx,"one",wake(),true);
  env.state="idle";env.screen="❯ ";c.pollWakes(cx);await settle();
  assert.deepEqual(sends,["继续"]);assert.deepEqual(env.checks,[]);
});

test("唤醒时不向 shell 或未确认的 Codex 发消息，切走后自动逐条发",async()=>{
  const {Chat,cx,settle,sends,env}=fixture(),c=new Chat();
  env.store["hualun.waking"]={one:{at:1,agent:"codex",session:"old",created:7}};
  c.asleep=true;c.working=false;c.codexTarget={addr:"one",pid:9};
  c.send(cx,"甲");c.send(cx,"乙");
  const q=c.pendingByAddr.get("one");
  assert.deepEqual(q.map(p=>[p.status,p.codexPid]),[["waiting",null],["waiting",null]]);
  env.shell=true;c.pollWakes(cx);c.flushWaiting(cx,"one");await settle();
  assert.equal(sends.length,0);assert.equal(env.checks.length,0);
  c.shown="two";env.shell=false;env.result={ready:false,empty:true};env.turn=0;
  c.pollWakes(cx);c.pollWakes(cx);c.flushWaitingBg(cx);await settle();
  assert.equal(env.checks.length,1);assert.equal(q[0].status,"waiting");assert.equal(sends.length,0);
  env.result={ready:true};env.labels={"qq.session":"other"};
  c.pollWakes(cx);await settle();assert.equal(sends.length,0);
  env.labels={"qq.session":"old","qq.pid":"42","qq.agent":"codex"};
  c.pollWakes(cx);await settle();
  assert.equal(env.store["hualun.waking"],null);assert.deepEqual(sends,["甲"]);
  assert.equal(q[0].codexPid,42);
  c.reconcilePending("one",[{who:"me",text:"甲"}]);c.flushWaitingBg(cx);await settle();
  assert.deepEqual(sends,["甲","乙"]);
});

test("前台唤醒先读回历史，同文旧消息不能提前放行第二条",async()=>{
  const {Chat,cx,settle,sends,env}=fixture(),c=new Chat();
  env.store["hualun.waking"]={one:{at:1,agent:"codex",session:"old",created:7}};
  env.history=[{who:"me",t:"10:00",text:"继续"}];
  c.asleep=true;
  c.send(cx,"继续");c.send(cx,"下一步");c.pollWakes(cx);await settle();
  assert.deepEqual(sends,["继续"]);
  c.load(cx,true);await settle();assert.deepEqual(sends,["继续"]);
  env.history.push({who:"me",t:"10:03",text:"继续"});
  c.load(cx,true);await settle();assert.deepEqual(sends,["继续","下一步"]);
});

test("非 Codex 唤醒等待前台可用，不误用旧 PID，不放行忙碌或待拍板的对话",async()=>{
  const {Chat,cx,settle,sends,env}=fixture(),c=new Chat();
  env.store["hualun.waking"]={one:{at:1,agent:"claude",created:7}};
  env.app="claude-code";c.working=false;c.asleep=true;c.send(cx,"继续");
  for(const st of ["working","blocked"]){
    env.state=st;c.pollWakes(cx);await settle();assert.equal(sends.length,0);
  }
  env.state="idle";c.pollWakes(cx);await settle();
  assert.equal(c.asleep,false);assert.equal(c.isCodex,false);
  assert.deepEqual(sends,["继续"]);assert.equal(env.checks.length,0);
});

test("慢核验不清掉新一轮唤醒，地址复用时不投递旧消息",async()=>{
  const {Chat,cx,settle,sends,env}=fixture(),c=new Chat();
  env.store["hualun.waking"]={one:{at:1,agent:"codex",created:7}};
  env.onCheck=()=>env.store["hualun.waking"].one.at++;
  c.send(cx,"旧消息");c.pollWakes(cx);await settle();
  assert.equal(env.store["hualun.waking"].one.at,2);
  env.term.created_ms++;c.pollWakes(cx);await settle();
  assert.equal(c.pendingByAddr.get("one")[0].status,"failed");assert.deepEqual(sends,[]);
});

test("侧栏与聊天窗按已过秒数显示，30 秒后点击打开对应终端",()=>{
  for(const [src,name] of [[agents,"wakeRow"],[chat,"wakeBanner"]]){
    const clicks=[],labels=[];
    let click;
    const el=new Proxy({}, {get:(_,key)=>(arg,fn)=>{
      if(key==="child")labels.push(arg);
      if(key==="when" && arg)fn(el);
      if(key==="on_click")click=arg;
      return el;
    }});
    const ui=Function("div","v_flex","Date","run","return ({"+method(src,"  "+name+"(")+","+method(agents,"  peek(")+"})")(
      ()=>el,()=>el,{now:()=>31000},(...args)=>clicks.push(args));
    for(const seconds of [0,1,29,30,45]){
      ui[name]("one",{at:31000-seconds*1000},false);
      if(seconds<30)assert(labels.at(-1).includes("已等 "+seconds+" 秒"));
      else assert.match(labels.at(-1),/卡住/);
    }
    click();assert.deepEqual(clicks,[["terminal.peek",{terminal:"one"}]]);
  }
});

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

test("关闭旁问按目标去重，失败不发，确认关闭后刷新主对话再恢复队列",async()=>{
  const {Chat,cx,settle,sends,env}=fixture(),c=new Chat();
  env.side=true;c.load(cx,true);await settle();
  assert(c.codexSide.has("one"));c.send(cx,"排队的消息");
  c.closeCodexSide(cx,{...c.sideTarget,id:"old"});await settle();assert(!env.closeCalls);
  c.closeCodexSide(cx,c.sideTarget);c.closeCodexSide(cx,c.sideTarget);await settle();
  assert.deepEqual(env.closeCalls,[["one","42","s"]]);assert.deepEqual(sends,[]);
  assert.equal(c.pendingByAddr.get("one")[0].status,"waiting");assert(!c.sideRunning.has("one"));
  env.closed=true;c.closeCodexSide(cx,c.sideTarget);await settle();
  assert(!c.codexSide.has("one"));assert.equal(c.sideTarget,null);
  assert.deepEqual(sends,["排队的消息"]);assert.equal(env.checks.length,1);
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

function workingCodex() {
  const f=fixture(), c=new f.Chat(), {env}=f;
  c.codexTarget={addr:"one",pid:42};
  env.state="working";env.turn=5;
  env.labels={"qq.agent":"codex","qq.pid":"42","qq.session":"01234567-89ab-cdef-0123-123456789abc"};
  env.result={ready:true,fromLabel:true,sideOpen:false};
  env.screen="Working (esc to interrupt)\n\n› Add a follow-up\n\n← for agents · ? for shortcuts";
  return {...f,c};
}
test("工作中的 Codex 文件由后台服务持有，主输入框和标签已核实就原生插话，不发 Esc",async()=>{
  const {c,cx,settle,sends,env}=workingCodex();
  c.send(cx,"补充要求");await settle();
  assert.deepEqual(env.checks,[["codex-target","42",env.labels["qq.session"],"42"]]);
  assert.deepEqual(sends,["补充要求"]);assert.deepEqual(env.keys,[]);
  assert.equal(c.pendingByAddr.get("one")[0].status,"queued");
  c.send(cx,"下一条");await settle();assert.deepEqual(sends,["补充要求"]);
  c.reconcilePending("one",[{who:"me",text:"补充要求"}]);
  c.flushWaiting(cx,"one");await settle();assert.deepEqual(sends,["补充要求"]);
  env.state="idle";c.flushWaiting(cx,"one");await settle();assert.deepEqual(sends,["补充要求","下一条"]);
});

test("工作中不确定时保留原消息，前后台空闲后重新核验仅发一次",async()=>{
  for(const background of [true,false]){
    const {c,cx,settle,sends,env}=workingCodex();
    env.result={ready:false,sideOpen:false,empty:true};
    c.send(cx,"等核对");await settle();
    const item=c.pendingByAddr.get("one")[0];
    assert.equal(item.status,"waiting");assert(item.targetWait);assert.equal(item.error,"");
    assert.deepEqual(sends,[]);
    if(background)c.shown="two";
    env.result={ready:true,fromLabel:true};env.state="done";
    for(let n=0;n<2;n++){
      if(background)c.flushWaitingBg(cx);else c.load(cx,true);
      await settle();
    }
    assert.deepEqual(sends,["等核对"]);
  }
});

test("工作中手动插队也核对主线，旁问、读屏失败及空白未标记首轮都不冒发",async()=>{
  for(const mode of ["normal","side","split","readFail","first","unknown"]){
    const {c,cx,settle,sends,env}=workingCodex();
    c.codexTarget=null;
    if(mode==="side")env.result={ready:false,sideOpen:true};
    if(mode==="split")env.screen="›  │› Ask a follow-up question\n    │ ? for shortcuts";
    if(mode==="readFail")env.readError=true;
    if(mode==="first"){env.turn=0;env.labels={};env.result={ready:false,empty:true}}
    if(mode==="unknown")env.result={ready:false,empty:false,sideOpen:false};
    c.send(cx,"插队");const item=c.pendingByAddr.get("one")[0];
    assert.equal(item.status,"waiting");
    c.dispatchPending(cx,item,true);await settle();
    assert.equal(item.status,mode==="normal"?"queued":"waiting",mode);
    assert.deepEqual(sends,mode==="normal"?["插队"]:[],mode);
  }
});

test("工作中自动排队不能串到同一进程切换后的另一主线",async()=>{
  const {c,cx,settle,sends,env}=workingCodex();
  env.result={ready:false};c.send(cx,"原主线");await settle();
  env.state="idle";env.labels["qq.session"]="new-session";env.result={ready:true};
  c.flushWaiting(cx,"one");await settle();
  assert.deepEqual(sends,[]);assert.match(c.pendingByAddr.get("one")[0].error,/会话已变化/);
});

test("前台直接打开主记录时不依赖标签；后台持有时切到旁问不能因主线空闲误发",async()=>{
  const {c,cx,settle,sends,env}=workingCodex();
  env.labels={};env.result={ready:true,sideOpen:false};env.screen="";
  c.send(cx,"直接插话");await settle();
  assert.deepEqual(sends,["直接插话"]);
  const f=workingCodex();
  f.env.screen="›  │› Ask a follow-up question\n    │ ? for shortcuts";
  f.c.send(f.cx,"暂存");await f.settle();
  f.env.state="idle";f.c.load(f.cx,true);await f.settle();
  assert.deepEqual(f.sends,[]);
  f.env.screen="› Ask Codex to do anything";f.c.load(f.cx,true);await f.settle();
  assert.deepEqual(f.sends,["暂存"]);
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
