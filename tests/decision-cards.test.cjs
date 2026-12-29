const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const providerSource = fs.readFileSync(__dirname + "/../scripts/provider-identity.js", "utf8").replace(/export /g, "");
const { providerOf, argvProvider } = vm.runInNewContext(providerSource + "\n({providerOf, argvProvider})");
const source = fs.readFileSync(__dirname + "/../mods/hualun-agents/main.js", "utf8");
const start = source.indexOf("function parseMenu(lines)");
const end = source.indexOf("\nfunction detectNoOscState", start);
const parseMenu = vm.runInNewContext(source.slice(start, end) + "\nparseMenu", { parseKeyMenu: () => null });
// 信任读屏是公共模块：原件在 scripts/，侧栏和聊天窗各放一份相同副本。
const trustPath = __dirname + "/../scripts/trust-screen.js";
const trustSource = providerSource + fs.readFileSync(trustPath, "utf8").replace(/^import .*$/gm, "").replace(/export /g, "");

test("provider resolver prioritizes foreground executable and ignores business arguments", () => {
  assert.equal(providerOf({argv:["codex"], foreground:{argv:["claude"]}}), "claude");
  assert.equal(providerOf({argv:["claude"], foreground:{argv:["claude"]}}), "claude");
  assert.equal(providerOf({argv:["claude"], title:"gemini"}), "claude");
  assert.equal(providerOf({argv:["pi", "--prompt", "/sample"]}), "pi");
  assert.equal(providerOf({argv:["claude"], foreground:{pid:7,name:"unknown-host"}}), null);
  assert.equal(argvProvider(["node", "/opt/claude", "--prompt", "codex"]), "claude");
  assert.equal(argvProvider(["zsh", "-lic", '"$@"; exec "$0" -li', "/bin/zsh", "claude", "--model", "x"]), "claude");
  assert.equal(argvProvider(["node", "/opt/pi-coding-agent/dist/cli.js", "--prompt", "/sample"]), "pi");
});

test("旧卡 A 点击后卡已换为 B，分发入口拒绝", () => {
  const begin=source.indexOf("  dispatchCardPick(n) {"), end=source.indexOf("\n  pick(n)",begin);
  const store={"hualun.cardPick":{addr:"t1",token:"request-a",n:2}}, picked=[];
  const dispatch=vm.runInNewContext(`({${source.slice(begin,end)}}).dispatchCardPick`,{
    shared:k=>store[k],setShared:(k,v)=>store[k]=v,notify:()=>{}
  });
  const state={choice:{addr:"t2",token:"request-b",items:[{n:2}]},pick:n=>picked.push(n),choiceAt:1};
  dispatch.call(state,2);
  assert.deepEqual(picked,[]);
  assert.equal(state.choice.addr,"t2");
  assert.equal(state.choiceAt,0);
});


test("界面旧卡的按钮携带 A 标识，B 卡不接收", () => {
  const decision=fs.readFileSync(__dirname+"/../mods/hualun-decide/main.js","utf8");
  const i=decision.indexOf("  pickCard(c, n) {"), j=decision.indexOf("\n  // 单选题",i);
  const a=source.indexOf("  dispatchCardPick(n) {"), b=source.indexOf("\n  pick(n)",a);
  const store={}, actions=[], picked=[];
  const setShared=(k,v)=>store[k]=v, shared=k=>store[k], run=(name)=>actions.push(name);
  const pickCard=vm.runInNewContext(`({${decision.slice(i,j)}}).pickCard`,{setShared,run});
  const dispatch=vm.runInNewContext(`({${source.slice(a,b)}}).dispatchCardPick`,{setShared,shared,notify:()=>{}});
  pickCard({addr:"t1",token:"A"},2);
  assert.deepEqual(actions,["hualun-agents.card_2"]);
  const state={choice:{addr:"t2",token:"B",items:[{n:2}]},pick:n=>picked.push(n)};
  dispatch.call(state,2);
  assert.equal(picked.length,0);
  assert.equal(state.choice.addr,"t2");
});

test("普通多选输入回车绑定打开时的卡片，换卡后不提交",()=>{
  const src=fs.readFileSync(__dirname+"/../mods/hualun-decide/main.js","utf8");
  const init=src.slice(src.indexOf("  init(_p, cx) {"),src.indexOf("\n  // 拉取拍板",src.indexOf("  init(_p, cx) {")));
  const key=src.slice(src.indexOf("  syncKey(c) {"),src.indexOf("\n  syncEditor(c",src.indexOf("  syncKey(c) {")));
  const next=src.slice(src.indexOf("  next(c) {"),src.indexOf("\n  render(cx)",src.indexOf("  next(c) {")));
  let submit,active,actions=[];const store={};
  const input={on:(_name,fn)=>submit=fn,value:()=>"测试",blur(){},set_value(){}};
  const obj=vm.runInNewContext(`({${init},${key},${next}})`,{InputState:{new:()=>input},shared:k=>k==="hualun.choice"?active:store[k],setShared:(k,v)=>store[k]=v,run:x=>actions.push(x)});
  obj.init({}, {timer:{every(){}}});
  const a={addr:"t1",token:"A",summary:"题目",multi:true,items:[{label:"[ ] 输入"}]};
  active=a;obj.batch="";obj.editorKey=obj.syncKey(a);obj.editorCard=a;obj.sayOn=true;
  submit();assert.equal(actions.length,1);assert.equal(store["hualun.otherText"].token,"A");
  actions=[];active={...a,token:"B"};obj.editorCard=a;obj.sayOn=true;submit();assert.equal(actions.length,0);
});

test("同一道多选题勾选和光标变化不使编辑器绑定失效",async()=>{
  const a=source.indexOf("  readChoice(a, cx) {"), b=source.indexOf("\n  // 用方向键",a);
  let frame="问题\n❯ 1. [ ] 甲\n2. [ ] 输入";
  const term={created_ms:1,status_ms:2,turn:3,foreground:{pid:7,argv:["claude"]},status:{app:"claude",state:"blocked"}};
  const tasks=[];
  const read=vm.runInNewContext(`({${source.slice(a,b)}}).readChoice`,{
    exec:async (_cmd,args)=>({stdout:args[0]==="read"?frame:JSON.stringify(term)}),parseMenu,providerOf,shared:()=>null,CHECK_RE:/^\[[ xX✔✓☑]\]\s*/,AUTO_PICK_MS:600000,
    parseClaudeAsk:()=>null,claudeAskExplanation:()=>""
  });
  const state={},cx={spawn:f=>tasks.push(f({notify(){}}))};
  read.call(state,{address:"t1"},cx);await Promise.all(tasks.splice(0));const token=state.choice.token;
  frame="问题\n1. [✔] 甲\n❯ 2. [ ] 输入";state.choiceAt=0;
  read.call(state,{address:"t1"},cx);await Promise.all(tasks.splice(0));
  assert.equal(state.choice.token,token);
});

test("复查同址空屏不撤下 Codex 异步题，真实菜单仍然可以接管", async () => {
  const i=source.indexOf("  readChoice(a, cx) {"), j=source.indexOf("\n  // 用方向键",i);
  const term={foreground:{pid:7,argv:["claude"]},status:{app:"claude",state:"blocked"}};
  let frame="error";
  const read=vm.runInNewContext(`({${source.slice(i,j)}}).readChoice`,{
    exec:async (_cmd,args)=>({stdout:args[0]==="read"?frame:JSON.stringify(term)}),
    parseMenu,providerOf,shared:()=>null,CHECK_RE:/^\[[ xX✔✓☑]\]\s*/,AUTO_PICK_MS:600000,
    parseClaudeAsk:()=>null,claudeAskExplanation:()=>""
  });
  const question={addr:"t1",codex:{id:"q"}}, state={choice:question};
  let pending;
  const cx={spawn:f=>{pending=f({notify(){}})}};
  read.call(state,{address:"t1"},cx);await pending;
  assert.equal(state.choice,question);
  assert.ok(state.noMenuAt.has("t1"));
  frame="问题\n❯ 1. 甲\n2. 乙";state.choiceAt=0;
  read.call(state,{address:"t1"},cx);await pending;
  assert.equal(state.choice.items.length,2);
  assert.equal(state.noMenuAt.has("t1"),false);
});

test("信任读屏模块的两份副本与原件一致", () => {
  const canonical = fs.readFileSync(trustPath);
  for (const mod of ["hualun-agents", "hualun-chat"])
    assert(fs.readFileSync(__dirname + "/../mods/" + mod + "/trust-screen.js").equals(canonical), mod);
});

function trustDeps(exec) {
  return vm.runInNewContext(trustSource + "\n({trustAgent, folderScreen, sameTrust})", { exec, home: () => "/Users/test" });
}

test("后台新开对话停在信任提示也能被认出：只看未开始第一轮的两家，10 分钟后不再读屏", async () => {
  const begin = source.indexOf("  async probeFreshTrust(rows) {"), end = source.indexOf("\n  async backgroundCodexCards(", begin);
  const term = {state:"live",address:"t1",foreground:{pid:7,name:"claude",cwd:"/tmp"},status:{state:"blocked"}};
  let reads = 0, clock = 1000;
  const exec = async (_c, args) => { if (args[0] === "read") reads++; return { code: 0, stdout: args[0] === "read" ? (term.status.state==="blocked" ? "Do you trust the files in this folder?\n1. Yes, I trust this folder 2. No, exit Enter to confirm · Esc to cancel" : "") : JSON.stringify(term) }; };
  const obj = vm.runInNewContext(`({${source.slice(begin, end)}})`, { exec, ...trustDeps(exec), Date: { now: () => clock }, Map, Set, JSON });
  const rows = [
    { address: "t1", state: "live", turn: 0, agent: "claude", status: "blocked" },
    { address: "t2", state: "live", turn: 3, agent: "claude", status: "idle" },
    { address: "t3", state: "live", turn: 0, agent: "agy", status: "idle" },
    { address: "t4", state: "live", turn: 0, agent: "codex", status: "working" },
  ];
  await obj.probeFreshTrust(rows);
  assert.deepEqual([...obj.trustSeen], ["t1"]);
  assert.equal(reads, 1);
  clock += 3000; await obj.probeFreshTrust(rows); assert.equal(reads, 1);
  term.status = { app: "claude", state: "idle" }; clock += 9000; await obj.probeFreshTrust(rows);
  assert.deepEqual([...obj.trustSeen], []);
  clock += 700000; const before = reads; await obj.probeFreshTrust(rows); assert.equal(reads, before);
  await obj.probeFreshTrust([]); assert.equal(obj.trustFirstSeen.size, 0);
});

const claudeAskScreen = [
  " ▐▛███▛█   Claude Code v2.1.337",
  "❯ 这是一次界面测试，不要读写任何文件。先用一句话说明你要问两个问题",
  "  工具一次问两道题：第一题标签「谁来做」……",
  "",
  "⏺ 我要问你两个问题：谁来做，以及用哪个方案 🙂",
  "",
  "────────────────────────────────────────────────────────────",
  "←  ☐ 谁来做  ☐ 方案  ✔ Submit  →",
  "",
  "这件事谁来做？",
  "",
  "❯ 1. 我来",
  "     由大哥亲自动手处理这件事。",
  "  2. 你来",
  "     交给我（Claude）来处理这件事。",
  "  3. Type something.",
  "────────────────────────────────────────────────────────────",
  "  4. Chat about this",
  "",
  "Enter to select · Tab/Arrow keys to navigate · Esc to cancel",
];
const askSrc = (() => {
  const a = source.indexOf("function parseClaudeAsk("), b = source.indexOf("\nfunction parseMenu(", a);
  return Function(source.slice(a, b) + "\nreturn { parseClaudeAsk, claudeAskExplanation, unwrapScreen, mergeScreenParas };")();
})();

test("Claude 选择题：题干不混标签栏，正文、全部题目标签和选项说明都取出来", () => {
  const m = parseMenu(claudeAskScreen);
  assert.equal(m.items.length, 4);
  const ask = askSrc.parseClaudeAsk(claudeAskScreen, m.menuStart);
  assert.equal(ask.question, "这件事谁来做？");
  assert.deepEqual(JSON.parse(JSON.stringify(ask.tabs)), [{ done: false, label: "谁来做" }, { done: false, label: "方案" }]);
  assert.equal(ask.text, "我要问你两个问题：谁来做，以及用哪个方案 🙂");
  assert.equal(ask.cut, false);
  assert.deepEqual(JSON.parse(JSON.stringify(ask.options.slice(0, 2))), [
    { n: 1, label: "我来", desc: "由大哥亲自动手处理这件事。" },
    { n: 2, label: "你来", desc: "交给我（Claude）来处理这件事。" }]);
  const md = askSrc.claudeAskExplanation(ask);
  assert.match(md, /^我要问你两个问题/);
  assert.match(md, /\*\*共 2 题\*\*：☐ 谁来做 · ☐ 方案/);
  assert.match(md, /1\. \*\*我来\*\* — 由大哥亲自动手处理这件事。/);
  assert(!/Type something|Chat about this|Submit|←/.test(md));
  // 已答的标签记为 ☒；用户输入被截掉时标明「超出屏幕」
  const later = claudeAskScreen.slice(4).map(l => l.replace("☐ 谁来做", "☒ 谁来做"));
  const ask2 = askSrc.parseClaudeAsk(later, parseMenu(later).menuStart);
  assert.equal(ask2.tabs[0].done, true);
  assert.equal(ask2.cut, true);
  assert.match(askSrc.claudeAskExplanation(ask2), /超出屏幕/);
  // 普通编号菜单（没有标签栏）不当成选择题
  assert.equal(askSrc.parseClaudeAsk(["Do you want to proceed?", "❯ 1. Yes", "  2. No"], 1), null);
});

test("readChoice 遇到 Claude 选择题：题目是题干，说明里有正文和选项", async () => {
  const term = { address: "t1", created_ms: 1, status_ms: 2, turn: 3, foreground: { pid: 7, argv: ["claude"] }, status: { app: "claude", state: "blocked" } };
  const a = source.indexOf("  readChoice(a, cx) {"), b = source.indexOf("\n  // 用方向键", a);
  let screen = claudeAskScreen;
  const exec = async (_c, args) => ({ code: 0, stdout: args[0] === "read" ? screen.join("\n") : JSON.stringify(term) });
  const readChoice = vm.runInNewContext(`({${source.slice(a, b)}}).readChoice`, {
    exec, parseMenu, providerOf, ...trustDeps(exec), shared: () => null, CHECK_RE: /^\[/, AUTO_PICK_MS: 600000, JSON,
    parseClaudeAsk: askSrc.parseClaudeAsk, claudeAskExplanation: askSrc.claudeAskExplanation, mergeScreenParas: askSrc.mergeScreenParas,
    shared: (k) => store[k] ?? null, setShared: (k, v) => { store[k] = v; },
  });
  const store = {};
  const state = {}, tasks = [];
  readChoice.call(state, { address: "t1" }, { spawn: f => tasks.push(f({ notify() {} })) });
  await Promise.all(tasks);
  assert.equal(state.choice.summary, "这件事谁来做？（共 2 题）");
  assert.match(state.choice.explanation, /由大哥亲自动手处理这件事/);
  assert(!/☐|Submit/.test(state.choice.summary));
  // 聊天窗临时气泡：按终端发布同一份正文和题目，卡片标记为 Claude 选择题
  assert.equal(state.choice.claudeAsk, true);
  assert.equal(store["hualun.claudeAsk"].t1.md, state.choice.explanation);
  // 屏幕换成别的菜单（已答完、又停在权限确认）：临时气泡撤掉，不和正式记录重复
  screen = ["Do you want to proceed?", "❯ 1. Yes", "  2. No"];
  state.choiceAt = 0;
  readChoice.call(state, { address: "t1" }, { spawn: f => tasks.push(f({ notify() {} })) });
  await Promise.all(tasks);
  assert.equal(store["hualun.claudeAsk"].t1, undefined);
  assert(!state.choice.claudeAsk);
});

test("不再卡住的对话，临时气泡由 tick 清掉（含重启后存盘残留）", () => {
  assert.match(source, /const asksNow = shared\("hualun\.claudeAsk"\);\n    if \(asksNow && Object\.keys\(asksNow\)\.length\) \{\n      const alive = new Set\(blockedCands\.map/);
});

test("聊天窗临时气泡与拍板卡「去聊天窗看全文」", () => {
  const chat = fs.readFileSync(__dirname + "/../mods/hualun-chat/main.js", "utf8");
  const a = chat.indexOf("const claudeAskOf = "), b = chat.indexOf("\n};", a) + 3;
  let store = {};
  const claudeAskOf = Function("shared", chat.slice(a, b) + "\nreturn claudeAskOf;")((k) => store[k]);
  assert.equal(claudeAskOf("t1"), null);
  store = { "hualun.claudeAsk": { t1: { md: "正文", at: 1 }, t2: { md: "  " } } };
  assert.equal(claudeAskOf("t1").md, "正文");
  assert.equal(claudeAskOf("t2"), null);
  assert(chat.includes("⚡ 等你拍板中，答完后换成正式记录"));
  assert(/const askNow = !grp\?\.parent \? claudeAskOf\(curAddr\) : null;/.test(chat));
  const decide = fs.readFileSync(__dirname + "/../mods/hualun-decide/main.js", "utf8");
  assert(/\.when\(Boolean\(c\.claudeAsk\)[\s\S]{0,600}去聊天窗看全文/.test(decide));
});
