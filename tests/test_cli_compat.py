import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "mods/hualun-chat/bin"))
import compat


class ClientCompatibility(unittest.TestCase):
    def test_only_changed_clients_are_probed_and_failures_retry(self):
        old = {"Claude":"1.0.0","Codex":"1.0.0"}
        def output(binary, *args):
            if binary == "hc":
                self.assertEqual(args[-1], "--help")
                return "--if --json"
            self.assertEqual(args, ("--version",))
            return "2.0.0" if binary == "codex" else "1.0.0"
        with patch.object(compat.shutil, "which", side_effect=lambda cmd: None if cmd=="agy" else cmd), \
             patch.object(compat, "output", side_effect=output), patch.object(compat, "probe", return_value=["恢复会话"]) as probe:
            first = compat.check(old)
            probe.assert_called_once_with("Codex","codex")
            self.assertEqual(first["versions"],old)
            self.assertIn("恢复会话",first["notices"][0])
            probe.return_value = []
            second = compat.check(first["versions"])
            self.assertEqual(second["versions"]["Codex"], "2.0.0")
            self.assertEqual(compat.check(second["versions"])["notices"], [])
            self.assertEqual(probe.call_count, 2)

    def test_missing_flags(self):
        with patch.object(compat,"output",return_value="--model"):
            self.assertEqual(compat.probe("Codex","codex"),["授权选项","恢复会话"])
            self.assertEqual(compat.probe("Claude","claude"),["恢复会话","权限确认"])

    def test_dispatch_once_and_match_report(self):
        import json, os, tempfile
        from types import SimpleNamespace
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            repo = root / "src"
            (repo/".git").mkdir(parents=True)
            (repo/"mods/hualun-chat/bin").mkdir(parents=True)
            (repo/"mods/hualun-chat/bin/talk.py").touch()
            (repo/"bin").mkdir()
            (repo/"bin/herdr-bg").touch()
            fake_version = {"Codex":"1.0.0","Gemini":"1.1.0"}
            def check(old,observed,paused):
                observed.update(fake_version)
                return dict(versions=fake_version,notices=[])
            def output(cmd,*args):
                if cmd=="hc":
                    return json.dumps(dict(labels={"compat.run":tag}))
                if args[0]=="status":
                    return '{"routes":{}}'
                return args[-1]
            with patch.object(compat,"ROOT",root),patch.object(compat,"STATE",root/"test.json"), \
                 patch.object(compat,"BIN",repo/"bin"),patch.object(compat,"check",side_effect=check), \
                 patch.object(compat,"output",side_effect=output),patch.object(compat.shutil,"which",return_value="ok"), \
                 patch.object(compat.subprocess,"run",return_value=SimpleNamespace(returncode=0,stdout='{"address":"t99"}')) as run:
                compat.main(["resume"])
                compat.main(["tick"])
                run.assert_not_called()
                compat.main(["pause"])
                fake_version.update(Codex="1.2.0",Gemini="1.2.0")
                compat.main(["tick"])
                run.assert_not_called()
                compat.main(["select","gemini"])
                compat.main(["resume"])
                state=compat.main(["tick"])
                tag=state["active"]["tag"]
                self.assertEqual(run.call_args.args[0][-3:-1],["agy","-i"])
                compat.main(["tick"])
                with patch.dict(os.environ,{"HC_TERMINAL_ID":"t100"}),self.assertRaises(ValueError):
                    compat.main(["finish",tag,"fixed"])
                with patch.dict(os.environ,{"HC_TERMINAL_ID":"t99"}):
                    result=compat.main(["finish",tag,"fixed"])
                self.assertIn("已适配并验证",result["last"])
                self.assertNotIn("active",result)
                compat.main(["tick"])
                run.assert_called_once()
