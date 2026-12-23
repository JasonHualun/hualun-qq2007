const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");

const source = fs.readFileSync(__dirname + "/../mods/hualun-armory/main.js", "utf8");
const a = source.indexOf("// ---- Skill 页的纯函数"), b = source.indexOf("// ---- 纯函数结束 ----");
const api = Function(source.slice(a, b).replace(/export /g, "") + "\nreturn { agentCounts, sortForAgent, agentToggleTip, deleteLabel };")();

const skills = [
  { name: "all", inShared: true, scope: "all_shared", presentAgents: ["Claude", "Codex", "Hermes"], linkedAgents: ["Claude", "Codex", "Hermes"], exclusiveAgents: [] },
  { name: "part", inShared: true, scope: "partial_shared", presentAgents: ["Codex"], linkedAgents: ["Codex"], exclusiveAgents: [] },
  { name: "mine", inShared: false, scope: "exclusive", presentAgents: ["Codex"], linkedAgents: [], exclusiveAgents: ["Codex"] },
  { name: "dup", inShared: false, scope: "exclusive", presentAgents: ["Claude", "Codex"], linkedAgents: [], exclusiveAgents: ["Claude", "Codex"] },
];

test("Agent 筛选按钮带数量", () => {
  assert.deepEqual({ ...api.agentCounts(skills, ["Claude", "Codex", "Hermes"]) }, { Claude: 2, Codex: 4, Hermes: 1 });
  assert.match(source, /`\$\{ag\} \(\$\{counts\[ag\] \?\? 0\}\)`/);
});

test("选中某家时它自己的排最前，部分共享其次，全员共享最后", () => {
  assert.deepEqual(api.sortForAgent(skills, "Codex").map((s) => s.name), ["mine", "dup", "part", "all"]);
  assert.equal(api.sortForAgent(skills, "all"), skills);
});

test("没进共享的 Agent 小按钮说明原因", () => {
  assert.match(api.agentToggleTip(skills[2], "Codex", true), /这是 Codex 自己的，没进共享，先点「↗ 设为共享」才能按 Agent 开关/);
  assert.match(api.agentToggleTip(skills[2], "Hermes", false), /没进共享.*设为共享/);
  assert.match(api.agentToggleTip(skills[0], "Hermes", true), /点击解除接入/);
  assert.match(source, /cursor_not_allowed\(\)\.border_dashed\(\)/);
});

test("删除确认写清影响哪几家、删哪份、留哪份", () => {
  const shared = { name: "x", inShared: true, linkedAgents: ["Claude", "Codex"], exclusiveAgents: ["Hermes"] };
  assert.equal(api.deleteLabel(shared), "确认删除共享 Skill「x」？会断开 Claude、Codex 的链接，并把共享原件移进废纸篓。Hermes 有自己的同名副本，不是链接，这次不删，会保留。");
  assert.match(api.deleteLabel(skills[3]), /只把 Claude 那份移进废纸篓；Codex 也各有一份，这次不删，会保留/);
  assert.match(api.deleteLabel(skills[2]), /其他 Agent 没有这个 Skill/);
});

test("Skill 的确认条在所点那一行下面显示，顶部只做兜底", () => {
  assert.match(source, /\.when\(Boolean\(this\.confirmAct\) && !inlineConfirm,/);
  assert.match(source, /if \(!\(inlineConfirm && this\.confirmAct\?\.name === s\.name\)\) return row;/);
});

test("点垃圾桶后确认条渲染在那一行下面，不在顶部", async () => {
  const vm = require("node:vm");
  const ids = [], click = new Map(), texts = [], pending = [];
  const el = () => new Proxy({}, { get: (state, key) => function (...args) {
    if (key === "id") { state.id = args[0]; ids.push(args[0]); }
    if (key === "child" && typeof args[0] === "string") texts.push(args[0]);
    if (key === "on_click") click.set(state.id, args[0]);
    if (key === "when" && args[0]) args[1](this);
    return this;
  } });
  const data = { agents: ["Claude", "Codex", "Hermes"], skills, tools: [], mcps: [], candidates: [], summary: {} };
  const cx = { notify() {}, spawn(f) { pending.push(f(cx)); }, stop_propagation() {} };
  const panel = vm.runInNewContext(source.replace(/^import .*$/gm, "").replace("export default class", "new class"), {
    View: class {}, v_flex: el, h_flex: el, div: el, gloss: (x) => x, InputState: { new: () => ({ value: () => "", on() {} }) }, Input: { new: el },
    shared: () => null, setShared: () => {}, home: () => "/mock", props: () => ({}), notify: () => {},
    exec: async (_c, args) => ({ code: 0, stdout: args[1] === "scan" ? JSON.stringify(data) : '{"ok":true}' }),
  });
  panel.init(null, cx);
  const render = async () => { await Promise.all(pending); click.clear(); ids.length = 0; texts.length = 0; panel.render(); };
  await render();
  assert(texts.includes("Codex (4)") && texts.includes("Hermes (1)"));
  click.get("arm-sdel-3")(null, cx);
  await render();
  assert(ids.includes("arm-skw-3") && ids.includes("arm-cfm-row-3"));
  assert(!ids.includes("arm-cfm-top"));
  assert(texts.some((t) => /只把 Claude 那份移进废纸篓；Codex 也各有一份/.test(t)));
});
