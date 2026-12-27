"""Only synthetic files and mocked processes; never control installed services."""
import importlib.machinery
import json
import os
from pathlib import Path
import plistlib
import tempfile
import types
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
bg = types.ModuleType("herdr_bg_test")
importlib.machinery.SourceFileLoader("herdr_bg_test", str(ROOT / "bin/herdr-bg")).exec_module(bg)


class Bulk(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.base = Path(folder.name).resolve()
        self.jobs = self.base / "jobs.json"
        self.path = self.base / "schedules.json"
        self.friends = [{"id": "bot", "name": "Bot", "realCwd": str(self.base)}]
        self.before = [{"name": "test", "id": 1, "cron": "* * * * *"},
                       {"name": "off", "id": 2, "enabled": False}]
        self.path.write_text(json.dumps(self.before))
        self.jobs.write_text(json.dumps({"jobs": [{"name": "test", "id": "H", "state": "scheduled", "enabled": True}]}))

        def scan():
            now = bg.datetime.now()
            return {"schedules": bg.scan_project_schedules(self.friends, now)
                    + bg.scan_hermes_cron([], {}, now) + [
                        {"id": "cron", "enabled": True, "name": "unreadable", "control": None},
                        {"id": "running", "enabled": True, "name": "running", "status": "running"}],
                    "daemons": []}
        for key, value in [("get_data_dir", lambda: self.base), ("load_friends", lambda _: self.friends),
                           ("HERMES_JOBS_FILE", self.jobs), ("LAUNCH_AGENTS_DIR", self.base),
                           ("collect_scan", scan)]:
            manager = patch.object(bg, key, value)
            manager.start()
            self.addCleanup(manager.stop)
        self.subprocess = patch.object(bg.subprocess, "run", side_effect=AssertionError("no system commands"))
        self.subprocess.start()
        self.addCleanup(self.subprocess.stop)
        self.signal = patch.object(bg.os, "kill", side_effect=AssertionError("no signals"))
        self.signal.start()
        self.addCleanup(self.signal.stop)

    def apply(self, action="pause-all"):
        preview = bg.batch(action, "")
        return bg.batch(action, preview["confirm"])

    def test_repeated_pause_and_restore_after_disk_reload(self):
        r = self.apply()
        self.assertEqual(len(r["skipped"]), 2)
        self.assertEqual(len(r["done"]), 2)
        raw = bg.batch_file().read_text()
        self.assertNotIn("test", raw)
        self.assertNotIn(str(self.base), raw)
        self.assertEqual(self.apply()["done"], [])
        self.assertEqual(bg.batch_file().read_text(), raw)
        rows = json.loads(self.path.read_text())
        self.assertEqual([x["enabled"] for x in rows], [False, False])
        rows.append({"name": "new", "enabled": False})
        self.path.write_text(json.dumps(rows))
        self.assertEqual(len(self.apply("restore-all")["done"]), 2)
        self.assertEqual(json.loads(self.path.read_text()), self.before + [rows[-1]])
        self.assertEqual(json.loads(self.jobs.read_text())["jobs"][0]["state"], "scheduled")
        self.assertFalse(bg.read_batch())

    def test_changed_or_deleted_jobs_are_not_enabled(self):
        self.apply()
        self.jobs.unlink()
        rows = json.loads(self.path.read_text())
        rows[0]["name"] = "edited"
        self.path.write_text(json.dumps(rows))
        r = self.apply("restore-all")
        self.assertFalse(r["done"])
        self.assertEqual(json.loads(self.path.read_text()), rows)
        self.assertEqual(len(bg.read_batch()), 2)

    def test_failed_item_not_added_to_restore(self):
        orig = bg.atomic_json
        def fail_target(path, *args):
            if path == self.path:
                raise PermissionError
            orig(path, *args)
        with patch.object(bg, "atomic_json", side_effect=fail_target):
            r = self.apply()
        self.assertEqual(len(r["failed"]), 1)
        self.assertEqual(len(bg.read_batch()), 1)
        self.assertEqual(json.loads(self.path.read_text()), self.before)

    def test_change_during_preview_refuses_to_execute(self):
        token = bg.batch("pause-all", "")["confirm"]
        self.jobs.unlink()
        with self.assertRaises(ValueError):
            bg.batch("pause-all", token)
        self.assertFalse(bg.read_batch())
        self.assertEqual(json.loads(self.path.read_text()), self.before)

    def test_manual_control_and_duplicate_identity(self):
        self.apply()
        args = types.SimpleNamespace(kind="project", file=str(self.path), id="1", label="")
        bg.forget_manual_change(args)
        self.assertEqual(len(self.apply("restore-all")["done"]), 1)
        self.assertFalse(json.loads(self.path.read_text())[0]["enabled"])
        self.path.write_text(json.dumps([self.before[0], self.before[0]]))
        self.assertEqual(len(self.apply()["done"]), 1)
        self.assertEqual(json.loads(self.path.read_text()), [self.before[0], self.before[0]])

    def test_launch_calendar_checks_state_and_restores(self):
        label = "local.hualun.recycle"
        f = self.base / (label + ".plist")
        config = {"Label": label, "StartInterval": 86400, "ProgramArguments": ["/tmp/sample"]}
        f.write_bytes(plistlib.dumps(config))
        ctrl = {"kind": "launchd", "label": label, "plist": str(f)}
        states = {label: ("-", "0")}
        disabled = set()
        def launch(args, **kwargs):
            cmd = args[1]
            if cmd == "disable":
                disabled.add(label)
            elif cmd == "bootout":
                states.pop(label)
            elif cmd == "enable":
                disabled.remove(label)
            elif cmd == "bootstrap":
                states[label] = ("-", "0")
            else:
                self.assertEqual(cmd, "print-disabled")
            return types.SimpleNamespace(returncode=0, stdout='disabled services = {\n' +
                ('"local.hualun.recycle" => disabled\n' if disabled else '') + '}')
        with patch.object(bg.subprocess, "run", side_effect=launch), patch.object(bg, "get_launchctl_map", return_value=states):
            rec, pause = bg.launch_values(ctrl, None, None)
            pause()
            self.assertIn(label, disabled)
            _, restore = bg.launch_values(ctrl, rec, None)
            restore()
            self.assertFalse(disabled)
            disabled.add(label)
            bg.atomic_json(bg.batch_file(), {bg.digest("launchd:" + label): rec})
            args = types.SimpleNamespace(kind="launchd", cmd="start", label=label, file="", id="")
            with patch("builtins.print"):
                bg.manual_control(args)
            self.assertFalse(disabled)
            self.assertFalse(bg.read_batch())
            def timeout_after_bootout(args, **kwargs):
                result = launch(args)
                if args[1] == "bootout":
                    raise bg.subprocess.TimeoutExpired("launchctl", 6)
                return result
            with patch.object(bg.subprocess, "run", side_effect=timeout_after_bootout):
                with self.assertRaises(bg.subprocess.TimeoutExpired):
                    bg.launch_values(ctrl, None, None)[1]()
            self.assertFalse(disabled)
            self.assertIn(label, states)
            bg.launch_values(ctrl, None, None)[1]()
            bg.atomic_json(bg.batch_file(), {bg.digest("launchd:" + label): rec})
            def interrupted(args, **kwargs):
                if args[1] == "bootstrap":
                    raise KeyboardInterrupt
                return launch(args)
            with patch.object(bg.subprocess, "run", side_effect=interrupted):
                with self.assertRaises(KeyboardInterrupt):
                    bg.manual_control(args)
            self.assertFalse(disabled)
            self.assertNotIn(label, states)
            with patch("builtins.print"):
                bg.manual_control(args)
            self.assertIn(label, states)
            self.assertFalse(bg.read_batch())
            bg.launch_values(ctrl, None, None)[1]()
            bg.atomic_json(bg.batch_file(), {bg.digest("launchd:" + label): rec})
            f.write_bytes(plistlib.dumps({**config, "StartInterval": 300}))
            with self.assertRaises(ValueError):
                bg.manual_control(args)
            self.assertIn(label, disabled)
            args.reviewed_plist = bg.hashlib.sha256(f.read_bytes()).hexdigest()
            f.write_bytes(plistlib.dumps({**config, "StartInterval": 600}))
            with self.assertRaises(ValueError):
                bg.manual_control(args)
            scan = {"schedules":[{"id":"launchd:" + label, "control":dict(ctrl)}], "daemons":[]}
            with patch.object(bg, "collect_scan", return_value=scan), patch.object(bg, "system_memory", return_value={}), patch("builtins.print"):
                bg.do_scan()
                args.reviewed_plist=scan["schedules"][0]["control"]["changedPlist"]
                bg.manual_control(args)
            self.assertNotIn(label, disabled)
            self.assertFalse(bg.read_batch())
            with self.assertRaises(ValueError):
                bg.manual_control(args)
            states[label] = ("122", "0")
            with self.assertRaises(ValueError):
                bg.launch_values(ctrl, None, None)
            states[label] = ("-", "0")
            f.write_bytes(plistlib.dumps({**config, "RunAtLoad": True}))
            with self.assertRaises(ValueError):
                bg.launch_values(ctrl, None, None)

    def test_pause_journal_after_rollback_or_unknown_status(self):
        row = {"id":"launchd:x", "control":{"kind":"launchd","label":"x"}, "name":"x","enabled":True}
        def fail():
            raise ValueError("not confirmed")
        for status, keep in [((False, True, True),False), ((True, False, False),True), ((False, False, False),True)]:
            bg.atomic_json(bg.batch_file(), {})
            with patch.object(bg, "collect_scan", return_value={"schedules":[row]}), \
                 patch.object(bg, "prepare", return_value=({"before":"x","after":"x"}, fail)), \
                 patch.object(bg, "observe_launch", return_value=status):
                self.assertEqual(len(self.apply()["failed"]),1)
                self.assertEqual(bool(bg.read_batch()),keep)

    def test_failed_file_pause_ignores_unrelated_config_edit(self):
        original = bg.atomic_json
        def change(path, *args):
            if path == self.path:
                self.path.write_text(json.dumps([{**self.before[0],"name":"edited"}]))
                raise ValueError("changed")
            original(path,*args)
        with patch.object(bg, "atomic_json", side_effect=change):
            self.assertEqual(len(self.apply()["failed"]),1)
        self.assertEqual(len(bg.read_batch()),1)
        self.assertIn(bg.digest("hermes:H"),bg.read_batch())

    def test_release_protects_daemons_and_rechecks_pid(self):
        preview = {"pid": 42, "kind": "process", "name": "preview", "ownerId": "bot", "running": True, "rawName": "http.server"}
        with patch.object(bg, "inspect_preview", return_value=("first","1234")):
            ready, skipped = bg.release_plan([preview, {**preview,"kind":"launchd"}, {**preview,"ownerId":None}])
        self.assertEqual((len(ready),len(skipped)),(1,2))
        with patch.object(bg, "inspect_preview", return_value=("second","1234")):
            with self.assertRaises(ValueError):
                bg.release_one(("preview",42),"first")
        with patch.object(bg, "inspect_preview", return_value=("first","1234")), patch.object(bg.os,"kill",side_effect=[None,ProcessLookupError]) as kill:
            bg.release_one(("preview",42),"first")
            self.assertEqual(kill.call_count,2)

    def test_preview_requires_port_consent_and_idle_sessions(self):
        row = f"{os.getuid()} ?? 0.0 Mon Dec 14 02:00:00 2026"
        cmd = "python3 -m http.server 1234 --bind 127.0.0.1"
        process = [row, cmd, "/bin/python3", "n127.0.0.1:1234"]
        with patch.object(bg.subprocess, "check_output", side_effect=process):
            with self.assertRaisesRegex(ValueError, "未明确允许"):
                bg.inspect_preview(1234)
        (self.base / "bg-config.json").write_text('{"releasablePreviewPorts":[1234]}')
        for status in ("working", {"state":"blocked"}, "unknown"):
            with patch.object(bg.subprocess, "check_output", side_effect=process + [json.dumps({"terminals":[{"status":status}]})]):
                with self.assertRaises(ValueError):
                    bg.inspect_preview(1234)
        with patch.object(bg.subprocess, "check_output", side_effect=process + ['{"terminals":[{"status":"idle"}]}']) as read:
            self.assertEqual(bg.inspect_preview(1234)[1], "1234")
            self.assertEqual(read.call_args_list[0].kwargs["env"]["LC_ALL"],"C")
            self.assertEqual(read.call_args_list[1].args[0][-1], "command=")
            self.assertIn("-ww",read.call_args_list[2].args[0])
            self.assertEqual(read.call_args_list[2].args[0][-1], "comm=")

    def test_zombie_is_already_stopped(self):
        with patch.object(bg, "inspect_preview", return_value=("first", "1234")), patch.object(bg.os, "kill") as kill, \
             patch.object(bg.subprocess, "check_output", return_value="Z+"):
            bg.release_one(("preview",42),"first")
            self.assertEqual(kill.call_count, 2)

    def test_no_positional_ids(self):
        rows = [{"name":"a"}, {"name":"b","id":""}, {"name":"c","id":0}, {"name":"d","id":False}]
        self.path.write_text(json.dumps(rows))
        self.jobs.write_text(json.dumps(rows))
        self.assertEqual(self.apply()["done"], [])
        self.assertEqual(json.loads(self.path.read_text()),rows)
        self.assertFalse(bg.read_batch())

    def test_manual_stop_keeps_state_and_paths_are_canonical(self):
        self.apply()
        path = self.base / "alias"
        path.symlink_to(self.path)
        args = types.SimpleNamespace(kind="project", file=str(path), id="1", label="", cmd="toggle", enable="false", pid=0)
        with patch.object(bg, "do_control"):
            bg.manual_control(args)
            self.assertEqual(len(bg.read_batch()), 2)
            args.enable=True
            bg.manual_control(args)
            self.assertEqual(len(bg.read_batch()), 1)
            key = bg.digest("launchd:local.test")
            bg.atomic_json(bg.batch_file(), {key:{"before":"a","after":"b"}})
            args.kind, args.cmd, args.label = "launchd", "stop", "local.test"
            bg.manual_control(args)
            self.assertIn(key,bg.read_batch())

    def test_active_socket_kept_and_memory_stats(self):
        row = f"{os.getuid()} ?? 0.0 Mon Dec 14 02:00:00 2026"
        cmd = "python3 -m http.server 1234 --bind 127.0.0.1"
        with patch.object(bg.subprocess, "check_output", side_effect=[row,cmd,"/bin/python3","n127.0.0.1:1234\nn127.0.0.1:1234->127.0.0.1:5678"]):
            with self.assertRaises(ValueError):
                bg.inspect_preview(1234)
        with patch.object(bg.subprocess, "check_output", side_effect=["8589934592","page size of 16384 bytes\nPages free: 1024.", "2"]):
            self.assertEqual(bg.system_memory(), {"freeMb":16,"totalMb":8192,"pressure":"偏高"})

    def test_model_explicit_opt_in_and_active_chat(self):
        self.assertFalse(bg.idle_models([]))
        for failure in (bg.subprocess.CalledProcessError(1, "lsof"), bg.subprocess.TimeoutExpired("lsof",3)):
            with patch.object(bg, "model_command") as call, patch.object(bg.subprocess,"check_output",side_effect=failure):
                self.assertFalse(bg.idle_models(["small"]))
                call.assert_not_called()
        with patch.object(bg, "model_command") as call, patch.object(bg.subprocess, "check_output",return_value="n*:11434"):
            self.assertFalse(bg.idle_models(["small"]))
            call.assert_not_called()
        with patch.object(bg, "model_command", return_value="NAME ID\nsmall aabb\nlarge bbaa"), \
                patch.object(bg, "get_ps_table", return_value={}), \
                patch.object(bg.subprocess, "check_output", side_effect=["n127.0.0.1:11434", '{"terminals":[{"agent":"ollama"}]}',
                                                                      "n127.0.0.1:11434", '{"terminals":[]}']):
            self.assertFalse(bg.idle_models(["small"]))
            self.assertEqual(list(bg.idle_models(["small"])), ["small"])


class ProjectClassification(unittest.TestCase):
    def test_infer_project_priority_and_rules(self):
        home = str(bg.HOME)
        friends = [
            {"id": "f1", "name": "生活助手", "cwd": f"{home}/work/示例甲", "realCwd": f"{home}/work/示例甲"},
            {"id": "f2", "name": "媒体助手", "cwd": f"{home}/work/示例乙", "realCwd": f"{home}/work/示例乙"},
        ]
        # 1. Custom projectRules take precedence
        cfg = {"projectRules": [{"match": "special-job", "key": "custom:ops", "name": "运维专项"}]}
        self.assertEqual(
            bg.infer_project(f"{home}/work/示例甲/run.sh", friends[0], "launchd", "special-job", "特别任务", cfg, friends),
            ("custom:ops", "运维专项"),
        )
        # 2. Direct project_dir (project reminders)
        self.assertEqual(
            bg.infer_project("提醒", friends[0], "project", "1", "打卡", {}, friends, project_dir=f"{home}/work/示例甲"),
            ("proj:示例甲", "示例甲"),
        )
        # 3. Matched friend cwd path in launchd command
        self.assertEqual(
            bg.infer_project(f"com.demo.feed {home}/work/示例乙/scripts/ingest.py", friends[1], "launchd", "feed", "入库", {}, friends),
            ("proj:示例乙", "示例乙"),
        )
        # 4. Built-in Knowledge & Herdr categories
        self.assertEqual(
            bg.infer_project(f"{home}/Documents/Obsidian Vault/LLM Wiki/shared/shared_sync.py", None, "launchd", "shared-sync", "全员共享规则同步", {}, friends),
            ("builtin:knowledge", "知识库与共享"),
        )
        self.assertEqual(
            bg.infer_project(f"{home}/.local/bin/herdr-center expire", None, "launchd", "recycle-expire", "回收站到期转送", {}, friends),
            ("builtin:herdr", "Herdr 与后台"),
        )
        hints = {"projectHints": [
            {"match": ["daily_checkin"], "friendDirs": ["示例甲"], "name": "示例甲"},
            {"match": ["daily_digest"], "friendDirs": ["不存在"], "name": "示例乙"},
            {"match": "写错的格式", "name": "忽略"}, None]}
        # 5. Title/script domain hints win over Obsidian references in long Hermes prompts
        self.assertEqual(
            bg.infer_project("每日打卡 请读取 Obsidian Vault 里的日记", None, "hermes", "j1", "每日打卡", hints, friends, head_text="daily_checkin.py"),
            ("proj:示例甲", "示例甲"),
        )
        self.assertEqual(
            bg.infer_project("每日汇总", None, "hermes", "j2", "每日汇总", hints, friends, head_text="daily_digest.sh"),
            ("proj:示例乙", "示例乙"),
        )
        # 6. Standalone project directory under HOME or container folder, ignoring Library/dotfiles
        self.assertEqual(
            bg.infer_project(f"/bin/zsh {home}/示例丙/scripts/run.sh", None, "launchd", "job-run", "示例脚本", {}, friends),
            ("proj:示例丙", "示例丙"),
        )
        self.assertEqual(
            bg.infer_project(f"python3 {home}/Documents/Projects/alpha-bot/main.py", None, "launchd", "alpha", "Alpha", {}, friends),
            ("proj:alpha-bot", "alpha-bot"),
        )
        self.assertEqual(
            bg.infer_project(f"python3 {home}/Library/Application Support/misc/run.py", None, "launchd", "misc", "杂项脚本", {}, friends),
            ("builtin:other", "其他 / 系统"),
        )

    def test_scan_sources_emit_project_fields(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp).resolve()
            proj_dir = base / "demo-life"
            proj_dir.mkdir()
            (proj_dir / "schedules.json").write_text(json.dumps([{"id": "r1", "name": "喝水提醒", "cron": "0 9 * * *"}]), encoding="utf-8")
            jobs_file = base / "jobs.json"
            jobs_file.write_text(json.dumps({"jobs": [
                {"id": "h1", "name": "cron会话月清理", "script": "cron_session_prune.sh", "schedule": "0 3 1 * *", "enabled": True},
                {"id": "h2", "name": "普通日报", "schedule": "0 8 * * *", "enabled": False, "state": "paused"},
            ]}), encoding="utf-8")
            friends = [{"id": "b1", "name": "Bot", "realCwd": str(proj_dir)}]
            now = bg.datetime.now()
            proj_rows = bg.scan_project_schedules(friends, now)
            self.assertEqual(len(proj_rows), 1)
            self.assertEqual(proj_rows[0]["projectKey"], "proj:demo-life")
            self.assertEqual(proj_rows[0]["projectName"], "demo-life")
            with patch.object(bg, "HERMES_JOBS_FILE", jobs_file):
                hermes_rows = bg.scan_hermes_cron(friends, {}, now)
            by_id = {r["rawName"]: r for r in hermes_rows}
            self.assertEqual((by_id["h1"]["projectKey"], by_id["h1"]["projectName"]), ("builtin:herdr", "Herdr 与后台"))
            self.assertEqual((by_id["h2"]["projectKey"], by_id["h2"]["projectName"]), ("builtin:other", "其他 / 系统"))


if __name__ == "__main__":
    unittest.main()
