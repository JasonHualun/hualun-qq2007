const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const {execFileSync} = require("node:child_process");
const root = process.env.SWITCH_TEST_SOURCE || path.join(__dirname,"..");
const agents = fs.readFileSync(path.join(root,"mods/hualun-agents/main.js"),"utf8");
const part=(from,to)=>{let i=agents.indexOf(from),j=agents.indexOf(to,i+1);assert(i>=0&&j>i);return agents.slice(i,j)};
const cfg={defaultProvider:"claude",providers:["claude","codex","gemini"].map(id=>({id,defaultModel:"",defaultLevel:""}))};
const routes={claude:"codex"};
const ctx={shared:()=>routes,DEFAULT_MODELS_CFG:cfg,pickerModel:()=>({models:[]})};
vm.runInNewContext(part("const switchSource =","function buildLaunchArgv")+part("function buildLaunchArgv","\n}")+"\n}",ctx);
test("Bot keeps its preference and destination uses its own options",()=>{
 const f={id:"demo",model:"claude",submodel:"opus",level:"high"};
 assert.equal(ctx.switchedFriend(f,cfg).model,"codex");
 assert.equal(f.model,"claude");
 const cmd=ctx.buildLaunchArgv(cfg,"claude","opus","high");
 assert.equal(cmd[0],"codex");
 assert(!cmd.includes("opus"));
 assert.throws(()=>ctx.switchedFriend({...f,id:"f_health_01"},cfg));
 assert.throws(()=>ctx.switchedFriend({...f,requiresMedia:true},cfg));
});
test("native model switching keeps the terminal and transfers the last turn only",async()=>{
 const sent=[],archive=[],warn=[];
 const shell={pid:9,foreground:{name:"zsh"},labels:{}};
 let started=false;
 const env={...ctx,switchRoutes:()=>routes,switchSource:x=>x,SHELLS:["zsh"],TALK:()=>"/fake",notify:x=>warn.push(x),run:()=>{},
   cliKindOf:()=> "codex",sendWhenReady:async(_,addr,text)=>{sent.push({addr,text});return true},
   exec:async(cmd,args)=>{
     if(cmd==="python3")return {stdout:JSON.stringify({msgs:[{who:"me",text:"old"},{who:"me",text:"杏"},{who:"ai",text:"第4页"}]})};
     if(args[0]==="get")return {stdout:JSON.stringify(started?{...shell,status:"idle",foreground:{argv:["codex"]}}:shell)};
     if(args[0]==="send"){assert.equal(args[1],"t9");assert(!args[2].includes("杏"));started=true}
     return {code:0};
   }};
 const instance=vm.runInNewContext('new (class { '+part("  async switchWake","  wake(z, cx)")+' })()',env);
 const z={address:"t9",agent:"claude",session:"fake"};
 Object.assign(instance,{modelsCfg:cfg,archiveReady:true,archive:x=>archive.push(x),confirmSaved:async()=>{},saveSleep:()=>{},sleeping:[z]});
 const cx={timer:{after:(_,f)=>f()},notify:()=>{}};
 await instance.switchWake(z,"codex",cx);
 assert.deepEqual(warn,[]);
 assert.equal(archive.length,1);assert.equal(sent.length,1);assert.equal(sent[0].addr,"t9");
 assert(sent[0].text.includes("第4页")&&!sent[0].text.includes("old"));
 await instance.switchWake({...z,readOnly:true},"codex",cx);
 assert.equal(sent.length,1);assert.equal(warn.length,1);
});
test("handoff blocks unmatched turns, local files and attachments before starting a model",async()=>{
 const history=[{who:"me",text:"first"},{who:"ai",text:"reply"}];
 for(const msgs of [[...history,{who:"me",text:"pending"}],
    [{who:"me",text:"~/private.txt"},history[1]],
    [history[0],{who:"ai",text:"[图片] /Users/example/private.png"}],
    [{...history[0],media:[{}]},history[1]]]){
   const calls=[],warnings=[];
   const env={TALK:()=>"fake", notify:w=>warnings.push(w),exec:async cmd=>{
     calls.push(cmd);return {stdout:JSON.stringify({msgs})};
   }};
   const inst=vm.runInNewContext('new (class { '+part("  async switchWake","  wake(z, cx)")+' })()',env);
   Object.assign(inst,{archiveReady:true});
   await inst.switchWake({address:"t9",session:"fake"},"codex",{notify(){}});
   assert.deepEqual(calls,["python3"]);
   assert.match(warnings[0].body,/缺少完整|本地文件/);
 }
});
test("local switch: two targets, invalid choices, resume, originals unchanged",t=>{
 const os=require("node:os");
 const home=fs.mkdtempSync(path.join(os.tmpdir(),"switch-test-"));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const data=path.join(home,".claude/herdr-quota");
 fs.mkdirSync(data,{recursive:true});
 const models=path.join(data,"models.json");
 fs.writeFileSync(models,JSON.stringify(cfg));
 const bin=path.join(home,".local/bin");
 fs.mkdirSync(bin,{recursive:true});
 for(const id of ["claude","codex","agy"]) fs.writeFileSync(path.join(bin,id),"exit 77",{mode:0o700});
 const invoke=(...args)=>execFileSync(path.join(root,"bin/herdr-model-switch"),args,
   {encoding:"utf8",env:{...process.env,HOME:home},stdio:"pipe"}).trim();
 assert.equal(invoke("resolve","claude"),"claude");
 invoke("pause","claude","codex");
 assert.equal(invoke("resolve","claude"),"codex");
 assert.equal(invoke("resolve","gemini"),"gemini");
 assert.throws(()=>invoke("pause","codex","claude"));
 assert.throws(()=>invoke("pause","claude","pi"));
 invoke("pause","claude","gemini");
 assert.equal(invoke("resolve","claude"),"gemini");
 invoke("resume","claude");
 assert.deepEqual(JSON.parse(invoke("status")).routes,{});
 assert.equal(fs.readFileSync(models,"utf8"),JSON.stringify(cfg));
});
test("panel: opening and cancelling do not write, choosing and restoring use the same switch",async()=>{
 const bg=fs.readFileSync(path.join(root,"mods/hualun-bg/main.js"),"utf8");
 const clicked={}, calls=[],updates=[],handlers={},positions=[];
 const el=()=>new Proxy({},{get:(o,k)=>function(...a){
   if(k==="id")o.id=a[0];
   if(k==="on_click")clicked[o.id]=a[0];
   if(k==="left")positions.push(a[0]);
   if(k.startsWith("on_"))(handlers[o.id]??={})[k]=a.at(-1);
   return this;
 }});
 const inst=vm.runInNewContext('new (class { '+bg.slice(bg.indexOf("  switchModel(args"),bg.indexOf("  renderChip(pal, id"))+' })()',{
   h_flex:el,v_flex:el,div:el,home:()=>"/mock",
   notify:()=>{}, setShared:(_,x)=>updates.push(x),
   exec:async(_,args)=>{calls.push(args.join(" "));return {stdout:JSON.stringify({
     providers:{claude:"Claude",codex:"Codex"},available:["claude","codex"],routes:args[0]==="pause"?{claude:"codex"}:{}
   })}}
 });
 let done;
 inst.renderChip=(_,id,label,active,cb)=>{clicked[id]=cb;return {h(){return this},px(){return this},font_bold(){return this},text_size(){return this}}};
 const cx={notify:()=>{},stop_propagation:()=>{},spawn:f=>{done=f(cx)}};
 inst.switchModel(["status"],cx);await done;
 const click=async id=>{inst.modelBar({});clicked[id](null,cx);await done};
 const drag=async dx=>{
   positions.length=0;
   inst.modelBar({});
   const h=handlers["switch-claude"], e=x=>({position:{x}});
   h.on_mouse_down(e(50),cx);
   h.on_window_mouse_move(e(50+dx),cx);
   h.on_window_mouse_up(e(50+dx),cx);
   await done;
 };
 await drag(20);assert(!inst.replaceSource);assert.equal(positions[0],27);
 await drag(-20);assert.equal(inst.replaceSource,"claude");await click("switch-back");assert.equal(calls.length,1);
 await drag(0);await click("take-codex");assert.equal(updates[1].claude,"codex");
 await drag(20);assert.equal(positions[0],3);assert.deepEqual(calls,["status","pause claude codex","resume claude"]);
});
test("switch exits only after verified save and only while the same turn stays idle",async()=>{
 for (const scenario of ["busy","save failed","changed","ready"]) {
   let pending,gets=0,keys=0;
   const a={address:"t9",status:scenario==="busy"?"working":"done"};
   const env={agents:()=>[a],terminals:()=>[],spaces:()=>[],viewingAddrs:()=>new Set(),
     switchRoutes:()=>routes,switchSource:x=>x,SHELLS:["zsh"],cliKindOf:()=>"claude",kindOfTerm:()=>"claude",
     recOfLabels:()=>({agent:"claude",session:"abc",flags:[]}),flagsOfTerm:()=>[],
     readTextFile:async()=>scenario==="save failed"?"[]":'[{"address":"t9","session":"abc"}]',
     exec:async(cmd,args)=>{
       if(args[0]==="keys"){keys++;return {code:0}}
       assert.equal(args[0],"get");gets++;
       return {stdout:JSON.stringify({argv:["zsh"],status:"done",status_ms:1,turn:scenario==="changed"?gets:1,foreground:{pid:7,argv:["claude"]}})};
     }};
   const inst=vm.runInNewContext("new (class { "+part("  sleepIdle(cx, switching=false)","  async switchWake")+" })()",env);
   Object.assign(inst,{sleepReady:true,archiveReady:true,sleeping:[],saveSleep:()=>{}});
   const cx={notify:()=>{},spawn:f=>{pending=f(cx)}};
   inst.sleepIdle(cx,true); await pending;
   assert.equal(keys,scenario==="ready"?1:0,scenario);
 }
});
test("Steward Hub opens a dedicated model picker, closing it preserves the hub",async()=>{
 const clicks={},calls=[];
 let popup,closed,pending;
 const element=()=>new Proxy({},{get:(o,k)=>function(...args){
   if(k==="id")o.id=args[0];
   if(k==="on_click" || k==="on_mouse_down")clicks[o.id]=args.at(-1);
   return this;
 }});
 const load=name=>{
   const text=fs.readFileSync(path.join(root,'mods/hualun-'+name+'/main.js'),'utf8');
   return vm.runInNewContext(text.replace(/^import .*$/gm,"").replace("export default class","new class"),{
     View:class{},div:element,image:element,h_flex:element,v_flex:element,agents:()=>[],
     shared:()=>null,setShared:()=>{},home:()=>"/test",notify:()=>{},
     openOverlay:x=>popup=x,closeOverlay:id=>closed=id,props:()=>({...popup.props,overlay:"models"}),
     exec:async(cmd,args)=>{calls.push(args[0]);return {stdout:'{"routes":{},"providers":{"claude":"Claude"},"available":[]}'}},
   });
 };
 load('qqbar').render();assert(!clicks["qb-models"]);
 for(const name of ["bg","armory","memory","wallet"]){
   const src=fs.readFileSync(path.join(root,'mods/hualun-'+name+'/main.js'),'utf8');
   const i=src.indexOf('div().id("hub-models")');
   const j=src.indexOf('.child("🔄 模型切换")',i);
   assert(i>0 && j>i);
   vm.runInNewContext(src.slice(i,j),{div:element,pal:{},openOverlay:x=>popup=x});
   clicks["hub-models"]();
   assert.equal(popup.key,"hualun-model-panel");
 }
 assert.equal(popup.props.modelsOnly,true);
 const panel=load('bg');
 panel.init(null,{spawn:f=>pending=f({notify:()=>{}})});
 await pending;panel.render();
 assert(clicks["switch-claude"]);clicks["model-close"]();
 assert.equal(closed,"models");assert.deepEqual(calls,["status"]);
});
test("seven Herdr providers: pause, substitute, resume without starting a model",t=>{
 const home=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"herdr-seven-"));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const data=path.join(home,".claude/herdr-quota"),bin=path.join(home,".local/bin");
 for(const dir of [data,bin])fs.mkdirSync(dir,{recursive:true});
 const ids=["claude","codex","gemini","pi","ollama","codebuddy","doubao"];
 fs.writeFileSync(path.join(data,"models.json"),JSON.stringify({providers:ids.map(id=>({id,defaultModel:"demo"}))}));
 for(const id of ids)fs.writeFileSync(path.join(bin,id==="gemini"?"agy":id),"exit 99",{mode:0o700});
 const sw=(...args)=>JSON.parse(execFileSync(path.join(root,"bin/herdr-model-switch"),args,{env:{...process.env,HOME:home}}));
 assert.deepEqual(sw("status").available,ids);
 for(const [i,src] of ids.entries()){
   const dest=ids[(i+1)%ids.length];
   assert.equal(sw("pause",src,dest).routes[src],dest);
   assert.deepEqual(sw("resume",src).routes,{});
 }
});
