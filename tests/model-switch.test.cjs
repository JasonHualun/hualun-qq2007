const assert = require("node:assert/strict");
const fs = require("node:fs");
const providerSource = fs.readFileSync(__dirname + "/../scripts/provider-identity.js", "utf8").replace(/export /g, "");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const {execFileSync} = require("node:child_process");
const root = process.env.SWITCH_TEST_SOURCE || path.join(__dirname,"..");
const agents = fs.readFileSync(path.join(root,"mods/hualun-agents/main.js"),"utf8");
const part=(from,to)=>{let i=agents.indexOf(from),j=agents.indexOf(to,i+1);assert(i>=0&&j>i);return agents.slice(i,j)};
const switchHelpers=providerSource+part("const restrictedSwitch =","// 从终端标签读出");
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
test("原地接班只发文件路径，正文和旧启动参数不进入命令",async()=>{
 const {a,state,events,cx,warnings}=restart();
 state.msgs=[{who:"me",text:"old"},{who:"me",text:"杏"},{who:"ai",text:"第4页"}];
 await a.reviveLost();
 const z=a.sleeping[0];
 await a.wake(z,cx);await state.pending;
 assert.deepEqual(warnings,[]);
 assert.equal(a.archived.length,1);
 const sent=events.filter(e=>e[0]==="prompt");
 assert.equal(sent.length,1);assert.equal(sent[0][1],"t7");
 assert(!JSON.stringify(events).includes("杏"));assert.match(sent[0][2],/turns-test.json/);
 assert(state.context.includes("第4页")&&state.context.includes("old"));
 assert.match(sent[0][2],/先只读.*摘要.*接到哪一步.*等我继续/);
 assert(!sent[0][2].includes(JSON.parse(state.context).阅读回执));
 await a.switchWake({...z,readOnly:true},"codex",cx);
 assert.equal(events.filter(e=>e[0]==="prompt").length,1);assert.equal(warnings.length,1);
});

function restart(){
 const session="01234567-89ab-cdef-0123-123456789abc",events=[],runs=[],warnings=[];
 const shell={address:"t7",created_ms:100,pid:42,state:"live",cwd:"/project",foreground:{name:"zsh",cwd:"/project"},
   labels:{"qq.bot":"demo","herdr.tab":"old","qq.agent":"agy","qq.session":session,"qq.at":Date.now()-60000}};
 const state={terms:[shell],route:{gemini:"codex"},answer:"第4页",disk:[]};
 const cx={notify(){},timer:{after:(ms,f)=>{if(ms===500)f()}},spawn:f=>{state.pending=f(cx)}};
 const env={...ctx,DATA:"/mock",trustDir:async()=>{},home:()=>"/mock",terminals:()=>state.terms,spaces:()=>[{id:"space",tabs:[{id:"old",named:!state.unnamed,name:"演示"}]}],
   agents:()=>state.hidden?[]:[shell],viewingAddrs:()=>new Set(state.view?[shell.address]:[]),localHarness:false,
   switchRoutes:()=>state.route,switchSource:k=>k==="agy"?"gemini":k,notify:w=>warnings.push(w),
   dread:async()=>state.badRoster?"bad":JSON.stringify(a.friendsData),
   run:(action,args)=>{runs.push([action,args]);if(state.failTab)throw Error("tab failed")},
   checking:()=>false,readTextFile:async()=>state.context,writeTextFile:async(_,text)=>{state.context=text},
   sendWhenReady:async(_,addr,text,who,guard)=>{
     if(state.defer) return false;
     assert(guard.matches(shell));await guard.before(shell);
     events.push(["prompt",addr,text]);return !state.unknown;
   },
   exec:async(cmd,args)=>{
     if(cmd==="ps")return {stdout:"00:02"};
     if(cmd==="/bin/ps"){
       events.push(["ps",...args]);
       if(state.ps==="error")throw Error("timeout");
       return state.ps;
     }
     if(cmd==="/bin/sh"){
       if(args[1]?.includes("claude-deepseek")){state.deepseekChecks=(state.deepseekChecks||0)+1;return {code:0,stdout:state.deepseekHit && (!state.deepseekDisappear || state.deepseekChecks<3)?"/fixture/session.jsonl":""};}
       return {code:0,stdout:""};
     }
     if(cmd==="/bin/chmod")return {code:0};
     if(cmd==="python3"&&args[0]==="-c")return {code:0,stdout:"turns-test.json"};
     if(cmd==="python3"&&args[1]==="switch-clean"){(state.cleaned??=[]).push(args[2]);return {code:0}}
     if(cmd==="python3"){state.read=true;state.mode=args[1];return {stdout:JSON.stringify({msgs:state.msgs||[{who:"me",text:"读到哪"},{who:"ai",text:state.answer}]})}}
     assert.equal(cmd,"hc");
     events.push([...args]);
     if(args[0]==="read")return {code:0,stdout:state.screen || ""};
     if(args[0]==="get"){
       if(state.error)return {code:1,stderr:JSON.stringify({error:{kind:state.error}})};
       const snapshot=state.getSnapshot ? state.getSnapshot(shell) : shell;
       return {code:0,stdout:JSON.stringify(snapshot)};
     }
     if(args[0]==="label")for(const op of args.slice(2)){
       const [key,value]=op.split("=");if(value)shell.labels[key]=value;else delete shell.labels[key];
     }
     if(args[0]==="send" && state.waitSend) await state.waitSend;
     if(args[0]==="send" && ["/exit","/quit"].includes(args.at(-1))){
       if(state.refuse)return {code:1};
       shell.foreground={name:"zsh",cwd:"/project"};shell.status=null;
       state.afterExit?.();
     }else if(args[0]==="send"){
       if(args.at(-1).includes("--resume"))shell.foreground={name:"agy",pid:53,argv:["agy","--resume",session]};
       else shell.foreground={name:"codex",pid:52,argv:["codex"]};
       shell.status="idle";state.onStart?.();
     }
     return {code:0};
   }};
 const a=vm.runInNewContext(providerSource+part("const archiveKey =","function mergeArchive")+part("const CLI_KINDS =","// 启动前先把人设")+
   part("async function claudeUpdatePrompt","// 每次重试前重新核对终端")+part("function tabNameOf","// The sidebar")+"new (class {"+part("  rememberBotTab(","  // 检测新对话")+part("  sleepLost(k,","  async confirmSaved")+
   part("  async switchWake","  // 休眠对话的最后一来一回")+"})()",env);
 Object.assign(a,{friendsData:{friends:[{id:"demo",name:"演示"}]},cx0:cx,bornAt:Date.now(),modelsCfg:cfg,sleepReady:true,sleeping:[],archiveReady:true,archived:[],
   saveSleep(){state.disk=JSON.parse(JSON.stringify(this.sleeping))},archive(z){this.archived.unshift(z);this.saveArchive();return z},
   inRecycle:()=>false,saveArchive(){state.archive=JSON.parse(JSON.stringify(this.archived))},
   async confirmSaved(key,path,addr,id,h){if(!h || (h.phase==="pending" && !events.some(e=>e[0]==="archive")))events.push([key]);if(state.failSave===key)throw Error("save failed")},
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
     assert.equal(actions[0][0],"send");assert.match(actions[0][2],/agy --resume/);
     assert.equal(actions[1][2],"qq.resumed=42");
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
   assert.match(state.context,/第4页/);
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
   const task=state.context;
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
   assert.equal(tab.folder,"/project");assert.equal(tab.argv[2],"codex");assert.match(tab.argv[1],/^HUALUN_HANDOFF=/);assert.match(state.context,/第4页/);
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
   const inst=vm.runInNewContext(switchHelpers+"new (class { "+part("  sleepIdle(cx, switching=false)","  async switchWake")+" })()",env);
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
   const inst=vm.runInNewContext(switchHelpers+"new (class { "+part("  sleepIdle(cx, switching=false)","  async switchWake")+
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
   assert.equal(runs[0][1].argv[mode==="resume"?0:2],mode==="resume"?"agy":"codex");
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
   assert.match(state.context,/第4页/);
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

function activeSwitch(status="done"){
 const fixture=restart(), {a,state,shell,cx}=fixture;
 Object.assign(shell,{argv:["zsh","-lic","agy"],turn:14,status,status_ms:1,created_ms:100,
   foreground:{pid:77,name:"agy",argv:["agy"],cwd:"/project"}});
 const tick=async(switching=true)=>{
   a.sleepIdle(cx,switching);
   await state.pending;
   await state.pending; // 自动接班沿用点击唤醒的异步任务
 };
 return {...fixture,tick};
}
test("报错的置顶父窗口、当前聊天和登录阻塞原地自动接班，不抢焦点",async()=>{
 for(const mode of ["parent","view","auth","blocked"]){
   const {state,shell,events,runs,warnings,tick,a}=activeSwitch(mode==="auth"?{state:"blocked",kind:"auth"}:mode==="parent"?"error":mode==="blocked"?"blocked":"idle");
   if(mode==="parent"){
     shell.pinned=true;
     state.terms.push({state:"live",parent:shell.address,address:"t8",status:"working"});
     state.msgs=[{who:"me",text:"还剩两页"}];
   }else state.view=true;
   await tick(false);assert.equal(events.length,0);
   await tick();await tick();
   assert.deepEqual(warnings,[],mode);
   assert.equal(state.disk.length,0,mode);
   const sends=events.filter(e=>e[0]==="send");
   assert.equal(sends.length,2,mode);
   assert.equal(sends[0].includes("--force"),["auth","parent"].includes(mode));
   assert.equal(sends[0].at(-1),"/exit");assert.equal(sends[1][1],"t7");
   assert.match(sends[1][2],/codex/);assert.equal(runs.length,0);
   const prompts=events.filter(e=>e[0]==="prompt");
   assert.equal(prompts.length,1);assert.equal(prompts[0][1],"t7");
   if(mode==="parent"){
     assert.match(state.context,/还剩两页[\s\S]*尚未答复/);
     assert.equal(a.archived[0].pinned,true);
   }
 }
});
test("working 等下轮，普通置顶窗口可点开接班，真实拍板阻塞不强行确认",async()=>{
 const {state,shell,tick,events}=activeSwitch("working");
 shell.pinned=true;await tick();assert.equal(events.length,0);
 shell.status="done";await tick();assert.equal(state.disk.length,1);assert(state.disk[0].pinned);
 assert.equal(events.filter(e=>e[0]==="send").length,1);
 const b=activeSwitch({state:"blocked",kind:"approval"});
 b.state.view=b.state.refuse=true;await b.tick();
 assert(!b.events.flat().includes("--force"));assert(!b.state.read);assert(b.state.disk[0].exitPending);
});
test("不在侧栏主列表的子对话和群成员只在原地址切，保留父窗口、标签和只读沙箱",async()=>{
 for(const mode of ["child","edit","read","sandbox"]){
   const {state,shell,tick,events,runs,warnings}=activeSwitch();
   state.hidden=true;shell.parent="t5";
   if(mode==="read"||mode==="edit")Object.assign(shell.labels,{"qq.group":"讨论","qq.nick":"小齐","qq.mode":"host","qq.perm":mode});
   if(mode==="sandbox")shell.labels["qq.flags"]='["--read-only"]';
   await tick();
   assert.deepEqual(warnings,[],mode);assert.equal(runs.length,0);
   const label=events.find(e=>e[0]==="label");
   assert(!label.some(x=>/^qq\.(nick|group|mode|perm)=/.test(x)));
   const start=events.filter(e=>e[0]==="send").at(-1);
   assert.equal(start[1],"t7");
   assert.equal(start[2].includes("'--sandbox' 'read-only' '--ask-for-approval' 'never'"),["read","sandbox"].includes(mode));
   assert.match(state.context,/t5/);
 }
});
test("无底层 shell、只读目标不支持、原地址失效或权限变化时不冒名重开",async()=>{
 for(const mode of ["direct","unsupported","parent","perm","gone","reused"]){
   const {state,shell,tick,events,runs}=activeSwitch();
   shell.parent="t5";shell.labels["qq.perm"]="read";
   if(mode==="direct")shell.argv=["agy"];
   if(mode==="unsupported")state.route.gemini="claude";
   state.afterExit=()=>{
     if(mode==="parent")shell.parent="t6";
     if(mode==="perm")shell.labels["qq.perm"]="edit";
     if(mode==="gone"){state.terms=[];state.error="not_found"}
     if(mode==="reused")shell.created_ms++;
   };
   await tick();
   assert.equal(runs.length,0,mode);assert(!state.read,mode);
   assert.equal(events.filter(e=>e[0]==="send").length,["direct","unsupported"].includes(mode)?0:1,mode);
   assert(!events.some(e=>e[0]==="label"),mode);
 }
});
test("聊天窗原地换家后不用旧启动参数识别模型，同家仍保留恢复参数",()=>{
 const chat=fs.readFileSync(path.join(root,"mods/hualun-chat/main.js"),"utf8");
 const current=vm.runInNewContext(providerSource+chat.slice(chat.indexOf("function currentChatTerm"),chat.indexOf("\n}",chat.indexOf("function currentChatTerm"))+2)+"\ncurrentChatTerm");
 for(const [old,app] of [["agy","codex"],["codex","claude"],["pi","agy"]]){
   const g={argv:[old,"--resume","old"],status:{app}};
   assert.equal(current(g).argv.length,0);assert.equal(g.argv.length,3);
   g.status.app=old;assert.equal(current(g),g);
 }
});
test("自定义权限不能等价迁移时不退出，最后一问仍经过凭据和附件检查",async()=>{
 for(const args of [["--permission-mode","plan"],["--sandbox=workspace-write"],["--exclude-tools","edit,write"],["--disallowedTools","Write"]]){
   const {state,shell,tick,events}=activeSwitch();
   state.view=true;shell.foreground.argv.push(...args);
   await tick();assert(!events.some(e=>e[0]==="send"));assert.equal(state.disk.length,0);
 }
 for(const msg of [{text:"密码占位"},{text:"看图",media:[{}]}]){
   const {state,tick,events,warnings}=activeSwitch("error");
   state.view=true;state.msgs=[{who:"me",...msg}];
   await tick();assert.match(warnings[0].body,/凭据|附件/);
   assert(!events.some(e=>e[0]==="label"));assert.equal(state.disk.length,1);
 }
});

test("管家先发布路由，交接失败只提醒一次，不影响暂停和恢复",async()=>{
 const bg=fs.readFileSync(path.join(root,"mods/hualun-bg/main.js"),"utf8");
 const method=bg.slice(bg.indexOf("  switchModel(args"),bg.indexOf("  modelBar(pal"));
 for(const op of ["pause","resume"]){
   const events=[],notes=[],handover=["handover",op,"gemini","codex"];
   const routes=op==="pause"?{gemini:"codex"}:{};
   const inst=vm.runInNewContext("new (class {"+method+"})()",{
     home:()=>"/mock",notify:n=>notes.push(n),setShared:(_,v)=>events.push(v),
     exec:async(_,args)=>{
       events.push(args[0]);
       if(args[0]===op)return {code:0,stdout:JSON.stringify({providers:{},available:[],routes,handover})};
       assert.equal(inst.switchBusy,false);
       if(op==="resume")throw Error("SECRET");
       return {code:0,stdout:JSON.stringify({ok:false,warning:"定时任务清点失败"})};
     }
   });
   let task;
   const cx={notify(){},spawn:f=>{task=f(cx)}};
   inst.switchModel([op,"gemini",...(op==="pause"?["codex"]:[])],cx);await task;
   assert.equal(JSON.stringify(events),JSON.stringify([op,routes,"handover"]));
   assert.equal(JSON.stringify(inst.switchState.routes),JSON.stringify(routes));
   assert.equal(notes.length,1);assert.equal(notes[0].level,"warning");
   assert.match(notes[0].body,op==="pause"?/定时任务清点失败/:/未确认/);
   assert(!JSON.stringify(notes).includes("SECRET"));
 }
});

test("交接使用整段文字导出，保留早期问答，过滤工具和凭据", async()=>{
 const {a,state}=restart();
 state.msgs=Array.from({length:7},(_,i)=>[{who:"me",text:"问题"+i},{who:"ai",text:"回答"+i}]).flat();
 const z={agent:"agy",session:"fixture"};
 state.msgs[1].tools=[{type:"command",output:"不要传递"}];
 const turns=JSON.parse(await a.switchContext(z)).对话;
 assert.equal(state.mode,"switch-export");assert(!JSON.stringify(turns).includes("不要传递"));
 assert.equal(turns.length,14);assert.equal(turns[0].用户,"问题0");assert.equal(turns[13].回答,"回答6");
 state.msgs[4].media=[{}];await assert.rejects(a.switchContext(z),/附件/);delete state.msgs[4].media;
 state.msgs[4].text="凭据密码";await assert.rejects(a.switchContext(z),/凭据/);
 state.msgs[4].text="问题2";
 state.msgs.at(-1).text="首"+"长".repeat(15000)+"尾";
 const long=JSON.parse(await a.switchContext(z)).对话.at(-1).回答;
 assert(long.length===15002 && long.startsWith("首") && long.endsWith("尾"));
 state.msgs.at(-1).text="长".repeat(7500)+"Bearer "+"长".repeat(7500);
 await assert.rejects(a.switchContext(z),/凭据/);
});
test("交接文件真实权限为 0600，正文不经过任何子进程参数",async t=>{
 const home=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"handoff-perm-"));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const text="测试正文";
 const a=vm.runInNewContext("new (class {"+part("  async saveSwitchContext(","  async persistSwitch(")+"})()",{
   DATA:home,exec:async(cmd,args)=>{
     assert(!args.join(" ").includes(text));
     return {code:0,stdout:execFileSync(cmd,args,{encoding:"utf8"})};
   },writeTextFile:async(f,s)=>fs.writeFileSync(f,s),readTextFile:async f=>fs.readFileSync(f,"utf8")
 });
 const file=await a.saveSwitchContext(text),p=path.join(home,"model-switch-handover/context",file);
 assert.equal(fs.statSync(p).mode&0o777,0o600);
 assert.equal(fs.statSync(path.dirname(p)).mode&0o777,0o700);
 assert.equal(fs.readFileSync(p,"utf8"),text);
});
test("启动前已存待送，模拟重载接着送；收据须命中同一交接文件",async()=>{
 const {a,state,shell,events,cx}=restart();
 await a.reviveLost();
 let saved;
 state.onStart=()=>{saved=structuredClone(state.archive)};
 state.defer=true;
 await a.wake(a.sleeping[0],cx);await state.pending;
 assert.equal(saved[0].handoff.phase,"pending");assert(!JSON.stringify(saved).includes("第4页"));
 a.archived=saved;state.defer=false;
 a.continueHandoffs(cx);await state.pending;
 assert.equal(events.filter(e=>e[0]==="prompt").length,1);
 assert.equal(state.archive[0].handoff.phase,"checking");
 shell.labels["qq.agent"]="codex";shell.labels["qq.session"]="01234567-89ab-cdef-0123-000000001111";
 state.msgs=[{who:"me",text:"其他输入"}];
 a.continueHandoffs(cx);await state.pending;
 assert.equal(state.archive[0].handoff.phase,"checking");
 state.msgs=[{who:"me",text:events.find(e=>e[0]==="prompt")[2]}];
 a.continueHandoffs(cx);await state.pending;
 assert.equal(state.archive[0].handoff.phase,"sent");
 assert(!state.cleaned);
 state.msgs.push({who:"ai",text:"我会先读文件"});
 await a.checkSwitchReceipt(a.archived[0]);assert(!state.cleaned);
 state.msgs.push({who:"ai",text:"摘要。当前进度。"+JSON.parse(state.context).阅读回执});
 await a.checkSwitchReceipt(a.archived[0]);
 assert.deepEqual(state.cleaned,["turns-test.json"]);assert(state.archive[0].handoff.read);
 assert.equal(events.filter(e=>e[0]==="prompt").length,1);
});
test("发送结果不明重载后不盲发，显式确认才重试；地址被复用时不重试",async()=>{
 for(const reused of [false,true]){
   const {a,state,shell,events,cx}=restart();
   state.unknown=true;await a.reviveLost();await a.wake(a.sleeping[0],cx);await state.pending;
   a.archived=structuredClone(state.archive);const z=a.archived[0];
   assert.equal(z.handoff.phase,"sending");
   if(reused)shell.pid++;
   a.continueHandoffs(cx);await state.pending;
   a.switchAction(z,"retry",cx);await state.pending;
   assert.equal(events.filter(e=>e[0]==="prompt").length,1);
   state.unknown=false;
   a.switchAction(z,"retry",cx);await state.pending;
   assert.equal(events.filter(e=>e[0]==="prompt").length,reused?1:2);
 }
});
function legacySwitch(){
 const fixture=restart(),{a,state,shell}=fixture;
 const z={address:shell.address,session:shell.labels["qq.session"],agent:"agy",botId:"demo",cwd:"/project",
   created:100,shellPid:42,interrupted:true,link:"[null,null,null,null,null]",flags:["--model","demo"]};
 a.archived=[z];state.route={};
 shell.argv=["zsh","agy"];shell.labels={"qq.bot":"demo","revive.agent":"claude","revive.session":"01234567-89ab-cdef-0123-000000001111"};
 shell.foreground={name:"claude-real",pid:70,argv:["/mock/claude-real"],cwd:"/project"};
 shell.status={state:"idle",app:"claude-code",msg:"✔ Update installed · Restart to update"};shell.turn=0;
 state.msgs=[];
 state.terms.push(...Array.from({length:4},(_,i)=>({address:"tchild"+i,parent:shell.address,state:"live",argv:["agy"]})));
 return {...fixture,z};
}
test("旧版中断父窗空白或少量文字一次退回 Gemini，四个子窗口不动",async()=>{
 for(const small of [false,true]){
   const {a,state,shell,cx,events,runs,warnings,z}=legacySwitch();
   if(small){shell.turn=1;state.msgs=[{who:"me",text:"你好"},{who:"ai",text:"已收到"}]}
   assert.equal(a.switchRecord("t7"),z);
   a.switchAction(z,"back",cx);await state.pending;
   assert.equal(warnings.at(-1).title,"已退回原模型");
   const sends=events.filter(e=>e[0]==="send");
   assert.equal(sends.length,2);assert.equal(sends[0].at(-1),"/exit");
   assert(sends.every(e=>e.at(-2)==="t7"));assert.match(sends[1].at(-1),/'agy'.*'--resume'/);
   assert(sends[1].at(-1).includes(z.session));assert.equal(runs.length,0);
   assert.equal(z.handoff.phase,"returned");assert(!a.switchRecord("t7"));
   assert.equal(a.archived[0].agent,"claude");
 }
});
test("有内容先确认，工作中、地址复用、同号已运行、退出未核实均不启动原模型",async()=>{
 for(const mode of ["confirm","working","reused","duplicate","exit","changed"]){
   const {a,state,shell,cx,events,z}=legacySwitch();
   state.msgs=[{who:"me",text:"数据".repeat(200)}];shell.turn=7;
   if(mode==="working")shell.status.state="working";
   if(mode==="reused")shell.created_ms++;
   if(mode==="duplicate")state.terms.push({state:"live",address:"tOther",labels:{"qq.agent":"agy","qq.session":z.session}});
   if(mode==="exit")state.refuse=true;
   a.switchAction(z,"back",cx);await state.pending;
   assert(!events.some(e=>e[0]==="send"),mode);
   if(mode==="changed")shell.turn++;
   a.switchAction(z,"back",cx);await state.pending;
   assert.equal(events.some(e=>e[0]==="send"&&e.at(-1).includes("--resume")),mode==="confirm",mode);
 }
});
test("重启后的同一标签与交接标记可续送，标记或 Bot 变化时拒绝",async()=>{
 for(const reason of ["ok","marker","bot","tab"]){
   const {a,state,shell,cx,events}=restart();
   await a.reviveLost();state.defer=true;
   let saved;
   state.onStart=()=>{saved=structuredClone(state.archive)};
   await a.wake(a.sleeping[0],cx);await state.pending;
   a.archived=saved;shell.pid++;state.defer=false;
   if(reason==="marker")delete shell.labels["qq.handoff"];
   if(reason==="bot")shell.labels["qq.bot"]="other";
   if(reason==="tab")shell.labels["herdr.tab"]="new";
   a.continueHandoffs(cx);await state.pending;
   assert.equal(events.filter(e=>e[0]==="prompt").length,reason==="ok"?1:0,reason);
 }
});
test("新标签按唯一交接标记找回，不向同名窗口误发",async()=>{
 const {a,state,shell,cx,events,runs}=restart();
 await a.reviveLost();state.terms=[];state.error="not_found";
 await a.wake(a.sleeping[0],cx);await state.pending;
 const argv=runs[0][1].argv;
 Object.assign(shell,{address:"t8",argv,foreground:{name:"codex",argv:["codex"],pid:53},status:"idle"});
 shell.labels={"qq.bot":"demo"};state.error="";
 state.terms=[shell,{...shell,address:"t10"}];a.continueHandoffs(cx);await state.pending;
 assert(!events.some(e=>e[0]==="prompt"));
 state.terms.pop();a.continueHandoffs(cx);await state.pending;
 assert.equal(events.find(e=>e[0]==="prompt")[1],"t8");
 assert.equal(a.archived[0].handoff.addr,"t8");
});
test("旧窗口更新横幅可以退回，出现授权问题则保留接班模型",async()=>{
 for(const confirm of [false,true]){
   const {a,state,shell,z,cx,events}=legacySwitch();
   shell.status.state="blocked";
   state.screen="❯ \n✔ Update installed · Restart to update"+(confirm?"\nDo you allow?":"");
   a.switchAction(z,"back",cx);await state.pending;
   assert.equal(events.some(e=>e[0]==="send"&&e.at(-1).includes("--resume")),!confirm);
 }
});
test("侧栏展示退回和未送达重试，确认送达后隐藏重试",()=>{
 const labels=[],clicks={},calls=[];
 const el=()=>new Proxy({}, {get:(o,k)=>function(...args){
   if(k==="id")o.id=args[0];if(k==="on_click")clicks[o.id]=args[0];
   if(k==="child"&&typeof args[0]==="string")labels.push(args[0]);
   if(k==="when"&&args[0])args[1](this);
   return this;
 }});
 const inst=vm.runInNewContext("new (class {"+part("  switchBar(z,t)","  wake(z, cx)")+"})()",{
   h_flex:el,div:el,skc:x=>x,switchRoutes:()=>({}),switchSource:k=>k,archiveKey:z=>z.session});
 inst.switchAction=(_,act)=>calls.push(act);
 const z={agent:"agy",session:"demo",address:"t7",handoff:{file:"turns-test.json",addr:"t7",phase:"unknown"}};
 inst.switchBar(z,{});assert(labels.includes("已恢复 · 退回原模型"));assert(labels.includes("交接未确认 · 重试"));
 for(const action of ["retry","back"])clicks["switch-"+action+"-t7"](null,{stop_propagation(){}});
 assert.deepEqual(calls,["retry","back"]);
 labels.length=0;z.handoff.phase="sent";inst.switchBar(z,{});assert.deepEqual(labels,["已恢复 · 退回原模型"]);
});
test("新标签延迟出现，手动重试只恢复身份绑定，不另开第二个窗口",async()=>{
 const {a,state,shell,cx,events,runs}=restart();
 await a.reviveLost();state.terms=[];state.error="not_found";
 await a.wake(a.sleeping[0],cx);await state.pending;
 const z=a.archived[0];z.handoff.started=1;
 a.continueHandoffs(cx);await state.pending;
 assert.equal(z.handoff.phase,"retry");
 a.switchAction(z,"retry",cx);await state.pending;
 Object.assign(shell,{address:"t8",argv:runs[0][1].argv,foreground:{name:"codex",argv:["codex"],pid:53},status:"idle",labels:{}});
 state.error="";state.terms=[shell];a.continueHandoffs(cx);await state.pending;
 assert.equal(shell.labels["qq.bot"],"demo");
 assert.equal(runs.length,1);assert.equal(events.find(e=>e[0]==="prompt")[1],"t8");
});
test("归档里的老会话号不能冒充新一轮待送记录",async()=>{
 const saved={address:"t1",session:"id",handoff:{phase:"sent",file:"old.json"}};
 const a=vm.runInNewContext("new (class {"+part("  async confirmSaved(","  async switchWake")+"})()",{
   archiveText:async()=>JSON.stringify([saved])});
 await assert.rejects(a.confirmSaved("archive","mock","t1","id",{phase:"pending",file:"new.json"}),/未确认/);
 await a.confirmSaved("archive","mock","t1","id",saved.handoff);
});
test("可重试的失败保留文件，明确放弃或退回才清除",async()=>{
 for(const mode of ["abandon","back","failed-save"]){
   const {a,state,shell,cx}=restart();
   await a.reviveLost();state.defer=true;
   if(mode==="failed-save")state.failSave="archive";
   await a.wake(a.sleeping[0],cx);await state.pending;
   const z=a.archived[0];
   if(mode!=="failed-save"){
     assert(!state.cleaned);assert.equal(z.handoff.phase,"retry");
     shell.turn=0;
     a.switchAction(z,mode,cx);await state.pending;
     if(mode==="abandon"){
       assert(!state.cleaned);
       a.switchAction(z,mode,cx);await state.pending;
       assert.equal(z.handoff.phase,"abandoned");
     }else assert.equal(z.handoff.phase,"returned");
   }
   assert.deepEqual(state.cleaned,["turns-test.json"],mode);
 }
});

test("Grok 重启后的新 shell 不因旧启动参数丢失恢复记录", async()=>{
 for(const argv of [["grok","--resume","01234567-89ab-cdef-0123-123456789abc"],["zsh"]]){
  const {a,state,shell,events}=restart();
  shell.argv=argv; shell.foreground={name:"zsh",pid:999,cwd:"/project"};
  shell.labels={...shell.labels,"qq.agent":"grok","qq.pid":"7"};
  state.route={};
  await a.reviveLost();
  assert(events.some(e=>e[0]==="send" && e.at(-1).includes("grok")),JSON.stringify(argv));
 }
});


test("恢复使用最新会话和启动前进程，变动则不发送", async()=>{
 for(const mode of ["initial-session","final-session","final-pid","final-created"]){
  const {a,state,shell,events}=restart();
  shell.argv=["grok"];shell.foreground={name:"zsh",pid:999,cwd:"/project"};
  shell.labels={...shell.labels,"qq.agent":"grok","qq.pid":"7"};state.route={};let gets=0;
  state.getSnapshot=(g)=>{
    gets++;const clone=JSON.parse(JSON.stringify(g));
    if(mode==="initial-session" || (gets>=2 && mode==="final-session")) clone.labels["qq.session"]="22222222-2222-4333-8444-555555555555";
    if(gets>=2 && mode==="final-pid")clone.foreground.pid=1000;
    if(gets>=2 && mode==="final-created")clone.created_ms++;
    return clone;
  };
  await a.reviveLost();
  assert(!events.some(e=>e[0]==="send"),mode);
  assert(!a.recoveryReviewed?.has("t7"),mode);
 }
});


test("启动期只等待待恢复终端，普通空壳照常清理",async()=>{
 const start=agents.indexOf("      if (!this.sleepReady) return;",agents.indexOf("// 自动清理已退出"));
 const end=agents.indexOf("\n    });\n    cx.spawn",start);
 const keyStart=agents.indexOf("function recoveryKey("), keyEnd=agents.indexOf("\n// 接回命令",keyStart);
 const make=Function("env",`${agents.slice(keyStart,keyEnd)}
   const {terminals,agents,panes,spaces,shared,exec,dread,run,cliKindOf,switchSource,switchRoutes,focused,viewingAddrs}=env;
   return function(){${agents.slice(start,end)}}`);
 for(const mode of ["unreviewed","reviving","pending","reviewed","foreground-changed"]){
  const now=Date.now(), runs=[], reads={};let attempts=0;
  const candidate={address:"t1",state:"live",created_ms:now-30000,pid:7,argv:["grok"],foreground:{name:"zsh",pid:7},status:null,labels:{"qq.at":String(now-60000)}};
  const ordinary={address:"t2",state:"live",created_ms:now-30000,pid:8,argv:["codex"],foreground:{name:"zsh",pid:8},status:null,labels:{}};
  const external={address:"t3",state:"live",created_ms:now-30000,pid:9,argv:["claude"],foreground:{name:"zsh",pid:9},status:null,labels:{"revive.at":String(now-60000),"revive.shell":"9"}};
  const rec={agent:"grok",session:"11111111-2222-4333-8444-555555555555",cwd:"/tmp"};
  const externalRec={agent:"claude",session:"22222222-2222-4333-8444-555555555555",cwd:"/tmp"};
  const env={focused:()=>null,viewingAddrs:()=>new Set(),terminals:()=>[candidate,ordinary,external],agents:()=>[],panes:()=>[{terminal:"t1",tab:"a"},{terminal:"t2",tab:"b"},{terminal:"t3",tab:"c"}],spaces:()=>[{tabs:[{id:"a"},{id:"b"},{id:"c"}]}],shared:()=>null,
    exec:async(_c,args)=>{const id=args[1];reads[id]=(reads[id]||0)+1;const term=id==="t1"?candidate:id==="t3"?external:ordinary;return {stdout:JSON.stringify(mode==="foreground-changed"&&id==="t2"&&reads[id]>1?{...term,status:{state:"working"}}:term)}},dread:async()=>"[]",run:(...x)=>runs.push(x),cliKindOf:()=>"grok",switchSource:x=>x,switchRoutes:()=>({})};
  const view={sleepReady:true,sleeping:[],archived:[],reaping:new Set(),waking:new Map(),bornAt:now,reviving:mode==="reviving",recoveryRecord:async g=>g.address==="t1"?rec:g.address==="t3"?externalRec:null,reviveLost(){attempts++},sleepLost(){}};
  const reviewed=JSON.stringify([candidate.address,candidate.created_ms,candidate.pid,candidate.foreground.pid,rec.agent,rec.session,rec.cwd,Number(candidate.labels["qq.at"])]);
  if(mode==="pending"||mode==="reviewed")view.recoveryReviewed=new Map([["t1",reviewed]]);
  if(mode==="pending")view.recoveryPending=new Map([["t1",{key:reviewed,until:now+26000}]]);
  make(env).call(view);await new Promise(resolve=>setImmediate(resolve));
  assert.equal(runs.some(x=>x[0]==="tab.close"&&x[1].id==="b"),mode!=="foreground-changed");
  assert.equal(runs.some(x=>x[0]==="tab.close"&&x[1].id==="a"),mode==="reviewed");
  assert(!runs.some(x=>x[0]==="tab.close"&&x[1].id==="c"));
  assert.equal(attempts,["unreviewed","foreground-changed"].includes(mode)?1:0);
 }
});


test("DeepSeek 的精确会话证据用于三次恢复核验及暂停路由",async()=>{
 for(const paused of [false,true]){
  const {a,state,shell,events}=restart();
  shell.argv=["zsh"];shell.foreground={name:"zsh",pid:999,cwd:"/project"};
  shell.labels={"revive.agent":"claude","revive.session":"01234567-89ab-cdef-0123-123456789abc","revive.needs":"CLAUDE_CONFIG_DIR","revive.at":Date.now()-60000,"revive.cwd":"/project","herdr.tab":"old"};
  state.deepseekHit=true;state.route=paused?{ds:"codex"}:{};
  await a.reviveLost();
  if(paused){assert.equal(a.sleeping.length,1);assert.equal(a.sleeping[0].agent,"ds");assert(!events.some(e=>e[0]==="send"));}
  else assert(events.some(e=>e[0]==="send" && e.at(-1).includes("deepseek-code")));
 }
});


test("DeepSeek 证据在最终核验前消失时不续聊",async()=>{
 const {a,state,shell,events}=restart();
 shell.argv=["zsh"];shell.foreground={name:"zsh",pid:999,cwd:"/project"};
 shell.labels={"revive.agent":"claude","revive.session":"01234567-89ab-cdef-0123-123456789abc","revive.needs":"CLAUDE_CONFIG_DIR","revive.at":Date.now()-60000,"revive.cwd":"/project","herdr.tab":"old"};
 state.deepseekHit=true;state.deepseekDisappear=true;state.route={};
 await a.reviveLost();
 assert.equal(state.deepseekChecks,3);
 assert(!events.some(e=>e[0]==="send"));
 assert(!a.recoveryReviewed?.has("t7"));
});


test("恢复发送较慢时清理保护从发送结束后继续有效",async()=>{
 const {a,state,shell}=restart();shell.argv=["grok"];shell.foreground={name:"zsh",pid:999,cwd:"/project"};
 shell.labels={...shell.labels,"qq.agent":"grok","qq.pid":"7"};state.route={};
 let release;state.waitSend=new Promise(resolve=>release=resolve);
 const work=a.reviveLost();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(a.recoveryPending.get("t7").until,Number.MAX_SAFE_INTEGER);
 release();await work;
 assert(a.recoveryPending.get("t7").until>=Date.now()+25000);
});

test("最后一次异步恢复核验后重新检查焦点、分屏和工作区",async()=>{
 const start=agents.indexOf("      if (!this.sleepReady) return;",agents.indexOf("// 自动清理已退出"));
 const end=agents.indexOf("\n    });\n    cx.spawn",start);
 const ks=agents.indexOf("function recoveryKey("),ke=agents.indexOf("\n// 接回命令",ks);
 const make=Function("env",`${agents.slice(ks,ke)}
   const {terminals,agents,panes,spaces,shared,exec,dread,run,cliKindOf,switchSource,switchRoutes,focused,viewingAddrs}=env;
   return function(){${agents.slice(start,end)}}`);
 for(const mode of ["pane-focus","tab-focus","chat-focus","split","foreground","label-after-async","final-hc-changed","space-growth"]){
  const now=Date.now(),runs=[];let changed=false,calls=0,release,started;
  const entered=new Promise(resolve=>started=resolve),pause=new Promise(resolve=>release=resolve);
  const term={address:"t1",state:"live",created_ms:now-30000,pid:7,argv:["claude"],foreground:{name:"zsh",pid:7},status:null,labels:{"revive.at":String(now-60000)}};
  const rec={agent:"ds",ds:true,session:"11111111-2222-4333-8444-555555555555",cwd:"/tmp"};
  const env={terminals:()=>[changed&&mode==="foreground"?{...term,status:{state:"working"}}:changed&&mode==="label-after-async"?{...term,labels:{...term.labels,"qq.session":"changed"}}:term],agents:()=>[],
    panes:()=>[{terminal:"t1",tab:"a",focused:changed&&mode==="pane-focus"},...(changed&&mode==="split"?[{terminal:"t2",tab:"a"}]:[])],
    spaces:()=>[{id:"s",tabs:changed&&mode==="space-growth"?[{id:"a"},{id:"b"}]:[{id:"a"}]}],
    focused:()=>changed&&mode==="tab-focus"?{tab:"a"}:null,viewingAddrs:()=>new Set(changed&&mode==="chat-focus"?["t1"]:[]),shared:()=>null,
    exec:async()=>({stdout:JSON.stringify(changed&&mode==="final-hc-changed"?{...term,status:{state:"working"}}:term)}),dread:async()=>"[]",run:(...x)=>runs.push(x),cliKindOf:()=>"claude",switchSource:x=>x,switchRoutes:()=>({})};
  const view={sleepReady:true,sleeping:[],archived:[],reaping:new Set(),waking:new Map(),bornAt:now-600000,reviving:false,
    recoveryRecord:async()=>{calls++;if(calls===2){started();await pause;}return rec},reviveLost(){},sleepLost(){}};
  make(env).call(view);await entered;changed=true;release();await new Promise(resolve=>setImmediate(resolve));
  if(mode==="space-growth")assert.deepEqual(runs.map(x=>x[0]),["tab.close"]);
  else assert.deepEqual(runs,[],mode);
 }
});
