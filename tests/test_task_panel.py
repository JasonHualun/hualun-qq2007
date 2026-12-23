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


class ClaudeAskTextTests(unittest.TestCase):
    """Claude Code 把同一条消息的正文和 AskUserQuestion 分两行写；正文不能当成干活中途的话吞掉。"""
    def replay(self, rows):
        raw = "\n".join(json.dumps(r, separators=(",", ":")) for r in rows)
        with patch("builtins.open", side_effect=lambda *a, **k: io.StringIO(raw)), \
             patch.object(talk.os.path, "getmtime", return_value=1), patch.object(talk.os.path, "exists", return_value=True), \
             patch.object(talk.glob, "glob", return_value=["file"]), patch.object(talk, "native_progress", return_value=None):
            return talk.run_claude("sample")

    def rows(self, ask_id="m1", text_id="m1"):
        ts = "2026-12-16T14:2%d:00.000Z"
        return [
            dict(type="user", timestamp=ts % 5, message=dict(role="user", content="出题")),
            dict(type="assistant", timestamp=ts % 6, message=dict(id=text_id, role="assistant", stop_reason="tool_use",
                 content=[dict(type="text", text="一段很长的说明\n\n1. 第一条")])),
            dict(type="assistant", timestamp=ts % 6, message=dict(id=ask_id, role="assistant", stop_reason="tool_use",
                 content=[dict(type="tool_use", name="AskUserQuestion", input={"questions": []})])),
            dict(type="user", timestamp=ts % 8, message=dict(role="user", content=[dict(type="tool_result", content="ok")])),
            dict(type="assistant", timestamp=ts % 9, message=dict(id="m2", role="assistant", stop_reason="end_turn",
                 content=[dict(type="text", text="两题都收到了")])),
        ]

    def test_text_before_ask_in_same_message_is_shown(self):
        ai = self.replay(self.rows())["msgs"][-1]
        self.assertEqual(ai["text"], "一段很长的说明\n\n1. 第一条\n\n两题都收到了")

    def test_mid_work_text_of_other_message_stays_hidden(self):
        ai = self.replay(self.rows(ask_id="m3", text_id="m1"))["msgs"][-1]
        self.assertEqual(ai["text"], "两题都收到了")

class SidebarTests(unittest.TestCase):
    def test_codex_progress_and_end(self):
        def msg(role, text):
            return dict(type="response_item",payload=dict(type="message",role=role,
                content=[dict(type="output_text" if role=="assistant" else "input_text",text=text)]))
        def event(name):
            return dict(type="event_msg",payload=dict(type=name))
        user=msg("user",REPORT)
        task=msg("assistant",ANSWER)
        call=dict(type="response_item",payload=dict(type="function_call",name="exec_command",arguments="not for display"))
        rows=[event("task_started"),user,task,call]
        current=talk.codex_sidebar(reversed(rows))
        self.assertEqual((current["title"],current["done"],current["total"],current["activity"]),("校验",1,2,"执行命令"))
        self.assertNotIn("not for display",json.dumps(current))
        output=dict(type="response_item",payload=dict(type="function_call_output",output="private"))
        self.assertEqual(talk.codex_sidebar(reversed(rows+[output]))["activity"],"思考回复")
        call["payload"]["arguments"]="python3 -m unittest"
        self.assertEqual(talk.codex_sidebar(reversed(rows))["activity"],"运行测试")
        self.assertEqual(talk.codex_sidebar(reversed(rows[:2])),{"activity":"思考回复"})
        self.assertEqual(talk.codex_sidebar(reversed(rows),True)["activity"],"等你确认")
        for end in ("task_complete","turn_aborted"):
            finished=rows+[event(end)]
            self.assertIsNone(talk.codex_sidebar(reversed(finished)))
            raw="\n".join(map(json.dumps,finished))
            with patch.object(talk,"_codex_read",return_value=raw):
                self.assertIsNone(talk.run_codex(0,"",exact_file=__file__)["plan"])
        for text in ("任务面板已取消",REPORT.replace("[ ]","[x]")):
            self.assertNotIn("title",talk.codex_sidebar(reversed(rows+[msg("assistant",text)])))

    def test_native_and_new_turn(self):
        plan=[{"step":"one","status":"completed"},{"step":"two","status":"in_progress"}]
        native=dict(type="event_msg",payload=dict(type="plan_update",plan=plan))
        self.assertEqual(talk.codex_sidebar([native])["title"],"two")
        self.assertNotIn("title",talk.codex_sidebar([dict(type="event_msg",payload=dict(type="task_started")),native]))
        tool=dict(type="response_item",payload=dict(type="function_call",name="update_plan",arguments=json.dumps(dict(plan=plan))))
        self.assertEqual(talk.codex_sidebar([tool])["done"],1)

    def test_background_address_and_session(self):
        g=dict(address="t7",state="live",foreground=dict(pid=7),turn=5,status=dict(app="codex",state="working"))
        main=("main.jsonl",{"id":"a"})
        side=("side.jsonl",{"thread_source":"tui_side_chat"})
        with patch.object(talk.subprocess,"check_output",return_value=json.dumps(g)),patch.object(talk,"codex_open_records",return_value=[main,side]) as lookup,patch.object(talk,"codex_recent_events",return_value=[]) as events:
            self.assertEqual(talk.codex_progress(["t7","t8"])["t7"]["pid"],7)
            events.assert_called_once_with("main.jsonl")
            lookup.return_value=[main,("other.jsonl",{"id":"b"})]
            self.assertEqual(talk.codex_progress(["t7"]),{})
            lookup.return_value=[]
            self.assertEqual(talk.codex_progress(["t7"]),{})
