const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const providerSource = fs.readFileSync(__dirname + "/../scripts/provider-identity.js", "utf8").replace(/export /g, "");
const vm = require("node:vm");
const path = require("node:path");
const src = fs.readFileSync(process.env.OPENING_SOURCE || path.join(__dirname, "../mods/hualun-agents/main.js"), "utf8");
const code = src.slice(src.indexOf("function recordOpening("), src.indexOf("// 终端所在标签页的名字"));
const mismatch = {code:1,stderr:JSON.stringify({error:{kind:"status_mismatch",hint:"nothing was typed"}})};
async function run(states, results = []) {
  const sent = [], warnings = [];
  let log, reads = 0;
  const send = vm.runInNewContext(code + "\nsendWhenReady", {
    localStorage:{getItem:()=>log,setItem:(_,s)=>log=s},
    notify:w=>warnings.push(w),
    exec:async (_,args)=>{
      if(args[0]==="send"){
        sent.push(args);
        const r=results.shift();
        if(r instanceof Error) throw r;
        return r || {code:0};
      }
      const state=states[Math.min(reads++,states.length-1)];
      if(state==="error") return {code:1};
      const g={address:"t1",state:"live",foreground:{name:"codex"},status:{state:"idle"}};
      if(typeof state==="string") g.status.state=state;
      else Object.assign(g,state);
      return {code:0,stdout:JSON.stringify(g)};
    }
  });
  const ok=await send({timer:{after:(_,cb)=>cb()}},"t1","PRIVATE","SECRET");
  assert.doesNotMatch(log||"",/PRIVATE|SECRET/);
  assert.equal(warnings.length,ok?0:1);
  return {ok,sent,reads,log:JSON.parse(log||"[]")};
}
test("状态查询失败、弹窗和忙碌后才空闲",async()=>{
  const r=await run(["error",...Array(24).fill("blocked"),"working","idle"]);
  assert.equal(r.reads,27); assert.equal(r.sent.length,1); assert.ok(r.ok);
  assert.equal(r.sent[0].join(" "),"send --if idle t1 PRIVATE");
});
test("拒绝输入后重新等待，成功即止",async()=>{
  const r=await run(["idle","working","done"],[mismatch]);
  assert.ok(r.ok); assert.equal(r.reads,3); assert.equal(r.sent.length,2);
  assert.equal(r.sent[1].join(" "),"send t1 PRIVATE");
  assert.equal(r.log[0].reason,"status_mismatch");
});
test("最多三次",async()=>{
  const r=await run(["idle"],Array(3).fill(mismatch));
  assert.equal(r.sent.length,3); assert.equal(r.ok,false); assert.equal(r.log.at(-1).retry,false);
});
for(const state of ["blocked","working","error",null,{state:"finished"},{address:"t2"},{foreground:{name:"-zsh"}}]){
  test("不发送 "+JSON.stringify(state),async()=>{
    const r=await run([state===null?{status:null}:state]);
    assert.equal(r.sent.length,0); assert.equal(r.log.length,1); assert.equal(r.ok,false);
  });
}
test("结果不明不重发",async()=>{
  for(const result of [new Error("PRIVATE"),{code:1,stderr:"PRIVATE"}]){
    const r=await run(["idle"],[result]); assert.equal(r.sent.length,1); assert.equal(r.ok,false);
  }
});
test("本地模型无状态兼容",async()=>{
  const r=await run([{foreground:{name:"ollama"},status:null}]); assert.ok(r.ok); assert.equal(r.reads,5);
});

test("hc 0.1.23 仍在启动，只重试明确未输入且地址匹配的回执",async()=>{
 const result=addr=>({code:5,stderr:JSON.stringify({error:{kind:"unavailable",hint:"nothing was typed; check hc read "+addr+", then retry"}})});
 const r=await run(["idle","working","idle"],[result("t1")]);
 assert.ok(r.ok);assert.equal(r.sent.length,2);assert.equal(r.reads,3);
 for(const fail of [result("t2"),{code:5,stderr:'{"error":{"kind":"unavailable"}}'}]){
   const x=await run(["idle"],[fail]);assert.equal(x.sent.length,1);assert.equal(x.ok,false);
 }
});
test("新单聊 Codex 启动带一次开场，接回不重复，Gemini 保留队列",async()=>{
 const part=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)+1));
 const ctx={home:()=>"",exec:async()=>({code:0,stdout:'{"routes":{},"available":[]}'}),shared:()=>({}),PERSONAL_DONE:true,PCALL:"测试",spaces:()=>[],focused:()=>null,
   botMemoryBlock:()=>"记忆入口",chatStyle:()=>"聊天口吻",terminals:()=>[],pickerModel:()=>({models:[]}),
   writePersona:async()=>{},trustDir:async()=>{},notify:assert.fail};
 vm.runInNewContext(providerSource+part("const switchSource =","function buildLaunchArgv")+part("function buildLaunchArgv","\n}")+"\n}"+
    part("const CLI_KINDS =","// 启动前先把人设")+
    "this.start=({"+part("  async launchFriendNow(f, cx) {","\n  }")+"\n}}).launchFriendNow",ctx);
 const cfg={providers:[{id:"codex"},{id:"gemini"}]};
 for(const model of ["codex","gemini"]){
   const v={modelsCfg:cfg,pendingPrompts:[]};
   const [argv,job]=await new Promise(resolve=>{
     v.openBotTab=(_s,_f,_d,a,j)=>resolve([a,j]);
     ctx.start.call(v,{model,name:"样本",role:"职责\n$HOME",submodel:"test",level:"medium"},{notify(){}});
   });
   if(model==="gemini"){assert.equal(v.pendingPrompts.length,1);assert.match(job.prompt,/职责/);continue;}
   assert.equal(job,null);assert.equal(v.pendingPrompts.length,0);
   assert.equal(argv.filter(x=>x.includes("固定身份")).length,1);
   assert.match(argv.at(-1),/职责\n\$HOME.*聊天口吻.*开场设定/s);
   const flags=ctx.flagsOfTerm("codex",{argv});
   assert.deepEqual(Array.from(ctx.resumeArgv({agent:"codex",session:"demo",flags})),
     ["codex","--no-daemon","-c", "notice.hide_rate_limit_model_nudge=true","--model","test","-c",'model_reasoning_effort="medium"',"resume","demo"]);
 }
});
test("Claude 更新横幅不挡交接，仍拦截审批、忙碌、未知进程和空 shell",async()=>{
 for(const mode of ["idle","banner","approval","busy","shell","other","no prompt"]){
   const sends=[];
   const g={state:"live",address:"t1",status:{state:mode==="idle"?"idle":mode==="busy"?"working":"blocked"},
     foreground:{name:mode==="shell"?"zsh":"claude-real"}};
   const send=vm.runInNewContext(code+"\nsendWhenReady",{
     notify(){},exec:async(_,args)=>{
       if(args[0]==="get")return {code:0,stdout:JSON.stringify(g)};
       if(args[0]==="read")return {code:0,stdout:(mode==="no prompt"?"":"❯ \n")+"✔ Update installed · Restart to update"+(mode==="approval"?"\nAllow? Enter to confirm":"")};
       sends.push(args);return {code:0};
     }
   });
   const hook={target:"claude",matches:()=>mode!=="other",before:async()=>{}};
   await send({timer:{after:(_,cb)=>cb()}},"t1","FILE","",hook);
   assert.equal(sends.length,["idle","banner"].includes(mode)?1:0,mode);
   if(sends.length)assert.equal(sends[0].includes("--force"),mode==="banner");
 }
});
