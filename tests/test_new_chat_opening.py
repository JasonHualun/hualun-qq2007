"""仅测试启动参数与回执，不创建真实用户会话。"""
import contextlib
import io
import json
import os
from pathlib import Path
import runpy
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import patch

SCRIPT = os.environ.get("NEW_CHAT_SOURCE", Path(__file__).resolve().parents[1]/"bin/herdr-new-chat")


class Opening(unittest.TestCase):
    def setUp(self):
        self.main = runpy.run_path(str(SCRIPT))["main"]
        self.g = self.main.__globals__
        self.argv = []
        self.sent = []
        self.labels = []
        self.terminal = dict(address="t18b", state="live", foreground={"name":"codex"},
                             status={"state":"idle"}, argv=self.argv)
        self.g.update(HQ_DATA="/mock", load_models=lambda: {"providers":[{"id":"codex"}]},
                      lookup_bot=lambda _: dict(id="f_demo",model="codex",name="样本",role="测试职责"),
                      bot_memory_block=lambda _:"", command_exists=lambda _:True,
                      trust_folder=lambda *_:None, herdr_ls=lambda:None,
                      next_bot_title=lambda _,name:name, hc_get=lambda _:self.terminal,
                      resolve_target_space=lambda *_:(dict(id="s"),os.getcwd()),
                      all_terminals_map=lambda _:{"t18b":dict(address="t18b", space_id="s",
                          space_name="sample",tab_id="tab",tab_name="sample")} if self.argv else {},
                      run_cmd=self.command, time=SimpleNamespace(time=lambda:0,sleep=lambda _:None))

    def command(self, args, timeout):
        if args[1]=="do":
            self.argv.extend(json.loads(args[-1])["argv"])
        elif args[1]=="label":
            self.labels.append(args[2:])
        else:
            self.assertEqual(args[1],"send")
            self.sent.append(args)
        return SimpleNamespace(returncode=0,stdout="",stderr="")

    def launch(self,*args):
        with patch.object(sys,"argv",["herdr-new-chat","--bot","sample",*args]), contextlib.redirect_stdout(io.StringIO()) as output:
            self.main()
        self.assertTrue(json.loads(output.getvalue())["prompt_sent"])

    def test_inline(self):
        self.launch()
        self.assertEqual(self.labels,[["t18b","qq.bot=f_demo"]])
        self.assertEqual(self.argv[:2],["codex","--no-daemon"])
        self.assertIn("测试职责",self.argv[-1])
        self.assertEqual(self.sent,[])

    def test_explicit_task(self):
        self.launch("--prompt","TASK")
        self.assertNotIn("TASK",str(self.argv))
        self.assertEqual(len(self.sent),1)
        self.assertIn("测试职责",self.sent[0][-1])
        self.assertTrue(self.sent[0][-1].endswith("TASK"))

    def test_retry_only_if_not_typed(self):
        for hint,status,count in [("nothing was typed; check hc read t18b, then retry","idle",2),
                                  ("unknown","idle",1),("nothing was typed","working",1)]:
            self.terminal["status"]["state"]=status
            calls=[]
            def send(args,timeout):
                calls.append(args)
                return SimpleNamespace(returncode=5 if len(calls)==1 else 0,
                    stderr=json.dumps(dict(error=dict(kind="unavailable",hint=hint))))
            self.g["run_cmd"]=send
            self.g["send_first"]("t18b","sample","codex")
            self.assertEqual(len(calls),count)
            if count==2:self.assertEqual(calls[-1][2:4],["--if","idle"])


if __name__=="__main__":
    unittest.main()
