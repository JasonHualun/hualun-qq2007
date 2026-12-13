"""面板用各家消息样本回放，不启动真实 Agent，不读用户目录。"""
import io
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch, mock_open
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "mods/hualun-chat/bin"))
import talk

REPORT = "任务面板\n- [x] 读原件\n- [ ] 校验"
ANSWER = "我已经读过了。\n\n" + REPORT


class PanelTests(unittest.TestCase):
    def test_explicit_only(self):
        for text in ("你好", "任务面板\n- [ ] 仅一步", "- [ ] 甲\n- [ ] 乙",
                     "示例\n~~~\n" + REPORT + "\n~~~", "> " + REPORT, "解释任务面板的用法"):
            panel = talk.TaskPanel()
            self.assertEqual(panel.text(text, 1), text)
            self.assertIsNone(panel.plan)

    def test_follow_up_and_finish(self):
        p = talk.TaskPanel()
        self.assertEqual(p.text(ANSWER, 2), "我已经读过了。")
        p.text("额度还剩多少？", 3)
        self.assertEqual((p.plan["done"], p.plan["total"], p.time), (1, 2, 2))
        p.text(REPORT.replace("[ ]", "[x]"), 4)
        self.assertEqual(p.plan["state"], "done")
        p.text(REPORT, 5)
        p.text("任务面板已取消", 6)
        self.assertEqual(p.plan["state"], "cancelled")

    def test_native_tool(self):
        p = talk.TaskPanel()
        rows = [{"content":"资料", "status":"completed"}, {"content":"对比", "status":"in_progress"}]
        for name in ("TodoWrite", "write_todos", "todo_write"):
            p.tool({"name":name, "args":{"todos":rows}}, 12)
            self.assertEqual(p.plan["title"], "对比")
            self.assertEqual(p.plan["done"], 1)
        p.tool({"name":"TodoWrite", "input":{"todos":[]}}, 13)
        self.assertEqual(p.plan["state"], "cancelled")

    def test_progress_store_by_session(self):
        record = {"title":"报告", "state":"active","stages":[{"steps":[{"title":"收集","status":"done"},{"title":"核实","status":"active"}]}]}
        with patch.object(talk.glob, "glob", return_value=["sample"]), patch("builtins.open",mock_open(read_data=json.dumps({"plans:one":[record]}))):
            p = talk.native_progress("one")
            self.assertEqual((p["title"],p["done"],len(p["items"])),("报告",1,2))
            self.assertIsNone(talk.native_progress("two"))

    def test_readers(self):
        pair = [dict(role="user",content="做事"),dict(role="assistant",content=ANSWER)]
        samples = [
            (lambda: talk.run_claude("sample"),[dict(type=x["role"],message=x) for x in pair]),
            (lambda: talk.run_agy(0,"",sid="sample"),[dict(type=t,content=x["content"]) for t,x in zip(("USER_INPUT","PLANNER_RESPONSE"),pair)]),
            (lambda: talk.run_pi(0,""),[dict(type="message",message=x) for x in pair]),
            (lambda: talk.run_codebuddy(0,""),[dict(type="message",**x) for x in pair]),
        ]
        for run,rows in samples:
            raw="\n".join(json.dumps(r,separators=(",",":")) for r in rows)
            with self.subTest(reader=rows[0]["type"]), patch("builtins.open",side_effect=lambda *a,**k:io.StringIO(raw)), \
                 patch.object(talk.os.path,"getmtime",return_value=1), patch.object(talk.os.path,"exists",return_value=True), \
                 patch.object(talk.glob,"glob",return_value=["file"]), patch.object(talk,"native_progress",return_value=None), \
                 patch.object(talk,"find_agy_cid",return_value="sample"), patch.object(talk,"get_agy_title",return_value="示例"), \
                 patch.object(talk,"pi_file_of",return_value="sample"), patch.object(talk,"codebuddy_file_of",return_value="sample"):
                result=run()
                self.assertEqual(result["plan"]["done"],1)
                self.assertEqual(result["msgs"][-1]["text"],"我已经读过了。")
        with patch.object(talk,"_doubao_bin",return_value="mock"), patch.object(talk,"find_doubao_session",return_value=("s","")), \
             patch.object(talk.subprocess,"run",return_value=SimpleNamespace(stdout=json.dumps([{"query":"测试","response":ANSWER}]))):
            self.assertEqual(talk.run_doubao(0,"")["plan"]["done"],1)
        with patch.object(talk.subprocess,"check_output",return_value=REPORT):
            self.assertEqual(talk.terminal_panel("t1")["plan"]["done"],1)

    def test_codex_user_example_and_progress(self):
        events=[]
        def add(role,text):
            chunk = "input_text" if role=="user" else "output_text"
            events.append(json.dumps(dict(type="response_item",payload=dict(type="message",role=role,phase="commentary",content=[dict(type=chunk,text=text)]))))
        def replay():
            with patch.object(talk,"_codex_read",return_value="\n".join(events)):
                return talk.run_codex(0,"",exact_file=__file__)
        add("user",REPORT)
        self.assertIsNone(replay()["plan"])
        add("assistant",ANSWER)
        for _ in range(35):
            add("user","打断询问")
            add("assistant","回答")
        self.assertEqual(replay()["plan"]["done"],1)
        add("assistant","任务面板已取消")
        self.assertEqual(replay()["plan"]["state"],"cancelled")

    def test_group_uses_host_only(self):
        members=[dict(isParent=True,addr="a",sid="a"),dict(addr="b",sid="b")]
        def reader(sid):
            return dict(plan={"title":sid},planTime=200,msgs=[])
        with patch.object(talk,"run_claude",side_effect=reader):
            self.assertEqual(talk.run_group(json.dumps(members))["hostPlan"]["title"],"a")
            members[1]["created_ms"]=400000
            self.assertIsNone(talk.run_group(json.dumps(members))["hostPlan"])


if __name__ == "__main__":
    unittest.main()
