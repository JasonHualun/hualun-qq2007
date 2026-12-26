// 只模拟 Claude 进程登记和文件是否存在，不接触本机对话。
const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = file => fs.readFileSync(__dirname + "/../mods/hualun-chat/" + file, "utf8");
const util = read("windows.js"), chat = read("main.js");
const helper = util.slice(util.indexOf("async function claudeSessionForPid"), util.indexOf("const psQuote"));
const branch = chat.slice(chat.indexOf('          const label = g.labels?.["revive.session"]'),
  chat.indexOf("          // 复制老记录开的对话"));
const sid = "01234567-89ab-cdef-0123-123456789abc";
function fixture(win=false) {
  const g = {created_ms:1700000000000,labels:{"revive.session":"old"},cwd:"/test",
    foreground:{pid:42,name:"2.1.337",argv:["/bin/claude-real"],cwd:"/test"}};
  const meta = {pid:42,cwd:"/test",sessionId:sid,startedAt:g.created_ms+100};
  const store = {".claude":meta}, reads = [];
  const lookup = Function("home","readTextFile","isWin",helper+";return claudeSessionForPid")(
    ()=>"/mock", async path => {
      assert.match(path,/^\/mock\/\.claude(?:-deepseek)?\/sessions\/42\.json$/);
      return JSON.stringify(store[path.split("/")[2]]);
    }, ()=>win);
  const load = Function("claudeSessionForPid","readTranscript","return async function(g){"+
    'const myReq=this.reqId, script="test"; let r;\n'+branch+'\nreturn r;}')(lookup,async (_,kind,id)=>{
      assert.equal(kind,"claude");reads.push(id);
      return {code:0,stdout:JSON.stringify({stamp:id==="old"?"":"1",msgs:[]})};
    });
  return {g,meta,store,reads,lookup,load:()=>load.call({reqId:1},g)};
}

test("当前进程登记优先于仍有记录的旧标签，缺少登记时保留恢复入口",async()=>{
  const {g,load,reads,store}=fixture();
  g.labels["revive.session"]="existing";
  await load();assert.deepEqual(reads,[sid]);
  delete store[".claude"];reads.length=0;
  await load();assert.deepEqual(reads,["existing"]);
});

test("新会话没有标签时按当前进程读取",async()=>{
  const {g,load,reads}=fixture();
  delete g.labels["revive.session"];
  await load();assert.deepEqual(reads,[sid]);
});

test("旧 PID、目录不符、身份冲突及非 Claude 均不得串读",async()=>{
  for(const change of [
    f=>f.meta.pid++, f=>f.meta.cwd="/Test", f=>f.meta.startedAt-=1000, f=>f.meta.sessionId="../other",
    f=>f.g.foreground.argv=["zsh"],f=>f.store[".claude-deepseek"]={...f.meta,sessionId:sid.replace("0","1")}
  ]){
    const f=fixture();change(f);await f.load();assert.deepEqual(f.reads,["old"]);
  }
});

test("保留 Windows 路径和 DeepSeek 登记兼容",async()=>{
  const {store,g,meta,lookup}=fixture(true);
  delete store[".claude"];store[".claude-deepseek"]=meta;
  g.foreground.name="claude.exe";g.foreground.argv=[];g.foreground.cwd="C:\\Project\\";
  meta.cwd="c:/project";assert.equal(await lookup(g),sid);
});
