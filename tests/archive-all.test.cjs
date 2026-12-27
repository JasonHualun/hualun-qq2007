// 只执行插件选取的归档方法，终端、磁盘、界面、定时器均为内存替身。
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const providerSource = fs.readFileSync(__dirname + "/../scripts/provider-identity.js", "utf8").replace(/export /g, "");
const vm=require("node:vm");
const source=fs.readFileSync(process.env.ARCHIVE_SOURCE || __dirname+"/../mods/hualun-agents/main.js","utf8");
const part=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i+1); assert(i>=0 && j>i,a);return source.slice(i,j)};
const helpers=part("const archiveKey =", "// 只共享界面所需");
const code=providerSource+helpers+part("const CLI_KINDS =","// 启动前先把人设")+part("function tabNameOf","// The sidebar")+ "\nnew (class {"+
  part("  rememberBotTab(","  // 检测新对话")+
  part("  queueSave(key", "  // Gemini / Codex / Pi：查出会话号")+
  part("  async recoveryRecord(g)", "  // 未暂停的 Claude")+
  part("  sleepIdle(cx, switching=false)", "  async switchWake")+
  part("  wake(z, cx)", "  // 休眠对话的最后一来一回")+"})()";
const id=i=>"01234567-89ab-cdef-0123-"+String(i).padStart(12,"0");
function rec(i){return {agent:"codex",address:"t"+i,session:id(i),cwd:"/sample",title:"测试"+i}}
function term(i,extra={}){return {...rec(i),state:"live",status:"idle",argv:["codex"],turn:1,created_ms:i,status_ms:1,
  foreground:{name:"codex",pid:i+100,argv:["codex"]},labels:{"qq.agent":"codex","qq.session":id(i),"qq.cwd":"/sample"},...extra}}
function setup(terms=[],sleeping=[]){
  let task;
  const disk={history:"[]",sleep:JSON.stringify(sleeping)},runs=[],notes=[],shared={},gets={};
  const cx={spawn:f=>{task=f(cx)},notify(){}};
  const env={home:()=>"/mock",protected:[],guardRequests:[],checking:()=>false,agents:()=>terms.filter(x=>x.state==="live"&&x.status&&!x.hidden),terminals:()=>terms,
    panes:()=>terms.filter(x=>x.state==="live"&&!x.hidden).map(x=>({pane:"p"+x.address,tab:x.tab||x.address,terminal:x.address})),
    spaces:()=>[],viewingAddrs:()=>new Set(["t1"]),shared:key=>shared[key],setShared:(k,v)=>shared[k]=v,
    switchRoutes:()=>({}),switchSource:k=>k,notify:n=>notes.push(n),readTextFile:async path=>disk[path],
    atomicWrite:async(p,s)=>{disk[p]=s},writeTextFile:async(p,s,old)=>{assert.equal(old,disk[p]);disk[p]=s},
    exec:async(cmd,args)=>{
      if(cmd==="/mock/.local/bin/herdr-center"){
        assert.equal(args[0],"archive-guards");env.guardRequests.push(JSON.parse(args[1]));
        return {code:0,stdout:JSON.stringify({protected:env.protected})};
      }
      assert.equal(cmd,"hc");assert.equal(args[0],"get");
      const k=terms.find(x=>x.address===args[1]);gets[k.address]=(gets[k.address]||0)+1;
      return {code:0,stdout:JSON.stringify(k)};
    },
    run:(name,args)=>{
      runs.push([name,args]);
      if(name==="tab.new")return;
      const k=terms.find(x=>args.id===(x.tab||x.address)||args.pane==="p"+x.address||args.terminal===x.address);
      assert(JSON.parse(disk.history).some(z=>z.address===k.address));
      k.state="finished";
    }};
  const a=vm.runInNewContext(code,env);
  Object.assign(a,{sleepReady:true,archiveReady:true,sleeping,archived:[],archiveSnapshot:disk.history,archiveFile:"history",sleepFile:"sleep",
    grpPins:[],waking:new Map(),expectNew(){}});
  const step=async(method="advanceArchive")=>{a[method](cx);await task;await a.saveQ?.archive?.chain};
  return {a,step,disk,notes,runs,env,shared,cx,gets};
}
test("超过60条时保留最新条目和受保护的最老条目，跨来源同号不串，不带预览正文",async()=>{
  const {a,disk,shared,runs,cx,env}=setup();
  env.protected=[["codex",id(0)]];
  for(let i=0;i<80;i++) a.archive({...rec(i),ask:"private"});
  a.archive({...rec(0),agent:"claude"});
  a.archive(rec(79));
  await a.saveQ.archive.chain;
  assert(!disk.history.includes("private"));
  a.archived=await vm.runInNewContext(helpers+'mergeArchive([],JSON.parse(snapshot))',{snapshot:disk.history});
  assert.equal(a.archived.length,60);
  assert.equal(JSON.parse(disk.history).length,60);
  assert(!a.archived.some(z=>z.session===id(1)));
  assert(!JSON.stringify(env.guardRequests).includes("private"));
  for(const i of [79,0]){
    a.wakeActive=null;
    shared["hualun.archiveResume"]=rec(i);
    a.resumeArchived(cx);
    const [op,args]=runs.at(-1);
    assert.equal(op,"tab.new");
    assert(args.argv.includes(id(i)));
  }
  assert(a.archived.some(z=>z.session===id(0)&&z.agent==="claude"));
  assert(source.includes("arch.slice(page * 12, page * 12 + 12)"));
});
test("首次加载乱序77条按归档时间缩至60条，直接更新原索引",async()=>{
  const {a,env,disk}=setup();
  const rows=Array.from({length:77},(_,i)=>({...rec(i),at:(i*3)%77+1}));
  disk.history=a.archiveSnapshot=JSON.stringify(rows);
  a.archiveReady=false;
  a.loadArchive(rows);await a.saveQ.archive.chain;
  assert.equal(a.archived.length,60);
  assert.deepEqual(JSON.parse(disk.history).map(z=>z.at),Array.from({length:60},(_,i)=>77-i));
  assert.equal(env.guardRequests.length,1);
  assert.deepEqual(Object.keys(disk),["history","sleep"]);
});
test("重要对话、置顶及父子关联、唤醒中、交接未退回都保留，已退回可移出",async()=>{
  const terms=[term(2,{pinned:true}),term(3,{parent:"t2"}),term(4),term(5,{parent:"t4",pinned:true})];
  const {a,disk,env}=setup(terms,[{...rec(6),pinned:true}]);
  const rows=Array.from({length:77},(_,i)=>({...rec(i),at:i+1}));
  env.protected=[["codex",id(0)]];
  rows[1].pinned=true;a.grpPins=["t7"];
  a.archiveWakes=new Map([[rows[8],Date.now()]]);
  a.wakeChecks=new Set([JSON.stringify(["codex",id(9)])]);
  for (const [i,phase] of ["pending","sent","returning","abandoned","returned"].entries())
    rows[10+i].handoff={phase,addr:rows[10+i].address};
  Object.assign(rows[15],{created:1,shellPid:1,interrupted:true});
  Object.assign(rows[16],{created:1,shellPid:1,link:"[]"});
  a.loadArchive(rows);await a.saveQ.archive.chain;
  const kept=JSON.parse(disk.history).map(z=>z.session);
  assert.equal(kept.length,60);
  for(let i=0;i<17;i++)assert.equal(kept.includes(id(i)),i!==14,String(i));
  assert(!kept.includes(id(17)));assert(kept.includes(id(76)));
  assert(a.archived.includes(rows[8]));
});
test("保护项超过上限时不挤掉任何保护项，唤醒保护结束后重新整理",async()=>{
  const {a,disk}=setup();
  const rows=Array.from({length:63},(_,i)=>({...rec(i),at:i+1,pinned:i<60}));
  a.archiveWakes=new Map([[rows[60],Date.now()-61000]]);
  a.loadArchive(rows);await a.saveQ.archive.chain;
  assert.equal(JSON.parse(disk.history).length,61);
  a.finishArchiveWake([]);await a.saveQ.archive.chain;
  assert.equal(a.archived.length,60);assert(a.archived.every(z=>z.pinned));
});
test("保护清单无法核实或外部修改归档时不丢记录",async()=>{
  for(const failure of ["guard","write"]){
    const {a,env,disk,notes}=setup();
    const rows=Array.from({length:77},(_,i)=>({...rec(i),at:i+1}));
    disk.history=a.archiveSnapshot=JSON.stringify(rows);
    if(failure==="guard")env.exec=async()=>({code:1,stdout:"{}"});
    else disk.history="external";
    a.loadArchive(rows);await a.saveQ.archive.chain;
    assert.equal(a.archived.length,77);assert(notes.length);
    assert.equal(disk.history,failure==="guard"?JSON.stringify(rows):"external");
  }
});
test("核验期间新来的归档和刚开始唤醒的旧记录都不会被旧快照覆盖",async()=>{
  const {a,env,disk}=setup();
  const rows=Array.from({length:77},(_,i)=>({...rec(i),at:i+1}));
  const exec=env.exec;
  let first=true;
  env.exec=async(...args)=>{
    if(first){
      first=false;
      a.archiveWakes=new Map([[rows[0],Date.now()]]);
      a.archive(rec(100));
    }
    return exec(...args);
  };
  a.loadArchive(rows);
  await a.saveQ.archive.chain;
  await a.saveQ.archive.chain;
  const kept=JSON.parse(disk.history);
  assert.equal(kept.length,60);
  assert.equal(kept[0].session,id(100));
  assert.equal(kept.at(-1).session,id(0));
  assert(!kept.some(z=>z.session===id(1)));
});
test("归档过程中撤回临时记录不牺牲旧入口",async()=>{
  const t=term(90);
  const {a,disk,step,env}=setup([t]);
  const rows=Array.from({length:60},(_,i)=>({...rec(i),at:i+1}));
  disk.history=a.archiveSnapshot=JSON.stringify(rows);
  a.loadArchive(rows);
  const write=env.writeTextFile;
  env.writeTextFile=async(...args)=>{t.turn++;return write(...args)};
  await step("archiveAll");
  assert.deepEqual(JSON.parse(disk.history).map(z=>z.session).sort(),rows.map(z=>z.session).sort());
});
test("休眠、置顶、无编号、运行中、共享标签与新增会话",async()=>{
  const terms=[term(1),term(2,{pinned:true,tab:"pair"}),term(3,{tab:"pair"}),term(4,{status:"working"}),term(5,{labels:{}})];
  const {a,step,disk,notes,runs}=setup(terms,[rec(6),{...rec(7),session:null},{...rec(8),pinned:true}]);
  await step("archiveAll");
  assert.deepEqual(runs.map(([x])=>x),["pane.close","tab.close"]);
  assert.equal(runs[1][1].id,"t1");
  assert.deepEqual(JSON.parse(disk.sleep).map(z=>z.address),["t7","t8"]);
  terms.push(term(9));
  terms[3].status="done";
  await step();await step();
  assert.equal(a.archiveBatch,null);
  assert.match(notes.at(-1).body,/成功 4 .*等待 0 .*置顶保护 2 .*未完成 2/);
  assert.deepEqual(terms.filter(x=>x.state==="live").map(x=>x.address),["t2","t5","t9"]);
});
test("群置顶、子会话置顶、等待拍板、空闲后取消",async()=>{
  const terms=[term(1),term(2,{parent:"t1"}),term(3),term(4,{parent:"t3",pinned:true}),term(5)];
  const {a,step,runs,shared}=setup(terms);
  a.grpPins=["t1"];shared["hualun.codexQuestions"]={t5:{id:"test"}};
  await step("archiveAll");assert.equal(a.archiveBatch.pinned,4);
  assert.equal(a.archiveBatch.jobs.length,1);
  a.archiveBatch=null;delete shared["hualun.codexQuestions"];await step();
  assert.equal(runs.length,0);
});
test("归档期间存盘失败、任务变化、置顶及忙碌均不关窗口",async()=>{
  for(const state of ["write","turn","pin","busy","cancel"]){
    const t=term(1);
    const {a,step,env,runs,disk}=setup([t]);
    const write=env.writeTextFile;
    env.writeTextFile=async(...args)=>{
      if(state==="write") throw Error("fail");
      if(state==="turn")t.turn++;
      if(state==="pin")t.pinned=true;
      if(state==="busy")t.status="working";
      if(state==="cancel")a.archiveBatch=null;
      return write(...args);
    };
    await step("archiveAll");assert.equal(runs.length,0,state);assert.equal(disk.history,"[]",state);
  }
});
test("子会话先归档，父会话后关闭，无编号子会话阻止连带关闭",async()=>{
  for(const missing of [false,true]){
    const t=term(2,{parent:"t1",hidden:true});if(missing)t.labels={};
    const {step,runs}=setup([term(1),t]);
    await step("archiveAll");await step();await step();
    assert.deepEqual(runs.map(([op])=>op),missing?[]:["terminal.kill","tab.close"]);
  }
});
test("手动释放仅处理能恢复的空闲会话，保留正在看、置顶、忙碌及无编号",async()=>{
  const terms=[term(1),term(2),term(3,{status:"working"}),term(4,{pinned:true}),term(5,{labels:{}})];
  const {a,env,disk,cx}=setup(terms);
  let task;cx.spawn=f=>{task=f(cx)};
  const exec=env.exec,send=[];
  env.exec=async(cmd,args)=>{if(args[0]!=="send")return exec(cmd,args);send.push(args[1]);return {code:0}};
  a.sleepIdle(cx,false,true);await task;
  assert.deepEqual(send,["t2"]);assert.deepEqual(JSON.parse(disk.sleep).map(x=>x.address),["t2"]);
});
test("外部已修改归档清单时不覆盖，不关闭对话",async()=>{
 const {disk,step,runs}=setup([term(1)]);
 disk.history='[{"session":"external"}]';
 await step("archiveAll");assert.equal(runs.length,0);
 assert.equal(JSON.parse(disk.history)[0].session,"external");
});
test("原地唤醒在启动命令发出前标记实际终端，保留其他对话的计时",async()=>{
 const t=term(1,{status:null,foreground:{name:"zsh",pid:9}}),z=rec(1);
 const {a,cx,shared,env}=setup([t],[z]);
 shared["hualun.waking"]={t2:{at:10}};
 const exec=env.exec,events=[];
 env.exec=async(cmd,args)=>{
   if(args[0]==="get")return exec(cmd,args);
   if(args[0]==="send")events.push([args[1],shared["hualun.waking"]?.t1?.agent]);
   return {code:0};
 };
 a.showChat=addr=>events.push(addr);
 await a.wake(z,cx);
 assert.deepEqual(events,[["t1","codex"],"t1"]);
 assert.equal(shared["hualun.waking"].t2.at,10);
 assert.equal(shared["hualun.waking"].t1.created,t.created_ms);
 assert.equal(a.sleeping.length,1);
 t.status="idle";a.finishArchiveWake([t]);assert.equal(a.sleeping.length,0);
});
test("另开标签唤醒只认匹配的新地址，不标记复用的旧地址或同时启动的别家",()=>{
 const old=term(1),z={...rec(2),address:old.address,newTabOnly:true};
 const {a,cx,runs,shared}=setup([old],[z]);
 a.wake(z,cx);
 assert.equal(shared["hualun.waking"],undefined);
 const next=term(3,{argv:runs[0][1].argv}),other=term(4,{argv:["claude"]});
 a.bindBotTabs([old,next,other],new Map([["new",z.title],["other",z.title]]),
   [{terminal:next.address,tab:"new"},{terminal:other.address,tab:"other"}]);
 assert.deepEqual(Object.keys(shared["hualun.waking"]),["t3"]);
 assert.equal(shared["hualun.waking"].t3.session,z.session);
});
test("归档恢复仅在同一来源且同一会话上线后移除，重按不重复启动",async()=>{
 const terms=[];
 const {a,disk,cx,runs}=setup(terms);
 const z=rec(1);
 a.archived=[z];a.wake(z,cx);a.wake(z,cx);
 assert.equal(runs.length,1);a.finishArchiveWake([]);
 assert.equal(a.archived.length,1);
 terms.push(term(3));a.finishArchiveWake(terms);assert.equal(a.archived.length,1);
 terms.push(term(1));a.finishArchiveWake(terms);await a.saveQ.archive.chain;
 assert.equal(a.archived.length,0);assert.equal(disk.history,"[]");
});
test("连点两个休眠对话：排队逐个打开，上线后才移出休眠区",async()=>{
 const terms=[],z1=rec(1),z2=rec(2);
 const {a,cx,runs,disk}=setup(terms,[z1,z2]);
 a.wake(z1,cx);a.wake(z2,cx);a.wake(z2,cx);
 assert.equal(runs.length,1);assert.equal(a.sleeping.length,2);
 a.finishArchiveWake(terms);assert.equal(runs.length,1);
 terms.push(term(11,{labels:term(1).labels}));a.finishArchiveWake(terms);
 assert.deepEqual(a.sleeping.map(z=>z.address),["t2"]);
 assert.equal(runs.length,2);assert(runs[1][1].argv.includes(id(2)));
 terms.push(term(12,{labels:term(2).labels}));a.finishArchiveWake(terms);
 await a.saveQ.sleep.chain;
 assert.equal(a.sleeping.length,0);assert.equal(disk.sleep,"[]");assert.equal(a.archiveWakes.size,0);
});
test("唤醒没成功：60 秒后提示，入口仍在休眠区，可再点；前一个卡住不堵后一个",()=>{
 const terms=[],z1=rec(1),z2=rec(2);
 const {a,cx,runs,env,notes}=setup(terms,[z1,z2]);
 let now=100000;env.Date={now:()=>now};
 a.wake(z1,cx);a.wake(z2,cx);
 now+=8000;a.finishArchiveWake(terms);assert.equal(runs.length,2);
 now+=61000;a.finishArchiveWake(terms);
 assert.equal(a.sleeping.length,2);assert.equal(notes.length,2);assert.match(notes[0].title,/仍留在休眠区/);
 a.wake(z1,cx);assert.equal(runs.length,3);
});
test("唤醒途中重载过界面，同一会话已在新终端运行时清掉旧入口，刚睡下的不动",()=>{
 const t=term(11,{labels:term(1).labels}),same=term(2);
 const {a}=setup([t,same],[rec(1),rec(2)]);
 a.finishArchiveWake([t,same]);
 assert.deepEqual(a.sleeping.map(z=>z.address),["t2"]);
});
test("超出单次读取上限时从分块结果完整重建清单，保留中文和表情",async()=>{
 const rows=[{...rec(1),title:"项目🙂".repeat(190000)},rec(2)];
 const text=JSON.stringify(rows);
 const input=[...text];
 let calls=0;
 const env={readTextFile:async()=>{throw Error("too large")},exec:async(cmd,args)=>{
   assert.equal(cmd,"python3");calls++;
   const start=Number(args.at(-1));
   return {code:0,stdout:JSON.stringify(input.slice(start,start+256000).join(""))};
 }};
 const output=await vm.runInNewContext(helpers+'readListFile("file",archiveText)',env);
 assert.equal(output.length,2);assert.equal(output[0].title,rows[0].title);assert.equal(calls,3);
});
test("关闭命令异步完成，父会话等子会话真正退出后才处理，关闭只发一次",async()=>{
  const child=term(2,{parent:"t1",hidden:true}),parent=term(1);
  const {a,step,env,disk,notes}=setup([parent,child]);
  let now=100000;env.Date={now:()=>now};
  const calls=[];env.run=name=>calls.push(name);
  await step("archiveAll");
  for (const offset of [5000,5000,4900]){
    now+=offset;await step();assert.equal(a.archiveBatch.failed,0);
    assert.deepEqual(calls,["terminal.kill"]);
  }
  child.state="finished";await step();assert.deepEqual(calls,["terminal.kill","tab.close"]);
  parent.state="finished";await step();assert.equal(a.archiveBatch,null);
  assert.match(notes.at(-1).body,/成功 2 .*未完成 0/);
  assert.equal(JSON.parse(disk.history).length,2);
});
test("超过15秒仍未关闭，撤回本次标签、保留旧归档，取消等待仍检查已发出的关闭",async()=>{
 for (const cancel of [false,true]){
  const {a,step,env,disk,notes}=setup([term(1)]);
  const prior={...rec(1),title:"原有归档",at:100};
  a.archived=[prior];a.saveArchive();await a.saveQ.archive.chain;
  let now=20000,calls=0;env.Date={now:()=>now};env.run=()=>calls++;
  await step("archiveAll");if(cancel)a.cancelArchiveWait(a.archiveBatch);
  now+=5000;await step();assert.equal(a.archiveBatch.failed,0);assert.equal(a.archiveBatch.jobs.length,1);
  now+=10000;await step();assert.equal(a.archiveBatch,null);assert.equal(calls,1);
  assert.deepEqual(JSON.parse(disk.history),[prior]);assert.match(notes.at(-1).body,/成功 0 .*未完成 1/);
 }
});
test("子会话关闭超时，父会话保留，等待队列收尾",async()=>{
 const child=term(2,{parent:"t1",hidden:true}),parent=term(1);
 const {a,step,env,disk,notes}=setup([parent,child]);
 let now=100000;env.Date={now:()=>now};
 const calls=[];env.run=name=>calls.push(name);
 await step("archiveAll");now+=15000;await step();await step();
 assert.equal(a.archiveBatch,null);assert.deepEqual(calls,["terminal.kill"]);
 assert.equal(disk.history,"[]");assert.match(notes.at(-1).body,/未完成 2/);
});
test("忙碌时退回 shell、PID 变化或失去状态，旧轮询不能让普通客户端永久等待",async()=>{
 for(const type of ["shell","pid","stale","label"]){
   const t=term(1,{status:"working"});
   const {a,step,runs,disk}=setup([t]);a.pollState=new Map([["t1","idle"]]);
   await step("archiveAll");assert.equal(a.archiveBatch.jobs.length,1);
   if(type==="shell")t.foreground.name="/bin/-zsh";
   if(type==="pid")t.foreground.pid++;
   if(type==="stale")t.status=null;
   if(type==="label")t.labels["qq.pid"]="900";
   await step();assert.equal(a.archiveBatch,null,type);assert.equal(runs.length,0);assert.equal(disk.history,"[]");
 }
});
test("CodeBuddy 没有原生状态，按真实轮询状态等待和关闭",async()=>{
 const t=term(1,{argv:["codebuddy"],foreground:{name:"codebuddy",argv:["codebuddy"],pid:100},status:null});
 t.labels["qq.agent"]="codebuddy";
 const {a,step,runs}=setup([t]);a.pollState=new Map([["t1","working"]]);
 await step("archiveAll");assert.equal(a.archiveBatch.jobs.length,1);assert.equal(runs.length,0);
 a.pollState.set("t1","idle");await step();await step();assert.equal(a.archiveBatch,null);assert.equal(runs.length,1);
});
test("所有恢复入口在关闭确认期间拒绝同号恢复，已运行的同号会话也不能双开",async()=>{
 const t=term(1),terms=[t];
 const {a,step,env,cx,shared}=setup(terms);const calls=[];
 env.run=(name)=>calls.push(name);
 await step("archiveAll");const z=a.archived[0];
 shared["hualun.archiveResume"]=rec(1);a.resumeArchived(cx);
 a.wake({...z},cx);
 t.state="finished";a.wake(z,cx);
 assert.deepEqual(calls,["tab.close"]);
 await step();terms.push(term(2,{labels:{"qq.agent":"codex","qq.session":id(1)}}));
 a.wake(z,cx);assert.deepEqual(calls,["tab.close"]);
 terms[1].state="finished";a.wake(z,cx);a.wake({...z},cx);
 assert.deepEqual(calls,["tab.close","tab.new"]);
});
test("旧终端仍带标签时，只有核实前台为 shell 才允许恢复",async()=>{
 const t=term(1,{status:null});
 const {a,cx,runs}=setup([t]);const z=rec(1);
 a.archived=[z];await a.wake(z,cx);assert.equal(runs.length,0);
 t.foreground={name:"zsh",argv:["zsh"]};await a.wake(z,cx);
 assert.equal(runs.length,1);assert.equal(runs[0][0],"tab.new");
});
test("休眠清单回读或写入失败，恢复内存和磁盘，无法验证恢复时保留已写归档",async()=>{
 for(const type of ["write","stale","read","both"]){
  const z=rec(4);const {a,step,env,disk,notes}=setup([],[z]);
  const read=env.readTextFile,write=env.atomicWrite;
  let reads=0,writes=0;
  env.readTextFile=async path=>{
    if(path==="sleep"&&++reads===1){
      if(type==="stale")return JSON.stringify([z]);
      if(type==="read"||type==="both")throw Error("读失败");
    }
    return read(path);
  };
  env.atomicWrite=async(path,s)=>{
    if(path==="sleep"){
      writes++;
      if(type==="write"||type==="both"&&writes>1)throw Error("写失败");
    }
    return write(path,s);
  };
  await step("archiveAll");
  assert.equal(a.sleeping[0],z,type);
  assert.match(notes.at(-1).body,/成功 0 .*未完成 1/);
  const history=JSON.parse(disk.history),sleep=JSON.parse(disk.sleep);
  if(type==="both")assert.equal(history[0].session,z.session);
  else {assert.equal(history.length,0);assert.equal(sleep[0].session,z.session);}
 }
});
test("多层后代或后序分支置顶保护父级，不误伤其余无关分支",async()=>{
 const terms=[term(1),term(2,{parent:"t1"}),term(3,{parent:"t1"}),term(4,{parent:"t3",pinned:true})];
 const {a,step,runs,notes}=setup(terms);
 await step("archiveAll");await step();
 assert.equal(a.archiveBatch,null);assert.deepEqual(runs.map(([op,args])=>[op,args.id]),[["tab.close","t2"]]);
 assert.match(notes.at(-1).body,/成功 1 .*置顶保护 3 .*未完成 0/);
});
test("实时 get 第一次或复核时才看到置顶，归类为置顶并保护父级",async()=>{
 for(const at of [1,2]){
  const t=term(2,{parent:"t1"});
  const {a,step,runs,disk,env,notes}=setup([term(1),t]);
  const get=env.exec;let seen=0;
  env.exec=async(...args)=>{
    const r=await get(...args);
    if(++seen===at) r.stdout=JSON.stringify({...t,pinned:true});
    return r;
  };
  await step("archiveAll");await step();assert.equal(a.archiveBatch,null);
  assert.equal(runs.length,0);assert.equal(disk.history,"[]");assert.match(notes.at(-1).body,/置顶保护 2 .*未完成 0/);
 }
});
test("休眠 shell 正核验时同号批量归档不得抢先移除，身份失效后不再启动",async()=>{
 for(const replace of [false,true]){
   const t=term(1,{status:null,foreground:{name:"zsh",pid:4,argv:["zsh"]}}),z=rec(1);
   const {a,cx,step,disk,env,runs}=setup([t],[z]);
   let release;
   const gate=new Promise(resolve=>{release=resolve});
   env.exec=async(_cmd,args)=>{
     if(args[0]==="get"){await gate;return {code:0,stdout:JSON.stringify(t)};}
     throw Error("不应向真实终端发送");
   };
   let launched=0;a.wakeVerified=()=>{launched++};
   const pending=a.wake(z,cx);
   await step("archiveAll");
   assert.equal(a.archiveBatch,null);assert.equal(a.sleeping[0],z);assert.equal(disk.history,"[]");
   if(replace)a.sleeping=[{...z}];
   release();await pending;
   assert.equal(launched,replace?0:1);assert.equal(a.wakeChecks.size,0);assert.equal(runs.length,0);
 }
});
test("恢复中的会话与来自实时终端的同号副本互斥，其他来源不受影响",async()=>{
 for(const agent of ["codex","claude"]){
   const {a,step,runs}=setup([term(1)]);
   a.archiveWakes=new Map([[{...rec(1),agent},Date.now()]]);
   await step("archiveAll");
   assert.equal(runs.length,agent==="codex"?0:1);
 }
});

test("无编号入口只接回同一终端、同目录、有轮次的原会话",async()=>{
  const z={...rec(7),created:7,shellPid:9,session:null,switchFailed:true};
  const k=term(7,{pid:9,turn:0,foreground:{name:"zsh",pid:9}});
  const {a,disk}=setup([k],[z]);
  assert.equal(await a.recoverSleeper(z),false);
  k.turn=1;k.created_ms=8;
  assert.equal(await a.recoverSleeper(z),false);
  k.created_ms=7;
  assert.equal(await a.recoverSleeper(z),true);
  await a.saveQ.sleep.chain;
  assert.equal(JSON.parse(disk.sleep)[0].session,id(7));
});
