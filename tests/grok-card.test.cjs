const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const providerSource = fs.readFileSync(__dirname + "/../scripts/provider-identity.js", "utf8").replace(/export /g, "");
const { providerOf, argvProvider } = vm.runInNewContext(providerSource + "\n({providerOf, argvProvider})");
const source = fs.readFileSync(__dirname + "/../mods/hualun-agents/main.js", "utf8");
const start = source.indexOf("function parseMenu(lines)");
const end = source.indexOf("\nfunction detectNoOscState", start);
const approvalStart = source.indexOf("function parseGrokApproval(cleanLines)");
const approvalEnd = source.indexOf("\nfunction parseMenu", approvalStart);
const parseGrokApproval = vm.runInNewContext(source.slice(approvalStart, approvalEnd) + "\nparseGrokApproval", {});
const parseMenu = vm.runInNewContext(source.slice(start, end) + "\nparseMenu", { parseKeyMenu: () => null, parseGrokApproval });
const topicStart = source.indexOf("function cleanGrokTopic(value)");
const topicEnd = source.indexOf("\nconst AUTO_PICK_MS", topicStart);
const cleanGrokTopic = vm.runInNewContext(source.slice(topicStart, topicEnd) + "\ncleanGrokTopic", {
  clean: (s) => String(s ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim(),
  grokTitleOf: Function(providerSource + "\nreturn grokTitleOf;")(),
});
// 信任读屏是公共模块：原件在 scripts/，侧栏和聊天窗各放一份相同副本。
const trustPath = __dirname + "/../scripts/trust-screen.js";
const trustSource = providerSource + fs.readFileSync(trustPath, "utf8").replace(/^import .*$/gm, "").replace(/export /g, "");

test("Grok directory trust prompt becomes a two-choice card with safe letter keys", () => {
  const card = parseMenu([
    "Do you trust the contents of this directory?",
    "/private/tmp/grok-workspace",
    "Grok Build may run or modify contents in this directory, posing security risks.",
    "Yes, proceed                 y",
    "No, quit                     n",
  ]);
  assert.equal(card.title, "信任这个文件夹");
  assert.equal(card.items[0].key, "y");
  assert.equal(card.items[1].key, "n");
  assert.equal(card.cur, 1);
});

test("quoted Grok trust text without both live options does not create a card", () => {
  assert.equal(parseMenu([
    "Conversation: Do you trust the contents of this directory?",
    "The message mentions Yes, proceed y and No, quit n.",
  ]).items.length, 0);
});

test("Grok command approval with nonconsecutive labels becomes a five-choice card", () => {
  const card = parseMenu([
    "Send identity reply via hc…",
    "❯",
    "1 (○) Always allow: hc send",
    "3 (●) Yes, proceed",
    "4 (○) No, reject (type to add feedback)",
    "5 (○) Never allow: hc send",
    "(○) Yes, and don't ask again for anything (always-approve mode)",
    "1/5:select  | Tab:next option | ←/→:scope | e:edit pattern | Ctrl+C:cancel",
  ]);
  assert.equal(card.kind, "grok-command");
  assert.equal(card.title, "确认 Grok 命令执行");
  assert.equal(card.cur, 2);
  assert.deepEqual(Array.from(card.items, ({ n }) => n), [1, 2, 3, 4, 5]);
  assert.match(card.items[4].label, /always-approve mode/);
});

test("Grok transient action status and Braille spinner are not shown as a topic", () => {
  assert.equal(cleanGrokTopic("Action required - ⠼ - Running…"), "");
  assert.equal(cleanGrokTopic("⠋ Running"), "");
  assert.equal(cleanGrokTopic("Send identity reply via hc"), "");
  assert.equal(cleanGrokTopic("整理年度计划"), "整理年度计划");
});

test("Grok list row keeps the CLI title without another Bot's QQ decoration", () => {
  assert.match(source, /const isGrok = providerOf\(a\) === "grok";\s*const task = qq && !isGrok \? qqName\(baseTask, a\.address\) : baseTask;/);
});

test("quota provider follows program identity instead of a Claude chat title containing Grok", () => {
  const quotaSource = fs.readFileSync(__dirname + "/../mods/hualun-quota/main.js", "utf8");
  const methodStart = quotaSource.indexOf("  activeProvider() {");
  const methodEnd = quotaSource.indexOf("\n  load(cx)", methodStart);
  const sandbox = {
    providerOf,
    focused: () => ({ terminal: "t1test" }),
    panes: () => [],
    terminals: () => [{ address: "t1test", labels: {}, status: {} }],
    shared: () => null,
    agents: () => [{ address: "t1test", program: { key: "claude", name: "Claude" }, title: "grok-ask-check" }],
  };
  const activeProvider = vm.runInNewContext(`({${quotaSource.slice(methodStart, methodEnd)} }).activeProvider`, sandbox);
  assert.equal(activeProvider.call({ lastAddr: null }), "claude");
  sandbox.terminals = () => [{ address: "t1test", labels: { "qq.agent": "grok" }, status: { app: "grok" } }];
  sandbox.agents = () => [{ address: "t1test", program: null, title: "grok-yanshou" }];
  assert.equal(activeProvider.call({ lastAddr: null }), "grok");
});

test("provider resolver prioritizes foreground executable and ignores business arguments", () => {
  assert.equal(providerOf({argv:["codex"], foreground:{argv:["grok"]}}), "grok");
  assert.equal(providerOf({argv:["grok"], foreground:{argv:["claude"]}}), "claude");
  assert.equal(providerOf({argv:["claude"], title:"gemini"}), "claude");
  assert.equal(providerOf({argv:["pi", "--prompt", "/grok"]}), "pi");
  assert.equal(providerOf({argv:["grok"], foreground:{pid:7,name:"unknown-host"}}), null);
  assert.equal(argvProvider(["node", "/opt/grok", "--prompt", "codex"]), "grok");
  assert.equal(argvProvider(["zsh", "-lic", '"$@"; exec "$0" -li', "/bin/zsh", "grok", "--model", "x"]), "grok");
  assert.equal(argvProvider(["node", "/opt/pi-coding-agent/dist/cli.js", "--prompt", "/grok"]), "pi");
});

test("归档入口拒绝旧标签指向的 Grok 会话", () => {
  const i=source.indexOf("const CLI_KINDS ="), j=source.indexOf("// 启动前先把人设",i);
  const api=vm.runInNewContext(providerSource+source.slice(i,j)+"\n({recOfLabels})", {home:()=>"/test", restrictedSwitch:()=>false});
  const old="11111111-2222-4333-8444-555555555555", newer="22222222-2222-4333-8444-555555555555";
  const g={argv:["grok","-r",old],foreground:{pid:7,argv:["grok","-r",newer]},labels:{"qq.agent":"grok","qq.pid":"7","qq.session":old}};
  assert.equal(api.recOfLabels(g),null);
  g.labels["qq.session"]=newer;
  assert.equal(api.recOfLabels(g).session,newer);
  g.foreground={pid:8,name:"unknown-host"};
  assert.equal(api.recOfLabels(g),null);
});

test("Grok workspace trust prompt is tied to the live directory and letter shortcuts", async () => {
  const folder = "/private/tmp/grok-workspace";
  const screen = [
    "Do you trust the contents of this directory?",
    folder,
    "Grok Build may run or modify contents in this directory, posing security risks.",
    "Yes, proceed                 y",
    "No, quit                     n",
  ].join("\n");
  const folderScreen = vm.runInNewContext(trustSource + "\nfolderScreen", {
    home: () => "/Users/test",
    exec: async () => ({ code: 0, stdout: screen }),
  });
  const card = await folderScreen({
    state: "live", address: "t123", cwd: folder, foreground: { name: "agent-host", pid: 7, cwd: folder, argv: ["grok"] },
    status: { app: "grok", state: "blocked" },
  });
  assert.deepEqual(JSON.parse(JSON.stringify(card)), {
    agent: "grok", folder, pid: 7, second: false, yesKey: "y", noKey: "n",
  });
  const mismatched = await folderScreen({
    state: "live", address: "t123", cwd: "/private/tmp/other", foreground: { name: "agent-host", pid: 7, cwd: "/private/tmp/other", argv: ["grok"] },
    status: { app: "grok", state: "blocked" },
  });
  assert.equal(mismatched, null);
});

test("Grok core permission metadata exposes the trust card when alternate-screen text is unavailable", async () => {
  const folder = "/private/tmp/grok-workspace";
  const folderScreen = vm.runInNewContext(trustSource + "\nfolderScreen", {
    home: () => "/Users/test",
    exec: async () => ({ code: 0, stdout: "" }),
  });
  const card = await folderScreen({
    state: "live", address: "t123", cwd: folder,
    foreground: { name: "agent-host", pid: 7, cwd: folder, argv: ["grok"] },
    status: { app: "grok", kind: "permission", msg: "Trust this folder?", state: "blocked" },
  });
  assert.deepEqual(JSON.parse(JSON.stringify(card)), {
    agent: "grok", folder, pid: 7, second: false, yesKey: "y", noKey: "n",
  });
});


test("Grok 推荐字样不会进入超时自动选择", async () => {
  const p0=source.indexOf("function grokRequestFingerprint(lines)"), p1=source.indexOf("\nfunction parseMenu",p0);
  const {grokProof}=vm.runInNewContext(source.slice(p0,p1)+"\n({grokProof})",{providerOf});
  const a=source.indexOf("  readChoice(a, cx) {"), b=source.indexOf("\n  // 用方向键",a);
  const lines=["Command: recommended", "1 (●) Always allow: recommended", "3 (○) Yes, proceed", "4 (○) No, reject", "5 (○) Never allow: recommended", "(○) Yes, and don't ask again for anything (always-approve mode)", "1/5:select | Tab:next option"];
  assert.equal(parseMenu(lines).kind, "grok-command");
  const term={created_ms:1,status_ms:2,turn:3,foreground:{pid:7,argv:["grok"]},status:{app:"grok",state:"blocked",request_id:"request-1"}};
  const tasks=[];
  const readChoice=vm.runInNewContext(`({${source.slice(a,b)}}).readChoice`,{
    exec:async (_cmd,args)=>({stdout:args[0]==="read" ? lines.join("\n") : JSON.stringify(term)}),
    parseMenu,grokProof,providerOf,shared:()=>null,CHECK_RE:/^\[/,AUTO_PICK_MS:600000
  });
  const state={};
  readChoice.call(state,{address:"t1"},{spawn:f=>tasks.push(f({notify(){}}))});
  await Promise.all(tasks);
  assert.equal(state.choice.kind,"grok-command");
  assert.equal(state.choice.rec,0);
});

test("Grok 拍板永远不发键，并保留卡片", () => {
  const begin=source.indexOf("  pick(n) {"), end=source.indexOf("\n  // 信任卡：按键前现读一次",begin);
  let calls=0;
  const pick=vm.runInNewContext(`({${source.slice(begin,end)}}).pick`,{notify:()=>{},exec:()=>{calls++}});
  for (const kind of ["grok-command","grok-trust"]) {
    const choice={addr:"t1",kind,items:[{n:1,label:"同意"}]}, obj={choice};
    pick.call(obj,1);
    assert.equal(obj.choice,choice);
  }
  assert.equal(calls,0);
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

test("拍板上下文只传当前前台 Grok 会话号", async () => {
  const decision=fs.readFileSync(__dirname+"/../mods/hualun-decide/main.js","utf8");
  const i=decision.indexOf("  syncContext(cx) {"), j=decision.indexOf("\n  ",decision.indexOf("\n  }",i)+4);
  const provider=vm.runInNewContext(providerSource+"\n({providerOf,grokSessionOf})");
  const old="11111111-2222-4333-8444-555555555555", current="22222222-2222-4333-8444-555555555555";
  const g={foreground:{name:"grok",pid:7,argv:["grok","-r",current]},labels:{"qq.agent":"grok","qq.pid":"7","qq.session":old},status:{app:"grok"}};
  const calls=[], tasks=[];
  const sync=vm.runInNewContext(`({${decision.slice(i,j)}}).syncContext`,{
    shared:()=>({addr:"t1",token:"card"}),focused:()=>({terminal:"t1"}),home:()=>"/test",...provider,
    exec:async (cmd,args)=>{calls.push([cmd,args]);return cmd==="hc"?{code:0,stdout:JSON.stringify(g)}:{code:0,stdout:JSON.stringify({msgs:[]})};}
  });
  sync.call({}, {spawn:f=>tasks.push(f({notify(){}}))}); await Promise.all(tasks);
  assert.equal(calls[1][1][1],"grok");
  assert.equal(calls[1][1][6],current);
  assert(!calls[1][1].includes(old));
  calls.length=0; g.labels={}; tasks.length=0;
  sync.call({}, {spawn:f=>tasks.push(f({notify(){}}))}); await Promise.all(tasks);
  assert.equal(calls[1][1][6],current);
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
    exec:async (_cmd,args)=>({stdout:args[0]==="read"?frame:JSON.stringify(term)}),parseMenu,grokProof:()=>null,providerOf,shared:()=>null,CHECK_RE:/^\[[ xX✔✓☑]\]\s*/,AUTO_PICK_MS:600000
  });
  const state={},cx={spawn:f=>tasks.push(f({notify(){}}))};
  read.call(state,{address:"t1"},cx);await Promise.all(tasks.splice(0));const token=state.choice.token;
  frame="问题\n1. [✔] 甲\n❯ 2. [ ] 输入";state.choiceAt=0;
  read.call(state,{address:"t1"},cx);await Promise.all(tasks.splice(0));
  assert.equal(state.choice.token,token);
});

test("信任读屏模块的两份副本与原件一致", () => {
  const canonical = fs.readFileSync(trustPath);
  for (const mod of ["hualun-agents", "hualun-chat"])
    assert(fs.readFileSync(__dirname + "/../mods/" + mod + "/trust-screen.js").equals(canonical), mod);
});

const grokTrustTerm = (over = {}) => ({
  state: "live", address: "t1", created_ms: 5, turn: 0, cwd: "/private/tmp/grok-workspace",
  foreground: { name: "agent-host", pid: 7, cwd: "/private/tmp/grok-workspace", argv: ["grok"] },
  status: { app: "grok", kind: "permission", msg: "Trust this folder?", state: "blocked" }, ...over,
});
function trustDeps(exec) {
  return vm.runInNewContext(trustSource + "\n({trustAgent, folderScreen, sameTrust})", { exec, home: () => "/Users/test" });
}

test("Grok 信任提示出专用拍板卡：两项、无推荐、无倒计时", async () => {
  const term = grokTrustTerm();
  const exec = async (_c, args) => ({ code: 0, stdout: args[0] === "read" ? "" : JSON.stringify(term) });
  const a = source.indexOf("  readChoice(a, cx) {"), b = source.indexOf("\n  // 用方向键", a);
  const p0 = source.indexOf("function grokRequestFingerprint(lines)"), p1 = source.indexOf("\nfunction parseMenu", p0);
  const { grokProof } = vm.runInNewContext(source.slice(p0, p1) + "\n({grokProof})", { providerOf });
  const readChoice = vm.runInNewContext(`({${source.slice(a, b)}}).readChoice`, {
    exec, parseMenu, grokProof, providerOf, ...trustDeps(exec), shared: () => null, CHECK_RE: /^\[/, AUTO_PICK_MS: 600000, JSON,
  });
  const state = {}, tasks = [];
  readChoice.call(state, { address: "t1" }, { spawn: f => tasks.push(f({ notify() {} })) });
  await Promise.all(tasks);
  assert.equal(state.choice.kind, "trust");
  assert.equal(state.choice.rec, 0);
  assert.equal(state.choice.deadline, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(state.choice.items.map(x => x.label))), ["信任并继续", "不信任"]);
  assert.match(state.choice.summary, /^Grok 要你确认是否信任这个文件夹：\/private\/tmp\/grok-workspace$/);
  assert.deepEqual(JSON.parse(JSON.stringify(state.choice.trust)), { agent: "grok", folder: "/private/tmp/grok-workspace", pid: 7, created: 5, turn: 0 });
  assert(source.includes('!["grok-command", "grok-trust", "trust"].includes(this.choice.kind)'));
});

test("Grok 信任卡只在同一提示仍在时按 y / n，其余情况零按键", async () => {
  const begin = source.indexOf("  async answerTrustCard(c, allow) {"), end = source.indexOf("\n  choiceBar(", begin);
  const card = { addr: "t1", kind: "trust", trust: { agent: "grok", folder: "/private/tmp/grok-workspace", pid: 7, created: 5, turn: 0 } };
  const run = async (term, allow) => {
    const keys = [], store = {};
    const exec = async (_c, args) => {
      if (args[0] === "keys") { keys.push(JSON.parse(JSON.stringify(args.slice(1)))); return { code: 0 }; }
      return { code: 0, stdout: args[0] === "read" ? "" : JSON.stringify(term) };
    };
    const obj = vm.runInNewContext(`({${source.slice(begin, end)}})`, {
      exec, notify: () => {}, shared: k => store[k], setShared: (k, v) => store[k] = v, ...trustDeps(exec), Date, Object, Error,
    });
    await obj.answerTrustCard(card, allow);
    return { keys, store };
  };
  assert.deepEqual((await run(grokTrustTerm(), true)).keys, [["t1", "y"]]);
  assert.deepEqual((await run(grokTrustTerm(), false)).keys, [["t1", "n"]]);
  assert.equal((await run(grokTrustTerm(), true)).store["hualun.trustResult"].t1.allow, true);
  for (const changed of [
    { status: { app: "grok", state: "blocked", kind: "permission", msg: "Run command?" } },
    { status: { app: "grok", state: "working" } },
    { turn: 1 }, { created_ms: 6 },
    { foreground: { name: "agent-host", pid: 8, cwd: "/private/tmp/grok-workspace", argv: ["grok"] } },
    { cwd: "/elsewhere", foreground: { name: "agent-host", pid: 7, cwd: "/elsewhere", argv: ["grok"] } },
    { foreground: { name: "zsh", pid: 7, cwd: "/private/tmp/grok-workspace" } },
  ]) {
    const r = await run(grokTrustTerm(changed), true);
    assert.deepEqual(r.keys, [], JSON.stringify(changed));
    assert.equal(r.store["hualun.trustResult"], undefined);
  }
});

test("Grok 命令卡的「去终端处理」是带原因说明的真按钮，信任卡不显示倒计时", () => {
  const decision = fs.readFileSync(__dirname + "/../mods/hualun-decide/main.js", "utf8");
  const i = decision.indexOf('id("dc-grok-terminal")'), j = decision.indexOf("})", i);
  const btn = decision.slice(i, j);
  assert(btn.includes(".border_1()") && btn.includes(".rounded(") && btn.includes("按请求编号确认的接口"));
  assert(decision.includes('.when(Boolean(c.rec && c.deadline)'));
  assert(/isNo = \/\^\(\?:拒绝\|取消\|始终拒绝\|不信任\)\//.test(decision));
});

test("后台新开对话停在信任提示也能被认出：只看未开始第一轮的三家，10 分钟后不再读屏", async () => {
  const begin = source.indexOf("  async probeFreshTrust(rows) {"), end = source.indexOf("\n  async backgroundCodexCards(", begin);
  const term = grokTrustTerm({ address: "t1" });
  let reads = 0, clock = 1000;
  const exec = async (_c, args) => { if (args[0] === "read") reads++; return { code: 0, stdout: args[0] === "read" ? "" : JSON.stringify(term) }; };
  const obj = vm.runInNewContext(`({${source.slice(begin, end)}})`, { exec, ...trustDeps(exec), Date: { now: () => clock }, Map, Set, JSON });
  const rows = [
    { address: "t1", state: "live", turn: 0, agent: "grok", status: "blocked" },
    { address: "t2", state: "live", turn: 3, agent: "claude", status: "idle" },
    { address: "t3", state: "live", turn: 0, agent: "agy", status: "idle" },
    { address: "t4", state: "live", turn: 0, agent: "codex", status: "working" },
  ];
  await obj.probeFreshTrust(rows);
  assert.deepEqual([...obj.trustSeen], ["t1"]);
  assert.equal(reads, 1);
  clock += 3000; await obj.probeFreshTrust(rows); assert.equal(reads, 1);
  term.status = { app: "grok", state: "idle" }; clock += 9000; await obj.probeFreshTrust(rows);
  assert.deepEqual([...obj.trustSeen], []);
  clock += 700000; const before = reads; await obj.probeFreshTrust(rows); assert.equal(reads, before);
  await obj.probeFreshTrust([]); assert.equal(obj.trustFirstSeen.size, 0);
});

const grok4Screen = [
  "   ◆ List session origins and sqlite tables… 34s",
  "  ┃",
  "  ┃  ›  List session origins and sqlite tables",
  "  ┃  │ python3 -c \"",
  "  ┃  │ import json, os",
  "  ┃  │ base='/tmp/sessions'",
  "  ┃  │ for sid in sorted(os.listdir(base)):",
  "  ┃  … Ctrl+F to expand",
  "  ┃  ←/→ widen/narrow scope",
  "  ┃",
  "  ┃  2 (●) Yes, proceed",
  "  ┃  3 (○) No, reject (type to add feedback)",
  "  ┃  4 (○) Never allow: python3 -c",
  "  ┃    (○) Yes, and don't ask again for anything (always-approve mode)",
  "  ┃",
  "  2/4:select  │  Tab:next option  │  ←/→:scope  │  Ctrl+f:expand  │  Ctrl+c:cancel         [unified]",
];

test("Grok 4 项命令菜单（没有 Always allow）也认成命令卡，并带出要执行的标题和命令", () => {
  const m = parseMenu(grok4Screen);
  assert.equal(m.kind, "grok-command");
  assert.equal(m.items.length, 4);
  assert.equal(m.cur, 1);
  assert.equal(m.request.title, "List session origins and sqlite tables");
  assert.deepEqual(JSON.parse(JSON.stringify(m.request.lines)), ["python3 -c \"", "import json, os", "base='/tmp/sessions'", "for sid in sorted(os.listdir(base)):"]);
  // 4 项缺「本次拒绝」或底栏总数对不上都不认
  assert.notEqual(parseMenu(grok4Screen.filter(l => !/No, reject/.test(l))).kind, "grok-command");
  assert.notEqual(parseMenu(grok4Screen.map(l => l.replace("2/4:select", "2/5:select"))).kind, "grok-command");
});

test("Grok 命令卡正文是要执行的命令，不是上一句聊天；左上角不写死「子对话」", async () => {
  const term = { address: "t1", created_ms: 1, status_ms: 2, turn: 3, foreground: { pid: 7, argv: ["grok"] }, status: { app: "grok", state: "blocked", kind: "permission", msg: "List session origins and sqlite tables" } };
  const a = source.indexOf("  readChoice(a, cx) {"), b = source.indexOf("\n  // 用方向键", a);
  const p0 = source.indexOf("function grokRequestFingerprint(lines)"), p1 = source.indexOf("\nfunction parseMenu", p0);
  const { grokProof } = vm.runInNewContext(source.slice(p0, p1) + "\n({grokProof})", { providerOf });
  const exec = async (_c, args) => ({ code: 0, stdout: args[0] === "read" ? grok4Screen.join("\n") : JSON.stringify(term) });
  const readChoice = vm.runInNewContext(`({${source.slice(a, b)}}).readChoice`, {
    exec, parseMenu, grokProof, providerOf, ...trustDeps(exec), shared: () => null, CHECK_RE: /^\[/, AUTO_PICK_MS: 600000, JSON,
  });
  const state = {}, tasks = [];
  readChoice.call(state, { address: "t1" }, { spawn: f => tasks.push(f({ notify() {} })) });
  await Promise.all(tasks);
  assert.equal(state.choice.kind, "grok-command");
  assert.equal(state.choice.summary, "Grok 要执行：List session origins and sqlite tables");
  assert.match(state.choice.explanation, /^```\npython3 -c "\nimport json, os/);
  assert.equal(state.choice.rec, 0);
  const n0 = source.indexOf("function cardOwnerName(a) {"), n1 = source.indexOf("\nfunction parseGrokApproval", n0);
  const nameOf = terms => vm.runInNewContext(source.slice(n0, n1) + "\ncardOwnerName", { terminals: () => terms, cleanGrokTopic: s => String(s).trim() });
  assert.equal(nameOf([{ address: "t1by", title: "查云端记忆" }])({ address: "t1by" }), "查云端记忆");
  assert.equal(nameOf([{ address: "t1by", title: "grok" }])({ address: "t1by" }), "t1by");
  assert.equal(nameOf([{ address: "t1", labels: { "qq.nick": "小G" } }])({ address: "t1" }), "小G");
  assert.equal(nameOf([])({ address: "t2", space_name: "项目总控" }), "项目总控");
  assert(!/\|\| "子对话"/.test(source));
  const decision = fs.readFileSync(__dirname + "/../mods/hualun-decide/main.js", "utf8");
  assert(decision.includes("在终端里选，选完卡片自动消失") && decision.includes("选完这张卡片会自动消失"));
});

test("Grok 标题只取稳定会话名：工作中 / 等待确认 / 空闲三种标题都得到同一个名字", () => {
  const { grokTitleOf } = Function(providerSource + "\nreturn { grokTitleOf };")();
  const name = "Grok Name and Memory Recall for Chen Ji…";
  assert.equal(grokTitleOf(`⠧ - List session origins and sqlite tables… - ${name} - grok`), name);      // 工作中
  assert.equal(grokTitleOf(`⚠ Action required - ⠧ - List session origins and sqlite tables… - ${name} - grok`), name); // 等待确认
  assert.equal(grokTitleOf(`⚠ Action required - ${name} - grok`), name);
  assert.equal(grokTitleOf(`${name} - grok`), name);                                                       // 空闲
  assert.equal(grokTitleOf("⠙ - Thinking… - grok"), "");            // 只有当前动作，没会话名
  assert.equal(grokTitleOf("grok"), null);
  assert.equal(grokTitleOf("Codex 普通标题"), null);
  // 侧栏、聊天窗、拍板卡都走这一份
  assert(source.includes("const stable = grokTitleOf(raw);") && providerSource.includes("function termTitle(t)"));
  const chat = fs.readFileSync(__dirname + "/../mods/hualun-chat/main.js", "utf8");
  assert((chat.match(/grokTitleOf\(g\.title\)/g) || []).length >= 3);
});
