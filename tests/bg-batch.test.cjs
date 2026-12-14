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
