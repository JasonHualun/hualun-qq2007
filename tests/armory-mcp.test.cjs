const {test}=require("node:test"), assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm");
const src=fs.readFileSync(process.env.ARMORY_UI_SOURCE||__dirname+"/../mods/hualun-armory/main.js","utf8");
async function mount({errors=[],blocked=[],fail=false}={}){
 const calls=[],alerts=[],texts=[],click=new Map(),pending=[];
 const el=()=>new Proxy({}, {get:(state,key)=>function(...args) {
  if(key==="id") state.id=args[0];
  if(key==="child"&&typeof args[0]==="string") texts.push(args[0]);
  if(key==="on_click") click.set(state.id,args[0]);
  if(key==="when"&&args[0]) args[1](this);
  return this;
 }});
 const data={skills:[],tools:[],agents:["Claude","Gemini","Codex","Hermes","WorkBuddy","dsh"],mcpErrors:errors,
  mcps:[{name:"demo",title:"示例",agents:["Claude","Codex"],configuredAgents:["Claude","Codex","Gemini"],
         editableAgents:["Claude","Gemini","Codex","Hermes","WorkBuddy","dsh"],revision:"abc",privateAgents:blocked}]};
 const cx={notify(){},spawn(f){pending.push(f(cx))}};
 const panel=vm.runInNewContext(src.replace(/^import .*$/gm,"").replace("export default class","new class"),{
  View:class{},v_flex:el,h_flex:el,div:el,InputState:{new:()=>({value:()=>"",on(){}})},Input:{new:el},
  shared:()=>null,setShared:()=>{},home:()=>"/mock",props:()=>({}),notify:x=>alerts.push(x),
  exec:async(cmd,args)=>{
    calls.push([...args]);
    if(args[1]==="scan")return {code:0,stdout:JSON.stringify(data)};
    if(fail)return {code:1,stdout:""};
    return {code:0,stdout:'{"ok":true}'};
  }
 });
 panel.init(null,cx);
 const render=async()=>{await Promise.all(pending);click.clear();texts.length=0;panel.render()};
 const tap=async id=>{assert(click.has(id),id);click.get(id)(null,cx);await render()};
 await render();await tap("arm-t-mcps");
 return {tap,texts,calls,alerts,click};
}
test("仅点击不执行，取消无改动，解除只带单个 Agent",async()=>{
 const {tap,calls,texts}=await mount();
 assert(texts.includes("✓ Codex"));assert(texts.includes("+ Gemini"));
 await tap("arm-ma-0-Codex");assert.equal(calls.length,1);
 assert(texts.some(t=>t.includes("只解除 Codex")));
 await tap("arm-cfm-no");assert.equal(calls.length,1);
 await tap("arm-ma-0-Codex");await tap("arm-cfm-yes");
 assert.deepEqual(calls[1],["--include-workbuddy","mcp-toggle","--name","demo","--agent","Codex","--enable","false","--revision","abc"]);
 assert.equal(calls[2][1],"scan");
});
test("已有配置直接启用，新增可指定来源",async()=>{
 const {tap,calls}=await mount();
 await tap("arm-ma-0-Gemini");await tap("arm-cfm-yes");
 assert(calls[1].includes("true"));assert(!calls[1].includes("--source"));
 await tap("arm-ma-0-Hermes");await tap("arm-source-Codex");await tap("arm-cfm-yes");
 assert.deepEqual(calls[3].slice(-2),["--source","Codex"]);
});
test("只有一个垃圾桶，确认列出所有来源含停用项，确认前不写入",async()=>{
 const {tap,calls,texts,click}=await mount();
 assert.equal([...click.keys()].filter(k=>k?.startsWith("arm-mdel")).length,1);
 await tap("arm-mdel-0");assert.equal(calls.length,1);
 assert(texts.some(t=>t.includes("Claude、Codex、Gemini")));
 await tap("arm-cfm-yes");
 assert.deepEqual(calls[1],["--include-workbuddy","mcp-delete","--name","demo","--all","--revision","abc"]);
});
test("拒绝凭据复制，读取异常禁用修改，缺回执不报成功",async()=>{
 let h=await mount({blocked:["Claude","Codex","Gemini"]});
 await h.tap("arm-ma-0-dsh");await h.tap("arm-cfm-yes");assert.equal(h.calls.length,1);
 h=await mount({errors:["读取失败"]});
 await h.tap("arm-mdel-0");assert(!h.click.has("arm-cfm-yes"));
 h=await mount({fail:true});await h.tap("arm-mdel-0");await h.tap("arm-cfm-yes");
 assert.equal(h.alerts.at(-1).level,"warning");
});

