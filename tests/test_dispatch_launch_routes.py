"""Fake controller tests. No real AI, terminal or account access."""
import contextlib
import io
import json
import os
from pathlib import Path
import runpy
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

BIN = Path(__file__).resolve().parents[1] / 'bin'


class LaunchRoutes(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.home = Path(root.name)
        env = patch.dict(os.environ, {'HOME': root.name}, clear=True)
        env.start()
        self.addCleanup(env.stop)
        self.data = self.home / '.claude/herdr-quota'
        self.data.mkdir(parents=True)
        self.bot = dict(id="demo", model="claude", name="Demo", role="Test",
                        submodel="old-engine", level="high")
        self.models = [dict(id=p, defaultModel="new-"+p) for p in ("claude", "codex", "gemini")]
        self.launches = []
        self.host = dict(cwd=root.name, argv=["codex"])
        self.trust = lambda *_: None
        self.switch({"claude": "codex"})

    def switch(self, mapping):
        (self.data / "model-switch.json").write_text(json.dumps(mapping))

    def fake(self, cmd, **kw):
        if cmd[1] == "run":
            self.launches.append(cmd[cmd.index("--")+1:])
        elif cmd[1] == "do":
            self.launches.append(json.loads(cmd[-1])["argv"])
        else:
            self.assertEqual(cmd[1], "label")
        return SimpleNamespace(returncode=0, stdout='{"address":"t2"}', stderr="")

    def launch(self, kind, *extra):
        main = runpy.run_path(str(BIN / ("herdr-new-" + kind)))["main"]
        args = ["--bot", "demo"] if kind == "chat" else ["--members", "demo", "--host-addr", "t1"]
        main.__globals__.update(lookup_bot=lambda _: self.bot, run_cmd=self.fake,
            load_models=lambda: dict(defaultProvider="claude", providers=self.models),
            command_exists=lambda _: True, hc_get=lambda _: dict(argv=self.launches[-1]) if self.launches else self.host,
            herdr_ls=lambda: None, next_bot_title=lambda _, name: name,
            resolve_target_space=lambda *_: (dict(id="s"), str(self.home)),
            all_terminals_map=lambda _: {"t2": dict(address="t2",space_id="s",space_name="Test",
                tab_id="tab",tab_name="Demo")} if self.launches else {},
            wait_agent_ready=lambda *_: (True,""), send_when_ready=lambda *_: (True,""),
            trust_folder=self.trust, time=SimpleNamespace(time=iter(range(25)).__next__, sleep=lambda _: None))
        with patch.object(sys, "argv", [kind, *args, *extra]), contextlib.redirect_stdout(io.StringIO()) as out:
            try:
                main()
            except main.__globals__["CliError"] as exc:
                return {"ok": False, "error": str(exc)}
            except SystemExit as exc:
                self.assertEqual(exc.code, 1)
        return json.loads(out.getvalue())

    def test_chat_and_group_launch_only_the_replacement(self):
        for kind in ["chat", "group"]:
            self.launches.clear()
            self.assertTrue(self.launch(kind)["ok"])
            argv, = self.launches
            self.assertEqual(argv[0], "codex")
            self.assertIn("new-codex", argv)
            self.assertNotIn("old-engine", argv)
            if kind == "group":
                self.assertIn("read-only", argv)
                self.assertIn("never", argv)
            else:
                self.assertIn("Test", argv[-1])

    def test_unchanged_editable_member(self):
        self.switch({})
        self.assertTrue(self.launch("group","--can-edit","1")["ok"])
        argv, = self.launches
        self.assertEqual(argv[0], "claude")
        self.assertIn("old-engine", argv)

    def test_readonly_replacement_is_not_downgraded(self):
        self.switch({"claude":"gemini"})
        self.assertIn("只读", self.launch("group")["error"])
        self.assertFalse(self.launches)
        self.assertTrue(self.launch("group","--can-edit","1")["ok"])
        argv, = self.launches
        self.assertEqual(argv[0], "agy")

    def test_media_override(self):
        self.bot["requiresMedia"] = True
        for kind in ["chat", "group"]:
            self.assertIn("音视频", self.launch(kind)["error"])
        self.assertFalse(self.launch("chat", "--model", "codex")["ok"])
        self.assertFalse(self.launches)

    def test_missing_and_broken_replacement(self):
        self.models[:] = [self.models[0]]
        for kind in ["chat", "group"]:
            self.assertFalse(self.launch(kind)["ok"])
        self.switch({"claude":"codex", "codex":"claude"})
        for kind in ["chat", "group"]:
            self.assertFalse(self.launch(kind)["ok"])
        self.assertFalse(self.launches)

    def test_paused_group_owner(self):
        self.host["argv"] = ["claude"]
        self.assertFalse(self.launch("group")["ok"])
        self.assertFalse(self.launches)

    def test_pause_between_preparation_and_launch(self):
        self.trust = lambda *_: self.switch({"claude":"codex"})
        self.switch({})
        self.assertFalse(self.launch("chat")["ok"])
        self.switch({})
        self.assertFalse(self.launch("group", "--can-edit", "1")["ok"])
        self.assertFalse(self.launches)

    def test_provider_aliases(self):
        self.bot["model"] = "claude-code"
        self.assertTrue(self.launch("group")["ok"])
        self.assertEqual(self.launches[0][0], "codex")
        self.launches.clear()
        self.switch({"gemini":"codex"})
        self.assertTrue(self.launch("chat", "--model", "agy")["ok"])
        self.assertEqual(self.launches[0][0], "codex")
        self.assertNotIn("old-engine", self.launches[0])

    def test_foreground_changed_before_message(self):
        for kind in ("chat", "group"):
            mod = runpy.run_path(str(BIN / ("herdr-new-" + kind)))
            ready = mod["wait_agent_ready" if kind == "chat" else "send_when_ready"]
            ready.__globals__.update(
                hc_get=lambda _: dict(foreground={"name":"claude"},status={"state":"idle"}),
                run_cmd=lambda *_args, **_kwargs: self.fail("should not send"))
            args = ("t2", "codex", 3) if kind == "chat" else ("t2", "hello", "codex")
            self.assertFalse(ready(*args)[0])
