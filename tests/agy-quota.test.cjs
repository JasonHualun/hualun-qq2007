const {test}=require("node:test"), assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm");
const src=fs.readFileSync(__dirname+"/../mods/hualun-agents/main.js","utf8");
const part=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i+1);assert(i>=0&&j>i);return src.slice(i,j)};
const provider=fs.readFileSync(__dirname+"/../scripts/provider-identity.js","utf8").replace(/export /g,"");
const program=provider+part("function agyQuotaProof","function detectNoOscState")+
  "new (class {"+part("  async answerAgyQuota(","  since(a) {")+part("  readChoice(a, cx) {","  // 用方向键")+
  part("  pick(n) {","  // 信任卡：按键前现读一次")+"})()";
const lines=[
 "Antigravity CLI  quota limit reached","Quota limit reached  (Google AI Pro)","",
 "  Upgrade to AI Ultra","  Higher rate limits and faster quota refreshes",
 "  Add AI credits","  Purchase top-up credits in your browser",
 "  Switch model","  Continue with another available model (/model)",
 "  Not now","  Wait until quota resets 6:01 PM","",
 "Keyboard: ↑/↓ Navigate  enter Select  esc Close","","上下文 27%"];
async function setup(pos=0) {
 const g={address:"t1",state:"live",foreground:{pid:7,name:"agy",argv:["agy"]},status:{state:"error",app:"antigravity"},created_ms:1,status_ms:2,turn:3};
 const keys=[],warnings=[],tasks=[];
 const mock={pos,move:true,g,keys,warnings};
 const exec=async(cmd,args)=>{
   if(args[0]==="keys"){
     keys.push(args.slice(2).join(" "));
     if(mock.move)for(const k of args.slice(2))mock.pos+=k==="down"?1:k==="up"?-1:0;
   }
   const frame=lines.slice();frame[3+mock.pos*2]=frame[3+mock.pos*2].replace(/^ /,">");
   return {code:0,stdout:args[0]==="read"?(mock.frame||frame.join("\n")):JSON.stringify(g)};
 };
 const v=vm.runInNewContext(program,{exec,notify:m=>warnings.push(m),shared:()=>null,CHECK_RE:/^\[/,AUTO_PICK_MS:600000});
 v.readChoice({address:"t1"},{spawn:f=>tasks.push(f({notify(){}}))});
 await Promise.all(tasks);
 assert.equal(v.choice.kind,"agy-quota");assert.equal(v.choice.rec,0);
 assert.equal(v.choice.items.length,5);assert.equal(v.choice.cur,5-pos);
 return {...{v},mock};
}
test("额度 error 状态点关闭只发一次 Esc，不回车",async()=>{
 const {v,mock}=await setup();
 await Promise.all([v.pick(1),v.pick(1)]);
 assert.deepEqual(mock.keys,["esc"]);assert.equal(v.choice,null);
});
test("说明文字不参与计数；四个光标位置对应四个动作",async()=>{
 for(let i=0;i<4;i++)for(let j=0;j<4;j++){
   const {v,mock}=await setup(i);
   await v.pick(5-j);
   assert.equal(mock.pos,j);assert.equal(mock.keys.at(-1),"enter");
 }
});
test("菜单、进程、客户端或状态变化不发键，光标未移动不确认",async()=>{
 for(const change of [m=>m.g.foreground.pid++,m=>m.g.status.state="idle",m=>m.g.foreground.argv=["codex"],m=>m.frame="已关闭",m=>m.frame=lines.join("\n").replace("  Not now","> Not now").replace("6:01","8:01")]){
   const {v,mock}=await setup();change(mock);await v.pick(1);assert.deepEqual(mock.keys,[]);
 }
 const {v,mock}=await setup();mock.move=false;await v.pick(2);assert.deepEqual(mock.keys,["down down down"]);
});
