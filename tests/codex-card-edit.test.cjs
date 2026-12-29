// 只用内存里的假终端、假卡片和输入框，运行实际拍板条按钮与命令处理。
const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = process.env.HUALUN_CARD_MODS || path.join(__dirname, "../mods");
const read = name => fs.readFileSync(path.join(root, "hualun-" + name, "main.js"), "utf8");
const agents = read("agents"), decide = read("decide");
function extract(start, end) {
  const i = agents.indexOf(start), j = agents.indexOf(end, i + 1);
  assert(i >= 0 && j > i, start);
  return agents.slice(i, j);
}
function fixture(count = 3) {
  const questions = ["仓库", "归档", "清理"].slice(0, count).map(title => ({title, options:["甲（推荐）","乙"]}));
  const card = {id:"Q",pid:7,addr:"t1",...questions[0],...(count > 1 ? {questions} : {})};
  const store = {"hualun.codexQuestions": {t1:card}};
  const shared = k => store[k], setShared = (k,v) => store[k] = v;
  const sent = [], asked = [], warnings = [], buttons = {};
  const env = {pid:7, sideOK:true};
  const exec = async (cmd, args, opts) => {
    if (cmd === "python3" && args[1] === "codex-question") return {code:0,stdout:JSON.stringify(env.sideOpen ? {sideOpen:true} : card)};
    if (cmd === "python3" && args[1] === "btw-codex") {
      asked.push(args[4]);
      if (env.pauseSide) await env.pauseSide;
      return {code:0,stdout:JSON.stringify({ok:env.sideOK,text:"只归档，保留历史。"})};
    }
    if (cmd === "hc" && args[0] === "get") {
      env.getTimeout = opts?.timeout;
      if (env.pauseCheck) await env.pauseCheck;
      if (env.getFails) throw Error("timeout");
      return {code:0,stdout:JSON.stringify({foreground:{pid:env.pid},status:{app:"codex",state:"idle"}})};
    }
    sent.push(args);
    if (env.sendFails) throw Error("timeout");
    return {code:0};
  };
  const a = Function("exec","TALK","notify","return ({"+extract("  async answerCodex(", "\n  dispatchCardPick(n)")+"})")(exec,()=>"",w=>warnings.push(w));
  const render = Function("shared","all","viewingAddrs","env",`
    const blockedCands=env.blocked?[env.blocked]:[];
    const collapsed=Boolean(env.collapsed),cx={};
    ${extract('    const focusedBlocked = blockedCands.find','    // 挂了 10 分钟')}
    return this.choice;
  `);
  const handle = Function("c","shared","setShared",`do {
    ${extract('        if (c === "card_say") {','        if (c === "card_say" && this.choice')}
  } while(false)`);
  function run(name) {
    if (name === "layout.resize") return;
    assert.equal(name, "hualun-agents.card_say");
    handle.call(a,"card_say",shared,setShared);
  }
  const div = () => {
    let key;
    const element = new Proxy({}, {get:(_,prop)=>(...args)=>{
      if (prop === "id") key=args[0];
      if (prop === "on_click") buttons[key] = args[0];
      if (prop === "when" && args[0]) args[1](element);
      return element;
    }});
    return element;
  };
  const input = {raw:"",focused:false,value(){return this.raw},set_value(v){this.raw=v},
    focus(){this.focused=true},blur(){this.focused=false}};
  const Decide = Function("View","shared","setShared","run","div","v_flex","h_flex","Input","TextView","theme","focused",
    decide.slice(decide.indexOf("const SKIN_KEY")).replace("export default class Decide","return class Decide"))(
      class {}, shared,setShared,run,div,div,div,{new:div},{markdown:div},()=>({}),()=>null);
  const d = new Decide();
  d.say = input;
  // 读屏在本帧结束后才返回。报错、复查中都不能让异步题消失。
  let confirmedMenu;
  a.readChoice = function(target) {
    if (env.checking || env.noMenu) return;
    if (!env.blocked && !env.keepMenu) {this.choice=null;return;}
    const menu = {addr:target.address,summary:env.summary || "请确认权限",items:[{n:1,label:"拒绝"},{n:2,label:"Type something"}]};
    confirmedMenu = menu;
  };
  const show = () => {
    render.call(a,shared,[{address:"t1",state:env.lost ? "gone":"live"},{address:"t2",state:"live"}],()=>new Set(["other"]),env);
    if (confirmedMenu) {
      a.choice = confirmedMenu;
      confirmedMenu = null;
    }
    const c = a.choice;
    setShared("hualun.choice",c);
    d.render({timer:{after:(_,f)=>f()}});
    return c;
  };
  const click = id => buttons["dc-"+id]({}, {notify(){}});
  return {a,d,show,click,input,sent,asked,warnings,buttons,env,store,card};
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test("第二题自填，返回修改，重绘和过期点击不会重复提交", async()=>{
  const {show,click,input,sent,buttons} = fixture();
  assert.equal(show().rec,0);
  click("2"); show(); click("write"); show();
  input.set_value("包括休眠");
  const stale=buttons["dc-say"];
  click("say");
  assert.equal(show().step,2);
  stale(); assert.equal(sent.length,0);
  click("back");assert.equal(show().step,1);
  assert.equal(input.value(),"包括休眠");
  input.set_value("保留置顶，其他归档");click("say");show();click("1");click("1");
  await settle();
  assert.deepEqual(sent,[["send","--if","idle","t1","第1题选第2项：乙\n第2题自填：保留置顶，其他归档\n第3题选第1项：甲（推荐）"]]);
  assert.equal(show(),null);
});

test("追问解释不提交、保留前一项及自填草稿，等待期间不能误选",async()=>{
  const {show,click,input,asked,sent} = fixture();
  show();click("2");show();click("write");show();input.set_value("内容");
  click("ask");show();assert.equal(input.value(),"");
  input.set_value("怎么处理？");click("say");click("1");
  await settle();
  assert.equal(sent.length,0);assert.equal(asked.length,1);
  assert.match(asked[0],/归档.*怎么处理/);assert(!asked[0].includes("内容"));
  assert.equal(show().explanation,"只归档，保留历史。");
  click("write");show();assert.equal(input.value(),"内容");
  click("back");assert.equal(show().cur,2);
});

test("单题空白不能提交，旁问失败不回退给主对话，手动自填可提交",async()=>{
  const {show,click,input,sent,d,env,warnings,asked} = fixture(1);
  show();click("write");show();d.sayOne();assert.equal(sent.length,0);
  env.sideOK=false;click("ask");show();d.sayOne();await settle();
  assert.equal(asked.length,1);assert.equal(sent.length,0);
  assert.equal(warnings.length,1);show();click("write");show();input.set_value("暂不决定");
  d.sayOne();await settle();
  assert.deepEqual(sent,[["send","--if","idle","t1","我的回答：暂不决定"]]);
});

test("对话进程变化时禁止旁问和发送，同一题同一错误只弹一次",async()=>{
  const {show,click,input,sent,env,asked,warnings} = fixture(1);
  env.pid=8;
  show();click("ask");show();click("say");await settle();
  show();click("write");show();input.set_value("甲");click("say");await settle();
  assert.equal(sent.length+asked.length,0);assert.equal(warnings.length,1);
});

test("第 2/2 题先问清楚，右栏残留时连按只提示一次，关闭后回车提交保留的自填答案",async()=>{
  const {show,click,input,sent,env,asked,warnings,d}=fixture(2);
  show();click("2");assert.equal(show().step,1);
  click("ask");show();input.set_value("哪个时间？");click("say");await settle();
  assert.match(asked[0],/归档.*哪个时间/);assert.equal(show().explanation,"只归档，保留历史。");
  env.sideOpen=true;
  click("write");show();input.set_value("下周再处理");
  for(let i=0;i<6;i++){
    input.blur();click("say");await settle();
    assert.equal(show().busy,false);assert(input.focused);assert.equal(input.value(),"下周再处理");
  }
  assert.equal(warnings.length,1);assert.match(warnings[0].title,/关闭旁问/);
  assert.equal(sent.length,0);assert.equal(asked.length,1);
  env.sideOpen=false;d.sayOne();await settle();
  assert.deepEqual(sent,[["send","--if","idle","t1","第1题选第2项：乙\n第2题自填：下周再处理"]]);
  assert.equal(show(),null);assert.equal(input.focused,false);
});

test("第二题的追问验证失败后恢复同一输入框，重试可用，切回上一题释放焦点",async()=>{
  const {show,click,input,env,asked,warnings,d}=fixture(2);
  show();click("1");show();click("ask");show();input.set_value("说清楚");
  env.pid=99;
  for(let i=0;i<5;i++){
    input.blur();d.sayOne();await settle();show();assert(input.focused);
  }
  assert.equal(warnings.length,1);assert.equal(asked.length,0);
  env.pid=7;d.sayOne();await settle();show();assert.equal(asked.length,1);
  click("back");assert.equal(show().step,0);assert(!input.focused);
});

test("收起侧栏再展开、前台同步卡抢占再释放，草稿不串卡不丢失",async()=>{
  const {show,click,input,env,sent,buttons} = fixture();
  show();click("2");show();click("write");show();
  input.set_value("未完稿");
  const stale=buttons["dc-say"];
  env.collapsed=true;
  assert.equal(show(),null);
  stale();assert.equal(sent.length,0);
  env.collapsed=false;
  assert.equal(show().step,1);assert.equal(input.value(),"未完稿");
  env.blocked={address:"t2",focused:true};
  assert.equal(show().addr,"t2");assert.equal(input.value(),"");
  stale();assert.equal(sent.length,0);
  env.blocked=null;
  assert.equal(show(),null); // 复查确认原菜单已消失
  assert.equal(show().step,1);assert.equal(input.value(),"未完稿");
  click("back");assert.equal(show().cur,2);
});

test("正在旁问时同步卡抢占，返回原卡后仍能看解释",async()=>{
  const {show,click,env,sent} = fixture(1);
  let release;
  env.pauseSide=new Promise(r=>{release=r});
  show();click("ask");show();click("say");await settle();
  env.blocked={address:"t2",focused:true};
  assert.equal(show().addr,"t2");
  release();await settle();
  env.blocked=null;
  assert.equal(show(),null); // 复查确认原菜单已消失
  assert.equal(show().explanation,"只归档，保留历史。");
  assert.equal(sent.length,0);
});

test("发送前超时明确未发送，发送后超时提醒核对，不自动重发",async()=>{
  const {show,click,env,sent,warnings} = fixture(1);
  env.getFails=true;show();click("1");await settle();
  assert.ok(env.getTimeout>0 && env.getTimeout<=6000);
  assert.equal(sent.length,0);assert.match(warnings[0].title,/未发送/);
  env.getFails=false;env.sendFails=true;
  show();click("1");await settle();
  assert.equal(sent.length,1);assert.match(warnings[1].title,/未确认.*送达/);
  assert.equal(show().busy,false);
});

test("同步卡输入框反复重绘不重置，当前同步菜单即使存在旧跳过标记仍优先",()=>{
  const {show,a,click,input,env,d}=fixture();
  show();
  env.blocked={address:"t2",focused:true};
  assert.equal(show().addr,"t2");
  click("2");input.set_value("请暂缓");
  a.noMenuAt.set("t2",Date.now());
  for(let i=0;i<5;i++){
    assert.equal(show().addr,"t2");
    assert.equal(input.value(),"请暂缓");
    assert.equal(d.sayOn,true);
  }
  env.blocked=null;
  assert.equal(show(),null); // 复查确认原菜单已消失
  assert.equal(show().addr,"t1");
  assert.equal(input.value(),"");
});

test("仅报错或尚在读屏时，拍板条继续显示原题和输入，确认有菜单后才切换",()=>{
  const {show,click,env,input}=fixture();
  show();click("2");show();click("write");show();
  input.set_value("原稿");
  env.blocked={address:"t2",focused:true};
  env.checking=true;
  assert.equal(show().addr,"t1");
  env.checking=false;env.noMenu=true;
  assert.equal(show().addr,"t1");
  assert.equal(input.value(),"原稿");
  env.noMenu=false;
  assert.equal(show().addr,"t2");
});

test("没有实际菜单的后台终端跳过，重新报告菜单后同步卡抢占",()=>{
  const {show,a,env}=fixture();
  show();
  env.blocked={address:"t2",focused:false};
  a.noMenuAt.set("t2",Date.now());
  assert.equal(show().addr,"t1");
  a.noMenuAt.delete("t2");
  assert.equal(show().addr,"t2");
});

test("终端快照临时消失、另一张卡短暂显示后恢复原题答案、草稿和解释",async()=>{
  const {show,click,env,input,store,card}=fixture();
  show();click("2");show();click("ask");show();click("say");await settle();
  show();click("write");show();input.set_value("休眠也归档");
  env.lost=true;
  assert.equal(show(),null);
  assert.equal(input.value(),"");
  const cards=store["hualun.codexQuestions"];
  cards.t2={...card,id:"temporary",addr:"t2",pid:42};
  assert.equal(show().addr,"t2");
  click("write");show();input.set_value("其他对话的答案");
  delete cards.t2;
  env.lost=false;
  assert.equal(show().step,1);
  assert.equal(show().explanation,"只归档，保留历史。");
  assert.equal(input.value(),"休眠也归档");
  click("back");assert.equal(show().cur,2);
  cards.t1={...card,pid:55};
  assert.equal(show().step,0);
  assert.equal(show().cur,0);
  assert.equal(input.value(),"");
});

test("同步卡在终端仍存活时跨对话保留，换题或撤下时清除原输入",()=>{
  const {show,click,input,d,env}=fixture();
  env.blocked={address:"t2",focused:true};
  show();click("2");input.set_value("旧题答案");
  env.keepMenu=true;
  env.blocked=null;
  assert.equal(show().addr,"t2");
  assert.equal(input.value(),"旧题答案");
  env.summary="另一道题";
  assert.equal(show().addr,"t2");
  assert.equal(input.value(),"");assert.equal(d.sayOn,false);
  click("2");input.set_value("再次输入");
  env.keepMenu=false;
  assert.equal(show(),null);
  assert.equal(input.value(),"");assert.equal(d.editorKey,null);
  assert.equal(show().addr,"t1");
});

test("发送核验中临时收起或同步卡抢占，不撤回用户已选答案",async()=>{
  for(const collapse of [true,false]){
    const {show,click,env,sent,warnings}=fixture();
    show();click("1");show();click("1");show();
    let release;
    env.pauseCheck=new Promise(r=>{release=r});
    click("2");await settle();
    if(collapse){env.collapsed=true;assert.equal(show(),null);}
    else{env.blocked={address:"t2",focused:true};assert.equal(show().addr,"t2");}
    release();await settle();
    assert.equal(sent.length,1);
    assert.equal(warnings.length,0);
    if(!collapse) assert.equal(show().addr,"t2");
  }
});

test("核验中同址替换为新问题，不发旧答案",async()=>{
  const {show,click,env,sent,warnings,store,card}=fixture(1);
  let release;
  env.pauseCheck=new Promise(r=>{release=r});
  show();click("1");await settle();
  store["hualun.codexQuestions"].t1={...card,id:"replacement"};
  assert.equal(show().codex.id,"replacement");
  release();await settle();
  assert.equal(sent.length,0);assert.equal(warnings.length,1);
});

test("手动撤卡不提交、不重复弹出，也不影响下一题",()=>{
  const {show,click,sent,asked,store,card}=fixture(1);
  show(); click("dismiss");
  assert.equal(store["hualun.choice"],null);
  store["hualun.codexQuestions"]={t1:card};
  assert.equal(show(),null);
  store["hualun.codexQuestions"]={t1:{...card,id:"next"}};
  assert.equal(show().codex.id,"next");
  assert.deepEqual([sent,asked],[[],[]]);
});
