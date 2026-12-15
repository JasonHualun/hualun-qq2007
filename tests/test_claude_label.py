"""会话归属只用模拟进程和钩子元数据。安装测试只操作临时目录。"""
import io
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]


class LabelOwner(unittest.TestCase):
    def setUp(self):
        self.main = runpy.run_path(str(ROOT / "bin/herdr-session-label"))["main"]
        self.fg = dict(pid=20, argv=["/bin/claude-real", "--model", "example"], cwd="/project")
        self.term = dict(address="t9", state="live", foreground=self.fg, pid=10, argv=["zsh"],
                         labels={"revive.session": "main"})
        self.tree = {20: (10, "claude-real"), 21: (20, "sh"), 22: (21, "claude-real"), 23: (22, "bash")}
        self.writes = []

        def hc(cmd, addr, *args):
            self.assertEqual(addr, "t9")
            if cmd == "get":
                return json.dumps(self.term)
            self.assertEqual(cmd, "label")
            self.writes.append(dict(x.split("=", 1) for x in args))

        self.main.__globals__.update(hc=hc, process=self.tree.__getitem__)

    def fire(self, parent, event="SessionStart", sid="main", cwd="/project", reason="exit"):
        data = dict(session_id=sid, hook_event_name=event, cwd=cwd, reason=reason)
        with patch.dict(os.environ, {"HC_TERMINAL_ID": "t9"}, clear=True), \
             patch.object(os, "getppid", return_value=parent), \
             patch.object(sys, "stdin", io.StringIO(json.dumps(data))):
            self.main()

    def test_interactive_real_and_shell_hook(self):
        self.fire(21)
        self.assertEqual(self.writes[0]["revive.cwd"], "/project")
        self.assertEqual(json.loads(self.writes[0]["revive.flags"]), ["--model", "example"])
        self.fire(20, "SessionEnd", reason="resume")
        self.fire(20, "SessionEnd", sid="old")
        self.assertEqual(len(self.writes), 1)
        self.fire(20, "SessionEnd")
        self.assertEqual(self.writes[1]["revive.session"], "")

    def test_nested_agent_or_other_child_cannot_set_or_clear(self):
        for name in ("claude-real", "claude", "node", "python3", "2.1.337"):
            for parent in (20, 21):
                self.tree[22] = (parent, name)
                self.fire(23, sid="nested", cwd="/scratchpad/t")
                self.fire(22, "SessionEnd")
        self.fg["pid"] = 22  # 嵌套进程临时切到前台
        self.fire(23, sid="nested")
        self.assertEqual(self.writes, [])

    def test_print_modes_and_wrong_foreground_are_ignored(self):
        for flags in (["claude", "-p"], ["claude-real", "--print"], ["claude-real", "--print=true"],
                      ["node", "/pkg/claude-code/cli.js", "-p"], ["zsh"], []):
            self.fg["argv"] = flags
            self.fire(20)
            self.fire(20, "SessionEnd")
        self.fg["argv"] = ["claude"]
        self.term["foreground"] = {}
        self.fire(20)
        self.assertEqual(self.writes, [])

    def test_direct_terminal_and_npm(self):
        self.term["pid"] = 20
        for args in (["claude"], ["node", "/pkg/claude-code/cli.js"]):
            self.fg["argv"] = args
            self.fire(20)
        self.assertEqual(len(self.writes), 2)


class ReviveInstall(unittest.TestCase):
    def test_guard_is_reversible_and_keeps_stdin_and_custom_commands(self):
        api = runpy.run_path(str(ROOT / "scripts/cc_settings.py"))
        cmd = 'node "$HOME/.config/herdr-app/mods/revive/revive.mjs" hook'
        custom = cmd + " --custom"
        with tempfile.TemporaryDirectory() as tmp:
            sp, rp = Path(tmp)/"settings.json", str(Path(tmp)/"record")
            settings = {"hooks": {ev: [{"hooks": [dict(type="command", command=x) for x in (cmd,custom)]}]
                                  for ev in ("SessionStart","SessionEnd")}}
            original = json.dumps(settings)
            sp.write_text(original)
            with patch("sys.stdout", new=io.StringIO()):
                for _ in range(2):
                    api["install"](str(sp), rp, "-", "check_owner")
                for groups in json.loads(sp.read_text())["hooks"].values():
                    first, untouched = groups[0]["hooks"]
                    self.assertEqual(untouched["command"], custom)
                    self.assertEqual(first["command"].count("--check-owner"), 1)
                    for status in (0, 1):
                        script = 'node() { cat; }; check_owner() { return %d; }; ' % status + first["command"]
                        out = subprocess.check_output(["/bin/sh", "-c", script], input=b"mock")
                        self.assertEqual(out, b"mock" if status == 0 else b"")
                api["uninstall"](str(sp), rp)
            self.assertEqual(sp.read_text(), original)
