const fs = require("node:fs");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const src = fs.readFileSync(__dirname + "/../mods/hualun-chat/main.js", "utf8");
function method(name) {
  const start = src.indexOf("  " + name + "(");
  assert(start >= 0);
  return src.slice(start, src.indexOf("\n  }", start) + 4);
}
function demo() {
  const text = [], clicks = [], state = {};
  const shared = key => state[key];
  const box = () => {
    const node = new Proxy({}, {get(_, key) {
      if (key === "when") return (ok, fn) => ok ? fn(node) : node;
      if (key === "on_click") return fn => { clicks.push(fn); return node; };
      if (key === "child") return t => { if (typeof t === "string") text.push(t); return node; };
      return () => node;
    }});
    return node;
  };
  const chat = Function("div","v_flex","h_flex","shared","return ({" +
    method("setTaskPanel") + "," + method("renderTaskPanel") + "})")(box,box,box,shared);
  chat.working = true;
  return {chat,state,render(key){
    text.length = clicks.length = 0;
    if (chat.panel?.key === key) chat.renderTaskPanel(chat.panel,key,{});
    return text.join(" ");
  },toggle(){clicks[0](null,{notify(){}});}};
}
const plan = {title:"核对",total:5,done:3,state:"active",
  items:["甲","乙","丙","核对","交付"].map((title,i)=>({title,status:i<3?"completed":"pending"}))};

test("无任务、单步、完成和取消均不占位置",()=>{
  const ui = demo();
  for(const p of [null,{...plan,total:1,done:0},{...plan,done:5},{...plan,state:"cancelled"}]) {
    ui.chat.setTaskPanel("a",p);
    assert.equal(ui.render("a"),"");
  }
});
test("默认收起，展开查看步骤，插话后保留，等待和中断分开显示",()=>{
  const ui=demo(); ui.chat.setTaskPanel("a",plan);
  assert.match(ui.render("a"),/任务面板.*3\/5/);
  assert.doesNotMatch(ui.render("a"),/交付/);
  ui.toggle(); assert.match(ui.render("a"),/✓ 甲.*→ 核对.*○ 交付/);
  ui.chat.setTaskPanel("a",plan);
  assert.match(ui.render("a"),/3\/5.*交付/);
  ui.state["hualun.choice"]={addr:"a"};
  assert.match(ui.render("a"),/等拍板/);
  ui.state["hualun.choice"]={addr:"b"};
  ui.chat.working=false;
  assert.match(ui.render("a"),/未完成/);
  assert.equal(ui.render("b"),"");
  ui.chat.setTaskPanel("grp:a",plan);
  assert.equal(ui.render("a"),""); assert.doesNotMatch(ui.render("grp:a"),/交付/);
  ui.chat.setTaskPanel("grp:a",null); assert.equal(ui.render("grp:a"),"");
});
