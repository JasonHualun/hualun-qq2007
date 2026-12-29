"""Claude 干活途中的回答要显示：插队的第一句回答保留，未完成时显示最近一句，正式回复出来后替换。"""
import importlib.util, json, os, pathlib, tempfile, unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("talk", ROOT / "mods/hualun-chat/bin/talk.py")
talk = importlib.util.module_from_spec(spec)
spec.loader.exec_module(talk)
TS = "2026-01-01T00:00:00.000Z"
SID = "00000000-0000-4000-8000-000000000001"


def user(t):
    return {"type": "user", "timestamp": TS, "message": {"content": t}}


def queued(t):
    return {"type": "attachment", "timestamp": TS, "attachment": {"type": "queued_command", "commandMode": "prompt", "prompt": t}}


def ai(t, stop="tool_use"):
    c = [{"type": "text", "text": t}]
    if stop == "tool_use":
        c.append({"type": "tool_use", "id": "x", "name": "Bash", "input": {"command": "true"}})
    return {"type": "assistant", "timestamp": TS, "message": {"id": t, "stop_reason": stop, "content": c}}


class InsertedReply(unittest.TestCase):
    def texts(self, *events):
        old = os.environ.get("HOME")
        with tempfile.TemporaryDirectory() as h:
            p = pathlib.Path(h, ".claude/projects/p")
            p.mkdir(parents=True)
            (p / f"{SID}.jsonl").write_text("\n".join(json.dumps(e, separators=(",", ":")) for e in events))
            os.environ["HOME"] = h
            try:
                return [m["text"] for m in talk.run_claude(SID)["msgs"] if m["who"] == "ai"]
            finally:
                os.environ["HOME"] = old

    def test_inserted_answer_kept(self):
        self.assertEqual(self.texts(user("做事"), ai("先看看"), queued("在干嘛"), ai("在跑测试"), ai("继续"), ai("做完了", "end_turn")),
                         ["先看看", "在跑测试\n\n做完了"])

    def test_live_line_replaced_by_final(self):
        self.assertEqual(self.texts(user("做事"), ai("第一步"), ai("第二步")), ["第二步"])
        self.assertEqual(self.texts(user("做事"), ai("第一步"), ai("做完了", "end_turn")), ["做完了"])

    def test_interrupt_not_duplicated(self):
        self.assertEqual(self.texts(user("做事"), ai("第一步"), user("[Request interrupted by user]")), [""])


if __name__ == "__main__":
    unittest.main()
