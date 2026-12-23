const fs = require("node:fs");
const vm = require("node:vm");
const test = require("node:test");
const assert = require("node:assert/strict");

const read = mod => fs.readFileSync(__dirname + "/../mods/hualun-"+mod+"/main.js","utf8");
const agents = read("agents"), spawn = read("spawn");
const part=(s,start,end)=>s.slice(s.indexOf(start), s.indexOf(end,s.indexOf(start)+1));
const method=(s,start)=>part(s,start,"\n  }")+"\n  }";
const paused={claude:"codex"};
function fixture(routes=paused,available=["codex","gemini","claude"]) {
  const calls=[], alerts=[], pending=[];
  const cx={notify(){},spawn(f){pending.push(f(cx))}};
  const ctx={
    shared:()=>({codex:"claude"}),home:()=>"/fake",checking:()=>false,
    props:()=>({parent:"x"}),notify:n=>alerts.push(n),PERSONAL_DONE:true,PCALL:"test",
    run:(cmd,data)=>calls.push(data.argv), spaces:()=>[],focused:()=>null,
    terminals:()=>[],chatStyle:()=>"",botMemoryBlock:()=>"",pickerModel:()=>({models:[]}),
    trustDir:async()=>{},writePersona:async()=>{},hash53:()=>1,DATA:"/fake",
    async exec(cmd,args){
      if(cmd==="hc"){calls.push(args);return {code:0,stdout:'{"address":"child"}'}}
      assert.equal(cmd,"/fake/.local/bin/herdr-model-switch");
      assert.deepEqual(Array.from(args),["status"]);
      return {code:0,stdout:JSON.stringify({routes:typeof routes==="function"?routes():routes,available})};
    }
  };
  vm.runInNewContext(part(agents,"const switchSource =","function hash53")+
    part(agents,"const canSwitchReadOnly =","// 从终端标签读出")+
    "this.methods={"+[method(spawn,"  start(cx)"),method(agents,"  async launchFriendNow("),
    method(agents,"  async launchFriendGroup("),method(agents,"  async openHere(")].join(",")+"}",ctx);
  const providers=["claude","codex","gemini","bad"].map(id=>({id,defaultModel:id+"-model"}));
  const input={value:()=>"",set_value(){}};
  const v={...ctx.methods,model:"claude",models:providers.map(pv=>({key:pv.id,pv,sub:pv.defaultModel})),
    role:"",task:{value:()=>"TASK"},close(){},modelsCfg:{providers,defaultProvider:"claude"},
    currentProvider:()=>providers[0],expectNew(){},pendingPrompts:[],pendingGroupKids:[],
    grpNameIn:input,grpDescIn:input,grpSelected:["host","kid"],
    friendsData:{friends:[{id:"host",name:"H",model:"codex"},{id:"kid",name:"K",model:"claude"}]},
    openBotTab:(_sp,_f,_cwd,cmd)=>calls.push(cmd)};
  return {calls,v,cx,alerts,async start(){v.start(cx);v.start(cx);await Promise.all(pending)}};
}
test("子代理按实时开关接替，正常时保留所选型号，连点只启动一次",async()=>{
  for (const routes of [paused,{}]){
    const {start,calls}=fixture(routes);
    await start();
    assert.equal(calls.length,1);
    assert(calls[0].includes(routes.claude?"codex-model":"claude-model"));
    if(routes.claude) assert(!calls[0].includes("claude-model"));
  }
});
test("旧角色、未知模型、管家失败或接替不可用均不启动",async()=>{
  for(const [routes,available,overrides] of [[paused,[],{}],[paused,undefined,{role:"legacy"}],[{},undefined,{model:"bad"}],[null,undefined,{}]]){
    const {start,calls,v}=fixture(routes,available);
    Object.assign(v,overrides);
    await start();assert(v.error);assert.equal(calls.length,0);
  }
});
test("新对话与分身忽略过期缓存，执行前变化或音视频要求拦截",async()=>{
  const {v,calls,cx}=fixture();
  await v.openHere({id:"x"});
  await v.launchFriendNow({name:"A",model:"claude"},cx);
  await v.launchFriendNow({name:"B",model:"claude",requiresMedia:true},cx);
  assert.deepEqual(calls.map(a=>a[0]),["codex","codex"]);
  let i=0;
  const changed=fixture(()=>i++?paused:{});
  await changed.v.openHere({id:"x"});
  assert.equal(changed.calls.length,0);
});
test("群成员只读接替在群主启动前核实，不能只读或音视频则整群不建",async()=>{
  for(const [routes,media,ok] of [[paused,false,true],[paused,true,false],[{claude:"gemini"},false,false]]){
    const {v,cx,calls}=fixture(routes);
    v.friendsData.friends[1].requiresMedia=media;
    await v.launchFriendGroup(cx);
    assert.equal(calls.length,ok?1:0);
    if(ok)assert.equal(v.pendingGroupKids[0].kids[0].model,"codex");
  }
});
test("新建菜单按管家返回值启动一次，核验失败不退回原命令",async()=>{
  const src=fs.readFileSync(__dirname+"/../mods/zh-new-menu/main.js","utf8");
  for (const ok of [true,false]){
    const calls=[], pending=[];
    const ctx={props:()=>({overlay:1}),home:()=>"/fake",notify(){},closeOverlay(){},
      run:(cmd,d)=>calls.push(d.argv),
      exec:async(_,args)=>{
        assert.deepEqual(Array.from(args),["guard-argv","--","claude"]);
        return {code:ok?0:1,stdout:ok?'["codex"]':'{"error":"不可用"}'};
      }};
    const menu=vm.runInNewContext("({"+method(src,"  launchAgent(")+"})",ctx);
    const start=()=>menu.launchAgent({run:["claude"]},{id:"s"},{spawn:f=>pending.push(f())});
    start();start();await Promise.all(pending);
    assert.deepEqual(calls.map(a=>a[0]),ok?["codex"]:[]);
  }
});
