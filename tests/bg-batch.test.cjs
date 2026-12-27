const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const file = process.env.BG_UI_SOURCE || path.join(__dirname,"../mods/hualun-bg/main.js");
const src = fs.readFileSync(file, "utf8");
const methods = src.slice(src.indexOf("  requestBatch("), src.indexOf("\n  }",src.indexOf("  batchBar("))+4);
function mount() {
  const ids = new Map(), texts = [], calls = [], replies = [], alerts = [], commands = [];
  let running;
  const cx = {notify(){}, spawn(fn){ running = fn(cx); }};
  function el() {
    const state = {};
    return new Proxy(state, {get(target, key, proxy) {
      return (...args)=>{
        if (key === "child" && typeof args[0] === "string") texts.push(args[0]);
        if (key === "when" && args[0]) args[1](proxy);
        return proxy;
      };
    }});
  }
  const cls = Function("exec","div","v_flex","h_flex","run","notify","fmtMem",
    "return class {\n"+methods+"\n}")(
      async (_bin, args)=>{ calls.push(args); return {stdout:JSON.stringify(replies.shift())}; },
      el,el,el,command=>commands.push(command), msg=>alerts.push(msg), x=>String(x)+"MB");
  const view = new cls();
  view.data = {pendingRestore:1,memory:{pressure:"正常",totalMb:16384}};
  view.bgBin = ()=>"mock";
  view._doRefresh = async ()=>{};
  view.renderActionBtn = (_,id,label,tone,disabled,click)=>{ if(!disabled) ids.set(id,()=>click(cx)); return el(); };
  const render = ()=>{ ids.clear();texts.length=0;view.batchBar({}); };
  const click = id=>{render();assert(ids.has(id),id);ids.get(id)();return running;};
  return {calls,commands,alerts,replies,render,click,view,texts,ids};
}

test("全局操作先预览，可取消，确认后使用同一摘要且不重复提交",async()=>{
  const h=mount();
  const preview={ok:true,items:["任务A"],skipped:["任务B"],confirm:"sample"};
  h.replies.push(preview,preview,{ok:true,items:["任务A"],skipped:["任务B"],done:["任务A"],failed:[]});
  await h.click("bg-pause-all");
  await h.click("bg-batch-close");
  assert.equal(h.calls.length,1);
  await h.click("bg-pause-all");
  const finished=h.click("bg-batch-confirm");
  h.render();assert(!h.ids.has("bg-batch-confirm"));
  await finished;
  h.render();
  assert.deepEqual(h.calls,[["pause-all"],["pause-all"],["pause-all","--confirm","sample"]]);
  assert(h.texts.some(line=>line.includes("完成 1 · 跳过 1")));
  assert(!h.ids.has("bg-batch-confirm"));
});
test("无候选时不能确认，结果异常显示警告，休眠只触发专用命令",async()=>{
  const h=mount();
  h.replies.push({ok:true,items:[],skipped:[],confirm:"none"},{ok:false,error:"候选已变化"});
  await h.click("bg-release-idle");
  h.render();assert(!h.ids.has("bg-batch-confirm"));
  await h.click("bg-restore-all");
  assert.equal(h.alerts[0].body,"候选已变化");
  await h.click("bg-sleep-idle");
  assert.deepEqual(h.commands,["hualun-agents.sleep_idle"]);
});
test("忽略不完整的预览、失败和完成列表",async()=>{
  const h=mount();
  const valid={ok:true,items:["任务A"],skipped:[],confirm:"sample"};
  for(const data of [{...valid,skipped:undefined},{...valid,confirm:undefined},{...valid,skipped:[42]}]){
    h.replies.push(data);
    await h.click("bg-pause-all");
    assert.equal(h.view.batchView,null);
  }
  for(const data of [{done:[]},{failed:[]},{done:[], failed:"x"}]){
    h.replies.push(valid,{ok:true,items:[],skipped:[],...data});
    await h.click("bg-pause-all");
    await h.click("bg-batch-confirm");
    assert.equal(h.view.batchView,null);
  }
  assert.equal(h.alerts.length,6);
});
test("新版系统任务仅在单独确认重新启用时传入审核摘要",async()=>{
  const calls=[];
  const runControl=Function("exec","notify","return ({"+src.slice(src.indexOf("  runControl("),src.indexOf("\n  matchFilter("))+"})")(
    async (_,args)=>{calls.push(args);return {stdout:'{"ok":true}'};},()=>{});
  runControl.bgBin=()=>"mock";
  runControl._doRefresh=async()=>{};
  let request;
  const cx={notify(){},spawn(fn){request=fn(cx);}};
  for(const action of ["enable","restart","stop"]){
    runControl.runControl(cx,action,{id:"test",control:{kind:"launchd",label:"one",changedPlist:"reviewed"}});
    await request;
  }
  assert.deepEqual(calls[0].slice(-2),["--reviewed-plist","reviewed"]);
  assert.deepEqual(calls[1].slice(-2),["--reviewed-plist","reviewed"]);
  assert(!calls[2].includes("--reviewed-plist"));
});

test("定时任务按项目分组排序、默认展开有启用项、支持折叠筛选与只读标示",()=>{
  const groupMethods = src.slice(src.indexOf("  groupSchedulesByProject("), src.lastIndexOf("\n}"));
  const clicks = new Map(), texts = [], ids = [];
  let notified = 0;
  const cx = { notify() { notified += 1; } };
  function el() {
    let curId = null;
    const proxy = new Proxy({}, {
      get(_t, key) {
        return (...args) => {
          if (key === "id") { curId = args[0]; ids.push(args[0]); }
          if (key === "child" && typeof args[0] === "string") texts.push(args[0]);
          if (key === "on_click" && curId) clicks.set(curId, () => args[0]({}, cx));
          if (key === "when" && args[0]) args[1](proxy);
          return proxy;
        };
      },
    });
    return proxy;
  }
  const cls = Function("div","v_flex","h_flex","SOURCE_LABEL",
    "return class {\n" + groupMethods + "\n}")(el, el, el, { launchd: "系统定时", crontab: "crontab", project: "项目提醒", hermes: "Hermes" });
  const view = new cls();
  view.filterProject = "all";
  view.collapsedProjects = {};
  view.renderChip = (_pal, id, label, _active, onClick) => {
    ids.push(id); texts.push(label); clicks.set(id, () => onClick({}, cx));
    return el();
  };
  view.renderBadge = (text) => { texts.push(text); return el(); };
  view.renderActionBtn = (_pal, id, label, _tone, _disabled, onClick) => {
    ids.push(id); texts.push(label); clicks.set(id, () => onClick(cx));
    return el();
  };
  const pal = {
    dark: false, msgBg: "#fff", secTop: "#eef", chatBg: "#f5f", text: "#111",
    headSub: "#666", borderSoft: "#ccc", navBg: "#e6f", navText: "#174",
  };
  const sample = [
    { id: "o1", name: "晚报", enabled: false, expired: false, source: "hermes", ownerName: "Hermes", schedule: "每天 20:30", projectKey: "builtin:other", projectName: "其他 / 系统", control: { kind: "hermes", id: "o1" } },
    { id: "m1", name: "每日汇总", enabled: true, expired: true, source: "launchd", ownerName: "经理", schedule: "每天 10:00", projectKey: "proj:示例乙", projectName: "示例乙", control: { kind: "launchd", label: "m1" } },
    { id: "l1", name: "打卡提醒", enabled: true, expired: false, source: "project", ownerName: "助手甲", schedule: "每天 21:00", projectKey: "proj:示例甲", projectName: "示例甲", control: { kind: "project", file: "/a", id: "1" } },
    { id: "l2", name: "系统 cron", enabled: true, expired: false, source: "crontab", ownerName: "未归属", schedule: "每天 07:00", projectKey: "proj:示例甲", projectName: "示例甲", control: null },
  ];

  const groups = view.groupSchedulesByProject(sample);
  assert.deepEqual(groups.map(g => g.name), ["示例甲", "示例乙", "其他 / 系统"]);
  assert.deepEqual(groups.map(g => [g.enabled, g.total, g.expired]), [[2, 2, 0], [1, 1, 1], [0, 1, 0]]);

  const render = () => { clicks.clear(); texts.length = 0; ids.length = 0; view.renderScheduleGroups(pal, sample); };
  render();
  // 默认展开有启用任务的示例甲和示例乙，默认折叠全暂停的其他/系统
  assert(texts.includes("打卡提醒"));
  assert(texts.includes("每日汇总"));
  assert(texts.includes("只读"));
  assert(texts.includes("1 过期"));
  assert(!texts.includes("晚报"));

  // 点击其他/系统的分组头将其展开
  clicks.get("bg-pgh-2")();
  render();
  assert(texts.includes("晚报"));

  // 点击全部折叠，再点全部展开
  clicks.get("bg-pg-toggle-all")();
  render();
  assert(!texts.includes("打卡提醒"));
  assert(!texts.includes("晚报"));
  clicks.get("bg-pg-toggle-all")();
  render();
  assert(texts.includes("打卡提醒"));
  assert(texts.includes("晚报"));

  // 点击项目筛选胶囊，只展示示例乙
  clicks.get("bg-pf-1")();
  render();
  assert(texts.includes("每日汇总"));
  assert(!texts.includes("打卡提醒"));
  assert.equal(view.filterProject, "proj:示例乙");

  // 再次点击同一筛选胶囊回到全部
  clicks.get("bg-pf-1")();
  render();
  assert.equal(view.filterProject, "all");
  assert(notified > 0);

  const actions = [];
  view.configureCompat = (_,args)=>actions.push(args);
  view.renderScheduleRow(pal,{id:"herdr-client-compat",name:"客户端升级适配",agent:"codex",
    engine:"Codex",enabled:true,schedule:"每小时",timeInfo:"检查通过"},1);
  assert(texts.includes("客户端升级适配 · Codex"));
  clicks.get("compat-gemini")();
  clicks.get("compat-toggle")();
  assert.deepEqual(actions,[["select","gemini"],["pause"]]);
});
