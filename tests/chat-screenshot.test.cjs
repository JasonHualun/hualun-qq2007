const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const src = fs.readFileSync(process.env.CHAT_SOURCE || __dirname + "/../mods/hualun-chat/main.js", "utf8");
function setup(result = {code:0}, exists = true) {
  const calls = [], notices = [], data = new Map();
  const storage = {getItem:k=>data.get(k), setItem:(k,v)=>data.set(k,v), removeItem:k=>data.delete(k)};
  const exec = async (cmd,args) => {
    calls.push([cmd,args]);
    return cmd === "/bin/test" ? {code:exists?0:1} : result;
  };
  const view = Function("exec","notify","localStorage","home","isWin","mkDir",
    "return new class {"+src.slice(src.indexOf("  saveDraft(addr ="),src.indexOf("  switchDraft("))+
    src.slice(src.indexOf("  captureScreen(cx)"),src.indexOf("  pickPic(cx)"))+"}")(
    exec,n=>notices.push(n),storage,()=>"/fake home",()=>false,async()=>({code:0}));
  Object.assign(view,{draftAddr:"a",pics:[],input:{value:()=>"原稿",focus(){}}});
  const cx = {notify(){},spawn:fn=>fn(cx)};
  return {view,calls,notices,data,shot:()=>view.captureScreen(cx)};
}
test("账本旁框选一次，只进草稿，保留文字和已有图片",async()=>{
  assert.match(src,/tbtn\("ct-wallet"[\s\S]*?tbtn\("ct-shot"[\s\S]*?id\("ct-stop"/);
  const {view,calls,data,shot}=setup();
  view.pics.push({file:"before"});
  await Promise.all([shot(),shot()]);
  assert.equal(calls.length,2);
  assert.equal(calls[0][0],"/usr/sbin/screencapture");
  assert.deepEqual(calls[0][1],["-i","-x","-t","png",view.pics[1].file]);
  assert.equal(data.get("chat.draft.a"),"原稿");
  assert.deepEqual(JSON.parse(data.get("chat.pics.a")),view.pics);
  assert.equal(view.pics.length,2);
});
test("取消或没生成文件不加附件，权限错误有提示",async()=>{
  for(const [r,exists,n] of [[{code:1},false,0],[{code:0},false,0],[{code:1,stderr:"denied"},false,1]]){
    const {view,shot,notices}=setup(r,exists);
    await shot();
    assert.equal(view.capturing,false);
    assert.equal(view.pics.length,0);
    assert.equal(notices.length,n);
  }
});
test("截图中途切到其他聊天，图片保留在原聊天",async()=>{
  const {view,data,shot}=setup();
  const done=shot();
  view.draftAddr="b";
  await done;
  assert.equal(view.pics.length,0);
  assert.equal(JSON.parse(data.get("chat.pics.a")).length,1);
  assert.equal(data.has("chat.pics.b"),false);
});
