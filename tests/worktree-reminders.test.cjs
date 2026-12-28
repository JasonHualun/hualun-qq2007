const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const source = fs.readFileSync(__dirname+"/../mods/hualun-agents/main.js","utf8");
const method = source.slice(source.indexOf("  async refreshWorktreeReminders("), source.indexOf("  async tidyWorktrees("));
const view = Function("exists", "return ({"+method+"})");
const a = {path:"/a"}, b = {path:"/b"};

test("只核对显示中的工作台，逐个清理后撤条并停止查目录",async()=>{
  let calls=0, redraw=0;
  const paths=new Set([a.path,b.path]);
  const v=view(async path=>{calls++;return paths.has(path)});
  const tick=()=>v.refreshWorktreeReminders({notify(){redraw++}});
  v.wtRemind=[a,b];
  await tick(); assert.equal(redraw,0);
  paths.delete(a.path); await tick(); assert.deepEqual(v.wtRemind,[b]);
  paths.clear(); await tick(); assert.deepEqual(v.wtRemind,[]);
  await tick(); assert.equal(calls,5); assert.equal(redraw,2);
});

test("核对失败保留提醒，不重复发起检查，不覆盖新巡检",async()=>{
  let resolve;
  const v=view(path=>path===a.path ? Promise.reject(Error("busy")) : new Promise(r=>{resolve=r}));
  const cx={notify(){assert.fail("不应刷新")}};
  v.wtRemind=[a]; await v.refreshWorktreeReminders(cx);
  assert.deepEqual(v.wtRemind,[a]);
  v.wtRemind=[b];
  const first=v.refreshWorktreeReminders(cx);
  await v.refreshWorktreeReminders(cx);
  v.wtRemind=[a,b]; resolve(false); await first;
  assert.deepEqual(v.wtRemind,[a,b]);
});
