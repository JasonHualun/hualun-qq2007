const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const src = fs.readFileSync(__dirname + "/../mods/hualun-memory/main.js", "utf8");

test("记忆本删行立即刷新，撤销后恢复，写入失败保留编辑", async () => {
  let value = "首行\n第二行", changed, pending, dirty, ok = false;
  const editor = {value:()=>value, on:(name, fn)=>{ if(name==="change") changed=fn; }};
  const Memory = Function("View","props","InputState","TextareaState","writeTextFile","exec","notify",
    "return " + src.slice(src.indexOf("class HualunMemory")))(
    class {}, ()=>({}), {new:()=>({on(){}})}, {new:()=>editor}, async()=>{},
    async()=>JSON.stringify({ok}), ()=>{});
  const view = new Memory();
  view.refresh = view._doRefresh = ()=>{};
  view.memBin = ()=>"mock";
  const cx = {notify(){dirty = view.editorIn.value() !== view.origContent;}, spawn(fn){pending=fn(cx);}};
  view.init({},cx);
  view.selected = {path:"test"};
  view.origContent = value;
  assert.equal(typeof changed,"function");
  function edit(text){value=text;changed({},cx);}
  edit("首行");
  assert.equal(dirty,true);
  edit("首行\n第二行");
  assert.equal(dirty,false);
  edit("首行");
  view.saveCurrent(cx);
  await pending;
  assert.equal(dirty,true);
  ok=true;
  view.saveCurrent(cx);
  await pending;
  assert.equal(dirty,false);
  assert.equal(view.origContent,"首行");
});
