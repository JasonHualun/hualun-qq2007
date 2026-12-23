// cardfix6：Claude 选择题卡片的输入框、正文拼接、跳聊天窗。只用内存里的假数据。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const vm = require("node:vm");
const agents = fs.readFileSync(__dirname + "/../mods/hualun-agents/main.js", "utf8");
const decide = fs.readFileSync(__dirname + "/../mods/hualun-decide/main.js", "utf8");
const ask = (() => {
  const a = agents.indexOf("function parseClaudeAsk("), b = agents.indexOf("\nfunction parseMenu(", a);
  return Function(agents.slice(a, b) + "\nreturn { parseClaudeAsk, claudeAskExplanation, unwrapScreen, mergeScreenParas };")();
})();
const plain = (x) => JSON.parse(JSON.stringify(x));

test("折行接回整句，窗口宽窄取到的段落一样；编号条目各自成段", () => {
  const wide = ["⏺ 你这个方向我同意。", "", "  1. 升级要看数据，不要看感觉。L0 升 L1 别嘛", "  天觉得差不多就放手。", "  2. 视频号实发不了长文。", "  Agent 会写好 that", "  part."];
  const narrow = ["⏺ 你这个方向我同意。", "", "  1. 升级要看数据，不要看感", "  觉。L0 升 L1 别嘛天觉得差", "  不多就放手。", "  2. 视频号实发不了长文。", "  Agent 会写好", "  that part."];
  const w = ask.unwrapScreen(wide), n = ask.unwrapScreen(narrow);
  assert.deepEqual(plain(w), plain(n));
  assert.deepEqual(plain(w), ["你这个方向我同意。", "1. 升级要看数据，不要看感觉。L0 升 L1 别嘛天觉得差不多就放手。", "2. 视频号实发不了长文。Agent 会写好 that part."]);
});

test("后一次读屏只看到后半段：按重叠拼回，保留最全的", () => {
  const full = ["开头", "1. 第一条", "4. 第四条：时事只自动发到 X，国内平台只发工具类", "5. 第五条", "6. 第六条"];
  // 窗口变小：第一段只剩第四条的后半截
  const part = ["国内平台只发工具类", "5. 第五条", "6. 第六条", "7. 第七条"];
  assert.deepEqual(plain(ask.mergeScreenParas(full, part)), [...full, "7. 第七条"]);
  // 新的更全（往上多看到了开头）
  assert.deepEqual(plain(ask.mergeScreenParas(part.slice(1, 3), full)), full);
  // 完全对不上：用最新的
  assert.deepEqual(plain(ask.mergeScreenParas(["甲"], ["乙"])), ["乙"]);
  // 拼成 Markdown 后每条之间有空行，「5.」不会被并进上一段
  const md = ask.claudeAskExplanation({ text: [...full, "7. 第七条"].join("\n\n"), tabs: [], options: [], question: "同意吗？" });
  assert.match(md, /第四条：时事只自动发到 X，国内平台只发工具类\n\n5\. 第五条\n\n6\. 第六条\n\n7\. 第七条/);
});

function claudeScreen(body, userLine) {
  return [...(userLine ? ["❯ 帮我看看这个方案"] : []), ...body, "", "──────────────────────────────",
    "←  ☒ 谁来做  ☐ 方案  ✔ Submit  →", "", "你同意吗？", "", "❯ 1. 都同意", "     按这个顺序开始", "  2. 有几条不同意",
    "     写哪条不同意", "  3. Type something.", "──────────────────────────────", "  4. Chat about this", "",
    "Enter to select · Tab/Arrow keys to navigate · Esc to cancel"];
}

test("同一次卡住：先读到完整正文，窗口变小后再读，卡片和聊天窗都保留完整那份", async () => {
  const parseMenuSrc = agents.slice(agents.indexOf("function parseMenu(lines) {"), agents.indexOf("\nfunction detectNoOscState"));
  const helpers = agents.slice(agents.indexOf("function parseKeyMenu"), agents.indexOf("\nfunction parseMenu(lines) {"));
  const parseMenu = vm.runInNewContext(helpers + "\n" + parseMenuSrc + "\nparseMenu", { KEY_MENUS: [] });
  assert.equal(parseMenu(claudeScreen(["⏺ x"], true)).items.length, 4, "parseMenu sandbox");
  const a = agents.indexOf("  readChoice(a, cx) {"), b = agents.indexOf("\n  // 用方向键", a);
  const term = { address: "t9", created_ms: 1, status_ms: 2, turn: 3, foreground: { pid: 7, argv: ["claude"] }, status: { app: "claude", state: "blocked" } };
  let screen = claudeScreen(["⏺ 第一段说明。", "", "  1. 第一条", "  4. 第四条：时事只发 X，国内", "  平台只发工具类", "  5. 第五条"], true);
  const store = {};
  const exec = async (_c, args) => ({ code: 0, stdout: args[0] === "read" ? screen.join("\n") : JSON.stringify(term) });
  const readChoice = vm.runInNewContext(`({${agents.slice(a, b)}}).readChoice`, {
    exec, parseMenu, providerOf: () => "claude", trustAgent: () => "", folderScreen: async () => null,
    shared: (k) => store[k] ?? null, setShared: (k, v) => { store[k] = v; }, CHECK_RE: /^\[/, AUTO_PICK_MS: 600000, JSON,
    parseClaudeAsk: ask.parseClaudeAsk, claudeAskExplanation: ask.claudeAskExplanation, mergeScreenParas: ask.mergeScreenParas,
  });
  const state = {}, tasks = [], cx = { spawn: (f) => tasks.push(f({ notify() {} })) };
  readChoice.call(state, { address: "t9" }, cx); await Promise.all(tasks.splice(0));
  const first = state.choice.explanation;
  assert.match(first, /^第一段说明。/);
  // 窗口变小：只看得到第四条后半截起
  screen = claudeScreen(["  平台只发工具类", "  5. 第五条", "  6. 第六条"], false);
  state.choiceAt = 0;
  readChoice.call(state, { address: "t9" }, cx); await Promise.all(tasks.splice(0));
  const md = state.choice.explanation;
  assert.match(md, /^第一段说明。\n\n1\. 第一条\n\n4\. 第四条：时事只发 X，国内平台只发工具类\n\n5\. 第五条\n\n6\. 第六条/);
  assert(!/超出屏幕/.test(md));
  assert.equal(store["hualun.claudeAsk"].t9.md, md);   // 聊天窗气泡和卡片同一份
  // 离开选择题：拼接缓存和气泡一起清掉
  screen = ["Do you want to proceed?", "❯ 1. Yes", "  2. No"];
  state.choiceAt = 0;
  readChoice.call(state, { address: "t9" }, cx); await Promise.all(tasks.splice(0));
  assert.equal(store["hualun.claudeAsk"].t9, undefined);
  assert.equal(state.askHold.has("t9"), false);
});

function makeDecide(store, calls) {
  const el = () => new Proxy({}, { get: (_s, p) => (...args) => { if (p === "when" && args[0]) args[1](el()); return el(); } });
  const Decide = Function("View", "shared", "setShared", "run", "div", "v_flex", "h_flex", "Input", "InputState", "TextView", "theme", "panes", "focused", "exec", "home",
    decide.slice(decide.indexOf("const SKIN_KEY")).replace("export default class Decide", "return class Decide"))(
    class {}, (k) => store[k], (k, v) => { store[k] = v; calls.push(["set", k, v]); }, (n, a) => calls.push(["run", n, a]),
    el, el, el, { new: el }, null, { markdown: el }, () => ({}), () => store.panes || [], () => null, async () => ({ code: 1 }), () => "/x");
  const d = new Decide();
  d.say = { raw: "", value() { return this.raw; }, set_value(v) { this.raw = v; }, focus() {}, blur() {} };
  d.editors = new Map();
  return d;
}

test("在「改口 / 自己说」里打字时，屏幕指纹变化不清空、不收起输入框", () => {
  const store = {}, calls = [];
  const d = makeDecide(store, calls);
  const card = (token, summary = "你同意吗？（共 2 题）") => ({ addr: "t1", token, summary, items: [{ n: 1, label: "都同意" }, { n: 2, label: "Type something." }] });
  d.syncEditor(card("A"));
  d.syncEditor(card("A"), "say");             // 点了「改口 / 自己说」
  d.say.set_value("第三条我不同意");
  d.syncEditor(card("B"));                     // 轮询：同一道题，屏幕指纹变了
  assert.equal(d.say.value(), "第三条我不同意");
  assert.equal(d.sayOn, true);
  assert.equal(d.editorCard.token, "B");       // 提交时用最新那张卡
  // 输入框空着但有焦点也不收起
  d.say.set_value(""); d.sayFocused = true;
  d.syncEditor(card("C"));
  assert.equal(d.sayOn, true);
  // 真换题了才重置
  d.sayFocused = false; d.say.set_value("写了一半");
  d.syncEditor(card("D", "用哪个方案？（共 2 题）"));
  assert.equal(d.say.value(), "");
  assert.equal(d.sayOn, false);
});

test("「去聊天窗看全文」：没有窗格的对话直接打开 QQ 聊天窗，有窗格的按终端聚焦，不再按窗格号", () => {
  const i = decide.indexOf("function openChat("), j = decide.indexOf("\nexport default class", i);
  const calls = [];
  const mk = (panes) => Function("panes", "setShared", "run", decide.slice(i, j) + "\nreturn openChat;")(
    () => panes, (k, v) => calls.push(["set", k, v]), (n, a) => calls.push(["run", n, a]));
  mk([])("t1cq", "自媒体框架");
  assert.deepEqual(plain(calls.find((c) => c[1] === "hualun.chatTarget")), ["set", "hualun.chatTarget", { addr: "t1cq", name: "自媒体框架", parent: "" }]);
  assert(!calls.some((c) => c[1] === "pane.focus"));
  assert(calls.some((c) => c[1] === "layout.select"));
  calls.length = 0;
  mk([{ id: "p9", terminal: "t2" }])("t2", "x");
  assert.deepEqual(plain(calls.find((c) => c[1] === "pane.focus")), ["run", "pane.focus", { terminal: "t2" }]);
  assert(/openChat\(c\.addr, c\.name\)/.test(decide));
});
