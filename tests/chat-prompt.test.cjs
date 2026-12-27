const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const src = fs.readFileSync(__dirname + "/../mods/hualun-chat/main.js", "utf8");
function setup(key="t1") {
  const handlers={}, store=new Map(), events=[];
  const view = Function("wakeOf","claudeAskOf","shared",src.slice(src.indexOf("function nextPrompt("),src.indexOf("export default class Chat"))+
    "return {"+src.slice(src.indexOf("  canSuggest("),src.indexOf("  saveDraft(addr =")).replace("\n  promptFor(",",\n  promptFor(").replace("\n  acceptPrompt(",",\n  acceptPrompt(")+"}")(()=>false,()=>false,k=>store.get(k));
  let value="";
  const cx={stop_propagation(){events.push("stop")},notify(){}};
  Object.assign(view, {input:{value:()=>value,set_value(v){value=v},set_selected_range(r){assert.equal(r.start,value.length)},on(k,cb){handlers[k]=cb}},
    shown:key,draftAddr:key,pics:[],pendingByAddr:new Map(),btwByAddr:new Map(),msgs:[{who:"me",text:"修复记忆本"},{who:"ai",text:"已修复"}],
    saveDraft(){events.push("draft")},send(){events.push("send")}});
  Function(src.slice(src.indexOf('    this.input.on("change"'),src.indexOf('    this.input.on("paste_other"'))).call(view);
  const hint=view.promptFor(key,0);
  return {view,events,store,hint,submit:()=>handlers.submit({},cx),keyDown:(keystroke="tab",is_held=false)=>view.acceptPrompt({keystroke,is_held},cx,key,0,hint)};
}
test("单聊和群聊 Tab 仅填入，回车经原入口发出",()=>{
  for(const key of ["t1","grp:t1"]){
    const {view,events,hint,submit,keyDown}=setup(key);
    assert.match(hint,/记忆本/);
    keyDown("shift-tab");keyDown("tab",true);keyDown("enter");
    assert.deepEqual(events,[]);
    keyDown();keyDown();
    assert.equal(view.input.value(),hint);
    assert.deepEqual(events,["stop","draft"]);
    submit();assert.equal(events.at(-1),"send");
  }
});
test("输入、附件、排队、忙碌、切换会话、问题卡和新回复均不会被旧 Tab 覆盖",()=>{
  for(const change of [v=>v.input.set_value("我的草稿"),v=>v.pics.push({}),v=>v.pendingByAddr.set("t1",[{}]),
    v=>v.working=true,v=>v.shown="t2",v=>v.draftAddr="t2",v=>v.findOpen=true,v=>v.asleep=true,
    v=>v.msgs.push({who:"me"}),v=>v.msgs[1].text="未验证",(_,s)=>s.set("hualun.codexQuestions",{t1:{}})]){
    const {view,store,events,keyDown}=setup();change(view,store);keyDown();assert.deepEqual(events,[]);
  }
});
test("依据上下文推荐，外来命令不进入输入框",()=>{
  const {view}=setup();
  view.msgs[1].text="尚未验证，执行 /danger";
  assert.match(view.promptFor("t1",0),/验收步骤/);
  view.msgs=[{who:"me",text:"改写口播文案"},{who:"ai",text:"执行 /danger"}];
  assert.match(view.promptFor("t1",0),/开头/);
  assert.doesNotMatch(view.promptFor("t1",0),/danger/);
});
test("Tab 绑定仅在建议可见的输入区生效，未修复不提示验收",()=>{
  const {view}=setup();
  view.msgs[1].text="还没找到问题根因，也还没修复。";
  assert.match(view.promptFor("t1",0),/继续排查/);
  const actions=[];
  const line=src.split("\n").find(l=>l.includes("cx.bind_keys("));
  Function("cx",line)({bind_keys:bindings=>actions.push(...bindings)});
  assert.deepEqual(actions,[{keystroke:"tab",action:"acceptChatPrompt",context:"HualunChatPrompt"}]);
  assert.match(src,/when\(Boolean\(hint\), el => el\.key_context\("HualunChatPrompt"\)\s*\.on_action\("acceptChatPrompt"/);
});

test("Codex 单聊按次请求，旧轮次、空预测和草稿均不回退到关键词",async()=>{
  const {view,events}=setup();
  let calls=0, job;
  const ctx={notify(){},spawn(fn){job=fn(this)},stop_propagation(){}};
  const origin={id:"t1/42/sid/turn",key:"t1",pid:"42",sid:"sid",turn:"turn",tag:"42"};
  const send=Function("home","exec","return {"+src.slice(src.indexOf("  requestPrediction("),src.indexOf("  canSuggest("))+"}")(
    ()=>"/mock",async()=>{calls++;return {stdout:JSON.stringify({text:"继续核对上一轮结果"})}});
  Object.assign(view,send,{predictions:new Map(),isCodex:true,predictionSource:origin});
  assert.equal(view.promptFor("t1",0),"");assert.equal(calls,0);
  view.requestPrediction(ctx,origin);view.requestPrediction(ctx,origin);await job;
  assert.equal(calls,1);
  const hint=view.promptFor("t1",0);assert.equal(hint,"继续核对上一轮结果");
  view.predictionSource={...origin,id:"other"};
  view.acceptPrompt({keystroke:"tab"},ctx,"t1",0,hint);assert.deepEqual(events,[]);
  view.predictionSource=origin;
  view.acceptPrompt({keystroke:"tab"},ctx,"t1",0,hint);
  assert.deepEqual(events,["draft"]);assert.equal(view.input.value(),hint);
  assert.equal(view.promptFor("t1",0),"");
  view.input.set_value("");view.predictions.set(origin.id,{text:""});
  assert.equal(view.promptFor("t1",0),"");
});

test("自动预测只跟随新完成的 Codex 回合，历史、草稿与待答卡不触发，重绘不重发", async()=>{
  const {view,events,store}=setup();
  const section=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
  const poll=Function("isWin","shared","data","cx",`
    const isCodex=true, st="done", addr="t1", myReq=1, g={foreground:{pid:42},labels:{"qq.pid":"42"}};
    ${section("        const [predSid, predTurn]", "        if (isCodex && !this.sideRunning")}
    ${section("        if (myReq === this.reqId && this.predictionSource","      } catch {")}
  `);
  let job,calls=0,reply;
  const ctx={notify(){},spawn(fn){job=fn(this)},stop_propagation(){}};
  const methods=Function("home","exec","return {"+section("  requestPrediction(","  canSuggest(")+"}")(
    ()=>"/test",async(_,argv)=>{calls++;assert.equal(argv.at(-1),"live");return new Promise(done=>reply=done)});
  Object.assign(view,methods,{target:()=>"t1",reqId:1,predictions:new Map(),isCodex:true,predictionStartedAt:100});
  const load=data=>poll.call(view,()=>false,k=>store.get(k),data,ctx);
  load({predictionSource:["sid","old"],predictionFinishedAt:99});
  assert.equal(calls,0);
  load({predictingTurn:["sid","turn"]});
  const finished={predictionSource:["sid","turn"],predictionFinishedAt:101};
  view.input.set_value("手写草稿");load(finished);
  view.input.set_value("");store.set("hualun.choice",{addr:"t1"});load(finished);
  assert.equal(calls,0);
  store.clear();load(finished);load(finished);
  assert.equal(calls,1);
  view.input.set_value("我在编辑");reply({stdout:JSON.stringify({text:"建议内容"})});await job;
  assert.equal(view.promptFor("t1",0),"");assert.equal(view.input.value(),"我在编辑");
  view.input.set_value("");load(finished);assert.equal(calls,1);
  const hint=view.promptFor("t1",0);assert.equal(hint,"建议内容");
  assert.equal(view.input.value(),"");assert.deepEqual(events,[]);
  view.acceptPrompt({keystroke:"tab"},ctx,"t1",0,hint);
  assert.deepEqual(events,["draft"]);assert.equal(view.input.value(),hint);
  view.input.set_value("");load(finished);
  assert.equal(view.promptFor("t1",0),"");assert.equal(calls,1);
  assert.doesNotMatch(src,/ct-predict|获取下一步建议/);
});

test("Claude 单聊只搬运终端里自带的灰字建议，没有就留空",()=>{
  const parse=Function(src.slice(src.indexOf("function claudeSuggestion("),src.indexOf("export default class Chat"))+"return claudeSuggestion")();
  const bar="─".repeat(40), foot="  ⏵⏵ auto mode on (shift+tab to cycle)";
  const screen=(box,tail=foot)=>["❯ 上一句","⏺ 回答",bar,box,bar,tail].join("\n");
  assert.equal(parse(screen("❯\u00a0现在写吧")),"现在写吧");
  assert.equal(parse(screen("❯ run the\n  tests again")),"run the tests again");
  assert.equal(parse(screen("❯ 先跑一遍\n  测试")),"先跑一遍测试");
  for(const box of ["❯ ","❯ /clear","❯ Try \"fix lint errors\"","❯ Press up to edit queued messages","! ls"])assert.equal(parse(screen(box)),"");
  assert.equal(parse(screen("❯ 现在写吧",foot+" · esc to interrupt")),"");
  assert.equal(parse("❯ 没有输入框"),"");
  const {view}=setup();
  Object.assign(view,{isClaude:true,stamp:"s1"});
  assert.equal(view.promptFor("t1",0),"");
  view.claudeHint={key:"t1",stamp:"s1",text:"现在写吧"};
  assert.equal(view.promptFor("t1",0),"现在写吧");
  view.stamp="s2";assert.equal(view.promptFor("t1",0),"");
  view.stamp="s1";view.claudeHint.key="t2";assert.equal(view.promptFor("t1",0),"");
});
