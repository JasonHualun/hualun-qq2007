// 使用真实的侧栏方法和鼠标回调。终端、绘图和持久化均在内存中模拟。
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const src = fs.readFileSync(process.env.SUBCHAT_SOURCE || __dirname + "/../mods/hualun-agents/main.js", "utf8");
function part(a, b) {
  const i = src.indexOf(a), j = src.indexOf(b, i + 1);
  assert(i >= 0 && j > i, a);
  return src.slice(i, j);
}

function setup() {
  const kids = [
    ["g", "parent", "Gemini"], ["c", "parent", "Codex"], ["a", "parent", "Claude"],
    ["sub", "c", "Pi"], ["other", "another", "Codex"],
  ].map(([address, parent, name]) => ({ address, parent, name, state: "live", labels: {} }));
  const storage = new Map(), ui = new Map(), warnings = [], actions = [];
  const cx = { notify() {}, stop_propagation() {} };
  function element() {
    const handlers = {};
    const el = new Proxy({}, { get: (_, method) => (...args) => {
      if (method === "id") ui.set(args[0], handlers);
      if (method.startsWith("on_")) handlers[method + (args.length > 1 ? args[0] : "")] = args.at(-1);
      if (method === "when" && args[0]) args[1](el);
      return el;
    } });
    return el;
  }
  const env = {
    localStorage: { getItem: k => storage.get(k), setItem: (k,v) => storage.set(k,v) },
    notify: n => warnings.push(n.title), agents: () => [],
    div: element, h_flex: element, svg: element, progIcon: () => null,
    shared() {}, setShared() {}, isQQ: () => true,
    run(cmd, args) {
      actions.push(cmd);
      if (cmd !== "terminal.pin") return;
      const k = kids.find(x => x.address === args.terminal);
      if (args.pinned) k.labels["herdr.pinned"] = "1";
      else delete k.labels["herdr.pinned"];
    }
  };
  const make = Function(...Object.keys(env), part("const kidStatus =", "const SORTS =") +
    "return new (class { constructor() {" + part("    const lsArr =", "    this.drag = null;") +
    "this.sleeping=[]; this.listed=new Map(); } since(){return 0} status(){}" +
    part("  dragList(", "  toggleGrpPin(") + part("  subGroups(", "  // compact:") +
    part("  stale(list,", "  // 一个标签") + part("  archivePinCheck(", "  // 只处理点击时") + "})()");
  let view;
  function render() {
    ui.clear();
    const groups = view.subGroups(kids);
    const rows = view.tree(groups, "parent");
    for (const s of [...rows, ...view.tree(groups,"another")]) view.subRow({}, s);
    return rows.map(s => s.t.address);
  }
  function reload() { view = make(...Object.values(env)); return render(); }
  function drag(from, to, leave = false) {
    ui.get("sub-" + from).on_mouse_downleft({}, cx);
    const target = ui.get("sub-" + to);
    target.on_mouse_move({ pressed_button: "left" }, cx);
    if (leave) target.on_hover(false, cx);
    view.endDrag(cx);
    return render();
  }
  function pin(key, right = false) {
    if (right) ui.get("sub-" + key).on_mouse_downright({}, cx);
    else {
      ui.get("sub-" + key).on_hover(true, cx);
      render();
      ui.get("sub-pin-" + key).on_click({}, cx);
    }
    return render();
  }
  reload();
  return { kids, warnings, actions, pin, drag, render, reload, ui, cx, view };
}

test("跨模型上下拖动，后代跟随，重新加载保留顺序", () => {
  const s = setup();
  assert.deepEqual(s.drag("g","c"), ["c","sub","g","a"]);
  assert.deepEqual(s.drag("a","c"), ["a","c","sub","g"]);
  assert.deepEqual(s.reload(), ["a","c","sub","g"]);
  assert.deepEqual(s.actions, []);
});
test("图钉和右键可切换，置顶区单独拖动，取消后恢复原顺序", () => {
  const s = setup();
  s.drag("a","g");
  assert.deepEqual(s.pin("c"), ["c","sub","a","g"]);
  s.pin("g",true);
  assert.deepEqual(s.drag("g","c"), ["c","sub","g","a"]);
  assert.deepEqual(s.reload(), ["c","sub","g","a"]);
  s.pin("c",true);
  assert.deepEqual(s.pin("g"), ["a","g","c","sub"]);
  assert.deepEqual(s.actions, Array(4).fill("terminal.pin"));
});
test("跨上级、跨置顶区、移出列表松手均不改顺序，单击仍能打开", () => {
  const s = setup();
  const before = s.pin("a");
  for (const to of ["other","sub","a"]) assert.deepEqual(s.drag("g",to), before);
  assert.equal(s.warnings.length, 3);
  assert.deepEqual(s.drag("g","c",true), before);
  s.ui.get("sub-c").on_click({},s.cx);
  assert.equal(s.actions.at(-1),"layout.select");
});
test("深层置顶保护上级不被清理，取消后恢复，已退出子对话不再显示", () => {
  const s = setup();
  const parent = { address: "parent", status: "idle" };
  const stale = () => s.view.stale([parent], 90000000, s.kids);
  s.pin("sub");
  assert.deepEqual(stale(), []);
  s.pin("sub");
  assert.deepEqual(stale(), [parent]);
  s.kids[1].state = "finished";
  assert.deepEqual(s.render(), ["g","a"]);
});
