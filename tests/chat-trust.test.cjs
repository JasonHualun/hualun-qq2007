const test=require("node:test");
const assert=require("node:assert/strict");
const src=require("node:fs").readFileSync(__dirname+"/../mods/hualun-chat/main.js","utf8");
const cut=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
function setup(screen={folder:"/work/demo",agent:"claude"}) {
  const state={waking:{}}, finished=[];
  const shared=k=>state[k.slice(7)], setShared=(k,v)=>{state[k.slice(7)]=v};
  const box={screen};
  const methods=Function("wakeOf","shared","setShared","trustAgent","folderScreen",
    "return {"+cut("  viewTrustOnly(","  // 信任确认是启动等待").trimEnd()+","+cut("  async detectTrust(","  finishWake(cx")+"}")(
    a=>state.waking[a],shared,setShared,g=>g.agent,async()=>{box.onRead?.();if(box.screen instanceof Error)throw box.screen;return box.screen});
  const view={...methods,reqId:1,shown:"t1",pendingByAddr:new Map(),finishWake(_cx,addr,at){finished.push([addr,at])}};
  const g={address:"t1",agent:"claude",created_ms:5,title:"demo"};
  return {view,state,finished,box,g,check:req=>view.detectTrust({notify(){}},"t1",g,req)};
}
test("看记录时发现信任提示就显示，选完后自动撤下",async()=>{
  const {state,finished,box,check}=setup();
  assert.equal(await check(1),true);
  assert.equal(state.waking.t1.fromView,true);
  assert.equal(state.waking.t1.trust.folder,"/work/demo");
  assert.deepEqual(finished,[]);
  box.screen={};
  assert.equal(await check(1),false);
  assert.deepEqual(finished,[["t1",state.waking.t1.at]]);
});
test("屏幕读不到时保留提示，不当成已经选完",async()=>{
  const {finished,box,check}=setup();
  await check(1);box.screen=new Error("读屏失败");
  assert.equal(await check(1),false);assert.deepEqual(finished,[]);
});
test("读屏期间切走对话或有了新请求，不给旧对话弹提示",async()=>{
  for(const change of [v=>v.shown="t2",v=>v.reqId=2]){
    const {view,state,box,check}=setup();box.onRead=()=>change(view);
    assert.equal(await check(1),false);assert.deepEqual(state.waking,{});
  }
});
test("有消息排队或正在唤醒时交回原流程，看记录不插手",async()=>{
  const {view,state,finished,box,check}=setup();
  await check(1);
  view.pendingByAddr.set("t1",[{status:"waiting"}]);box.screen={};
  assert.equal(await check(1),true);assert.deepEqual(finished,[]);
  view.pendingByAddr.clear();state.waking={t1:{at:9}};
  assert.equal(await check(1),true);assert.deepEqual(state.waking,{t1:{at:9}});
});
