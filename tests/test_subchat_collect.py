"""模拟 hc，不启动 Agent，也不发送消息。"""
from pathlib import Path
import runpy
import unittest


script = Path(__file__).resolve().parents[1]/"skills/herdr-subchat/scripts/collect.py"
collect = runpy.run_path(str(script))["collect"]


class Collect(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.child = dict(address="t2", parent="t1", created_ms=123, state="live",
                          status={"state": "idle"}, turn=2, reported=True)
        self.event = dict(reason="status", terminal="t2", ended=True, turn=2, status="idle")
        self.screen = dict(complete=True, text="• 回报-test2\n三处问题\n完毕-test2\n")
        self.change = {}

    def hc(self, op, target, *args):
        self.calls.append(op)
        self.assertEqual(target, "t2")
        if op == "get":
            return self.child.copy()
        if op == "wait":
            return self.event
        if op == "read":
            self.child.update(self.change)
            return self.screen
        self.fail(op)

    def receive(self):
        self.calls.clear()
        return collect("t1", "t2", "test2", self.hc)

    def test_only_current_result(self):
        self.screen["text"] = ("回报-test1\n上轮\n完毕-test1\n"
                               "先写 回报-test2，末行写 完毕-test2。\n" + self.screen["text"])
        self.assertEqual(self.receive(), dict(state="result", terminal="t2", turn=2,
                                              tag="test2", body="三处问题"))
        self.assertEqual(self.calls, ["get", "wait", "get", "read", "get"])

    def test_old_empty_duplicate_or_truncated_is_not_delivery(self):
        original = self.screen["text"]
        for text in ("", original.replace("test2","test1"), original.split("完毕")[0],
                     original*2, original.replace("三处问题",""), "任务写明 回报-test2 和 完毕-test2"):
            self.screen["text"] = text
            self.assertEqual(self.receive(), {"state": "check"})
        self.screen.update(text=original, complete=False)
        self.assertEqual(self.receive(), {"state": "check"})

    def test_no_read_after_push_interrupt_timeout_or_block(self):
        for state in ("message", "timeout", "blocked", "error", "exited"):
            self.event = dict(terminal="t2", status=state, reason="exit" if state=="exited" else state)
            self.assertEqual(self.receive(), {"state": state})
            self.assertEqual(self.calls, ["get", "wait"])

    def test_wrong_parent_or_target(self):
        for args in (("", "t2", "test2"), ("t2", "t2", "test2"), ("t1", "--help", "test2")):
            self.assertEqual(collect(*args,self.hc), {"state":"mismatch"})
        self.assertFalse(self.calls)
        self.child["parent"] = "t9"
        self.assertEqual(self.receive(), {"state":"mismatch"})
        self.assertEqual(self.calls, ["get"])

    def test_reassigned_or_new_turn_during_read(self):
        for change in (dict(turn=3), dict(parent="t3"), dict(created_ms=999),
                       dict(status={"state":"working"})):
            self.change = change
            before = self.child.copy()
            self.assertEqual(self.receive(), {"state":"mismatch"})
            self.child = before

    def test_launch_idle_does_not_complete(self):
        self.event.update(turn=0)
        self.assertEqual(self.receive(), {"state":"check"})
        self.assertNotIn("read", self.calls)


if __name__ == "__main__":
    unittest.main()
