const {test}=require("node:test"), assert=require("node:assert/strict"),fs=require("node:fs");
const src=fs.readFileSync(process.env.BG_UI_SOURCE||__dirname+"/../mods/hualun-bg/main.js","utf8");
function mount(){
 const click={},labels={},calls=[],commands=[],cx={notify(){}},replies=[],texts=[];
 const el=()=>new Proxy({},{get:(t,k,o)=>(...args)=>{
   if(k==="id")t.id=args[0];
   if(k==="on_click"&&String(t.id).startsWith("ah-"))click[t.id]=()=>args[0](null,cx);
   if(k==="when"&&args[0])args[1](o);
   if(k==="child"&&typeof args[0]==="string")texts.push(args[0]);
   return o;
 }});
 const View=Function("div","h_flex","v_flex","Input","notify","home","exec","fmtMem","run",
  "return class {"+src.slice(src.indexOf("  archiveHome("),src.indexOf("  render(cx) {"))+"}")(el,el,el,{new:el},()=>{},()=>"/mock",
  async (bin,args)=>{calls.push(args);return{code:0,stdout:JSON.stringify(replies.shift())}},String,cmd=>commands.push(cmd));
 const v=new View();
 Object.assign(v,{center:"history",query:{term:"",page:0},selected:new Set(),findCenter:{value:()=>"",set_value(){}},
 renderChip:(p,id,l,on,fn)=>{click[id]=()=>fn(null,cx);labels[id]=l;return el()}});
 const draw=()=>{for(const k in click)delete click[k];for(const k in labels)delete labels[k];texts.length=0;v.renderCenter({});};
 return {v,cx,calls,commands,replies,labels,texts,click,draw,tap:id=>{draw();if(["history","recycle","projects"].includes(id))return v.switchCenter(id,cx);return click["center-"+id]()}};
}
test("选择只覆盖当前页允许项，确认之前不发动作",async()=>{
 const {v,calls,replies,tap}=mount();
 v.centerData={rows:[{key:"a",can:true,size:3},{key:"b",can:false,size:5}]};
 tap("select");assert.deepEqual([...v.selected],["a"]);
 tap("apply");assert.equal(calls.length,0);
 replies.push({id:"job1"});await tap("apply");
 // 批量移入回收站交给后台任务，界面只启动并显示进度
 assert.deepEqual(calls[0],["job-start","put","a"]);assert.equal(v.selected.size,0);
 assert.equal(v.job.kind,"put");
});
test("项目按完整目录筛选，回收站不继承勾选",async()=>{
 const {v,calls,replies,tap}=mount();v.center="projects";
 v.centerData={rows:[{key:"1",title:"项目",source:"test",path:"/foo/项目",detail:[]}]};
 replies.push({rows:[]});await tap("ctx1");
 assert.equal(JSON.parse(calls[0][1]).project,"/foo/项目");
 v.selected.add("x");replies.push({rows:[]});await tap("recycle");
 assert.equal(v.selected.size,0);assert.equal(v.query.project,"");
});
test("自定义天数、保护单条不误用原勾选、解除保护",async()=>{
 const {v,calls,commands,replies,tap}=mount();
 v.ageCenter={value:()=>"47",set_value(){}};
 const item={key:"x",guard:"stable",can:true,size:8};
 replies.push({rows:[item]});
 await tap("customDays");
 assert.equal(JSON.parse(calls[0][1]).days,47);
 v.selected.add("other");
 replies.push({done:1,skipped:0},{rows:[{...item,manual:true,can:false}]});
 await tap("guardx");
 assert.deepEqual(calls[1],["protect","stable"]);
 assert.equal(v.selected.size,0);
 tap("select");assert.equal(v.selected.size,0);
 replies.push({done:1,skipped:0},{rows:[]});
 await tap("guardx");
 assert.deepEqual(calls[3],["unprotect","stable"]);
 assert.deepEqual(commands,["hualun-agents.archive_refresh"]);
 v.ageCenter.value=()=>"-2";await tap("customDays");assert.equal(calls.length,5);
});
test("未改筛选不跳页，回写实际天数，保护后仅保留仍可操作的勾选",async()=>{
 const {v,replies,tap,calls}=mount();
 v.query.page=2;v.query.days=47;
 let shown="18";v.ageCenter={value:()=>shown,set_value:x=>shown=x};
 const a={key:"a",guard:"A",can:true},b={key:"b",guard:"B",can:true};
 v.centerData={rows:[a,b]};v.selected=new Set(["a","b"]);
 replies.push({done:1,skipped:0},{page:2,rows:[{...a,manual:true,can:false},b]});
 await tap("guarda");assert.deepEqual([...v.selected],["b"]);assert.equal(shown,"47");
 replies.push({page:2,rows:[b]});await tap("find");
 assert.equal(JSON.parse(calls.at(-1)[1]).page,2);
 replies.push({page:0,rows:[]});await tap("age90");
 assert.equal(JSON.parse(calls.at(-1)[1]).page,0);assert.equal(shown,"90");
});
test("默认筛选第二页切换标签后从第一页开始",async()=>{
 const {v,tap,calls,replies}=mount();
 v.query={page:1,term:"",days:0,project:"",source:"",only:false,protectedOnly:false,old:false};
 for(const tab of ["recycle","history"]){
   v.query.page=1;
   replies.push({rows:[]});await tap(tab);assert.equal(JSON.parse(calls.at(-1)[1]).page,0);
 }
});

test("状态筛选沿用项目和来源，重新分页，清空旧选择",async()=>{
 const {v,tap,calls,replies}=mount();
 Object.assign(v.query,{page:3,group:"p",view:"project",source:"Codex"});
 v.selected.add("prior");
 replies.push({rows:[],statusCounts:{"休眠":1}});
 await tap("status-休眠");
 let q=JSON.parse(calls[0][1]);
 assert.equal(q.status,"休眠");assert.equal(q.index,"read");assert.equal(q.page,0);
 assert.equal(q.group,"p");assert.equal(q.source,"Codex");assert.equal(v.selected.size,0);
 replies.push({rows:[]});await tap("status-all");
 assert.equal(JSON.parse(calls[1][1]).status,"");
});
test("先展示快照再刷新，更新失败时保留快照并禁止回收",async()=>{
 const {v,cx,calls,replies}=mount(),seen=[];
 cx.notify=()=>seen.push(v.centerData?.total);
 v.query.view="project";
 replies.push({rows:[],total:12,groups:[]},{rows:[],total:15,groups:[]});
 await v.loadCenter(cx,{},null,null,true);
 assert.deepEqual(calls.map(c=>JSON.parse(c[1]).index),["peek","refresh"]);
 assert(seen.includes(12));assert.equal(v.centerData.total,15);
 v.centerData=null;
 replies.push({rows:[],total:15,groups:[]},{error:"no"});
 await v.loadCenter(cx,{},null,null,true);
 assert.equal(v.centerData.total,15);assert.match(v.centerError,/更新失败/);
});

test("异步读完使用任务自己的上下文通知重绘",async()=>{
 const {v,cx,replies}=mount();
 let redraws=0, sync=0, inCallback=true;
 cx.notify=()=>{assert(inCallback);sync++};
 cx.spawn=async task=>{inCallback=false;await task({notify(){redraws++}})};
 replies.push({rows:[],total:3},{rows:[],total:6});
 await v.loadCenter(cx,{},null,null,true);
 assert.equal(sync,1);assert.equal(redraws,2);assert.equal(v.centerData.total,6);
});

test("切视图重置可回收和保护筛选，首屏折叠次级筛选且带条件也可收起清除",async()=>{
 const {v,calls,replies,labels,tap}=mount();
 Object.assign(v.query,{view:"project",group:"",only:true,protectedOnly:true,days:0,source:"",old:false});
 v.centerData={rows:[],groups:[{key:"g1",title:"未匹配项目",count:2,size:10,days:1,available:0,states:{"历史":2}}]};
 assert.throws(()=>tap("age90"));
 tap("more");
 replies.push({rows:[],groups:[]});
 await tap("age90");
 assert.equal(JSON.parse(calls[0][1]).days,90);
 Object.assign(v.query,{source:"Codex",old:true});
 tap("more");
 assert.throws(()=>tap("age90"));
 assert.equal(labels["center-more"],"筛选 · Codex · 90天前 · 最早优先");
 replies.push({rows:[],groups:[]});
 await tap("clear-extra");
 const cleared=JSON.parse(calls[1][1]);
 assert.equal(cleared.source,"");assert.equal(cleared.days,0);assert.equal(cleared.old,false);
 replies.push({rows:[],groups:[]});
 await tap("viewagent");
 const q=JSON.parse(calls[2][1]);
 assert.equal(q.view,"agent");assert.equal(q.only,false);assert.equal(q.protectedOnly,false);
});

 test("项目页自动分类与展开项建议转长期独立操作，保留建议清理",async()=>{
 const {v,calls,replies,texts,click,draw,tap}=mount();v.center="projects";
 v.centerData={rows:[
   {key:"k1",title:"老项目",source:"test",path:"/mock/a",category:"未分类",activity:"近期活跃",activityReason:"3天前有活动",activityDays:3,hint:"建议转长期",review:false,detail:[]},
   {key:"k2",title:"空目录",source:"test",path:"/mock/b",category:"未分类",activity:"建议清理",activityReason:"空目录 · 无关联对话",activityDays:null,hint:"",review:true,reviewKind:"empty",detail:[]},
 ]};
 draw();
 assert.equal(click["center-cat未分类"],undefined);
 assert(!texts.includes("未分类"));
 tap("cat建议清理");assert.equal(v.projectType,"建议清理");
 tap("cat近期活跃");assert.equal(v.projectType,"近期活跃");
 v.expanded="k1";
 replies.push({done:1,skipped:0},{rows:[]});
 await tap("promotek1");
 assert.deepEqual(calls[0],["classify","k1","长期项目"]);
});

test("项目页建议清理兼容缺activity旧数据，区分空目录与闲置依据天数，候选不提示转长期，区分无记录与日期未知且无删除入口",()=>{
 const {v,labels,texts,click,draw,tap}=mount();v.center="projects";
 v.centerData={rows:[
   {key:"e1",title:"空项目",source:"test",path:"/mock/empty",category:"未分类",count:0,days:null,unknownDate:false,
    hint:"",review:true,reviewKind:"empty",reviewReason:"空目录 · 无关联对话",detail:[]},
   {key:"i1",title:"老闲置",source:"test",path:"/mock/idle",category:"未分类",count:2,days:75,recent:"Claude",fileDays:62,unknownDate:false,
    hint:"建议转长期",review:true,reviewKind:"idle",reviewReason:"对话 75 天前 · 文件 62 天无改动",detail:[]},
   {key:"u1",title:"缺日期项目",source:"test",path:"/mock/unk",category:"未分类",count:1,days:null,unknownDate:true,
    hint:"",review:false,reviewKind:"",reviewReason:"",detail:[]},
   {key:"n1",title:"无记录项目",source:"test",path:"/mock/none",category:"未分类",count:0,days:null,unknownDate:false,
    hint:"",review:false,reviewKind:"",reviewReason:"",detail:[]},
 ]};
 draw();
 assert.equal(labels["center-cat全部项目"]||labels["center-cat"],"全部项目 4");
 assert.equal(labels["center-cat建议清理"],"建议清理 2");
 assert.equal(labels["center-cat待核实"],"待核实 2");
 assert(texts.includes("关联对话日期未知"));
 assert(texts.includes("无关联对话"));
 assert.equal(click["center-apply"],undefined);
 assert.equal(click["center-put"],undefined);

 tap("cat建议清理");
 v.expanded="i1";
 draw();
 assert(texts.some(t=>t.includes("空目录 · 无关联对话")));
 assert(texts.some(t=>t.includes("对话 75 天前 · 文件 62 天无改动")));
 assert(texts.some(t=>t.includes("仅作候选提示")));
 assert(!texts.includes("关联对话日期未知"));
 assert.equal(click["center-promotei1"],undefined);

 v.expanded="e1";
 draw();
 assert(texts.some(t=>t.includes("目录为空，未找到关联对话")));
});

test("项目页四组互斥自动分类计数过滤、手动标签独立筛选与取消标记、搜索回归",async()=>{
 const {v,calls,replies,labels,texts,click,draw,tap}=mount();v.center="projects";
 v.centerData={rows:[
   {key:"a1",title:"活跃A",source:"test",path:"/mock/a1",category:"长期项目",activity:"近期活跃",activityReason:"2天前有改动",activityDays:2,count:3,days:2,recent:"Claude",detail:[]},
   {key:"s1",title:"闲置S",source:"test",path:"/mock/s1",category:"临时项目",activity:"暂时闲置",activityReason:"45天未活动",activityDays:45,count:1,days:45,recent:"Codex",detail:[]},
   {key:"w1",title:"核实W",source:"test",path:"/mock/w1",category:"未分类",activity:"待核实",activityReason:"Git有未提交改动",activityDays:0,count:1,days:70,recent:"Claude",detail:[]},
   {key:"c1",title:"清理C",source:"test",path:"/mock/c1",category:"未分类",activity:"建议清理",activityReason:"满60天无改动",activityDays:65,count:1,days:70,recent:"Claude",review:true,reviewKind:"idle",reviewReason:"满60天无改动",detail:[]},
   {key:"l1",title:"旧缺字段待核",source:"test",path:"/mock/l1",category:"未分类",review:false,detail:[]},
   {key:"l2",title:"旧缺字段清理",source:"test",path:"/mock/l2",category:"未分类",review:true,reviewKind:"empty",detail:[]},
 ]};
 draw();
 assert.equal(labels["center-cat"],"全部项目 6");
 assert.equal(labels["center-cat近期活跃"],"近期活跃 1");
 assert.equal(labels["center-cat暂时闲置"],"暂时闲置 1");
 assert.equal(labels["center-cat待核实"],"待核实 2");
 assert.equal(labels["center-cat建议清理"],"建议清理 2");
 assert.equal(labels["center-tag长期项目"],"长期项目 1");
 assert.equal(labels["center-tag临时项目"],"临时项目 1");
 assert(!texts.includes("未分类"));

 // 四组互斥筛选
 tap("cat暂时闲置");draw();
 assert(texts.some(t=>t.includes("闲置S")));
 assert(!texts.some(t=>t.includes("活跃A")));
 tap("cat待核实");draw();
 assert(texts.some(t=>t.includes("核实W")));
 assert(texts.some(t=>t.includes("旧缺字段待核")));
 assert(!texts.some(t=>t.includes("清理C")));
 tap("cat");

 // 手动标签独立筛选与取消
 tap("tag长期项目");draw();
 assert.equal(labels["center-cat"],"全部项目 1");
 assert.equal(labels["center-cat近期活跃"],"近期活跃 1");
 assert(texts.some(t=>t.includes("活跃A")));
 assert(!texts.some(t=>t.includes("闲置S")));
 tap("tag长期项目");draw();
 assert.equal(labels["center-cat"],"全部项目 6");

 // 展开有标签项可取消标记（后台提交 未分类），无标签项不显示取消标记
 v.expanded="a1";draw();
 assert.equal(labels["center-typea1未分类"],"取消标记");
 replies.push({done:1,skipped:0},{rows:[]});
 await tap("typea1未分类");
 assert.deepEqual(calls[0],["classify","a1","未分类"]);

 // 无手动标签时不出现标签筛选芯片
 v.centerData={rows:[
   {key:"w1",title:"核实W",source:"test",path:"/mock/w1",category:"未分类",activity:"待核实",activityReason:"Git有未提交改动",detail:[]},
 ]};
 v.expanded="w1";draw();
 assert.equal(click["center-tag长期项目"],undefined);
 assert.equal(click["center-tag临时项目"],undefined);
 assert.equal(click["center-typew1未分类"],undefined);

 // 搜索回归：按依据筛选同步更新计数
 v.query.term="未提交";draw();
 assert.equal(labels["center-cat"],"全部项目 1");
 assert.equal(labels["center-cat待核实"],"待核实 1");
 v.query.term="不存在的关键词";draw();
 assert.equal(labels["center-cat"],"全部项目 0");
});

test("项目清理清单只检查不删除，展示完整字段，blocked不可确认，取消失效、错误必显、确认后刷新",async()=>{
 const {v,cx,calls,replies,texts,click,draw,tap}=mount();v.center="projects";
 v.centerData={rows:[
   {key:"p1",title:"旧项目A",source:"test",path:"/mock/proj-a",category:"未分类",count:2,days:80,review:true,reviewKind:"idle",detail:[]},
 ]};
 replies.push({
   id:"plan-1",title:"旧项目A",path:"/mock/proj-a",state:"blocked",
   remove:["项目目录 /mock/proj-a","独占定时任务 job-a"],
   keep:["共享 Skill skill-x"],
   blocks:["Git 有未提交改动"],
   note:"需先处理未提交改动",scope:"项目目录与本机定时/配置"
 });
 await tap("cleanp1");
 assert.deepEqual(calls[0],["clean-plan","p1"]);
 assert.equal(calls.length,1);
 draw();
 assert(texts.some(t=>t.includes("旧项目A")));
 assert(texts.some(t=>t.includes("/mock/proj-a")));
 assert(texts.some(t=>t.includes("独占定时任务 job-a")));
 assert(texts.some(t=>t.includes("共享 Skill skill-x")));
 assert(texts.some(t=>t.includes("Git 有未提交改动")));
 assert(texts.some(t=>t.includes("需先处理未提交改动")));
 assert(texts.some(t=>t.includes("项目目录与本机定时/配置")));
 assert(texts.includes("随项目回收"));
 assert(texts.includes("保留在原处"));
 assert.equal(click["center-clean-apply"],undefined);
 await v.applyCleanPlan(cx);
 assert.equal(calls.length,1);

 // 取消失败必须显示错误
 replies.push({error:"取消失败：计划锁定中"});
 await tap("clean-cancel");
 assert.deepEqual(calls[1],["clean-cancel","plan-1"]);
 draw();
 assert(texts.some(t=>t.includes("取消失败：计划锁定中")));

 // 取消成功后关闭清单并刷新项目列表
 replies.push({done:1,message:"本次计划已失效"},{rows:v.centerData.rows});
 await tap("clean-cancel");
 assert.deepEqual(calls[2],["clean-cancel","plan-1"]);
 assert.equal(calls[3][0],"projects");
 assert.equal(v.cleanOpen,false);

 // ready 状态：apply 失败显示错误，成功后刷新项目列表
 replies.push({
   id:"plan-2",title:"旧项目A",path:"/mock/proj-a",state:"ready",
   remove:["项目目录 /mock/proj-a"],keep:[],blocks:[],note:"检查通过",scope:"标准范围"
 });
 await tap("cleanp1");
 draw();
 assert(click["center-clean-apply"]);
 // 执行清理交给后台任务；关掉管家也继续，结束后刷新项目列表
 replies.push({id:"job-a"});
 await tap("clean-apply");
 assert.deepEqual(calls[5],["job-start","clean-apply","plan-2"]);
 assert.equal(v.cleanOpen,false);
 assert.equal(v.job.kind,"clean-apply");
 replies.push({},{rows:[]});
 await v.applyJobs([{id:"job-a",kind:"clean-apply",status:"done",message:"已移入回收站"}],{notify(){}});
 assert.deepEqual(calls[6],["job-ack"]);
 assert.equal(calls[7][0],"projects");
 assert.equal(v.job,null);
});

test("复杂项目自动轮询用cx.spawn上下文更新意见，无分析按钮、不默认确认，防重复启动与切页/迟到响应",async()=>{
 const {v,cx,calls,replies,texts,click,draw,tap}=mount();v.center="projects";
 let redraws=0,syncCalls=0,inSync=true;
 cx.notify=()=>{assert(inSync);syncCalls++;};
 cx.spawn=async task=>{inSync=false;const out=await task({notify(){redraws++;}});inSync=true;return out;};
 const gates=[];
 v.cleanWait=()=>new Promise(r=>gates.push(r));
 v.centerData={rows:[
   {key:"p1",title:"复杂项目",source:"test",path:"/mock/complex",category:"未分类",count:1,days:90,detail:[]},
   {key:"p2",title:"项目二",source:"test",path:"/mock/p2",category:"未分类",count:1,days:90,detail:[]},
 ]};
 replies.push(
   {id:"plan-c",title:"复杂项目",path:"/mock/complex",state:"analyzing",remove:["目录"],keep:[],blocks:[],note:"等待冷少分析",scope:"全量"},
   {id:"plan-c",title:"复杂项目",path:"/mock/complex",state:"ready",remove:["目录"],keep:["共享配置"],blocks:[],note:"冷少意见：可安全移入回收站",scope:"全量"}
 );
 const p=tap("cleanp1");
 while(!gates.length) await new Promise(r=>setImmediate(r));
 draw();
 assert(texts.some(t=>t.includes("冷少自动分析")));
 assert(!texts.some(t=>t.includes("让Agent分析")||t.includes("让 Agent 分析")));
 assert.equal(click["center-clean-apply"],undefined);
 // 同一计划重复调用 pollCleanStatus 不会重复启动
 await v.pollCleanStatus({notify(){}},v.cleanSeq,"plan-c");
 assert.equal(gates.length,1);

 gates.shift()();
 await p;
 assert.deepEqual(calls,[["clean-plan","p1"],["clean-status","plan-c"]]);
 assert.equal(syncCalls,1);
 assert(redraws>=2);
 draw();
 assert(texts.some(t=>t.includes("冷少意见：可安全移入回收站")));
 assert(click["center-clean-apply"]);
 // 不会默认执行确认清理
 assert.equal(calls.length,2);

 // 轮询中切页：终止轮询且丢弃迟到响应，不污染状态
 replies.push(
   {id:"plan-d",title:"项目二",path:"/mock/p2",state:"analyzing",remove:[],keep:[],blocks:[],note:"分析中",scope:"范围"},
   {rows:[]},{rows:[]}
 );
 v.cleanOpen=false;v.cleanPlan=null;
 const p2=tap("cleanp2");
 while(!gates.length) await new Promise(r=>setImmediate(r));
 inSync=true;
 await tap("history");
 assert.equal(v.center,"history");
 assert.equal(v.cleanOpen,false);
 gates.shift()();
 await p2;
 assert.equal(calls.filter(c=>c[0]==="clean-status"&&c[1]==="plan-d").length,0);
 assert.equal(v.cleanPlan,null);

 // 防点击串项目：项目一 analyzing 期间触发项目二，项目一迟到轮询不覆盖项目二
 v.center="projects";v.centerData={rows:[
   {key:"p1",title:"项目一",source:"test",path:"/mock/p1",category:"未分类",detail:[]},
   {key:"p2",title:"项目二",source:"test",path:"/mock/p2",category:"未分类",detail:[]},
 ]};
 replies.push(
   {id:"plan-x1",title:"项目一",path:"/mock/p1",state:"analyzing",remove:[],keep:[],blocks:[],note:"分析1",scope:"s"},
   {id:"plan-x2",title:"项目二",path:"/mock/p2",state:"ready",remove:["目录2"],keep:[],blocks:[],note:"就绪2",scope:"s"}
 );
 inSync=true;
 const pA=v.startCleanPlan(v.centerData.rows[0],cx);
 while(!gates.length) await new Promise(r=>setImmediate(r));
 inSync=true;
 await v.startCleanPlan(v.centerData.rows[1],cx);
 gates.shift()();
 await pA;
 assert.equal(v.cleanPlan.id,"plan-x2");
 assert.equal(v.cleanPlan.title,"项目二");
});

test("项目清单显示专属、共享、待核实项，阻塞或审查未完成禁止确认",async()=>{
 const {v,cx,calls,click,draw,texts}=mount();
 v.center="projects";v.cleanOpen=true;
 v.cleanPlan={id:"bundle",title:"项目",state:"ready",path:"/mock/p",remove:["专属聊天 · Pi · 2 条","归档聊天 · Claude · 1 条","日志 A"],keep:["共享文件 B"],pending:["外部文件 C"],blocks:[]};
 draw();
 for (const t of ["随项目回收","专属聊天","归档聊天","日志 A","共享文件 B","外部文件 C"])assert(texts.some(s=>s.includes(t)));
 assert(!texts.some(t=>t.includes("关联对话将保留")));
 assert.equal(click["center-clean-apply"],undefined);
 await v.applyCleanPlan(cx);
 v.cleanPlan.pending=[];v.cleanPlan.blocks=["保护状态变化"];draw();
 assert.equal(click["center-clean-apply"],undefined);
 await v.applyCleanPlan(cx);
 v.cleanPlan.blocks=[];draw();
 assert(click["center-clean-apply"]);
 assert.deepEqual(calls,[]);
});

test("回收站两栏显示剩余天数、整组占用和异常暂停",()=>{
 const {v,texts,draw}=mount();v.center="recycle";
 v.centerData={rows:[{key:"s",title:"会话",source:"Claude",days:29,remaining:1,size:5,disk:4096}]};
 draw();
 assert(texts.some(s=>s.includes("剩 1 天 · 4 KB")));
 assert(texts.some(s=>s.includes("共占用 4 KB")));
 v.recycleTab="projects";
 v.cleanTrash=[{id:"p",title:"项目",remaining:30,disk:8192},{id:"x",remaining:0,disk:4096},{id:"q",remaining:null,disk:4096}];
 draw();
 for(const text of ["共占用 16 KB","剩 30 天 · 8 KB","已到期 · 待转送","暂停转送","满 30 天转入系统废纸篓"])
   assert(texts.some(s=>s.includes(text)),text);
});
test("回收站项目清理独立展示并二次确认恢复，失败必显，不与会话回收混用",async()=>{
 const {v,calls,replies,texts,click,draw,tap}=mount();v.center="recycle";
 v.centerData={rows:[{key:"s1",title:"旧会话",source:"Claude",days:5,size:100}]};
 v.selected.add("s1");
 replies.push({rows:[
   {id:"tr-1",title:"已清理项目",path:"/mock/old",at:1800000000,items:["项目目录 /mock/old","独占配置 cfg.json"]}
 ]});
 await tap("recycle-projects");
 assert.equal(v.selected.size,0);
 assert.deepEqual(calls[0],["clean-list"]);
 draw();
 assert(texts.some(t=>t.includes("已清理项目")));
 assert(texts.some(t=>t.includes("/mock/old")));
 assert(texts.some(t=>t.includes("独占配置 cfg.json")));
 assert.equal(click["center-select"],undefined);
 assert.equal(click["center-trash-confirm-tr-1"],undefined);

 // 第一次点恢复只进入确认态，不发命令
 tap("trash-restore-tr-1");
 assert.equal(calls.length,1);
 draw();
 assert(click["center-trash-confirm-tr-1"]);
 assert(texts.some(t=>t.includes("整组恢复到原位置")));

 // 后台任务没能启动：不进入运行态
 replies.push({error:"管家正在后台处理任务"});
 await tap("trash-confirm-tr-1");
 assert.deepEqual(calls[1],["job-start","clean-restore","tr-1"]);
 assert.equal(v.job,undefined);

 // 恢复交给后台任务，结束后刷新 clean-list
 tap("trash-restore-tr-1");
 replies.push({id:"job-r"});
 await tap("trash-confirm-tr-1");
 assert.deepEqual(calls[2],["job-start","clean-restore","tr-1"]);
 assert.equal(v.job.kind,"clean-restore");
 replies.push({},{rows:[]});
 await v.applyJobs([{id:"job-r",kind:"clean-restore",status:"done",message:"项目与配套已恢复"}],{notify(){}});
 assert.deepEqual(calls[3],["job-ack"]);
 assert.deepEqual(calls[4],["clean-list"]);
 draw();
 assert(texts.some(t=>t.includes("暂无项目回收记录")));
});

test("重开项目页置顶未结束清理行，按钮分状态，仅clean-status接回与轻量轮询，兼容cx.timer.after，返回列表保留状态",async()=>{
 const {v,cx,calls,replies,labels,texts,click,draw,tap}=mount();
 const timers=[];
 cx.timer={after:(ms,fn)=>timers.push({ms,fn})};
 let asyncNotifies=0;
 cx.spawn=async task=>task({notify(){asyncNotifies++;}});
 v.center="projects";
 replies.push(
   {rows:[
     {key:"n1",title:"普通项目",source:"test",path:"/mock/n1",category:"未分类",detail:[]},
     {key:"a1",title:"分析项目",source:"test",path:"/mock/a1",category:"未分类",detail:[],cleanup:{id:"id-a",state:"analyzing",created:100}},
     {key:"r1",title:"待确项目",source:"test",path:"/mock/r1",category:"未分类",detail:[],cleanup:{id:"id-r",state:"ready",created:101}},
     {key:"b1",title:"受阻项目",source:"test",path:"/mock/b1",category:"未分类",detail:[],cleanup:{id:"id-b",state:"blocked",created:102}},
   ]},
   {id:"id-a",title:"分析项目",path:"/mock/a1",state:"ready",remove:["目录a1"],keep:[],blocks:[],note:"冷少完成",scope:"范围"}
 );
 await v.loadCenter(cx,{},null,null,true);
 // 进入项目页不自动调 clean-plan/clean-cancel/clean-apply
 assert.deepEqual(calls.map(c=>c[0]),["projects"]);
 draw();
 assert.equal(labels["center-cleana1"],"分析中 · 查看");
 assert.equal(labels["center-cleanr1"],"待确认 · 查看");
 assert.equal(labels["center-cleanb1"],"需处理 · 查看");
 assert.equal(labels["center-cleann1"],"检查并清理");
 // 有 cleanup 的行排在普通项目前面
 const order=texts.filter(t=>t.includes("项目")&&(t.startsWith("▸ ")||t.startsWith("▾ ")));
 assert.deepEqual(order,["▸ 分析项目","▸ 待确项目","▸ 受阻项目","▸ 普通项目"]);

 // 列表轻量轮询走 cx.timer.after，只查 clean-status 不重扫 projects
 assert.equal(timers.length,1);
 timers.shift().fn();
 await v.listPollPromise;
 assert.deepEqual(calls[1],["clean-status","id-a"]);
 assert.equal(calls.filter(c=>c[0]==="projects").length,1);
 assert(asyncNotifies>=2);
 draw();
 assert.equal(labels["center-cleana1"],"待确认 · 查看");

 // 点「待确认 · 查看」只调 clean-status 接回清单，路径不符防串项拦截
 replies.push({id:"id-r",title:"错误项目",path:"/mock/wrong",state:"ready",remove:["错"],keep:[],blocks:[],note:"",scope:""});
 await tap("cleanr1");
 assert.deepEqual(calls[2],["clean-status","id-r"]);
 draw();
 assert(texts.some(t=>t.includes("清单与当前项目不符")));
 assert.equal(click["center-clean-apply"],undefined);
 tap("clean-back");

 // 路径匹配时接回清单，返回列表保留状态且不发 clean-cancel
 replies.push({id:"id-r",title:"待确项目",path:"/mock/r1",state:"ready",remove:["目录r1"],keep:[],blocks:[],note:"就绪",scope:"范围"});
 await tap("cleanr1");
 assert.deepEqual(calls[3],["clean-status","id-r"]);
 draw();
 assert.equal(labels["center-clean-back"],"‹ 返回列表");
 assert.equal(labels["center-clean-cancel"],"取消本次清理");
 assert(click["center-clean-apply"]);
 tap("clean-back");
 assert.equal(v.cleanOpen,false);
 assert.equal(calls.filter(c=>c[0]==="clean-cancel"||c[0]==="clean-plan"||c[0]==="clean-apply").length,0);
 draw();
 assert.equal(labels["center-cleanr1"],"待确认 · 查看");
});

test("接回已结束清单恢复原按钮，未返回时切走不自动取消，仅明确点取消才发clean-cancel",async()=>{
 const {v,cx,calls,replies,labels,texts,click,draw,tap}=mount();
 v.center="projects";
 v.centerData={rows:[
   {key:"a1",title:"已取消项",source:"test",path:"/mock/a1",category:"未分类",detail:[],cleanup:{id:"id-old",state:"analyzing",created:100}},
   {key:"p2",title:"新项目",source:"test",path:"/mock/p2",category:"未分类",detail:[]},
 ]};
 replies.push({id:"id-old",title:"已取消项",path:"/mock/a1",state:"cancelled",remove:[],keep:[],blocks:[],note:"已取消",scope:"范围"});
 await tap("cleana1");
 draw();
 assert.equal(click["center-clean-apply"],undefined);
 assert(texts.some(t=>t.includes("本次检查已取消")));
 tap("clean-back");
 draw();
 assert.equal(labels["center-cleana1"],"检查并清理");

 // clean-plan 未返回时切走：绝不自动发 clean-cancel
 let release1=null;
 const View=Function("div","h_flex","v_flex","Input","notify","home","exec","fmtMem",
  "return class {"+src.slice(src.indexOf("  archiveHome("),src.indexOf("  render(cx) {"))+"}")(
   ()=>new Proxy({},{get:(t,k,o)=>(...a)=>{if(k==="when"&&a[0])a[1](o);return o;}}),
   ()=>new Proxy({},{get:(t,k,o)=>(...a)=>{if(k==="when"&&a[0])a[1](o);return o;}}),
   ()=>new Proxy({},{get:(t,k,o)=>(...a)=>{if(k==="when"&&a[0])a[1](o);return o;}}),
   {new:()=>new Proxy({},{get:(t,k,o)=>()=>o})},()=>{},()=>"/mock",
   async (bin,args)=>{
     calls.push(args);
     if(args[0]==="clean-plan") return new Promise(r=>{release1=()=>r({code:0,stdout:JSON.stringify({id:"id-late",title:"新项目",path:"/mock/p2",state:"analyzing",remove:[],keep:[],blocks:[],note:"",scope:""})});});
     return {code:0,stdout:JSON.stringify(args[0]==="clean-cancel"?{done:1,message:"已取消"}:{rows:[]})};
   },String);
 const v2=new View();
 Object.assign(v2,{center:"projects",query:{term:"",page:0},selected:new Set(),findCenter:{value:()=>"",set_value(){}},
   centerData:{rows:[{key:"p2",title:"新项目",path:"/mock/p2"}]},renderChip:()=>new Proxy({},{get:(t,k,o)=>()=>o})});
 const before=calls.length;
 const pendingSwitch=v2.startCleanPlan(v2.centerData.rows[0],cx);
 // 切页（不点取消）
 await v2.switchCenter("history",cx);
 release1();
 await pendingSwitch;
 assert.equal(calls.slice(before).filter(c=>c[0]==="clean-cancel").length,0);

 // 明确点击取消后，迟到的 clean-plan 才会发 clean-cancel
 v2.center="projects";v2.centerBusy=false;
 const beforeCancel=calls.length;
 const pendingCancel=v2.startCleanPlan({key:"p2",title:"新项目",path:"/mock/p2"},cx);
 v2.cancelCleanPlan(cx);
 release1();
 await pendingCancel;
 assert.deepEqual(calls.slice(beforeCancel).filter(c=>c[0]==="clean-cancel"),[["clean-cancel","id-late"]]);
});

test("旧blocked清单点重新检查走clean-plan换新id，刷新列表覆盖旧id，返回后查看与取消不串单",async()=>{
 const {v,calls,replies,labels,click,draw,tap}=mount();
 v.center="projects";
 v.centerData={rows:[
   {key:"p1",title:"旧阻项目",source:"test",path:"/mock/p1",category:"未分类",detail:[],
    cleanup:{id:"old-blk",state:"blocked",created:10}},
 ]};
 // 点「需处理 · 查看」只查 old-blk，显示「重新检查」，不显示「确认清理」
 replies.push({
   id:"old-blk",title:"旧阻项目",path:"/mock/p1",state:"blocked",
   remove:["项目目录"],keep:[],blocks:["旧阻塞项"],note:"Codex 信任说明",scope:"范围"
 });
 await tap("cleanp1");
 assert.deepEqual(calls[0],["clean-status","old-blk"]);
 draw();
 assert.equal(labels["center-clean-recheck"],"重新检查");
 assert.equal(click["center-clean-apply"],undefined);

 // 点「重新检查」基于项目 key 发 clean-plan 完整重查，不直接清理
 replies.push({
   id:"new-rdy",title:"旧阻项目",path:"/mock/p1",state:"ready",
   remove:["项目目录"],keep:["保留 Codex 原信任记录（不修改配置，不影响清理）"],blocks:[],note:"",scope:"范围"
 });
 await tap("clean-recheck");
 assert.deepEqual(calls[1],["clean-plan","p1"]);
 assert.equal(calls.filter(c=>c[0]==="clean-apply").length,0);
 draw();
 assert(click["center-clean-apply"]);
 assert.equal(click["center-clean-recheck"],undefined);

 // 返回列表后列表行已覆盖为新 id 与 ready，再点查看和取消均走 new-rdy 不串回 old-blk
 tap("clean-back");
 assert.equal(v.centerData.rows[0].cleanup.id,"new-rdy");
 draw();
 assert.equal(labels["center-cleanp1"],"待确认 · 查看");

 replies.push({
   id:"new-rdy",title:"旧阻项目",path:"/mock/p1",state:"ready",
   remove:["项目目录"],keep:["保留 Codex 原信任记录"],blocks:[],note:"",scope:"范围"
 });
 await tap("cleanp1");
 assert.deepEqual(calls[2],["clean-status","new-rdy"]);
 replies.push({done:1,message:"已取消"},{rows:[{key:"p1",title:"旧阻项目",source:"test",path:"/mock/p1",category:"未分类",detail:[]}]});
 await tap("clean-cancel");
 assert.deepEqual(calls[3],["clean-cancel","new-rdy"]);
});

test("上下文首页先确认收费范围，查看建议和确认回收各自独立",async()=>{
 const {v,draw,click,calls,replies}=mount();
 Object.assign(v.query,{view:"value",only:false,days:0,source:"",old:false});
 v.centerData={online:true,total:4,eligible:3,pending:2,suggested:1,pendingScope:"scope",groups:[],statusCounts:{"历史":3,"使用中":1}};
 const jobs=[];
 v.startJob=(kind,keys)=>jobs.push([kind,keys]);
 draw();click["ah-analyze"]();assert.deepEqual(jobs,[]);
 draw();click["ah-analyze"]();assert.deepEqual(jobs,[["smart-clean",["scope"]]]);
 replies.push({online:true,rows:[{key:"a",can:true,advice:"建议清理",source:"Claude",size:3,status:"历史"}],total:1});
 draw();await click["ah-suggestions"]();assert.equal(JSON.parse(calls[0][1]).suggestedOnly,true);
 draw();click["ah-pick-a"]();draw();click["ah-move"]();assert.equal(jobs.length,1);
 draw();await click["ah-move"]();assert.deepEqual(jobs[1],["put-advised",["a"]]);
});

test("首页分两组展示，点击已归档和待分析进入相应列表",async()=>{
 for(const [label,view] of [["已归档",""],["待分析","value"]]){
  const {v,draw,click,replies,calls,texts}=mount();
  Object.assign(v.query,{view:"value",status:""});
  v.centerData={total:7,online:true,statusCounts:{"当前打开":1,"休眠":1,"已归档":5},pending:2,kept:1,suggested:0,protected:2};
  draw();
  for(const name of ["当前打开","休眠","已归档","待分析","建议保留","建议清理","不参与清理"])assert.ok(click["ah-state-"+name]);
  assert(!texts.some(x=>/历史|可分析|未分析|保护或只读|已保留/.test(x)));
  replies.push({rows:[]});await click["ah-state-"+label]();
  const q=JSON.parse(calls[0][1]);
  assert.equal(q.status,label);assert.equal(q.view,view);assert.equal(q.simpleStates,true);
 }
});
test("项目页一键清理不传任意路径，防止重复启动并显示结果",async()=>{
 const {v,cx,replies,tap,calls,texts,draw}=mount();
 v.center="projects";v.centerData={rows:[]};
 replies.push({error:"无法核实对话状态，请稍后重试"});
 await tap("project-junk");draw();
 assert.ok(texts.includes("无法核实对话状态，请稍后重试"));assert.ok(!v.junkPlan);
 calls.length=0;
 replies.push({counts:{Antigravity:12,Codex:3}});
 await tap("project-junk");draw();
 assert.deepEqual(calls,[["junk-empties"]]);
 assert.ok(texts.some(x=>x.includes("Antigravity 12 · Codex 3")));
 tap("junk-cancel");assert.equal(v.junkPlan,"");assert.equal(calls.length,1);
 replies.push({counts:{}},{id:"junk1"});
 await tap("project-junk");
 await tap("junk-ok");await tap("project-junk");
 assert.deepEqual(calls,[["junk-empties"],["junk-empties"],["job-start","project-junk"]]);
 v.afterJob=()=>{};
 v.applyJobs([{id:"junk1",kind:"project-junk",status:"done",message:"已移入系统废纸篓 2 个文件"}],cx);
 draw();assert.ok(texts.includes("已移入系统废纸篓 2 个文件"));
});
