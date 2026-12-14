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
 for(const id of ["f_health_01","f_inbox_01","demo"])assert.equal(ctx.switchedFriend({...f,id,private:true},cfg).model,"codex");
 assert.throws(()=>ctx.switchedFriend({...f,requiresMedia:true},cfg));
});
test("native model switching keeps the terminal and transfers the last turn only",async()=>{
 const sent=[],archive=[],warn=[];
 const shell={address:"t9",state:"live",pid:9,foreground:{name:"zsh"},labels:{"qq.bot":"demo","revive.agent":"claude","revive.session":"fake"}};
 let started=false;
 const env={...ctx,switchRoutes:()=>routes,switchSource:x=>x,SHELLS:["zsh"],TALK:()=>"/fake",notify:x=>warn.push(x),run:()=>{},
   cliKindOf:()=> "codex",sendWhenReady:async(_,addr,text)=>{sent.push({addr,text});return true},
   exec:async(cmd,args)=>{
     if(cmd==="python3")return {stdout:JSON.stringify({msgs:[{who:"me",text:"old"},{who:"me",text:"杏"},{who:"ai",text:"第4页"}]})};
     if(args[0]==="get")return {code:0,stdout:JSON.stringify(started?{...shell,status:"idle",foreground:{argv:["codex"]}}:shell)};
     if(args[0]==="send"){assert.equal(args[1],"t9");assert(!args[2].includes("杏"));started=true}
     return {code:0};
   }};
 const instance=vm.runInNewContext(part("const archiveKey =","function mergeArchive")+part("const CLI_KINDS =","// 启动前先把人设")+
   'new (class { '+part("  async switchWake","  wake(z, cx)")+' })()', {...env,home:()=>"/mock",dread:async()=>JSON.stringify({friends:[{id:"demo"}]})});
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

function restart(){
 const session="01234567-89ab-cdef-0123-123456789abc",events=[],runs=[],warnings=[];
 const shell={address:"t7",pid:42,state:"live",cwd:"/project",foreground:{name:"zsh",cwd:"/project"},
   labels:{"qq.bot":"demo","herdr.tab":"old","qq.agent":"agy","qq.session":session,"qq.at":Date.now()-60000}};
 const state={terms:[shell],route:{gemini:"codex"},answer:"第4页",disk:[]};
 const cx={notify(){},timer:{after:(ms,f)=>{if(ms===500)f()}},spawn:f=>{state.pending=f(cx)}};
 const env={...ctx,DATA:"/mock",trustDir:async()=>{},home:()=>"/mock",terminals:()=>state.terms,spaces:()=>[{id:"space",tabs:[{id:"old",named:!state.unnamed,name:"演示"}]}],
   switchRoutes:()=>state.route,switchSource:k=>k==="agy"?"gemini":k,notify:w=>warnings.push(w),
   dread:async()=>state.badRoster?"bad":JSON.stringify(a.friendsData),
   run:(action,args)=>{runs.push([action,args]);if(state.failTab)throw Error("tab failed")},
   sendWhenReady:async(_,addr,text)=>{events.push(["prompt",addr,text]);return true},
   exec:async(cmd,args)=>{
     if(cmd==="ps")return {stdout:"00:02"};
     if(cmd==="/bin/ps"){
       events.push(["ps",...args]);
       if(state.ps==="error")throw Error("timeout");
       return state.ps;
     }
     if(cmd==="/bin/sh")return {code:0};
     if(cmd==="python3"){state.read=true;return {stdout:JSON.stringify({msgs:state.msgs||[{who:"me",text:"读到哪"},{who:"ai",text:state.answer}]})}}
     assert.equal(cmd,"hc");
     events.push([...args]);
     if(args[0]==="get"){
       if(state.error)return {code:1,stderr:JSON.stringify({error:{kind:state.error}})};
       return {code:0,stdout:JSON.stringify(shell)};
     }
     if(args[0]==="send"){shell.foreground={name:"codex",argv:["codex"]};shell.status="idle"}
     return {code:0};
   }};
 const a=vm.runInNewContext(part("const archiveKey =","function mergeArchive")+part("const CLI_KINDS =","// 启动前先把人设")+
   part("function tabNameOf","// The sidebar")+"new (class {"+part("  rememberBotTab(","  // 检测新对话")+part("  sleepLost(k,","  sleepIdle(cx, switching=false)")+
   part("  finishPendingExit(","  async confirmSaved")+part("  async switchWake","  // 休眠对话的最后一来一回")+"})()",env);
 Object.assign(a,{friendsData:{friends:[{id:"demo",name:"演示"}]},cx0:cx,bornAt:Date.now(),modelsCfg:cfg,sleepReady:true,sleeping:[],archiveReady:true,archived:[],
   saveSleep(){state.disk=JSON.parse(JSON.stringify(this.sleeping))},archive(z){this.archived.push(z)},
   async confirmSaved(key){events.push([key]);if(state.failSave===key)throw Error("save failed")},
   expectNew(){},archiveWaking:()=>false});
 return {a,state,shell,events,runs,warnings,cx};
}
test("未暂停仍按原会话接回，用户主动退出和已接回的空壳均不重复启动",async()=>{
 for(const reason of ["normal","exit","resumed"]){
   const {a,state,shell,events}=restart();
   if(reason!=="exit")state.route={};
   if(reason==="exit")shell.labels["qq.at"]=Date.now();
   if(reason==="resumed")shell.labels["qq.resumed"]=String(shell.pid);
   await a.reviveLost();
   const actions=events.filter(e=>e[0]!=="get");
   assert.equal(state.disk.length,0);
   if(reason==="normal"){
     assert.equal(actions[0][2],"qq.resumed=42");
     assert.equal(actions[1][0],"send");assert.match(actions[1][2],/agy --resume/);
   }else assert.deepEqual(actions,[]);
 }
});
test("重启遇暂停模型只休眠，点开后才交接，旧标记也能恢复",async()=>{
 for(const marked of [false,true]){
   const {a,state,shell,events,warnings,cx}=restart();
   if(marked)shell.labels["qq.resumed"]=String(shell.pid);
   await a.reviveLost();await a.reviveLost();
   assert.deepEqual(warnings,[]);
   assert.deepEqual(events.filter(e=>e[0]!=="get"),[["sleep"]]);
   assert.equal(state.disk.length,1);assert.equal(state.disk[0].botId,"demo");assert(!state.read);
   await a.wake(a.sleeping[0],cx);await state.pending;
   assert.deepEqual(events.filter(e=>e[0]!=="get").map(e=>e[0]),["sleep","archive","label","send","prompt"]);
   assert(!events.flat().some(x=>x.startsWith("qq.resumed=")));
   assert.match(events.find(e=>e[0]==="send")[2],/codex/);
   assert.match(events.at(-1)[2],/第4页/);
   assert.equal(state.disk.length,0);assert.equal(a.archived.length,1);
 }
});
test("Claude 使用 revive.at，暂停只休眠，未暂停仍由 Revive 管",async()=>{
 for(const pause of [false,true]){
   const {a,state,shell,events,cx}=restart();
   state.route=pause?{claude:"codex"}:{};
   shell.labels={"revive.agent":"claude","revive.session":"fake","revive.at":Date.now()-60000,"qq.bot":"demo",
     "qq.pauseRevive":"claude","revive.auto":"off"};
   await a.reviveLost();
   assert.equal(state.disk.length,pause?1:0);assert(!state.read);
   assert(!events.some(e=>["label","send","prompt"].includes(e[0])));
   if(pause){
     await a.wake(a.sleeping[0],cx);await state.pending;
     assert.equal(events.at(-1)[0],"prompt");
     assert(events.find(e=>e[0]==="label").includes("revive.auto="));
   }
 }
});
test("私密岗位与无 Bot ID 对话均可点击交接，允许路径和普通文本中的关键词",async()=>{
 for(const reason of ["private","unknown","missing","health","inbox","closed"]){
   const {a,state,shell,events,cx,runs,warnings}=restart();
   state.unnamed=true;shell.title="健康与家庭";
   shell.cwd=shell.foreground.cwd="/project/收纳";
   state.msgs=[{who:"me",text:"隐私示例文件在 ~/example.txt，检查账号字段"},
               {who:"ai",text:"示例地址 /Users/example/demo.txt"}];
   if(reason==="private"||reason==="closed")a.friendsData.friends[0].private=true;
   if(reason==="unknown")shell.labels["qq.bot"]="absent";
   if(reason==="missing"){delete shell.labels["qq.bot"];state.badRoster=true}
   if(reason==="health"||reason==="inbox")a.friendsData.friends[0].id=shell.labels["qq.bot"]="f_"+reason+"_01";
   await a.reviveLost();assert(!state.read);
   if(reason==="closed"){state.terms=[];state.error="not_found"}
   await a.wake(a.sleeping[0],cx);await state.pending;
   assert.deepEqual(warnings,[],reason);assert.equal(state.disk.length,0);
   const task=reason==="closed"?runs[0][1].task:events.find(e=>e[0]==="prompt")[2];
   assert(task.includes("~/example.txt") && task.includes("/Users/example/demo.txt"),reason);
 }
});
test("保留原音视频、身份冲突和存档未就绪限制",async()=>{
 for(const reason of ["conflict","media","duplicate","bad roster","archive"]){
   const {a,state,shell,events,cx,runs}=restart();
   state.badRoster=reason==="bad roster";
   if(reason==="media")a.friendsData.friends[0].requiresMedia=true;
   if(reason==="duplicate")a.friendsData.friends.push({id:"demo",name:"同名"});
   if(reason==="archive")a.archiveReady=false;
   await a.reviveLost();
   if(reason==="conflict")shell.labels["qq.bot"]="other";
   await a.wake(a.sleeping[0],cx);await state.pending;
   assert(!state.read,reason);assert.equal(state.disk.length,1);assert.equal(runs.length,0);
   assert(!events.some(e=>["label","send","prompt"].includes(e[0])));
 }
});
test("好友启动仅给唯一匹配的新终端贴 Bot ID",()=>{
 const {a,events,shell}=restart();
 const argv=["codex","--no-daemon"],next={...shell,address:"t8",labels:{},argv:["zsh",...argv]};
 const tabs=new Map([["tab","演示"]]),panes=[{terminal:"t8",tab:"tab"}];
 a.rememberBotTab("demo","演示",argv);
 a.bindBotTabs([shell,{...next,argv:["other"]}],tabs,panes);assert.equal(events.length,0);
 a.bindBotTabs([shell,next],tabs,panes);assert.deepEqual(events,[["label","t8","qq.bot=demo"]]);
});
test("暂停后交接失败可点休眠重试，原窗口不存在时在原项目新建接替标签",async()=>{
 for(const gone of ["finished","not_found"]){
   const {a,state,shell,events,runs,cx}=restart();
   state.answer="";await a.reviveLost();await a.reviveLost();
   await a.wake(a.sleeping[0],cx);await state.pending;
   assert.equal(state.disk.length,1);assert.equal(state.disk[0].title,"演示");
   state.answer="第4页";state.terms=[];
   if(gone==="finished")shell.state=gone;else state.error=gone;
   const z=a.sleeping[0];a.wake(z,cx);a.wake(z,cx);await state.pending;
   assert.equal(runs.length,1);
   const [[action,tab]]=runs;
   assert.equal(action,"tab.new");assert.equal(tab.space,"space");assert.equal(tab.name,"演示");
   assert.equal(tab.folder,"/project");assert.equal(tab.argv[0],"codex");assert.match(tab.task,/第4页/);
   assert(!events.some(e=>["label","send","prompt"].includes(e[0])));
   assert.equal(state.disk.length,0);assert.equal(a.archived[0].session,z.session);
 }
});
test("休眠保存失败、受限会话、查询异常和原地址复用都不误交接",async()=>{
 for(const reason of ["sleep","archive","group","read","busy","unknown","reused","failed tab"]){
   const {a,state,shell,events,runs,cx}=restart();
   if(reason==="group")shell.labels["qq.group"]="group";
   if(reason==="read")shell.labels["qq.perm"]="read";
   state.failSave=reason;state.answer=reason==="sleep"?"第4页":"";
   await a.reviveLost();
   if(reason!=="sleep"){
     state.answer="第4页";state.terms=[];state.error="not_found";
     if(reason==="unknown")state.error="timeout";
     if(reason==="busy"){state.error="";shell.status="working"}
     if(reason==="reused"){state.error="";shell.labels["qq.session"]="unrelated"}
     if(reason==="failed tab")state.failTab=true;
     a.wake(a.sleeping[0],cx);await state.pending;
   }
   assert.equal(state.disk.length,1,reason);assert.equal(runs.length,reason==="failed tab"?1:0,reason);
   assert(!events.some(e=>["label","send","prompt"].includes(e[0])),reason);
 }
});
test("handoff still blocks unmatched turns, media and control characters",async()=>{
 const history=[{who:"me",text:"first"},{who:"ai",text:"reply"}];
 for(const msgs of [[...history,{who:"me",text:"pending"}],
    [{who:"me",text:"请直接看视频"},history[1]],
    [history[0],{who:"ai",text:"invalid\x1b"}],
    [{...history[0],media:[{}]},history[1]]]){
   const {a,state,events,warnings,cx}=restart();
   state.msgs=msgs;
   await a.reviveLost();await a.wake(a.sleeping[0],cx);await state.pending;
   assert(state.read);assert(!events.some(e=>e[0]==="send"));
   assert.match(warnings[0].body,/缺少完整|附件|控制字符/);
 }
});
test("问答和人设中的凭据标记在归档、启动和发送之前拦截，不回显原文",async()=>{
 const markers=["Token","Cookie","API Key","api_key","api-key","sk-","密码","验证码","银行卡","password","密钥","Bearer "];
 for(const [i,marker] of markers.entries()){
   const {a,state,shell,events,warnings,runs,cx}=restart();
   const sample=marker+"仅为测试占位";
   state.msgs=[{who:"me",text:"示例"},{who:"ai",text:"答复"}];
   if(i%3===2)a.friendsData.friends[0].role=sample;
   else state.msgs[i%3].text=sample;
   await a.reviveLost();
   if(i%2){shell.state="finished";state.terms=[]}
   await a.wake(a.sleeping[0],cx);await state.pending;
   assert.match(warnings.at(-1).body,/凭据/);
   assert(!JSON.stringify(warnings).includes("仅为测试占位"));
   assert(!events.some(e=>["label","send","prompt","archive"].includes(e[0])));
   assert.equal(a.archived.length,0);assert.equal(runs.length,0);assert.equal(state.disk.length,1);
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
test("暂停休眠先核实存盘和同轮空闲，退出后只认原终端空 shell",async()=>{
 for (const scenario of ["busy","save failed","changed","ready","still running","replaced","delayed"]) {
   let pending,gets=0,exits=0;
   const a={address:"t9",status:scenario==="busy"?"working":"done"};
   const env={agents:()=>[a],terminals:()=>[],spaces:()=>[],viewingAddrs:()=>new Set(),
     switchRoutes:()=>routes,switchSource:x=>x,SHELLS:["zsh"],cliKindOf:()=>"claude",kindOfTerm:()=>"claude",
     CLI_KINDS:{claude:{exit:"/exit"}},recOfLabels:()=>({agent:"claude",session:"abc",flags:[]}),flagsOfTerm:()=>[],
     readTextFile:async()=>scenario==="save failed"?"[]":'[{"address":"t9","session":"abc"}]',
     exec:async(cmd,args)=>{
       if(args[0]==="send"){assert.equal(args[2],"/exit");exits++;return {code:0}}
       assert.equal(args[0],"get");gets++;
       const shell=exits && scenario!=="still running" && (scenario!=="delayed" || gets>=5);
       return {code:0,stdout:JSON.stringify({address:"t9",pid:42,state:"live",created_ms:exits&&scenario==="replaced"?2:1,
         labels:{"qq.bot":"demo"},argv:["zsh"],status:shell?null:"done",status_ms:1,turn:scenario==="changed"?gets:1,
         foreground:shell?{name:"zsh"}:{pid:7,argv:["claude"]}})};
     }};
   const inst=vm.runInNewContext("new (class { "+part("  sleepIdle(cx, switching=false)","  async switchWake")+" })()",env);
   Object.assign(inst,{sleepReady:true,archiveReady:true,sleeping:[],saveSleep:()=>{}});
   const cx={timer:{after:(_,f)=>f()},notify:()=>{},spawn:f=>{pending=f(cx)}};
   inst.sleepIdle(cx,true); await pending;
   assert.equal(exits,["busy","save failed","changed"].includes(scenario)?0:1,scenario);
   assert.equal(inst.sleeping.length,exits,scenario);
   if(inst.sleeping.length){
     assert.equal(inst.sleeping[0].botId,"demo");
     assert.equal(!!inst.sleeping[0].exitPending,scenario==="still running",scenario);
   assert.equal(!!inst.sleeping[0].newTabOnly,scenario==="replaced",scenario);
   }
 }
});
test("退出超时保留待核实记录，后续巡检只在确认原会话没退时撤回，不重复发退出",async()=>{
 for(const scenario of ["late","running","unavailable","expired","other session","other pid","new terminal","closed","gone","lost receipt","restart"]){
   let task,disk=[],exits=0,checks=0,first=true;
   const t={address:"t9",state:"live",pid:42,created_ms:100,argv:["zsh"],status:"done",status_ms:1,
     labels:{"qq.bot":"demo"},turn:1,foreground:{pid:7,argv:["claude"]},session:"abc"};
   const env={agents:()=>[t],terminals:()=>[],spaces:()=>[],viewingAddrs:()=>new Set(),
     switchRoutes:()=>first||scenario==="running"?routes:{},switchSource:k=>k,SHELLS:["zsh"],
     cliKindOf:()=>"claude",kindOfTerm:()=>"claude",CLI_KINDS:{claude:{exit:"/exit"}},
     recOfLabels:g=>({agent:"claude",session:g.session,flags:[]}),readTextFile:async()=>JSON.stringify(disk),
     exec:async(cmd,args)=>{
       if(args[0]==="send"){exits++;if(scenario==="lost receipt")throw Error("timeout");return {code:0}}
       if(exits)checks++;
       if(!first){
         if(["unavailable","expired"].includes(scenario))throw Error("timeout");
         if(scenario==="new terminal")t.created_ms=101;
         if(scenario==="gone")return {code:1,stderr:'{"error":{"kind":"not_found"}}'};
         if(["late","lost receipt","restart"].includes(scenario)){t.status=null;t.foreground={name:"zsh"}}
         if(scenario==="restart")t.pid=53;
         if(scenario==="closed")t.state="finished";
         if(scenario==="other session")t.session="different";
         if(scenario==="other pid")t.foreground.pid=8;
       }
       return {code:0,stdout:JSON.stringify(t)};
     }};
   const inst=vm.runInNewContext("new (class { "+part("  sleepIdle(cx, switching=false)","  async switchWake")+
     part("  visibleSleeping() {","\n  }")+"\n  } })()",env);
   Object.assign(inst,{sleepReady:true,archiveReady:true,sleeping:[],saveSleep(){disk=JSON.parse(JSON.stringify(this.sleeping))}});
   const cx={timer:{after:(_,f)=>f()},notify(){},spawn:f=>{task=f(cx)}};
   inst.sleepIdle(cx,true);await task;
   const initial=scenario==="lost receipt"?0:10;
   assert.equal(checks,initial);assert.equal(disk[0].exitPending.pid,7);
   first=false;
   inst.sleeping=JSON.parse(JSON.stringify(disk));  // 模拟重开侧栏，不能依赖旧内存。
   if(scenario==="expired")inst.sleeping[0].at=Date.now()-120001;
   assert.equal(inst.visibleSleeping().length,1,scenario);
   inst.sleepIdle(cx,true);await task;
   assert.equal(exits,1,scenario);assert.equal(checks,initial+1,scenario);
   assert.equal(disk.length,scenario==="running"?0:1,scenario);
   if(disk.length){
     assert.equal(!!disk[0].exitPending,scenario==="unavailable",scenario);
     assert.equal(!!disk[0].newTabOnly,["other session","other pid","new terminal","expired"].includes(scenario),scenario);
     assert.equal(disk[0].exitCheckPid,scenario==="expired"?7:undefined,scenario);
     if(disk[0].newTabOnly){
       inst.sleeping[0].at=1;
       assert.equal(inst.visibleSleeping().length,1,scenario);
     }
   }
 }
});
test("超过两分钟点击先查原前台进程，仍在或无法核实时不打开，确认退出后只启动一次",async()=>{
 for(const mode of ["click","saved","resume"]){
   const {a,state,shell,events,cx,runs,warnings}=restart();
   await a.reviveLost();
   let z=a.sleeping[0];
   Object.assign(z,{exitPending:{pid:7},shellPid:42,created:100});
   shell.created_ms=100;shell.foreground={name:"agy",pid:7};shell.status="working";
   state.error="timeout";
   await a.wake(z,cx);assert(!events.some(e=>e[0]==="ps"));
   z.at=Date.now()-120001;
   if(mode==="saved"){
     assert(a.finishPendingExit(z,"unknown"));a.saveSleep();
     a.sleeping=JSON.parse(JSON.stringify(state.disk));z=a.sleeping[0];
   }
   if(mode==="resume"){state.route={};a.waking=new Map()}
   state.ps={code:0,stdout:"  7\n",stderr:""};
   await a.wake(z,cx);await state.pending;
   assert.match(warnings.at(-1).title,/原会话仍在运行/);
   assert.deepEqual(events.at(-1),["ps","-p","7","-o","pid="]);
   assert.equal(state.disk[0].exitCheckPid,7);
   for(const result of ["error",{code:1,stdout:"",stderr:"denied"},{code:0,stdout:""},{code:2,stdout:""}]){
     state.ps=result;
     await a.wake(z,cx);await state.pending;
     assert.match(warnings.at(-1).title,/无法核实/);
   }
   assert(!state.read);assert.equal(runs.length,0);assert.equal(state.disk.length,1);
   state.ps={code:1,stdout:"",stderr:""};
   await Promise.all([a.wake(z,cx),a.wake(z,cx)]);await state.pending;
   assert.equal(runs.length,1);assert.equal(runs[0][0],"tab.new");
   assert.equal(runs[0][1].argv[0],mode==="resume"?"agy":"codex");
   assert.equal(state.disk.length,0);
   assert(!events.some(e=>["send","prompt","label"].includes(e[0])));
 }
});
test("旧地址已复用时点开只建新标签，不向旧窗口发送",async()=>{
 for(const reason of ["pid","session","created"]){
   const {a,state,shell,events,cx,runs}=restart();
   await a.reviveLost();
   const z=a.sleeping[0];
   Object.assign(z,{exitPending:{pid:7},shellPid:42,created:100});
   shell.created_ms=reason==="created"?101:100;
   shell.foreground={name:"other",pid:reason==="pid"?8:7};shell.status="working";
   if(reason==="session")shell.labels["qq.session"]="01234567-89ab-cdef-0123-000000000001";
   const result=await a.sleepExitState(z);
   assert(a.finishPendingExit(z,result));
   assert.equal(z.exitCheckPid,undefined);
   await a.wake(z,cx);await state.pending;
   assert.equal(runs.length,1,reason);assert.equal(runs[0][0],"tab.new");
   assert.match(runs[0][1].task,/第4页/);
   assert(!events.some(e=>["label","send","prompt"].includes(e[0])));
   assert.equal(state.disk.length,0);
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
   const j=src.indexOf('.child("🔄 Agent 管理")',i);
   assert(i>0 && j>i);
   vm.runInNewContext(src.slice(i,j),{div:element,pal:{},openOverlay:x=>popup=x});
   const start=src.indexOf('.children([["projects","📁 项目"]');
   const end=src.indexOf('.child(div().id("hub-t-arm")',start);
   assert(start>0 && end>start);
   const context={div:element,pal:{},openOverlay:x=>popup=x,props:()=>({}),setShared(){},
     requestSwitch:(cx,fn)=>fn(),switchCenter:mode=>popup={props:{center:mode}}};
   vm.runInNewContext("div()"+src.slice(start,end),context);
   for(const mode of ["projects","history","recycle"]){
     clicks["center-"+mode]();
     if(name!=="bg")assert.equal(popup.key,"hualun-hub");
     assert.equal(popup.props.center,mode);
   }
   clicks["hub-models"]();
   assert.equal(popup.key,"hualun-model-panel");
 }
 assert.equal(popup.props.modelsOnly,true);
 const panel=load('bg');
 panel.init(null,{spawn:f=>pending=f({notify:()=>{}})});
 await pending;panel.render();
 assert(clicks["switch-claude"]);clicks["model-close"]();
 assert.equal(closed,"models");assert.deepEqual(calls,["status","agents"]);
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
