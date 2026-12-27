const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const src = fs.readFileSync(__dirname + "/../mods/hualun-chat/main.js", "utf8");
function click(raw, cwd, shown = "t1") {
  const events = [];
  const record = (...args) => events.push(args);
  const view = Function("home", "exec", "run", "setShared", "notify",
    src.slice(src.indexOf("const showChatDoc"), src.indexOf("const DOC_RE")) +
    "return {" + src.slice(src.indexOf("  openLink(cx,"), src.indexOf("  // 聊天里下方")) + "}"
  )(() => "/Users/example", async (...args) => record(...args), record, record, record);
  Object.assign(view, {shown, docFolder: {addr:"t1", cwd}, toggleAudio: (_, p) => record("audio",p)});
  view.openLink({}, raw);
  return events;
}
test("聊天中的本地文档通过批注面板打开", () => {
  const cwd = "/Users/example/工作 目录";
  for (const [link,path] of [
    ["./稿件-v1.md", cwd + "/稿件-v1.md"],
    ["./" + encodeURIComponent("一 二.md") + "#标题", cwd + "/一 二.md"],
    ["子目录/稿件.txt", cwd + "/子目录/稿件.txt"],
    ["~/稿件.md","/Users/example/稿件.md"],
    ["file:///tmp/a%20b.markdown","/tmp/a b.markdown"],
    ["/tmp/a.md","/tmp/a.md"]
  ]) {
    const events = click(link,cwd);
    assert.equal(events[0][0],"hualun.openDoc");
    assert.equal(events[0][1].path,path);
    assert.deepEqual(events.slice(1),[["layout.select",{stack:"panel-body",child:"drawer"}],["layout.show",{id:"panel"}]]);
  }
});
test("无目录或切换会话时不能误用前一个目录", () => {
  for (const events of [click("./稿件.md"),click("./稿件.md","/tmp","t2")]) {
    assert.equal(events.length,1);
    assert.equal(events[0][0].level,"warning");
  }
});
test("网页、音频不被批注面板截走", () => {
  const web = "https://example.org/docs/a.md";
  assert.deepEqual(click(web),[["open",[web]]]);
  assert.deepEqual(click("file:///tmp/test.mp3"),[["audio","/tmp/test.mp3"]]);
});
test("不同项目的同名链接各自定位到本会话目录", () => {
  for (const cwd of ["/tmp/项目 A", "/tmp/项目 B"]) {
    assert.equal(click("./同名稿.md", cwd)[0][1].path, cwd + "/同名稿.md");
  }
});
