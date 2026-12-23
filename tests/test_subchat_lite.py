"""Check worker dispatch without spending model quota."""
import runpy
import unittest
from pathlib import Path
from unittest.mock import patch
from types import SimpleNamespace

dispatch = runpy.run_path(str(Path(__file__).resolve().parents[1] /
                              "skills/herdr-subchat/scripts/lite.py"))["dispatch"]


@patch.dict("os.environ", {"CODEX_SANDBOX_NETWORK_DISABLED": "0"})
class WorkerTests(unittest.TestCase):
    def setUp(self):
        route = patch.dict(dispatch.__globals__, resolve=lambda provider: provider)
        route.start()
        self.addCleanup(route.stop)

    @patch("runpy.run_path")
    def test_restricted_parent_stops_before_submission(self, load):
        with patch.dict("os.environ", {"CODEX_SANDBOX_NETWORK_DISABLED": "1"}):
            with self.assertRaisesRegex(SystemExit, "禁网.*未派发"):
                dispatch("codex", "Q")
        with patch("tempfile.gettempdir", side_effect=FileNotFoundError):
            with self.assertRaisesRegex(SystemExit, "临时目录.*未派发"):
                dispatch("codex", "Q")
        load.assert_not_called()

    @patch("subprocess.run")
    @patch("runpy.run_path")
    def test_codex_uses_chat_helper(self, load, run):
        load.return_value = {"lite_codex": lambda model, task: {"ok":True,"text":model+task}}
        self.assertEqual(dispatch("codex", "abc", "example"), "exampleabc")
        run.assert_not_called()

    @patch("subprocess.run")
    def test_claude_text_and_read(self, run):
        run.return_value = SimpleNamespace(returncode=0, stdout="42")
        for read in (False, True):
            self.assertEqual(dispatch("claude", "Q", read=read), "42")
            cmd = run.call_args.args[0]
            self.assertEqual(cmd[0], "claude")
            self.assertIn("--no-session-persistence", cmd)
            self.assertIn("--strict-mcp-config", cmd)
            self.assertEqual(cmd[cmd.index("--tools")+1], "Read,Grep,Glob" if read else "")
            self.assertEqual(run.call_args.kwargs["input"], "Q")

    @patch("subprocess.run")
    def test_gemini_print_and_cleanup(self, run):
        def respond(cmd, **kwargs):
            self.assertEqual(cmd[0], "agy")
            self.assertEqual(cmd[cmd.index("-p")+1], "Q")
            self.assertNotIn("--dangerously-skip-permissions", cmd)
            self.assertIn("tools: []", (Path(kwargs["cwd"])/".agents/agents/herdr-lite.md").read_text())
            return SimpleNamespace(returncode=0, stdout='{"status":"SUCCESS","response":"63"}')
        run.side_effect = respond
        self.assertEqual(dispatch("gemini", "Q"), "63")
        self.assertFalse(Path(run.call_args.kwargs["cwd"]).exists())

    @patch("subprocess.run")
    def test_login_failure_no_retry(self, run):
        run.return_value = SimpleNamespace(returncode=1)
        with self.assertRaises(SystemExit):
            dispatch("claude", "Q")
        self.assertEqual(run.call_count, 1)


class ManagerTests(unittest.TestCase):
    """Exercise the installed layout with synthetic state and fake launchers only."""

    def setUp(self):
        import tempfile
        import sys
        import os
        root = Path(__file__).resolve().parents[1]
        home = tempfile.TemporaryDirectory()
        self.addCleanup(home.cleanup)
        self.home = Path(home.name)
        bins = self.home / ".local/bin"
        bins.mkdir(parents=True)
        self.switch = bins / "herdr-model-switch"
        self.switch.symlink_to(root / "bin/herdr-model-switch")
        self.routes = self.home / ".claude/herdr-quota/model-switch.json"
        self.routes.parent.mkdir(parents=True)
        self.log = self.home / "launches"
        self.env = {"HOME":home.name, "PATH":str(bins), "LOG":str(self.log)}
        (bins/"python3").symlink_to(sys.executable)
        self.talk = self.home / ".config/herdr-app/mods/hualun-chat/bin/talk.py"
        self.talk.parent.mkdir(parents=True)
        self.talk.symlink_to(root / "mods/hualun-chat/bin/talk.py")
        self.lite = root / "skills/herdr-subchat/scripts/lite.py"
        for name in ("claude", "codex", "agy"):
            exe = bins / name
            exe.write_text("""#!/bin/sh
echo "${0##*/} $*" >> "$LOG"
case "${0##*/}" in
  codex) echo '{"type":"item.completed","item":{"type":"agent_message","text":"OK"}}'
         echo '{"type":"turn.completed","usage":{}}' ;;
  agy) echo '{"status":"SUCCESS","response":"OK"}' ;;
  *) echo OK ;;
esac
""")
            exe.chmod(0o700)

    def invoke(self, *args, chat=False):
        import subprocess
        import sys
        return subprocess.run([sys.executable, "-B", str(self.talk if chat else self.lite), *args],
                              text=True, input="Q", capture_output=True, timeout=10, env=self.env)

    def test_paused_text_switches_once_without_old_model(self):
        self.routes.write_text('{"claude":"codex","gemini":"codex"}')
        for source in ("claude","agy","gemini"):
            result = self.invoke(source, "--model", "old-model")
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(result.stdout.strip(), "OK")
        lines = self.log.read_text().splitlines()
        self.assertEqual(len(lines), 3)
        for line in lines:
            self.assertTrue(line.startswith("codex exec "))
            self.assertIn("--sandbox read-only", line)
            self.assertNotIn("old-model", line)

    def test_no_route_keeps_read_and_model(self):
        result = self.invoke("claude","--read","--model","opus")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("--allowedTools Read,Grep,Glob --model opus", self.log.read_text())

    def test_unsafe_or_invalid_route_stops(self):
        self.routes.write_text('{"claude":"codex"}')
        self.assertIn("只读", self.invoke("claude","--read").stderr)
        for route in ('{"claude":"pi"}', '{"claude":"codex","codex":"claude"}', '{'):
            self.routes.write_text(route)
            self.assertNotEqual(self.invoke("claude").returncode, 0)
        self.switch.unlink()
        self.assertIn("未派发", self.invoke("claude").stderr)
        self.assertFalse(self.log.exists())

    def test_quick_question_rechecks_pause(self):
        import json
        self.routes.write_text('{"codex":"gemini"}')
        result = self.invoke("lite-codex","example","Q",chat=True)
        self.assertFalse(json.loads(result.stdout)["ok"])
        self.assertFalse(self.log.exists())
        self.routes.write_text('{}')
        self.assertTrue(json.loads(self.invoke("lite-codex","example","Q",chat=True).stdout)["ok"])
        self.assertEqual(len(self.log.read_text().splitlines()), 1)
