"""Isolated launch receipts. No real hc server or model executable is used."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

BIN = Path(__file__).resolve().parents[1] / "bin"


class Dispatch(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.bin = self.home/".local/bin"
        self.bin.mkdir(parents=True)
        self.root = self.home/".claude/herdr-quota"
        self.root.mkdir(parents=True)
        self.routes = self.root/"model-switch.json"
        self.pointer = self.home/".config/herdr-app/hualun-qq2007.json"
        self.pointer.parent.mkdir(parents=True)
        self.log = self.home/"log"
        self.env = dict(HOME=str(self.home), PATH=str(self.bin), LOG=str(self.log))
        (self.bin/"python3").symlink_to(sys.executable)
        (self.bin/"hc").symlink_to(BIN/"herdr-hc")
        (self.bin/"herdr-model-switch").symlink_to(BIN/"herdr-model-switch")
        for name in ("herdr-core","codex","agy","claude","pi"):
            fake = self.bin/name
            fake.write_text("#!"+sys.executable+"\n"+"""
import json,os,sys
with open(os.environ["LOG"],"a") as f:
    print(json.dumps(sys.argv[1:]),file=f)
sys.exit(int(os.getenv("RC","0")))
""")
            fake.chmod(0o700)

    def call(self, *args, cmd="hc", rc=0):
        self.log.unlink(missing_ok=True)
        result = subprocess.run([self.bin/cmd,*args], text=True, capture_output=True, env=self.env,timeout=8)
        self.assertEqual(result.returncode,rc,(result.stdout,result.stderr))
        rows = self.log.read_text().splitlines() if self.log.exists() else []
        self.assertEqual(len(rows), int(rc==0 or rc==71), rows)
        return json.loads(rows[0]) if rows else None

    def test_unconfigured_and_other_hc_commands(self):
        original = ["run","--bg","claude","--model","sonnet","abc"]
        self.assertEqual(self.call(*original),original)
        self.routes.write_text("{")
        for op in ("send","get","ls","read"):
            self.assertEqual(self.call(op,"t1","claude"),[op,"t1","claude"])

    def test_legacy_and_managed_same_payload(self):
        self.routes.write_text('{"claude":"codex"}')
        flags = ["run","--bg","--json","--cwd","/space here","--keep","--label=qq.nick=中文","--"]
        for cmd in ("hc","herdr-model-switch"):
            for word in ("resume","login","任务\n第二行"):
                self.assertEqual(self.call(*flags,"/bin/claude","--model","old","--effort","high",word,
                                           cmd=cmd),flags+["codex","--",word])
        self.assertEqual(self.call("--json","run","claude","Q"),["run","--json","codex","--","Q"])
        self.env["RC"]="71"
        self.assertEqual(self.call("run","claude","Q",rc=71),["run","codex","--","Q"])

    def test_unsafe_never_runs(self):
        self.routes.write_text('{"claude":"codex"}')
        for args in (["claude","--resume","session"],["claude","--append-system-prompt","persona"],
                     ["--label","qq.requiresMedia=true","claude","Q"],["--label","qq.group=A","claude","Q"],
                     ["--on","remote","claude","Q"],["claude","--dangerously-skip-permissions","Q"],
                     ["sh","-c","claude Q"],["env","claude","Q"],["claude --model old Q"]):
            self.call("run",*args,rc=1)
        self.call("run","unknown","Q",cmd="herdr-model-switch",rc=1)
        self.assertEqual(self.call("run","--label","qq.perm=read","claude","Q")[-7:],
                         ["codex","--sandbox","read-only","--ask-for-approval","never","--","Q"])
        self.routes.write_text('{"claude":"gemini"}')
        self.call("run","--label","qq.perm=read","claude","Q",rc=1)
        self.assertEqual(self.call("run","claude","Q"),["run","agy","-i","Q"])
        self.routes.write_text('{"gemini":"codex"}')
        self.assertEqual(self.call("run","agy","--model","old","-i","Q"),["run","codex","--","Q"])

    def test_template_and_missing_target(self):
        template = self.home/".config/herdr-core/templates/reviewer.md"
        template.parent.mkdir(parents=True)
        template.write_text("---\ncommand: claude\n---")
        self.routes.write_text("{}")
        self.assertEqual(self.call("run","reviewer","Q"),["run","reviewer","Q"])
        self.routes.write_text('{"claude":"codex"}')
        self.call("run","reviewer","Q",rc=1)
        (self.bin/"codex").unlink()
        self.call("run","claude","Q",rc=1)

    def test_bad_switch_and_pointer(self):
        for body in ('bad','[]','{"claude":"bad"}','{"claude":"codex","codex":"claude"}'):
            self.routes.write_text(body)
            self.call("run","claude","Q",rc=1)
        self.routes.unlink()
        self.routes.symlink_to(self.home/"missing")
        self.call("run","claude","Q",rc=1)
        self.routes.unlink()
        for body in ('{}','bad','{"dataDir":"relative"}','{"dataDir":"/no-such-hc-root"}'):
            self.pointer.write_text(body)
            self.call("run","claude","Q",rc=1)
            self.call("resolve","claude",cmd="herdr-model-switch",rc=1)
        self.pointer.unlink()
        self.pointer.symlink_to(self.home/"missing")
        self.call("run","claude","Q",rc=1)
