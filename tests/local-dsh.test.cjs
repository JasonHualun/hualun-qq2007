const fs=require("node:fs"), path=require("node:path"),vm=require("node:vm");
const assert=require("node:assert/strict"),test=require("node:test");
const root=process.env.SWITCH_TEST_SOURCE || path.join(__dirname,"..");
const src=fs.readFileSync(path.join(root,"mods/hualun-agents/main.js"),"utf8");
const part=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)+1));
test("Ollama launch uses local Harness, keeps the selected model, including a switch",()=>{
 const env={home:()=>"/local",shared:()=>({claude:"ollama"}),PERSONAL:{}};
 vm.runInNewContext(part("const switchSource =","function buildLaunchArgv")+part("function buildLaunchArgv","\n}")+"\n}",env);
 const cfg={providers:[{id:"ollama",defaultModel:"demo:latest"}]};
 assert.equal(env.buildLaunchArgv(cfg,"ollama",null,null)[0],"/bin/sh");
 vm.runInNewContext("localHarness=true",env);
 for (const id of ["ollama","claude"]){
  const cmd=env.buildLaunchArgv(cfg,id,id==="claude"?"opus":null,null);
  assert.deepEqual([...cmd],["/local/.local/bin/herdr-local-dsh","--model","demo:latest"]);
 }
 assert.throws(()=>env.buildLaunchArgv(cfg,"ollama","bad name",null));
});
