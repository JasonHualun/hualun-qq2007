"""所有记录和目录均为临时样本。"""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[1]/"mods/hualun-chat/bin/talk.py"
sys.path.insert(0,str(SCRIPT.parent))
import talk


class SwitchContext(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.sid = "01234567-89ab-cdef-0123-123456789abc"

    def cli(self,*args):
        return json.loads(subprocess.check_output([sys.executable,"-B",str(SCRIPT),*args],
                          env={**os.environ,"HOME":str(self.home)}, text=True))

    def test_export_whole_dialogue_leaves_display_limit_in_place(self):
        path = self.home/".claude/projects/mock"/(self.sid+".jsonl")
        path.parent.mkdir(parents=True)
        with path.open("w") as out:
            for n in range(90):
                for who,content in [
                    ("user","问题"+str(n)),
                    ("assistant",[{"type":"tool_use","name":"Bash","input":{"command":"SECRET"}}]),
                    ("user",[{"type":"tool_result","content":"SECRET"}]),
                    ("assistant","回答"+str(n))]:
                    event=dict(type=who,message=dict(content=content))
                    out.write(json.dumps(event,ensure_ascii=False,separators=(",",":"))+"\n")
        rows = self.cli("switch-export","claude",self.sid)["msgs"]
        self.assertEqual(len(rows),180)
        self.assertEqual(rows[0],{"who":"me","text":"问题0"})
        self.assertEqual(rows[-1],{"who":"ai","text":"回答89"})
        self.assertNotIn("SECRET",str(rows))
        self.assertEqual(len(self.cli("claude",self.sid)["msgs"]),60)

    def test_long_single_reply_no_early_display_clipping(self):
        text = "起点"+"中"*60000+"终点"
        events = [
            {"type":"message","role":"user","content":[{"type":"input_text","text":"问题"}]},
            {"type":"function_call","name":"request_user_input_async","call_id":"q",
             "arguments":json.dumps({"questions":[{"title":"不要导出","options":["甲","乙"]}]})},
            {"type":"function_call_output","output":"不要导出"},
            {"type":"message","role":"assistant","phase":"commentary","content":[{"type":"output_text","text":"不要导出"}]},
            {"type":"message","role":"assistant","phase":"final_answer","content":[{"type":"output_text","text":text}]},
        ]
        raw="\n".join(json.dumps({"type":"response_item","payload":e}) for e in events)
        with patch.object(talk,"_codex_read",return_value=raw),patch.object(talk.os.path,"getmtime",return_value=1):
            data=talk.run_codex("","",exact_file="mock",full=True)
        rows=talk.switch_text(data["msgs"])["msgs"]
        self.assertNotIn("不要导出",str(rows))
        self.assertTrue(rows[1]["text"].startswith("起点"))
        self.assertEqual(rows[2],{"who":"omitted","text":"中间省略 10006 字"})
        self.assertTrue(rows[-1]["text"].endswith("终点"))
        self.assertEqual(sum(len(r["text"]) for r in rows if r["who"]!="omitted"),50000)

    def test_long_many_turns_safety_before_trimming(self):
        rows=[dict(who=k,text=str(n)+"字"*1000) for n in range(50) for k in ("me","ai")]
        kept=talk.switch_text(rows)["msgs"]
        self.assertEqual(rows[:6],kept[:6])
        self.assertEqual(rows[-10:],kept[-10:])
        self.assertEqual(kept[6]["who"],"omitted")
        for extra,reason in [({"text":"Bearer x"},"credentials"),({"media":[{}]},"media"),
                             ({"text":"请听音频"},"media"),({"text":"\x1b"},"controls")]:
            original=rows[40]
            rows[40]={**original,**extra}
            self.assertEqual(talk.switch_text(rows),{"blocked":reason})
            rows[40]=original

    def test_unsupported_media_and_relay_are_not_transferred(self):
        rows=[{"who":"me","text":"外部回报","relay":True},{"who":"ai","text":"已收"},
              {"who":"me","text":"本人提问"},{"who":"ai","text":"本人回答","tools":5}]
        self.assertEqual(talk.switch_text(rows)["msgs"],[rows[2],{"who":"ai","text":"本人回答"}])
        path=self.home/".claude/projects/mock"/(self.sid+".jsonl")
        path.parent.mkdir(parents=True)
        path.write_text('{"type":"user","message":{"content":[{"type":"image"}]}}\n')
        self.assertEqual(self.cli("switch-export","claude",self.sid),{"blocked":"media"})

    def test_expiry_and_explicit_cleanup_are_scoped(self):
        folder=self.home/".claude/herdr-quota/model-switch-handover/context"
        folder.mkdir(parents=True)
        old=time.time()-8*86400
        for name in ("turns-old.json","turns-new.json","other.json","turns-log.txt"):
            path=folder/name
            path.write_text("test")
            if name!="turns-new.json":
                os.utime(path,(old,old))
        (folder/"turns-link.json").symlink_to(folder/"other.json")
        self.assertEqual(self.cli("switch-clean")["removed"],1)
        self.assertFalse((folder/"turns-old.json").exists())
        self.assertTrue((folder/"turns-new.json").exists())
        self.assertEqual(self.cli("switch-clean","../other.json")["removed"],0)
        self.assertEqual(self.cli("switch-clean","turns-link.json")["removed"],0)
        self.assertEqual(self.cli("switch-clean","turns-new.json")["removed"],1)
        self.assertTrue((folder/"other.json").exists())
        self.assertTrue((folder/"turns-log.txt").exists())


if __name__=="__main__":
    unittest.main()
