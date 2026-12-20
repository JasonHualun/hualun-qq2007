const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const {execFile} = require("node:child_process");
const src = fs.readFileSync(__dirname+"/../mods/hualun-chat/main.js","utf8");
const start=src.indexOf("  async contextStart("), end=src.indexOf("\n  }",src.indexOf("  ctxOf(addr, cx)"))+4;
const make=Function("terminals","dread","exec","isWin","return new class {"+src.slice(start,end)+"}");
const settle=()=>new Promise(setImmediate);
function fixture(provider,pct,cache) {
  const calls=[];
  const view=make(()=>[{address:"a",created_ms:200000,foreground:{pid:7}},{address:"b"}],
    async path=>{calls.push(path);return JSON.stringify(cache)},
    async()=>({code:0,stdout:" Thu Jan  1 00:05:00 1970  "}),()=>false);
  view.ctxSource={addr:"a",pid:7,created:200000,provider,pct,direct:["codex","pi","codebuddy"].includes(provider),sid:"demo"};
  const read=(addr="a")=>view.ctxOf(addr,{notify(){}});
  return {view,read,calls};
}
test("会话读数不受其他进程缓存干扰，真实 0 保留",()=>{
  for(const provider of ["codex","pi","codebuddy"]){
    const {read,view,calls}=fixture(provider,12,{pct:0,at:100});
    assert.equal(read(),12);assert.equal(read("b"),null);
    view.ctxSource.pct=0;assert.equal(read(),0);
    view.ctxSource.pct=undefined;assert.equal(read(),null);
    view.ctxSource.pct=30;view.ctxSource.pid=8;assert.equal(read(),null);
    assert.deepEqual(calls,[]);
  }
});
test("Gemini 排除早于终端、晚于终端但早于进程、未来和无时间戳的文件",async()=>{
  for(const [at,want] of [[100,null],[250,null],[undefined,null],[Date.now(),null],[300,23]]){
    const {read}=fixture("agy",null,{pct:23,at});
    read();await settle();assert.equal(read(),want);
  }
});
test("Claude 校验会话号和启动时间，空值不当作零",async()=>{
  for(const [updated,session_id,value,want] of [[250,"demo",0,null],[301,"old",18,null],
      [undefined,"demo",18,null],[301,"demo",null,null],[301,"demo",0,0],[301,"demo",18,18]]){
    const {read,calls}=fixture("claude",null,{updated,session_id,context_window:{used_percentage:value}});
    read();await settle();assert.equal(read(),want);
    assert.deepEqual(calls,["sessions/demo.json"]);
  }
});
test("进程退出或核验失败后不保留旧数字",async()=>{
  const {view,read}=fixture("agy",null,{pct:25,at:310});
  read();await settle();assert.equal(read(),25);
  view.contextStart=async()=>null;
  for(const v of view.ctxCache.values())v.at=0;
  read();await settle();assert.equal(read(),null);
});
test("切换 Claude 会话后旧请求不能覆盖当前会话",async()=>{
  const {view,read}=fixture("claude",null,{updated:310,session_id:"demo",context_window:{used_percentage:23}});
  read();view.ctxSource={...view.ctxSource,sid:"second"};read();
  await settle();assert.equal(read(),null);
});
test("真实进程启动时间和两种状态栏记录相互核对",{skip:process.platform==="win32"},async()=>{
  const exec=(cmd,args)=>new Promise((resolve,reject)=>execFile(cmd,args,(err,stdout)=>err?reject(err):resolve({code:0,stdout})));
  const pid=process.pid,now=Math.floor(Date.now()/1000);
  const view=make(()=>[],async path=>JSON.stringify(path.startsWith("ctx/")?{at:now,pct:21}:
    {updated:now,session_id:"demo",context_window:{used_percentage:43}}),exec,()=>false);
  const birth=await view.contextStart(pid);
  assert.ok(birth<=now && birth>=now-Math.ceil(process.uptime())-1);
  for(const [provider,want] of [["agy",21],["claude",43]]){
    assert.equal(await view.statusContext({provider,pid,sid:"demo",created:1}),want);
  }
});
