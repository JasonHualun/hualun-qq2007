# 每日本机备份测试：python3 -I tests/backup.test.py（不用装任何包；全程在临时目录里，HOME 指向临时目录）
import json
import os
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPT = os.path.join(ROOT, "mods", "hualun-agents", "bin", "backup.py")


class BackupTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.home = os.path.realpath(self.tmp.name)
        self.data = os.path.join(self.home, "qqdata")
        os.makedirs(os.path.join(self.data, "bots", "b1"))
        os.makedirs(os.path.join(self.home, ".config", "herdr-app"))
        with open(os.path.join(self.home, ".config", "herdr-app", "hualun-qq2007.json"), "w") as f:
            json.dump({"dataDir": "~/qqdata"}, f)
        for name, text in [("friends.json", "{}"), ("profile.json", "{}"), ("secret.key", "x"), (".herdr-qq-installed", "x")]:
            with open(os.path.join(self.data, name), "w") as f:
                f.write(text)
        with open(os.path.join(self.data, "bots", "b1", "MEMORY.md"), "w") as f:
            f.write("m")

    def tearDown(self):
        self.tmp.cleanup()

    def personal(self, backup):
        with open(os.path.join(self.data, "personal.json"), "w") as f:
            json.dump({"backup": backup}, f)

    def run_it(self):
        env = {"HOME": self.home, "USERPROFILE": self.home, "PATH": "/usr/bin:/bin", "HUALUN_BACKUP_TEST_TRASH": "1"}
        return subprocess.run([sys.executable, "-I", SCRIPT], env=env, capture_output=True, text=True)

    def days(self, root):
        return sorted(x for x in os.listdir(root) if not x.startswith("."))

    def test_once_per_day_and_whitelist(self):
        self.personal({"dir": "~/bk"})
        r = self.run_it()
        self.assertEqual(r.returncode, 0, r.stderr)
        root = os.path.join(self.home, "bk")
        [day] = self.days(root)
        got = sorted(os.listdir(os.path.join(root, day)))
        self.assertIn("friends.json", got)
        self.assertIn("personal.json", got)
        self.assertIn("bots", got)
        self.assertNotIn("secret.key", got)
        self.assertNotIn(".herdr-qq-installed", got)
        self.assertTrue(os.path.isfile(os.path.join(root, day, "bots", "b1", "MEMORY.md")))
        r2 = self.run_it()
        self.assertEqual(r2.returncode, 0)
        self.assertIn("今天已备份", r2.stdout)
        self.assertEqual(self.days(root), [day])

    def test_keep_only_touches_date_dirs(self):
        self.personal({"dir": "~/bk", "keep": 2})
        root = os.path.join(self.home, "bk")
        for d in ["2000-01-01", "2000-01-02", "2000-01-03", "别删我"]:
            os.makedirs(os.path.join(root, d))
        self.assertEqual(self.run_it().returncode, 0)
        left = self.days(root)
        self.assertIn("别删我", left)
        self.assertEqual(len([x for x in left if x != "别删我"]), 2)
        self.assertNotIn("2000-01-01", left)
        self.assertTrue(os.path.isdir(os.path.join(self.home, ".Trash", "2000-01-01")))

    def test_refuse_bad_dirs(self):
        for bad in ["~/", "/", "~/qqdata", "~/qqdata/sub", "relative/path"]:
            self.personal({"dir": bad})
            r = self.run_it()
            self.assertEqual(r.returncode, 2, bad)

    def test_disabled(self):
        self.personal({"enabled": False, "dir": "~/bk"})
        r = self.run_it()
        self.assertEqual(r.returncode, 0)
        self.assertFalse(os.path.exists(os.path.join(self.home, "bk")))

    def test_default_dir_and_timezone(self):
        r = self.run_it()  # 没有 personal.json：默认位置
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(len(self.days(os.path.join(self.home, "Backups", "hualun-qq2007"))), 1)
        self.personal({"dir": "~/bk2", "timezone": "Not/AZone"})  # 时区写错：退回本机时间，照样备份
        self.assertEqual(self.run_it().returncode, 0)
        self.assertEqual(len(self.days(os.path.join(self.home, "bk2"))), 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
