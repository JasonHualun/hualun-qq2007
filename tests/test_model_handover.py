"""仅用临时目录和模拟命令验收，绝不打开真实 AI 窗口。"""
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
from types import SimpleNamespace
import tempfile
import unittest
from unittest.mock import patch

BIN = Path(__file__).resolve().parents[1]/"bin"


class Handover(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve()
        env = patch.dict(os.environ, {"HOME":str(self.home)}, clear=True)
        env.start()
        self.addCleanup(env.stop)
        self.data = self.home/"data"
        self.data.mkdir()
        self.file = self.data/"model-switch-handover/gemini.md"
        self.shared = self.home/"Documents/Obsidian Vault/LLM Wiki/shared/skills"
        self.shared.mkdir(parents=True)
        self.write("models", {"defaultProvider":"gemini","providers":[{"id":m} for m in ("gemini","codex","claude")]})
        self.write("friends", {"friends":[{"id":"f1","model":"gemini","role":"SECRET"},
            {"id":"f2","model":"codex"},{"id":"f3"},{"id":"api-key-SECRET","model":"gemini"}]})
        switch = runpy.run_path(str(BIN/"herdr-model-switch"))
        self.update = switch["update"]
        self.update.__globals__["shutil"] = SimpleNamespace(which=lambda _:True)
        self.read = switch["read_routes"]
        self.job = runpy.run_path(str(BIN/"herdr_model_handover.py"))["handover"]
        self.job.__globals__["call"] = self.command
        self.calls = []
        self.failure = ""
        self.live = {"t1":"antigravity", "t2":"codex"}
        self.pid = 77
        self.addr = "t9"

    def write(self, name, obj):
        (self.data/(name+".json")).write_text(json.dumps(obj))

    def command(self, tool, *args, timeout):
        self.calls.append((tool,*args))
        rc = 0
        if tool=="hc" and args[0]=="ls":
            if self.failure=="ls":
                raise OSError()
            out = {"terminals":[dict(address=k,state="live",agent=v,status="idle",where="SECRET")
                                for k,v in self.live.items()]}
        elif tool=="herdr-bg":
            out = {"schedules":[{"id":"crontab:2","name":"agy --key SECRET","modelRefs":["gemini"]},
                                {"id":"launchd:wrong","name":"Gemini","modelRefs":["codex"]},
                                {"id":"hermes:old","engine":"Gemini","desc":"SECRET"}]}
            rc = int(self.failure=="scan")
        elif tool=="herdr-new-chat":
            if self.failure=="open":
                return SimpleNamespace(returncode=1,stdout='{"ok":false,"error":"SECRET"}')
            provider = args[args.index("--model")+1]
            self.live[self.addr]=provider
            out = dict(ok=True,address=self.addr,tab_id="tab",provider=provider,prompt_sent=self.failure!="prompt")
        elif tool=="hc" and args[0]=="get":
            if self.failure=="get":
                raise OSError()
            name = self.live[args[1]]
            out = dict(address=args[1],state="live",created_ms=90,labels={"herdr.tab":"tab"},
                       status=None if name=="zsh" else dict(app=name,state="idle"),foreground=dict(name=name,pid=self.pid))
        elif tool=="hc" and args[0]=="send":
            out = {}
            rc = int(self.failure=="send")
        else:
            raise AssertionError((tool,args))
        return SimpleNamespace(returncode=rc,stdout=json.dumps(out))

    def switch(self, op="pause", dst="codex"):
        args = [op,"gemini"]+([dst] if op=="pause" else [])
        state = self.update(self.data,args)
        self.assertEqual(self.read(self.data),{"gemini":dst} if op=="pause" else {})
        return self.job(self.data,*state["handover"][1:4],self.read,fresh="--fresh" in state["handover"])

    def starts(self):
        return [c for c in self.calls if c[0]=="herdr-new-chat"]

    def sends(self):
        return [c for c in self.calls if c[:2]==("hc","send")]

    def test_inventory_and_new_chat(self):
        for path in (self.shared/"sample/SKILL.md", self.home/".codex/skills/demo/run.py",
                     self.home/".extra/skills/local/run.sh"):
            path.parent.mkdir(parents=True)
            path.write_text("查阅 Gemini 文档\nagy --some-flag SECRET\nherdr-new-chat --model gemini\n")
        (self.shared/"skill-share").mkdir()
        (self.shared/"skill-share/agents.txt").write_text("extra ~/.extra/skills\n")
        (self.home/".codex/skills/link").symlink_to(self.shared/"sample")
        (self.shared/"outside").symlink_to(self.home)
        self.assertTrue(self.switch()["ok"])
        report = self.file.read_text()
        for value in ("`t1`","`f1`","`f3`","crontab:2","hermes:old","SKILL.md:2","run.py:3","run.sh:2"):
            self.assertIn(value,report)
        self.assertEqual(report.count("SKILL.md:2"),1)
        for value in ("SECRET","t2","f2","wrong","SKILL.md:1","--some-flag"):
            self.assertNotIn(value,report)
        self.assertEqual(self.file.stat().st_mode & 0o777,0o600)
        launch, = self.starts()
        self.assertEqual(launch[1:-1],("--project","项目总控","--model","codex","--title","接班·gemini","--prompt"))
        for value in (str(self.file),"长期改动","同意","不读其他 Agent","原值","程序没有覆盖"):
            self.assertIn(value,launch[-1])

    def test_repeat_reuses_agent_but_resume_uses_original_model(self):
        self.assertTrue(self.switch()["ok"])
        with self.file.open("a") as f:
            f.write("人工记录：原值 abc\n")
        self.live["t3"]="agy"
        self.assertTrue(self.switch(dst="claude")["ok"])
        self.assertIn("人工记录",self.file.read_text())
        self.assertIn("`t3`",self.file.read_text())
        self.assertEqual(len(self.starts()),1)
        self.assertEqual(len(self.sends()),1)
        self.assertEqual(self.sends()[0][2:-1],("--if","idle","t9"))
        self.assertEqual(self.calls[-2][:3],("hc","get","t9"))
        self.calls.clear()
        self.addr="t10"
        self.assertTrue(self.switch("resume")["ok"])
        launch, = self.calls  # 不查询、发送或关闭旧接班窗口
        self.assertEqual(launch[:-1],("herdr-new-chat","--project","项目总控","--model","gemini","--title","还原·gemini","--prompt"))
        for text in (str(self.file),"逐项改回原样","只还原有记录","长期改动（含还原）","明确同意","不读其他 Agent"):
            self.assertIn(text,launch[-1])
        self.assertEqual(self.live["t9"],"codex")
        self.assertFalse(self.file.with_suffix(".json").exists())
        self.assertIn("人工记录",self.file.read_text())
        self.assertNotIn("handover",self.update(self.data,["resume","gemini"]))
        self.assertNotIn("handover",self.update(self.data,["status"]))
        self.addr="t11"
        self.assertTrue(self.switch()["ok"])
        self.assertEqual(self.starts()[-1][4:7],("codex","--title","接班·gemini"))
        self.assertEqual(json.loads(self.file.with_suffix(".json").read_text())["address"],"t11")
        self.assertFalse(self.sends())

    def test_restore_uses_original_model_if_substitute_closed(self):
        self.assertTrue(self.switch()["ok"])
        del self.live["t9"]
        self.addr="t10"
        self.assertTrue(self.switch("resume")["ok"])
        self.assertEqual(len(self.starts()),2)
        self.assertEqual(self.starts()[-1][4],"gemini")
        self.assertIn("已恢复",self.starts()[-1][-1])
        self.assertFalse(self.sends())

    def test_shell_never_receives_text(self):
        self.switch()
        self.live["t9"]="zsh"
        self.addr="t10"
        self.assertTrue(self.switch()["ok"])
        self.assertFalse(self.sends())
        self.assertEqual(len(self.starts()),2)

    def test_reused_address_and_lookup_failures(self):
        self.assertTrue(self.switch()["ok"])
        for failure in ("get","ls","other"):
            self.failure=failure
            self.pid+=1
            self.assertFalse(self.switch()["ok"])
        self.assertEqual(len(self.starts()),1)
        self.assertFalse(self.sends())

    def test_scan_and_receipt_failures_never_rollback_or_retry(self):
        self.failure="scan"
        self.assertIn("定时任务",self.switch()["warning"])
        self.assertIn("未能核实",self.file.read_text())
        self.assertEqual(len(self.starts()),1)
        self.failure="send"
        self.assertIn("未重发",self.switch()["warning"])
        self.assertEqual(len(self.sends()),1)
        self.assertEqual(self.read(self.data),{"gemini":"codex"})

    def test_restore_failure_still_retires_old_address_and_keeps_route_restored(self):
        for i,failure in enumerate(("open","prompt","missing")):
            with self.subTest(failure=failure):
                self.failure=""
                self.addr=f"t{20+i}"
                self.assertTrue(self.switch()["ok"])
                self.calls.clear()
                self.failure=failure
                if failure=="missing":
                    self.file.unlink()
                self.addr=f"t{30+i}"
                result=self.switch("resume")
                self.assertFalse(result["ok"])
                self.assertIn("还原",result["warning"])
                self.assertNotIn("SECRET",str(result))
                self.assertEqual(self.read(self.data),{})
                self.assertFalse(self.file.with_suffix(".json").exists())
                self.assertEqual(len(self.calls),0 if failure=="missing" else 1)
                self.assertFalse(self.sends())

    def test_open_failure_and_ambiguous_identity(self):
        self.failure="open"
        result=self.switch()
        self.assertFalse(result["ok"])
        self.assertNotIn("SECRET",str(result))
        self.failure="get"
        self.assertFalse(self.switch()["ok"])
        self.failure=""
        self.assertFalse(self.switch()["ok"])
        self.assertEqual(len(self.starts()),2)
        self.assertFalse(self.sends())

    def test_route_changed_skips_stale_work(self):
        self.assertTrue(self.job(self.data,"pause","gemini","codex",self.read)["stale"])
        self.assertFalse(self.calls)

    def test_repause_before_restore_worker_runs_does_not_reuse_previous_address(self):
        self.assertTrue(self.switch()["ok"])
        pending = self.update(self.data,["resume","gemini"])["handover"]
        self.addr="t10"
        self.assertTrue(self.switch()["ok"])
        self.assertTrue(self.job(self.data,*pending[1:],self.read)["stale"])
        self.assertEqual(len(self.starts()),2)
        self.assertFalse(self.sends())
        self.assertEqual(json.loads(self.file.with_suffix(".json").read_text())["address"],"t10")

    def test_schedule_extraction(self):
        refs=self.job.__globals__["BG"]["model_refs"]
        self.assertEqual(refs("sh /path/agy --foo && codex exec"),["codex","gemini"])
        self.assertEqual(refs("~/.codex/skills/notes --model codebuddy"),["codebuddy"])
        self.assertEqual(refs("pipecat deepseek-code"),[])

    def test_skill_hits_only_commands_not_indexes_or_mentions(self):
        for name in [".hub/test.md","index-cache/test.py","cache/test.sh","agents-index.json",
                     "index.json","huge.json","real.md","exec.py","mcp.json"]:
            p = self.shared/name
            p.parent.mkdir(parents=True,exist_ok=True)
            p.write_text("agy --model test\n" + ("x"*1048576 if name=="huge.json" else ""))
        (self.shared/"real.md").write_text(
            "Gemini 使用指南\n查阅 Gemini 文档\n# agy --help\n用模型 agy 做检查\n"
            "agy --model example\nherdr-new-chat --model gemini\n")
        (self.shared/"exec.py").write_text('name="gemini"\nsubprocess.run(["agy", "-p", task])\n')
        (self.shared/"mcp.json").write_text('{"model":"gemini", "agents":["gemini"]}\n{"command":"/usr/bin/agy"}\n')
        hits=self.job.__globals__["skill_hits"]("gemini")
        self.assertEqual(sorted(x.split("/")[-1] for x in hits),
                         ["exec.py:2","mcp.json:2","real.md:5","real.md:6"])

    def test_keep_three_pauses_plus_unresolved_and_preserve_old_notes(self):
        self.assertTrue(self.switch()["ok"])
        with self.file.open("a") as f:
            f.write("需保留的原值\n")
        self.assertTrue(self.switch()["ok"])
        self.addr="t10"
        self.assertTrue(self.switch("resume")["ok"])
        done=self.job.__globals__["RESTORED"]
        self.assertIn(done,self.starts()[-1][-1])
        with self.file.open("a") as f:
            f.write("已还原记录\n"+done+"\n")
        self.addr="t11"
        for _ in range(4):
            self.assertTrue(self.switch()["ok"])
        content=self.file.read_text()
        self.assertIn("需保留的原值",content)
        self.assertNotIn("已还原记录",content)
        self.assertEqual(content.count("gemini 暂停 →"),4)
        self.assertEqual(self.file.stat().st_mode & 0o777,0o600)

    def test_unconfirmed_restore_is_not_a_completion(self):
        self.assertTrue(self.switch()["ok"])
        self.addr="t10"
        self.assertTrue(self.switch("resume")["ok"])
        self.addr="t11"
        for _ in range(4):
            self.assertTrue(self.switch()["ok"])
        self.assertIn("已恢复，待核对",self.file.read_text())
        self.assertEqual(self.file.read_text().count("gemini 暂停 →"),4)

    def test_panel_command_in_isolated_home(self):
        # 通过面板使用的 CLI 和真实文件指针，只允许访问临时 HOME 的假命令。
        config = self.home/".config/herdr-app/hualun-qq2007.json"
        config.parent.mkdir(parents=True)
        config.write_text(json.dumps({"dataDir":str(self.data)}))
        tools = self.home/".local/bin"
        tools.mkdir(parents=True)
        for name, script in {
            "codex":"exit 99",
            "herdr-bg":"""echo '{"schedules":[]}'""",
            "herdr-new-chat":"""if test "$4" = gemini && test "$6" = 还原·gemini; then
  echo "$8" > "$HOME/restored"
  echo '{"ok":true,"prompt_sent":true,"address":"t10","provider":"gemini","tab_id":"restore"}'
  exit 0
fi
touch "$HOME/opened"
echo '{"ok":true,"prompt_sent":true,"address":"t9","provider":"codex","tab_id":"tab"}'""",
            "hc":"""case "$1" in
ls) if test -f "$HOME/opened"; then
  echo '{"terminals":[{"address":"t9","agent":"codex","state":"live"}]}'
else echo '{"terminals":[]}'; fi ;;
get) echo '{"address":"t9","state":"live","created_ms":1,"labels":{"herdr.tab":"tab"},"foreground":{"name":"codex","pid":11},"status":"done"}' ;;
send) echo "$3" > "$HOME/sent" ;;
*) exit 90 ;;
esac""",
        }.items():
            tool = tools/name
            tool.write_text("#!/bin/sh\n"+script+"\n")
            tool.chmod(0o700)
        def cli(*args):
            return json.loads(subprocess.check_output([sys.executable,"-B",str(BIN/"herdr-model-switch"),*args],
                              env={"HOME":str(self.home),"PATH":str(tools)+":/usr/bin:/bin"}))
        for args in (["pause","gemini","codex"],["resume","gemini"]):
            result = cli(*args)
            self.assertTrue(cli(*result["handover"])["ok"])
        self.assertIn("已恢复",self.file.read_text())
        self.assertIn("逐项改回原样",(self.home/"restored").read_text())
        self.assertFalse((self.home/"sent").exists())


if __name__=="__main__":
    unittest.main()
