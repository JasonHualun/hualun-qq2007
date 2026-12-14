"""只在临时 HOME 里模拟 Revive 和终端标签，不接触运行中的会话。"""
import json
import os
from pathlib import Path
import runpy
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

BIN = Path(__file__).resolve().parents[1]/"bin"


class ClaudePause(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name).resolve()
        env = patch.dict(os.environ, {"HOME":str(self.home)}, clear=True)
        env.start()
        self.addCleanup(env.stop)
        self.data = self.home/".claude/herdr-quota"
        self.data.mkdir(parents=True)
        (self.data/"models.json").write_text(json.dumps({"providers":[{"id":"claude"},{"id":"codex"}]}))
        self.labels = {
            "t1":{"revive.agent":"claude"},
            "t2":{"revive.agent":"claude","revive.auto":"off"},
            "t3":{"revive.agent":"claude","herdr.launcher":"deepseek-code"},
            "t4":{"revive.agent":"codex"},
        }
        self.update = runpy.run_path(str(BIN/"herdr-model-switch"))["update"]
        self.update.__globals__.update(subprocess=SimpleNamespace(run=self.hc),shutil=SimpleNamespace(which=lambda _:True))

    def hc(self, args, **kw):
        _,cmd,*rest = args
        if cmd=="ls":
            key,value = rest[1].split("=")
            out = {"terminals":[dict(address=a,state="live") for a,l in self.labels.items() if l.get(key)==value]}
        elif cmd=="get":
            out = dict(address=rest[0],state="live",labels=self.labels[rest[0]])
        else:
            self.assertEqual(cmd,"label")
            labels=self.labels[rest[0]]
            for op in rest[1:]:
                key,value=op.split("=",1)
                if value:labels[key]=value
                else:labels.pop(key,None)
            out={}
        return SimpleNamespace(returncode=0,stdout=json.dumps(out))

    def test_private_and_ordinary_bots_route_but_media_roles_do_not(self):
        routed=self.update.__globals__["routed"]
        self.update(self.data,["pause","claude","codex"])
        for bot in (None,{"id":"f_health_01"},{"id":"f_inbox_01"},{"private":True}):
            self.assertEqual(routed(self.data,"claude",bot),"codex")
        with self.assertRaisesRegex(ValueError,"原音视频"):
            routed(self.data,"claude",{"private":True,"requiresMedia":True})

    def test_pause_uses_revive_auto_before_restart_and_preserves_manual_off(self):
        plugin=self.home/".config/herdr-app/mods/revive/revive.mjs"
        plugin.parent.mkdir(parents=True)
        plugin.touch()
        original=json.loads(json.dumps(self.labels))
        self.update(self.data,["pause","claude","codex"])
        self.assertEqual(self.labels["t1"]["revive.auto"],"off")
        self.assertEqual(self.labels["t1"]["qq.pauseRevive"],"claude")
        for addr in ("t2","t3","t4"):self.assertEqual(self.labels[addr],original[addr])
        self.labels["t5"]={"revive.agent":"claude"}
        original["t5"]={"revive.agent":"claude"}
        self.update(self.data,["sync-revive"])
        self.assertEqual(self.labels["t5"]["revive.auto"],"off")
        self.update(self.data,["resume","claude"])
        self.update(self.data,["sync-revive"])
        self.assertEqual(self.labels,original)

    def test_interrupted_pause_does_not_disable_earlier_terminals(self):
        plugin=self.home/".config/herdr-app/mods/revive/revive.mjs"
        plugin.parent.mkdir(parents=True)
        plugin.touch()
        self.labels["t2"].pop("revive.auto")
        def fail_second(args,**kw):
            if args[1:3]==["label","t2"]:return SimpleNamespace(returncode=1)
            return self.hc(args,**kw)
        self.update.__globals__["subprocess"].run=fail_second
        with self.assertRaises(ValueError):self.update(self.data,["pause","claude","codex"])
        self.assertEqual(self.labels["t1"],{"revive.agent":"claude"})
        self.assertFalse((self.data/"model-switch.json").exists())

    def resume_fixture(self):
        decide=runpy.run_path(str(BIN/"herdr-resume"))["decide"]
        labels={"revive.agent":"claude","revive.session":"12345678-1234-1234-1234-123456789abc",
                "revive.cwd":str(self.home),"revive.at":"1"}
        calls=[]
        def hc(*args):
            calls.append(args[0])
            return json.dumps({"pid":10,"labels":labels})
        decide.__globals__.update(hc=hc,shell_started_ms=lambda _:10000,tty_of=lambda _:None,
                                  has_transcript=lambda *_:True)
        return decide,calls

    def test_without_revive_shell_fallback_also_respects_pause(self):
        decide,calls=self.resume_fixture()
        self.update(self.data,["pause","claude","codex"])
        self.assertEqual(decide("t1",10),"")
        self.assertEqual(calls,["get"])
        self.update(self.data,["resume","claude"])
        self.assertIn("claude --resume",decide("t1",10))
        self.assertFalse((self.data/"close-log.jsonl").exists())

    def test_unreadable_routes_log_once_and_continue_normal_resume(self):
        decide,_=self.resume_fixture()
        config=self.data/"model-switch.json"
        log=self.data/"close-log.jsonl"
        self.assertIn("claude --resume",decide("t1",10))
        self.assertFalse(log.exists())
        log.write_text('{"existing":true}\n')
        for i,raw in enumerate((b'{"invalid-content":', b'["invalid-content"]',
                                b'{"claude":"invalid-content"}', b'\xff\xfe', None),1):
            with self.subTest(raw=raw):
                if raw is None:
                    config.unlink()
                    config.mkdir()  # 实际读取错误，不依赖当前用户权限。
                else:config.write_bytes(raw)
                self.assertIn("claude --resume",decide("t1",10))
                lines=log.read_text().splitlines()
                self.assertEqual(len(lines),i+1)
                self.assertEqual(json.loads(lines[0]),{"existing":True})
                entry=json.loads(lines[-1])
                self.assertEqual(entry["addr"],"t1")
                self.assertIn("model-switch.json",entry["what"])
                self.assertNotIn("invalid-content",lines[-1])
                self.assertNotIn(str(self.home),lines[-1])

    def test_log_failure_does_not_block_resume_or_skip_other_checks(self):
        decide,calls=self.resume_fixture()
        (self.data/"model-switch.json").write_text("{")
        (self.data/"close-log.jsonl").mkdir()
        self.assertIn("claude --resume",decide("t1",10))
        decide.__globals__["has_transcript"]=lambda *_:False
        self.assertEqual(decide("t1",10),"")
        self.assertEqual(calls.count("label"),1)
