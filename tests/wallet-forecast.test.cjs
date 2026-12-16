const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const src=fs.readFileSync(process.env.WALLET_UI_SOURCE || __dirname+"/../mods/hualun-wallet/main.js","utf8");
const forecast=vm.runInNewContext(src.slice(src.indexOf("function quotaDuration"),src.indexOf("export default class"))+"\nweeklyForecast");
const day=86400, start=1700000000, at=start+day, reset=start+7*day;
test("日均消耗、提前耗尽和一分钟倒计时",()=>{
 const s={used:20,at,reset};
 const f=forecast(s,at);
 assert.equal(f.remaining,80);assert.equal(f.title,"预计还能用 4 天");
 assert.equal(f.warning,"提前 2 天 用完");assert.equal(f.reset,"6 天");
 assert.equal(forecast(s,at+60).title,"预计还能用 3 天 23 小时 59 分钟");
 assert.equal(forecast({...s,at:at+day},at+day).tone,"ok");
});
test("临界、耗尽、过期、冷启动和缺失",()=>{
 assert.equal(forecast({used:50,at:start+3.5*day,reset},start+3.5*day).tone,"ok");
 assert.equal(forecast({used:100,at,reset},at).remaining,0);
 assert.equal(forecast({used:20,at,reset},reset).remaining,undefined);
 assert.match(forecast({used:20,at,reset},at+5*day).title,/等待新用量/);
 for(const used of [0,1])assert.match(forecast({used,at:start+60,reset},start+60).title,/暂不预测/);
 for(const used of [-1,101,NaN,null])assert.equal(forecast({used,at,reset},at).remaining,undefined);
 assert.match(forecast(null,at).title,/暂无/);
});
test("打开时读取周额度，定时更新只执行本地周额度查询",async()=>{
 const calls=[],pending=[];let tick;
 const cx={notify(){},timer:{every:(ms,fn)=>{assert.equal(ms,60000);tick=fn}},spawn:fn=>pending.push(fn(cx))};
 const panel=vm.runInNewContext(src.replace(/^import .*$/gm,"").replace("export default class","new class"),{
   View:class{},props:()=>({}),home:()=>"/test",shared:()=>true,InputState:{new:()=>({})},
   exec:async(_,args)=>{calls.push(args[0]);return {stdout:JSON.stringify(args[0]==="scan"?{accounts:[]}:{used:20,at,reset})}}
 });
 panel.init({},cx);await Promise.all(pending);
 assert.equal(panel.week.used,20);assert.equal(panel.grokWeek.used,20);tick(cx);await Promise.all(pending);
 assert.deepEqual(calls,["codex-week","scan","grok-week","codex-week","grok-week"]);
});
test("Codex 排在其他订阅之后，周进度统一显示已用比例",()=>{
 const text=[];
 const el=()=>new Proxy({},{get:(_,k,o)=>(...a)=>{
   if(k==="child"&&typeof a[0]==="string")text.push(a[0]);
   if(k==="when"&&a[0])a[1](o);
   return o;
 }});
 const panel=vm.runInNewContext(src.replace(/^import .*$/gm,"").replace("export default class","new class"),{
   View:class{},shared:()=>null,div:el,v_flex:el,h_flex:el,Date:{now:()=>at*1000}
 });
 panel.data={accounts:[{id:"g",provider:"gemini",label:"样本",active:true}]};
 panel.week={used:16,at,reset};panel.render();
 const i=text.indexOf("Codex");
 assert(text.indexOf("样本")>text.indexOf("📊 Token 总账") && i>text.indexOf("样本"));
 assert(text.findIndex(x=>x.includes("API 钱包余额"))>i);
 assert(text.includes("🔄 订阅多账号切号监控 (2)"));
 assert.deepEqual(text.slice(i).filter(x=>/^\d+%$/.test(x)).slice(0,2),["16%","84%"]);
 assert.equal(text.filter(x=>x==="Codex").length,1);
});

test("重置时底栏和账本立即清掉旧百分比并触发更新", async()=>{
  const quota=fs.readFileSync(__dirname+"/../mods/hualun-quota/main.js","utf8");
  let now=100000;
  const FakeDate=class extends Date {static now(){return now}};
  async function verify(code, method, field, statusField, quotaMode){
    const tasks=[],timers=[]; let count=0;
    const cx={notify(){},timer:{after:(ms,fn)=>timers.push([ms,fn])},spawn:fn=>tasks.push(fn(cx))};
    const obj=vm.runInNewContext(`({${code}})`,{
      Date:FakeDate,home:()=>"/test",shared:()=>true,
      resetMs:v=>v==null?null:v*1000,
      exec:async()=>({stdout:JSON.stringify(++count===1?{used:99,at:100,reset:105}:{status:"unavailable"})})
    });
    obj.installed={grok:true};obj.walletBin=()=>"/test";
    obj[method](cx);await Promise.all(tasks.splice(0));
    assert.equal(obj[field].used,99);
    now=106000;timers[0][1](cx);
    assert.equal(obj[field],null);
    assert.equal(obj[statusField],"expired");
    await Promise.all(tasks.splice(0));
    assert.equal(count,2);
  }
  const q1=quota.indexOf("  refreshGrok(cx) {"), q2=quota.indexOf("\n  // 快见底提醒",q1);
  await verify(quota.slice(q1,q2),"refreshGrok","grok","grokStatus",true);
  now=100000;
  const w1=src.indexOf("  readGrokWeek(cx) {"), w2=src.indexOf("\n  walletBin()",w1);
  await verify(src.slice(w1,w2),"readGrokWeek","grokWeek","grokWeekStatus",false);
});
