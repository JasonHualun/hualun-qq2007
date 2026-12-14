const fs = require("node:fs");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const {test} = require("node:test");

const src = fs.readFileSync(process.env.BG_UI_SOURCE || __dirname + "/../mods/hualun-bg/main.js", "utf8");
const switches = {providers:{gemini:"Gemini",doubao:"豆包"},available:["gemini"],routes:{doubao:"gemini"}};
const entry = {id:"gemini", label:"Gemini",sharing:"已同步",available:true,detail:"本机命令",projects:0,history:3};
const agents = {rows:[entry,
  {...entry,id:"doubao",label:"豆包命令行",available:false,history:null,projects:null,sharing:"未同步"},
  {...entry,id:"doubao-app",label:"豆包应用",detail:"只读",history:2,projects:null,sharing:"无共享规则"}],
  warning:"部分来源只读"};
async function mount(props={modelsOnly:true}, data={agents,status:switches}) {
  const pending=[], calls=[], overlays=[], clicks={}, ids=new Set(), texts=[];
  const elem = () => new Proxy({}, {get:(state,k)=>function(...args){
    if (k==="id") { state.id=args[0]; ids.add(state.id); }
    if (k==="child" && typeof args[0]==="string") texts.push(args[0]);
    if (k==="on_click") clicks[state.id]=args[0];
    if (k==="when" && args[0]) args[1](this);
    return this;
  }});
  const cx={notify(){},spawn(f){pending.push(f(cx));}};
  const InputState={new(){let text="";return{value:()=>text,set_value:v=>text=v,on(){}};}};
  const panel = vm.runInNewContext(src.replace(/^import .*$/gm,"").replace("export default class","new class"), {
    View:class{},v_flex:elem,h_flex:elem,div:elem,InputState,Input:{new:elem},
    shared:()=>null,setShared:()=>{},notify:()=>{},home:()=>"/mock",props:()=>props,
    openOverlay:o=>overlays.push(o),closeOverlay:()=>{},
    exec:async (cmd,args)=>{
      calls.push({cmd,args:[...args]});
      assert(["agents","status","history","projects","recycle"].includes(args[0]));
      return {code:0,stdout:JSON.stringify(data[args[0]] || {rows:[]})};
    }
  });
  panel.init(null,cx);
  await Promise.all(pending);
  await new Promise(resolve=>setImmediate(resolve));
  const render=()=>{ids.clear();texts.length=0;panel.render();};
  render();
  return {panel,calls,ids,texts,overlays,click:async id=>{
    assert(ids.has(id),id);
    await clicks[id](null,cx);
    await new Promise(resolve=>setImmediate(resolve));
    render();
  }};
}

test("原开关和共享独立，区分命令行、应用和仅查看来源，零可点、未知不跳转", async()=>{
  const h=await mount();
  assert.deepEqual(h.calls.map(c=>c.args[0]),["status","agents"]);
  assert(h.ids.has("switch-gemini") && h.ids.has("switch-doubao"));
  assert(!h.ids.has("switch-doubao-app"));
  assert(h.texts.includes("豆包命令行") && h.texts.includes("豆包应用"));
  assert(h.texts.includes("共享规则 · 未同步") && h.texts.includes("Gemini 接替"));
  assert(h.texts.includes("项目 0") && h.texts.includes("部分来源只读"));
  assert(!h.ids.has("agent-history-doubao"));
  assert(!h.ids.has("agent-projects-doubao-app"));
  await h.click("agent-projects-gemini");
  await h.click("agent-history-doubao-app");
  assert.deepEqual(h.overlays.map(o=>[o.props.center,o.props.agentFilter]),[["projects","gemini"],["history","doubao-app"]]);
  assert.equal(h.calls.length,2);
});

test("Agent 过滤项目和上下文，回收站重置，清除筛选不残留选择",async()=>{
  const h=await mount({center:"projects",agentFilter:"gemini",agentLabel:"Gemini"});
  const query=()=>JSON.parse(h.calls.at(-1).args[1]);
  assert.equal(query().agentFilter,"gemini");
  assert(h.texts.includes("Gemini · 取消筛选"));
  await h.click("center-history");
  assert.equal(query().agentFilter,"gemini");
  h.panel.selected.add("fake");
  await h.click("center-reset-agent");
  assert.equal(query().agentFilter,"");
  assert.equal(h.panel.selected.size,0);
  const d=await mount({center:"history",agentFilter:"doubao-app"});
  await d.click("center-recycle");
  assert.equal(JSON.parse(d.calls.at(-1).args[1]).agentFilter,"");
  assert(!d.ids.has("center-reset-agent"));
});

test("来源信息读取失败保留原开关，开关读取失败仍可查看",async()=>{
  const a=await mount({modelsOnly:true},{status:switches,agents:{error:"error"}});
  assert(a.ids.has("switch-gemini") && a.texts.includes("接入状态读取失败，请刷新。"));
  const b=await mount({modelsOnly:true},{agents,status:{error:"error"}});
  assert(!b.ids.has("switch-gemini"));
  assert(b.ids.has("agent-history-gemini") && b.texts.includes("任务开关读取失败，请刷新。"));
});

test("管家在原视图切换并按项目钻取，不叠加弹窗",async()=>{
 const h=await mount({center:"projects"},{history:{rows:[],groups:[{key:"x",title:"例子",count:2,size:0}]}});
 await h.click("center-history");
 assert(h.ids.has("hub-t-bg") && h.ids.has("ah-g-x"));
 assert.equal(JSON.parse(h.calls.at(-1).args[1]).view,"value");
 await h.click("ah-find");
 assert.equal(JSON.parse(h.calls.at(-1).args[1]).view,"project");
 await h.click("center-groupx");
 assert.equal(JSON.parse(h.calls.at(-1).args[1]).group,"x");
 await h.click("center-back");
 await h.click("center-recycle");
 await h.click("center-projects");
 assert.equal(h.overlays.length,0);
 assert.equal(h.panel.center,"projects");
});
