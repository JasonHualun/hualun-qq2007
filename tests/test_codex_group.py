import json,sys,unittest,runpy,io,contextlib
from pathlib import Path
from unittest.mock import patch
from types import SimpleNamespace

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "mods/hualun-chat/bin"))
import talk


class Group(unittest.TestCase):
    def test_bound_group_sessions(self):
        local="11111111-1111-1111-1111-111111111111"
        rows=[dict(isHarness=True,harnessHint=local,name="local"),
              dict(isDoubao=True,doubaoHint="123456",name="doubao"),
              dict(isDoubao=True,doubaoHint="123456",name="duplicate"),
              dict(isDoubao=True,doubaoHint="",name="unknown"),
              dict(isHarness=True,harnessHint="../invalid",name="invalid")]
        result=dict(msgs=[dict(who="ai",text="ok")])
        with patch.object(talk,"run_local_dsh",return_value=result) as bridge, patch.object(talk,"run_doubao",return_value=result) as doubao:
            msgs=talk.run_group(json.dumps(rows))["msgs"]
            self.assertEqual([m["sender"] for m in msgs],["local","doubao"])
            bridge.assert_called_once_with(local)
            doubao.assert_called_once_with("", "", sid="123456")

    def test_plan(self):
        parsed = talk.codex_markdown_plan("## 群任务清单\n- [x] 读取\n- [ ] 核对")
        self.assertEqual((parsed["done"],parsed["total"],parsed["title"]), (1,2,"核对"))
        self.assertIsNone(talk.codex_markdown_plan("- [x] 读取"))
        self.assertIsNone(talk.codex_markdown_plan("\x60\x60\x60\n群任务清单\n- [x] 读取\n\x60\x60\x60"))
        self.assertIsNone(talk.codex_plan([{"step":"test","status":"unknown"}]))
        steps = [{"step":"one","status":"completed"},{"step":"two","status":"in_progress"}]
        row = dict(type="response_item",payload=dict(type="function_call",name="update_plan",arguments=json.dumps({"plan":steps})))
        user = dict(type="response_item",payload=dict(type="message",role="user",content=[dict(type="input_text",text="test")]))
        raw = "\n".join(map(json.dumps,[user,row]))
        with patch.object(talk,"_codex_read",return_value=raw):
            plan = talk.run_codex(0,"",exact_file=__file__)["plan"]
            self.assertEqual((plan["done"],plan["title"]),(1,"two"))

    def test_states(self):
        states = {}
        talk.codex_agent_states(dict(type="collab_agent_spawn_end", new_thread_id="child", status="running"),states)
        self.assertEqual(states["child"]["state"],"执行中")
        talk.codex_agent_states(dict(type="collab_waiting_end",statuses={"child":{"completed":"hidden"}}),states)
        self.assertEqual(states["child"]["state"],"已完成")
        self.assertNotIn("hidden",str(states))

    def test_group(self):
        members = [dict(isCodex=True,isParent=i==1,pid=i,addr="t"+str(i)) for i in (1,2,3)]
        def run(pid,*args,**kw):
            return {"msgs":[{"who":"ai","text":"answer"+str(pid)}],"plan":{"title":str(pid)},"ctx":pid}
        with patch.object(talk,"codex_primary_files",side_effect=lambda pid:["host" if pid==1 else "kid"]), \
             patch.object(talk,"_codex_meta",return_value={"thread_source":"user"}),patch.object(talk,"run_codex",side_effect=run):
            result=talk.run_group(json.dumps(members))
            self.assertEqual(len(result["msgs"]),2)
            self.assertEqual(result["hostPlan"]["title"],"1")
            self.assertEqual(result["hostCodex"]["ctx"],1)

    def test_launch(self):
        main=runpy.run_path(str(root/"bin/herdr-new-group"))["main"]
        runs=[]
        def fake(cmd,**kw):
            runs.append(cmd)
            return SimpleNamespace(returncode=0,stdout='{"address":"t2"}',stderr="")
        pv=dict(id="codex",defaultLevel="low",defaultModel="example")
        overrides=dict(lookup_bot=lambda q:dict(id="demo",name="Tester",model="codex"),
                       hc_get=lambda a:dict(cwd="/tmp",argv=["codex"]),run_cmd=fake,
                       load_models=lambda:dict(defaultProvider="codex",providers=[pv]),
                       send_when_ready=lambda *args:(True,""),trust_folder=lambda *args:None,
                       command_exists=lambda c:True)
        argv=["group","--members","demo","--host-addr","t1"]
        with patch.dict(main.__globals__,overrides),contextlib.redirect_stdout(io.StringIO()):
            with patch.object(sys,"argv",argv):
                main()
            self.assertIn("read-only",runs[0])
            self.assertIn("never",runs[0])
            self.assertIn("--no-daemon",runs[0])
            with patch.object(sys,"argv",argv+["--mode","free"]),self.assertRaises(SystemExit):
                main()
            self.assertEqual(len(runs),1)
            with patch.object(sys,"argv",argv+["--can-edit","1"]):
                main()
            self.assertNotIn("read-only",runs[1])
            self.assertTrue(main.__globals__["is_readonly_argv"](["codex","--sandbox","read-only"]))


if __name__ == "__main__":
    unittest.main()
