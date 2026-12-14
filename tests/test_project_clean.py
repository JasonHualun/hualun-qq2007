"""在临时 HOME 运行真实入口和真实文件移动，所有系统操作及模型调用替换成内存对象。"""
import json
import os
from pathlib import Path
import plistlib
import runpy
import subprocess
import tempfile
import unittest
import time
from unicodedata import normalize
from uuid import UUID
from unittest.mock import patch

SCRIPT=Path(__file__).resolve().parents[1]/"bin/herdr-center"


class Projects(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.h=Path(temp.name).resolve()
        env=patch.dict(os.environ,{"HOME":str(self.h),"PATH":os.environ["PATH"]},clear=True)
        env.start()
        self.addCleanup(env.stop)
        self.fn=runpy.run_path(str(SCRIPT))["main"]
        self.g=self.fn.__globals__
        # 仅替换内核的父进程查询，仍走正式入口和确认校验。
        self.load_api=self.g["cleanup_api"]
        api=self.load_api()
        self.ui_parent=Path("/Applications/Herdr.app/Contents/MacOS/Herdr")
        api["main"].__globals__["parent_executable"]=lambda:self.ui_parent
        self.g["cleanup_api"]=lambda:api
        self.root=self.h/"Documents/Codex/projects/机器人 A"
        self.root.mkdir(parents=True)
        self.file=self.root/"work.py"
        self.file.write_text("print(42)")
        self.other=self.root.parent/"另一个项目"
        self.other.mkdir()
        self.key=self.g["digest"](str(self.root))
        self.target=self.other/"原件"
        self.target.write_text("untouched")
        self.agent="t987"
        self.prompts=[]
        self.loaded=True
        self.cron=b"# untouched\n"
        self.plist=self.h/"Library/LaunchAgents/com.test.project.plist"
        self.link=self.h/".local/bin/entry"
        self.busy=False
        self.old=int(time.time())-86400*10
        self.g["check_idle_batch"]=lambda *a:None
        self.g["check_handles"]=lambda *a:None
        self.commands=[]
        self.fail_boot=False
        self.on_service_change=lambda op:None
        self.fail_move=False
        self.g["_live_project_activity"]=lambda:(set(),set(),set(),True)
        self.g["_occupied_projects"]=lambda paths,managed=():(set(paths) if self.busy else set(),True)
        sub=patch("subprocess.run",side_effect=self.fake)
        sub.start()
        self.addCleanup(sub.stop)

    def fake(self,argv,**kw):
        self.commands.append(argv[0])
        def response(code=0,data=b""):
            return subprocess.CompletedProcess(argv,code,data,b"")
        if argv[0]=="/usr/bin/trash":
            base=Path(argv[1])
            self.assertEqual(base,self.g["DATA"]/"project-recycle"/self.id)
            if getattr(self,"trash_fails",False):raise subprocess.CalledProcessError(1,argv)
            base.rename(self.h/"FakeTrash")
            return response()
        if argv[0]=="/usr/bin/crontab":
            if argv[1]=="-l":return response(0,self.cron)
            self.assertEqual(argv[1],"-")
            self.cron=kw["input"]
            return response()
        if argv[0]=="/bin/launchctl":
            if argv[1]=="print":
                return response(0,("   path = "+str(self.plist)+"\n   pid = 123\n").encode()) if self.loaded else response(113)
            self.assertEqual(Path(argv[-1]),self.plist)
            if self.fail_boot:return response(1)
            self.loaded=argv[1]=="bootstrap"
            self.on_service_change(argv[1])
            return response()
        if argv[0]==str(self.h/".local/bin/herdr-new-chat"):
            self.assertEqual(argv[1:5],["--project","项目总控","--bot","f_dispatcher"])
            self.prompts.append(argv[-1])
            self.assertNotIn(str(self.root),argv[-1])
            return response(0,json.dumps(dict(ok=True,bot="f_dispatcher",address=self.agent,prompt_sent=True)))
        self.fail("unexpected command "+argv[0])

    def deps(self):
        self.link.parent.mkdir(parents=True)
        self.link.symlink_to(self.file)
        (self.root/"out").symlink_to(self.target)
        self.plist.parent.mkdir(parents=True)
        self.plist.write_bytes(plistlib.dumps(dict(Label=self.plist.stem,ProgramArguments=["/usr/bin/python3",str(self.file)],StartInterval=600)))
        self.cron+=("0 8 * * * /usr/bin/python3 '"+str(self.file)+"'\n").encode()

    def plan(self,state="ready"):
        out=self.fn(["clean-plan",self.key])
        self.assertEqual(out.get("state"),state,out)
        self.id=out["id"]
        return out

    def do(self,op):
        return self.fn(["clean-"+op,self.id])

    def listing(self):
        return self.fn(["clean-list"])["rows"]

    def reopen(self):
        # 重建入口，模拟退出管家后重新打开，不复用界面或命令行进程状态。
        fresh=runpy.run_path(str(SCRIPT))["main"]
        for key in ("_live_project_activity","_occupied_projects"):
            fresh.__globals__[key]=self.g[key]
        return {r["title"]:r.get("cleanup") for r in fresh(["projects"])["rows"]}

    def test_unlinked_nonempty_checks_dependencies_without_plans(self):
        stamp=__import__("time").time()-80*86400
        def age(p):
            for f in (p,*p.rglob("*")):os.utime(f,(stamp,stamp))
        def get():
            return {r["title"]:r for r in self.fn(["projects"])["rows"]}
        hidden=self.root.parent/"hidden"
        (hidden/".cache").mkdir(parents=True)
        (hidden/".cache/test").write_text("cache")
        age(hidden)
        age(self.root)
        age(self.other)
        rows=get()
        self.assertTrue(rows[self.root.name]["review"])
        self.assertTrue(rows[self.other.name]["review"])
        self.assertFalse(rows[hidden.name]["review"])
        self.assertIn("待核实",rows[hidden.name]["auditReason"])
        self.assertEqual(self.commands.count("/usr/bin/crontab"),1)
        (self.other/"tool.py").write_text(str(self.file))
        age(self.other)
        self.assertFalse(get()[self.root.name]["review"])
        (self.other/"tool.py").unlink()
        self.cron=("0 0 * * * python3 '"+str(self.file)+"'\n").encode()
        self.assertFalse(get()[self.root.name]["review"])
        self.assertFalse(self.prompts)
        self.assertFalse((self.g["DATA"]/"project-recycle").exists())
        self.assertTrue(self.file.exists())

    def test_reopen_review_reuses_original_and_keeps_result(self):
        cfg=self.h/".codex/config.toml"
        cfg.parent.mkdir(parents=True)
        cfg.write_text('[projects."'+str(self.root)+'"]\ntrust_level = "trusted"\nsandbox_mode = "workspace-write"\n')
        self.plan("analyzing")
        original=self.id
        ticket=self.prompts[0].split("clean-findings ")[1].split()[0]
        result=self.reopen()
        row=result[self.root.name]
        self.assertEqual(set(row),{"id","created","state"})
        self.assertEqual((row["id"],row["state"]),(original,"analyzing"))
        self.assertIsNone(result[self.other.name])
        with patch.dict(os.environ,HC_TERMINAL_ID=self.agent):
            self.assertEqual(self.fn(["clean-review",ticket,"1"])["done"],1)
        self.assertEqual(self.reopen()[self.root.name]["state"],"blocked")
        # 若之后配置变为仅信任，旧 blocked 清单查看时仍保留说明，重新 clean-plan 会换新 id 且直接 ready
        cfg.write_text('[projects."'+str(self.root)+'"]\ntrust_level = "trusted"\n')
        self.assertIn("可信项目",self.do("status")["note"])
        self.assertEqual(len(self.prompts),1)
        with patch("time.time",return_value=2**32):
            self.fn(["clean-plan",self.g["digest"](str(self.other))])
            self.assertEqual(self.reopen()[self.root.name]["id"],original)
        self.do("cancel")
        self.assertIsNone(self.reopen()[self.root.name])
        self.assertTrue(self.file.exists())

    def test_codex_trust_only_keep_and_complex_refs_still_review(self):
        cfg=self.h/".codex/config.toml"
        cfg.parent.mkdir(parents=True)
        # 1) 仅精确路径 trust_level = "trusted"（含其他无关项目配置）：直接 ready、列入 keep、不叫冷少、不改配置
        trust_only=(
            '[projects."'+str(self.other)+'"]\ntrust_level = "trusted"\n'
            '[projects."'+str(self.root)+'"]\ntrust_level = "trusted"\n'
        )
        cfg.write_text(trust_only)
        p=self.plan("ready")
        self.assertEqual(self.prompts,[])
        self.assertTrue(any("Codex 原信任记录" in k for k in p["keep"]))
        self.assertEqual(cfg.read_text(),trust_only)
        self.do("cancel")

        # 2) 同表多项混合：仍走原流程叫冷少
        cfg.write_text('[projects."'+str(self.root)+'"]\ntrust_level = "trusted"\napproval_policy = "never"\n')
        self.plan("analyzing")
        self.assertEqual(len(self.prompts),1)
        self.do("cancel")

        # 3) 配置别处含项目引用：仍走原流程
        cfg.write_text('[projects."'+str(self.root)+'"]\ntrust_level = "trusted"\n[mcp_servers.a]\ncwd = "'+str(self.root)+'"\n')
        self.plan("analyzing")
        self.assertEqual(len(self.prompts),2)
        self.do("cancel")

        # 4) 子路径引用：仍走原流程
        cfg.write_text('[projects."'+str(self.root)+'"]\ntrust_level = "trusted"\n[projects."'+str(self.root)+'/sub"]\ntrust_level = "trusted"\n')
        self.plan("analyzing")
        self.assertEqual(len(self.prompts),3)
        self.do("cancel")

        # 5) 链接引用：仍走原流程
        self.link.parent.mkdir(parents=True,exist_ok=True)
        self.link.symlink_to(self.file)
        cfg.write_text('[projects."'+str(self.root)+'"]\ntrust_level = "trusted"\n[mcp_servers.b]\ncommand = "'+str(self.link)+'"\n')
        self.plan("analyzing")
        self.assertEqual(len(self.prompts),4)
        self.do("cancel")
        self.link.unlink()

        # 6) TOML 解析失败：仍走原流程
        cfg.write_text('[projects."'+str(self.root)+'"]\ntrust_level = "trusted"\nbroken = [\n')
        self.plan("analyzing")
        self.assertEqual(len(self.prompts),5)
        old_id=self.id
        ticket=self.prompts[-1].split("clean-findings ")[1].split()[0]
        with patch.dict(os.environ,HC_TERMINAL_ID=self.agent):
            self.fn(["clean-review",ticket,"1"])
        self.assertEqual(self.reopen()[self.root.name]["state"],"blocked")

        # 7) 修复为仅信任后，基于项目 key 重新 clean-plan 换新 id、直接 ready，旧 blocked 被清理
        cfg.write_text(trust_only)
        fresh=self.plan("ready")
        self.assertNotEqual(fresh["id"],old_id)
        self.assertEqual(len(self.prompts),5)
        self.assertEqual(self.reopen()[self.root.name]["id"],fresh["id"])
        self.assertEqual(self.reopen()[self.root.name]["state"],"ready")
        self.assertFalse((self.g["DATA"]/"project-recycle"/old_id).exists())
        self.assertEqual(cfg.read_text(),trust_only)

    def test_expiry_projects_read_is_side_effect_free(self):
        self.plan()
        self.assertEqual(self.reopen()[self.root.name]["state"],"ready")
        path=self.g["DATA"]/"project-recycle"/self.id/"plan.json"
        before=path.read_bytes()
        with patch("time.time",return_value=2**32):
            self.assertEqual(self.reopen()[self.root.name]["state"],"blocked")
            self.assertEqual(path.read_bytes(),before)
            self.assertIn("已过期",self.do("status")["note"])
            self.assertIn("error",self.do("apply"))
        self.assertTrue(self.file.exists())

    def test_reopen_skips_broken_and_recycled(self):
        self.plan()
        self.assertEqual(self.do("apply").get("done"),1)
        self.assertNotIn(self.root.name,self.reopen())
        self.assertEqual(self.do("restore").get("done"),1)
        self.assertIsNone(self.reopen()[self.root.name])
        self.plan()
        bad=self.g["DATA"]/"project-recycle"/("0"*32)
        bad.mkdir()
        (bad/"plan.json").write_text("{")
        self.assertEqual(self.reopen()[self.root.name]["id"],self.id)

    def chat(self,i=1,root=None):
        folder=self.h/".claude/projects"/str(root or self.root).replace("/","-")
        folder.mkdir(parents=True,exist_ok=True)
        p=folder/(str(UUID(int=i,version=4))+".jsonl")
        p.write_bytes(b"original-private-transcript")
        os.utime(p,(self.old,self.old))
        return p

    def archive(self,entries):
        f=self.g["DATA"]/"sleep-archive.json"
        f.parent.mkdir(parents=True,exist_ok=True)
        f.write_text(json.dumps(entries))
        return f

    def ref(self,session,**kw):
        return dict(dict(agent="claude",session=session,cwd=str(self.root),at=self.old*1000),**kw)

    def review_asset(self,code):
        ticket=self.prompts[-1].split("clean-findings ")[1].split()[0]
        with patch.dict(os.environ,HC_TERMINAL_ID=self.agent):
            resp=self.fn(["clean-review",ticket,code])
        self.assertEqual(resp.get("done"),1,resp)
        return self.do("status")

    def test_project_with_archive_external_log_and_chat_roundtrip(self):
        self.deps()
        log=self.h/"Library/Logs/com.test.project.log"
        log.parent.mkdir(parents=True)
        log.write_text("log data")
        self.plist.write_bytes(plistlib.dumps(dict(plistlib.loads(self.plist.read_bytes()),StandardOutPath=str(log))))
        chat=self.chat()
        archived=self.chat(2)
        other=self.chat(3,self.other)
        f=self.archive([self.ref(archived.stem),self.ref(other.stem,cwd=str(self.other))])
        original=f.read_bytes()
        oldmask=["codex","unrelated",1]
        self.g["mask_archive"](oldmask,True)
        plan=self.plan()
        self.assertIn("专属服务日志",str(plan["remove"]))
        self.assertIn("专属聊天",str(plan["remove"]))
        self.assertIn("归档聊天",str(plan["remove"]))
        self.assertNotIn("original-private-transcript",json.dumps(plan))
        self.assertEqual(self.prompts,[])
        self.assertTrue(chat.exists() and log.exists() and archived.exists())
        self.assertEqual(self.do("apply").get("done"),1)
        self.assertFalse(log.exists() or chat.exists() or archived.exists() or self.root.exists())
        self.assertTrue(other.exists())
        self.assertEqual([r["session"] for r in self.g["records"]()],[other.stem])
        self.assertEqual(f.read_bytes(),original)
        self.assertFalse(list(self.g["recycle"]()))
        self.assertIn("归档聊天",str(self.listing()[0]["items"]))
        self.assertEqual(self.do("restore").get("done"),1)
        self.assertEqual(self.g["archive_masks"](),[oldmask])
        self.assertEqual(f.read_bytes(),original)
        self.assertEqual(log.read_text(),"log data")
        self.assertEqual(chat.read_bytes(),archived.read_bytes())
        self.assertTrue(self.root.exists() and self.loaded and self.link.is_symlink())

    def test_shared_protected_and_young_chats_stay(self):
        mixed=self.chat()
        protected=self.chat(2)
        recent=self.chat(3)
        os.utime(recent,None)
        hard=self.chat(4)
        os.link(hard,self.other/"also")
        pinned=self.chat(5)
        self.archive([self.ref(mixed.stem,cwd=str(self.other)),self.ref(pinned.stem,pinned=True)])
        self.g["set_protection"](self.g["digest"]("claude",protected.stem),True)
        p=self.plan()
        self.assertIn("跨项目",str(p["keep"]))
        self.assertIn("置顶",str(p["keep"]))
        self.assertIn("未满1天",str(p["keep"]))
        self.assertIn("共享文件",str(p["keep"]))
        self.assertEqual(self.do("apply").get("done"),1)
        self.assertTrue(all(x.exists() for x in [mixed,protected,recent,hard,pinned]))
        self.assertFalse(self.g["archive_masks"]())
        self.assertEqual(self.do("restore").get("done"),1)

    def test_gemini_archive_alone_cannot_prove_exclusive_workspace(self):
        from sqlite3 import connect
        sid=str(UUID(int=18,version=4))
        db=self.h/".gemini/antigravity-cli/conversation_summaries.db"
        transcript=db.parent/"brain"/sid/".system_generated/logs/transcript.jsonl"
        transcript.parent.mkdir(parents=True)
        transcript.write_text("shared")
        os.utime(transcript,(self.old,self.old))
        self.archive([self.ref(sid,agent="agy")])
        def check():
            plan=self.plan("analyzing")
            self.assertIn("归属不完整",str(plan["pending"]))
            self.assertNotIn("归档",str(plan["remove"]))
            self.assertEqual(self.review_asset("2")["state"],"blocked")
            self.assertIn("error",self.do("apply"))
            self.assertTrue(transcript.exists() and self.file.exists())
            self.assertEqual(len(list(self.g["records"]())),1)
        check()
        db.write_bytes(b"broken")
        check()
        db.unlink()
        with connect(db) as c:
            c.execute("create table conversation_summaries(conversation_id, workspace_uris)")
            c.execute("insert into conversation_summaries values(?,?)",(sid,json.dumps([self.root.as_uri(),"file://[bad"])))
        c.close()
        check()
        with connect(db) as c:
            c.execute("update conversation_summaries set workspace_uris=?",(self.root.as_uri(),))
        c.close()
        self.assertIn("归档聊天",str(self.plan()["remove"]))
        db.write_bytes(b"broken")
        self.assertIn("error",self.do("apply"))
        self.assertTrue(transcript.exists() and self.root.exists())

    def test_reviewed_shared_chat_stays_while_private_chat_roundtrips(self):
        sid=str(UUID(int=19,version=4))
        shared=self.h/".gemini/antigravity-cli/brain"/sid/".system_generated/logs/transcript.jsonl"
        shared.parent.mkdir(parents=True)
        shared.write_bytes(b"shared")
        os.utime(shared,(self.old,self.old))
        archive=self.archive([self.ref(sid,agent="agy")])
        original=archive.read_bytes()
        private=self.chat()
        self.plan("analyzing")
        self.assertIn("error",self.do("apply"))
        ticket=self.prompts[-1].split("clean-findings ")[1].split()[0]
        with patch.dict(os.environ,HC_TERMINAL_ID=self.agent):
            self.assertIn("error",self.fn(["clean-review",ticket,"3"]))
        reviewed=self.review_asset("1")
        self.assertEqual(reviewed["state"],"ready")
        self.assertIn("共享聊天",str(reviewed["keep"]))
        self.assertNotIn("待核实",str(reviewed["keep"]))
        self.assertNotIn("归档入口",str(reviewed["remove"]))
        self.assertTrue(self.root.exists() and shared.exists() and private.exists())
        with patch.dict(os.environ,HC_TERMINAL_ID=self.agent):
            self.assertIn("error",self.do("apply"))
        self.assertEqual(self.do("apply").get("done"),1)
        self.assertFalse(private.exists() or self.root.exists())
        self.assertEqual(shared.read_bytes(),b"shared")
        self.assertEqual(len(list(self.g["records"]())),1)
        self.assertEqual(self.do("restore").get("done"),1)
        self.assertTrue(private.exists() and self.root.exists())
        self.assertEqual(archive.read_bytes(),original)
        self.assertEqual(shared.read_bytes(),b"shared")

    def test_gemini_multi_workspace_and_archived_codex(self):
        from sqlite3 import connect
        sid=str(UUID(int=17,version=4))
        db=self.h/".gemini/antigravity-cli/conversation_summaries.db"
        transcript=db.parent/"brain"/sid/".system_generated/logs/transcript.jsonl"
        transcript.parent.mkdir(parents=True)
        transcript.write_text("workspace")
        os.utime(transcript,(self.old,self.old))
        with connect(db) as c:
            c.execute("create table conversation_summaries(conversation_id, workspace_uris)")
            c.execute("insert into conversation_summaries values(?,?)",(sid,json.dumps([self.root.as_uri(),self.other.as_uri()])))
        c.close()
        codex_id=str(UUID(int=23,version=4))
        file=self.h/".codex/archived_sessions"/("rollout-2026-01-01T00-00-00-"+codex_id+".jsonl.zst")
        file.parent.mkdir(parents=True)
        file.write_bytes(b"archived")
        os.utime(file,(self.old,self.old))
        state=self.h/".codex/state_5.sqlite"
        with connect(state) as c:
            c.execute("create table threads(id,cwd,updated_at,is_pinned,archived)")
            c.execute("insert into threads values(?,?,?,0,1)",(codex_id,str(self.root),self.old))
        c.close()
        before=state.read_bytes()
        p=self.plan()
        self.assertIn("跨项目",str(p["keep"]))
        self.assertIn("归档聊天",str(p["remove"]))
        self.assertEqual(self.do("apply").get("done"),1)
        self.assertFalse(file.exists())
        self.assertTrue(transcript.exists())
        collision=self.h/".codex/sessions/2026/01/01"/file.name
        collision.parent.mkdir(parents=True)
        collision.write_bytes(b"new file with the same identity")
        self.assertIn("error",self.do("restore"))
        self.assertFalse(self.root.exists())
        collision.unlink()
        self.assertEqual(self.do("restore").get("done"),1)
        self.assertEqual(file.read_bytes(),b"archived")
        self.assertEqual(state.read_bytes(),before)

    def test_chat_session_shared_after_review_is_not_moved(self):
        chat=self.chat()
        self.plan()
        self.archive([self.ref(chat.stem,cwd=str(self.other))])
        self.assertIn("error",self.do("apply"))
        self.assertTrue(chat.exists() and self.root.exists())
        self.assertFalse(self.g["archive_masks"]())

    def test_pre_upgrade_confirmation_is_invalid(self):
        self.plan()
        file=self.g["DATA"]/"project-recycle"/self.id/"plan.json"
        plan=json.loads(file.read_text())
        plan["snapshot"].pop("assetVersion")
        file.write_text(json.dumps(plan))
        self.assertEqual(self.reopen()[self.root.name]["state"],"blocked")
        self.assertIn("error",self.do("apply"))
        self.assertTrue(self.file.exists())

    def test_cancelled_ownership_review_never_moves_files(self):
        asset=self.h/"Documents/my_file.txt"
        asset.write_text("content")
        (self.root/"out").symlink_to(asset)
        self.plan("analyzing")
        ticket=self.prompts[0].split("clean-findings ")[1].split()[0]
        self.do("cancel")
        with patch.dict(os.environ,HC_TERMINAL_ID=self.agent):
            self.assertIn("error",self.fn(["clean-review",ticket,"3"]))
        self.assertTrue(asset.exists() and self.file.exists())

    def test_chat_file_in_use_or_client_active_blocks(self):
        chat=self.chat()
        with patch.dict(self.g,check_handles=lambda files:(_ for _ in ()).throw(ValueError())):
            self.plan("blocked")
        self.assertIn("error",self.do("apply"))
        self.plan()
        self.g["_live_project_activity"]=lambda:(set(),{("claude",chat.stem)},set(),True)
        self.assertIn("error",self.do("apply"))
        self.assertTrue(chat.exists() and self.root.exists())

    def test_shared_hardlink_and_symlinked_external_target_are_never_selected(self):
        asset=self.h/"Documents/draft.txt"
        asset.write_text("content")
        os.link(asset,self.other/"copy")
        (self.root/"out").symlink_to(asset)
        (self.h/"Documents/indirect").symlink_to(self.target)
        (self.root/"out2").symlink_to(self.h/"Documents/indirect")
        p=self.plan()
        self.assertEqual(len(p["remove"]),1)
        self.assertEqual(self.do("apply").get("done"),1)
        self.assertTrue(asset.exists() and self.target.exists())
        self.assertEqual(self.do("restore").get("done"),1)

    def test_external_cancellation_and_replaced_target(self):
        target=self.h/"Documents/export.txt"
        target.write_text("first")
        (self.root/"asset").symlink_to(target)
        self.plan("analyzing")
        self.review_asset("3")
        self.do("cancel")
        self.assertIn("error",self.do("apply"))
        self.plan("analyzing")
        self.review_asset("3")
        target.write_text("a new document")
        self.assertIn("error",self.do("apply"))
        self.assertEqual(target.read_text(),"a new document")
        self.assertTrue(self.file.exists())

    def test_archive_only_and_new_ref_do_not_collide(self):
        sid=str(UUID(int=9,version=4))
        f=self.archive([self.ref(sid)])
        self.assertIn("归档入口",str(self.plan()["remove"]))
        self.assertEqual(self.do("apply").get("done"),1)
        self.assertFalse(list(self.g["records"]()))
        self.archive([self.ref(sid,at=(self.old+1)*1000)])
        self.assertEqual(len(list(self.g["records"]())),1)
        self.assertIn("error",self.do("restore"))
        self.assertFalse(self.root.exists())
        self.archive([self.ref(sid)])
        self.assertEqual(self.do("restore").get("done"),1)
        self.assertTrue(f.is_file())
        self.assertEqual(len(list(self.g["records"]())),1)

    def test_chat_changes_and_restore_collision(self):
        chat=self.chat()
        self.plan()
        chat.write_text("new version")
        self.assertIn("error",self.do("apply"))
        self.assertTrue(self.file.exists())
        os.utime(chat,(self.old,self.old))
        self.plan()
        self.assertEqual(self.do("apply").get("done"),1)
        chat.write_text("another")
        self.assertIn("error",self.do("restore"))
        self.assertEqual(chat.read_text(),"another")
        self.assertFalse(self.root.exists())
        chat.unlink()
        self.assertEqual(self.do("restore").get("done"),1)
        self.assertEqual(chat.read_text(),"new version")

    def test_chat_busy_and_new_protection(self):
        chat=self.chat()
        self.plan()
        self.g["set_protection"](self.g["digest"]("claude",chat.stem),True)
        self.assertIn("error",self.do("apply"))
        self.assertTrue(chat.exists())
        self.g["set_protection"](self.g["digest"]("claude",chat.stem),False)
        self.g["_live_project_activity"]=lambda:(set(),set(),{chat.stem},True)
        self.plan("blocked")
        self.assertIn("error",self.do("apply"))

    def test_archive_mask_failure_rolls_back_all(self):
        self.deps()
        archived=self.chat()
        self.archive([self.ref(archived.stem)])
        self.plan()
        real=self.g["mask_archives"]
        def broken(entries,hide):
            real(entries,hide)
            if hide:raise OSError("simulated")
        with patch.dict(self.g,mask_archives=broken):
            self.assertIn("error",self.do("apply"))
        self.assertTrue(self.root.exists() and archived.exists() and self.link.is_symlink() and self.loaded)
        self.assertFalse(self.g["archive_masks"]())
        self.assertFalse(self.listing())

    def test_review_agent_cannot_self_approve_after_unset(self):
        p=self.h/"Documents/产物.txt"
        p.write_text("export")
        (self.root/"asset").symlink_to(p)
        self.plan("analyzing")
        with patch.dict(os.environ,HC_TERMINAL_ID=self.agent):
            self.assertEqual(self.review_asset("3")["state"],"ready")
            del os.environ["HC_TERMINAL_ID"]
            with patch.dict(self.g,cleanup_api=self.load_api):
                self.assertIn("管家界面",self.do("apply")["error"])
            self.ui_parent=self.h/"Applications/Herdr.app/Contents/MacOS/Herdr"
            self.assertIn("管家界面",self.do("apply")["error"])
        self.assertTrue(p.exists() and self.file.exists())
        self.assertEqual(self.do("status")["state"],"ready")
        self.assertFalse(self.listing())

    def test_external_link_exclusive_requires_analysis_then_explicit_click(self):
        p=self.h/"Documents/产物.txt"
        p.write_text("export")
        (self.root/"asset").symlink_to(p)
        self.assertIn("外部文件",str(self.plan("analyzing")["pending"]))
        self.assertIn("error",self.do("apply"))
        reviewed=self.review_asset("3")
        self.assertEqual(reviewed["state"],"ready")
        self.assertIn(str(p),str(reviewed["remove"]))
        self.assertTrue(p.exists())
        self.assertEqual(self.do("apply").get("done"),1)
        self.assertFalse(p.exists())
        self.assertIn(str(p),str(self.listing()))
        self.assertEqual(self.do("restore").get("done"),1)
        self.assertEqual((self.root/"asset").read_text(),"export")

    def test_external_link_shared_uncertain_and_stale(self):
        p=self.h/"Documents/产物.txt"
        p.write_text("export")
        (self.root/"export").symlink_to(p)
        self.plan("analyzing")
        self.assertEqual(self.review_asset("2")["state"],"blocked")
        self.assertIn("error",self.do("apply"))
        self.plan("analyzing")
        self.assertIn("共享文件",str(self.review_asset("1")["keep"]))
        self.assertEqual(self.do("apply").get("done"),1)
        self.assertTrue(p.exists())
        self.assertEqual(self.do("restore").get("done"),1)
        self.plan("analyzing")
        self.review_asset("3")
        (self.other/"also").symlink_to(p)
        self.assertIn("error",self.do("apply"))
        shared=self.plan()
        self.assertIn("共享",str(shared["keep"]))
        self.assertNotIn(str(p),str(shared["remove"]))
        self.assertEqual(self.do("apply").get("done"),1)
        self.assertTrue(p.exists())

    def test_other_project_deep_links_and_configs_keep_shared_files(self):
        deep=self.other/".settings/a/b/c"
        deep.mkdir(parents=True)
        files=[self.h/"Documents"/name for name in ("链接.txt","配置.txt","文稿 A.txt","相对.txt","独占.txt")]
        for p in files:
            p.write_text("original")
            (self.root/p.name).symlink_to(p)
        (deep/"alias").symlink_to(files[0])
        (deep/"config.json").write_text(json.dumps({"input":"${HOME}/Documents/配置.txt"}))
        (self.other/"README.md").write_text("[source]("+files[2].as_uri()+")")
        (deep/".env").write_text("SOURCE="+os.path.relpath(files[3],deep))
        plan=self.plan("analyzing")
        self.assertEqual(len(plan["pending"]),1)
        self.assertIn(str(files[-1]),plan["pending"][0])
        for p in files[:-1]:self.assertIn(str(p),str(plan["keep"]))
        self.review_asset("3")
        self.assertEqual(self.do("apply").get("done"),1)
        self.assertFalse(files[-1].exists())
        for p in files[:-1]:self.assertEqual(p.read_text(),"original")

    def test_input_directory_keeps_all_descendants_but_not_sibling_or_area_root(self):
        base=self.h/"Downloads"
        shared=[base/"exports/result.txt",base/"exports/2026/day/report.txt"]
        private=[base/"exports-old/result.txt",base/"loose.txt"]
        for i,p in enumerate(shared+private):
            p.parent.mkdir(parents=True,exist_ok=True)
            p.write_text("original")
            (self.root/str(i)).symlink_to(p)
        (self.other/"config.sh").write_text('INPUT="$HOME"/Downloads/exports/\nROOT=~/Downloads\n')
        (self.other/"all-downloads").symlink_to(base)
        plan=self.plan("analyzing")
        for p in shared:self.assertIn(str(p),str(plan["keep"]))
        self.assertCountEqual(plan["pending"],["外部文件 · "+str(p) for p in private])
        self.review_asset("33")
        self.assertEqual(self.do("apply").get("done"),1)
        for p in shared:self.assertEqual(p.read_text(),"original")
        for p in private:self.assertFalse(p.exists())

    def test_directory_reference_requires_a_complete_path(self):
        p=self.h/"Desktop/exports/day/file.txt"
        p.parent.mkdir(parents=True)
        p.write_text("original")
        (self.root/"out").symlink_to(p)
        config=self.other/".env"
        prefix=b"~/Desktop/exports"
        for data in (b"ROOT=~/Desktop/\nOTHER=~/Desktop/exports-old\nFILE=~/Desktop/exports/day/other.txt",
                     b" "*(2*1024*1024-len(prefix))+prefix+b"-old"):
            config.write_bytes(data)
            self.assertEqual(self.plan("analyzing")["pending"],["外部文件 · "+str(p)])
        self.review_asset("3")
        config.write_text("IN="+os.path.relpath(p.parent.parent,self.other))
        self.assertIn("error",self.do("apply"))
        self.assertTrue(self.file.exists() and p.exists())
        self.assertIn(str(p),str(self.plan()["keep"]))

    def test_punctuation_and_json_escapes_end_file_and_directory_references(self):
        target=self.h/"Downloads/exports/a.txt"
        target.parent.mkdir(parents=True)
        target.write_text("original")
        (self.root/"out").symlink_to(target)
        for suffix in ("，每天更新","。","、下一项",". Next","\n下一步","\t下一列"):
            config=self.other/("config.json" if suffix[0].isspace() else "README.md")
            for path in ("~/Downloads/exports","~/Downloads/exports/a.txt"):
                line="放在 "+path+suffix
                raw=(json.dumps({"input":line}) if config.suffix==".json" else line).encode()
                for large in (False,True):
                    with self.subTest(path=path,suffix=suffix,large=large):
                        # 大文件让分隔符的第一个字节恰好落在读取块末尾。
                        end=raw.index(path.encode())+len(path)
                        config.write_bytes((b" "*(2*1024*1024-end-1) if large else b"")+raw)
                        self.assertIn(str(target),str(self.plan()["keep"]))
            config.unlink()

    def test_similar_names_are_not_references_in_text_or_byte_scans(self):
        target=self.h/"Downloads/exports/a.txt"
        target.parent.mkdir(parents=True)
        (target.parent.parent/"exports文件").mkdir()
        target.write_text("original")
        (self.root/"out").symlink_to(target)
        config=self.other/"README.md"
        prefix="~/Downloads/exports"
        for suffix in ("2","-old","_old",".bak","文件","/other.txt","/中文文件","/a.txt.bak","%32"):
            for large in (False,True):
                with self.subTest(suffix=suffix,large=large):
                    config.write_bytes((b" "*(2*1024*1024-len(prefix)-1) if large else b"")+
                                       (prefix+suffix+"\n").encode())
                    self.assertEqual(self.plan("analyzing")["pending"],["外部文件 · "+str(target)])

    def test_han_after_extension_is_a_boundary_even_if_another_name_exists(self):
        target=self.h/"Downloads/exports/a.txt"
        target.parent.mkdir(parents=True)
        target.write_text("original")
        target.with_name("a.txt里有").write_text("other")
        (self.root/"out").symlink_to(target)
        config=self.other/"README.md"
        for path in ("~/Downloads/exports/a.txt",str(target)):
            for large in (False,True):
                with self.subTest(path=path,large=large):
                    raw=path.encode()
                    config.write_bytes((b" "*(2*1024*1024-len(raw)-1) if large else b"")+raw+"里有。".encode())
                    self.assertIn(str(target),str(self.plan()["keep"]))

    def test_han_after_directory_or_extensionless_file_checks_full_name_on_disk(self):
        target=self.h/"Downloads/exports/report"
        target.parent.mkdir(parents=True)
        target.write_text("original")
        (self.root/"out").symlink_to(target)
        config=self.other/"input.txt"
        for node in (target.parent,target):
            for tail in ("下面","这是另外一个名字"):
                sibling=node.with_name(node.name+tail)
                name="~/"+str(node.relative_to(self.h))
                value=name+tail+"。"
                for encoding in ("utf8","json","utf-16-le","gb18030"):
                    raw=json.dumps(value).encode() if encoding=="json" else value.encode(encoding)
                    for large in (False,True):
                        with self.subTest(node=node.name,tail=tail,encoding=encoding,large=large):
                            config.write_bytes((b" "*(2*1024*1024-8) if large else b"")+raw)
                            self.assertIn(str(target),str(self.plan()["keep"]))
                            if node.is_dir():sibling.mkdir()
                            else:sibling.write_text("other")
                            try:
                                self.assertEqual(self.plan("analyzing")["pending"],["外部文件 · "+str(target)])
                            finally:
                                if sibling.is_dir():sibling.rmdir()
                                else:sibling.unlink()

    def test_relative_area_root_is_not_a_shorter_ancestor_reference(self):
        p=self.h/"Documents/Codex/result.txt"
        p.write_text("original")
        (self.root/"out").symlink_to(p)
        config=self.other/".env"
        config.write_text("ROOT="+os.path.relpath(self.h/"Documents",self.other))
        self.assertEqual(self.plan("analyzing")["pending"],["外部文件 · "+str(p)])
        config.write_text("INPUT="+os.path.relpath(p.parent,self.other))
        self.assertIn(str(p),str(self.plan()["keep"]))

    def test_parent_symlink_and_shared_config_preserve_directory_inputs(self):
        p=self.h/"Documents/导出 文件/子目录/结果.txt"
        p.parent.mkdir(parents=True)
        p.write_text("original")
        (self.root/"out").symlink_to(p)
        link=self.other/"source"
        link.symlink_to(p.parent.parent)
        self.assertIn(str(p),str(self.plan()["keep"]))
        link.unlink()
        (self.h/".claude.json").write_text(json.dumps({"projects":{str(self.other):{"input":p.parent.parent.as_uri()}}}))
        self.assertIn(str(p),str(self.plan()["keep"]))

    def test_quoted_home_and_decomposed_unicode_in_text_and_byte_scans(self):
        p=self.h/"Documents/Café/Été.txt"
        p.parent.mkdir()
        p.write_text("original")
        (self.root/"out").symlink_to(p)
        config=self.other/"input.txt"
        for value in ('"$HOME"/Documents/Café/Été.txt','"$HOME"/Documents/Café',str(p)):
            decomposed=normalize("NFD",value)
            raw=decomposed.encode()
            for data in (raw,b"\xff"+raw+b"\x80",b" "*(2*1024*1024-6)+raw,
                         b" "*(2*1024*1024-6)+json.dumps([decomposed]).encode()):
                with self.subTest(value=value,size=len(data)):
                    config.write_bytes(data)
                    self.assertIn(str(p),str(self.plan()["keep"]))

    def test_project_settings_in_shared_config_retain_file(self):
        p=self.h/"Documents/共享.txt"
        p.write_text("original")
        (self.root/"asset").symlink_to(p)
        (self.h/".claude.json").write_text(json.dumps({"projects":{str(self.other):{"input":str(p)}}}))
        self.assertIn(str(p),str(self.plan()["keep"]))
        self.assertEqual(self.do("apply").get("done"),1)
        self.assertEqual(p.read_text(),"original")

    def external_pair(self):
        paths=[self.h/"Documents"/name for name in ("文稿 A.txt","independent-output.txt")]
        for p in paths:
            p.write_text("original")
            (self.root/p.name).symlink_to(p)
        return paths

    def test_large_json_without_reference_does_not_retain_unrelated_files(self):
        files=self.external_pair()
        (self.other/"index.json").write_bytes(b'{"padding":"'+b"x"*(2*1024*1024)+b'"}')
        self.assertEqual(len(self.plan("analyzing")["pending"]),2)
        self.review_asset("33")
        self.assertEqual(self.do("apply").get("done"),1)
        self.assertFalse(any(p.exists() for p in files))

    def test_large_json_path_across_chunk_boundary_only_retains_match(self):
        p,other=self.external_pair()
        config=self.other/"index.json"
        for path in (str(p),"~/Documents/"+p.name,"$HOME/Documents/"+p.name,p.as_uri()):
            with self.subTest(path=path):
                # 路径开头跨越第八块的末尾，且包含 JSON 转义或 URL 编码。
                config.write_bytes(b" "*(2*1024*1024-7)+json.dumps([path]).encode())
                plan=self.plan("analyzing")
                self.assertIn(str(p),str(plan["keep"]))
                self.assertEqual(plan["pending"],["外部文件 · "+str(other)])

    def test_non_utf8_without_reference_still_allows_exclusive_review(self):
        files=self.external_pair()
        (self.other/".env").write_bytes(b"\xff\xfe\x00 unrelated")
        self.assertEqual(len(self.plan("analyzing")["pending"]),len(files))

    def test_non_utf8_references_only_retain_matching_file(self):
        p,other=self.external_pair()
        config=self.other/"source.txt"
        for data in (str(p).encode(),("~/Documents/"+p.name).encode("gb18030"),
                     ("${HOME}/Documents/"+p.name).encode("utf-16"),p.as_uri().encode(),
                     os.path.relpath(p,self.other).encode()):
            with self.subTest(data=data):
                config.write_bytes(b"\xff\xfe:"+data+b"\x80")
                plan=self.plan("analyzing")
                self.assertIn(str(p),str(plan["keep"]))
                self.assertEqual(plan["pending"],["外部文件 · "+str(other)])
        self.review_asset("3")
        self.assertEqual(self.do("apply").get("done"),1)
        self.assertTrue(p.exists())
        self.assertFalse(other.exists())

    def test_denied_file_only_keeps_paths_that_could_fit(self):
        p,other=self.external_pair()
        config=self.other/".env"
        config.write_bytes(("~/Documents/"+p.name).encode())
        real_open=os.open
        def guarded(path,*args,**kwargs):
            if path==config:raise PermissionError()
            return real_open(path,*args,**kwargs)
        with patch("os.open",side_effect=guarded):
            plan=self.plan("analyzing")
            self.assertIn(str(p),str(plan["keep"]))
            self.assertEqual(plan["pending"],["外部文件 · "+str(other)])

    def test_total_reference_budget_still_retains_all_candidates(self):
        paths=self.external_pair()
        with (self.other/"oversize.json").open("wb") as f:f.truncate(64*1024*1024+1)
        plan=self.plan()
        for p in paths:self.assertIn(str(p),str(plan["keep"]))

    def test_new_config_after_exclusive_review_invalidates_confirmation(self):
        p=self.h/"Downloads/export.txt"
        p.parent.mkdir()
        p.write_text("original")
        (self.root/"asset").symlink_to(p)
        self.plan("analyzing")
        self.review_asset("3")
        (self.other/".env").write_text("F=~/Downloads/export.txt")
        self.assertIn("error",self.do("apply"))
        self.assertTrue(self.file.exists() and p.exists())
        self.assertIn(str(p),str(self.plan()["keep"]))
        self.assertEqual(self.do("apply").get("done"),1)
        self.assertEqual(p.read_text(),"original")

    def test_reference_appears_during_shutdown_after_exclusive_review(self):
        self.deps()
        p=self.h/"Documents/file.txt"
        p.write_text("original")
        (self.root/"asset").symlink_to(p)
        self.plan("analyzing")
        self.review_asset("3")
        def new_ref(op):
            if op=="bootout":(self.other/"config.json").write_text(json.dumps({"path":str(p)}))
        self.on_service_change=new_ref
        self.assertIn("已恢复原状",self.do("apply")["error"])
        self.assertTrue(self.loaded and self.file.exists() and p.exists())
        self.assertEqual(self.listing(),[])

    def service_log(self):
        self.deps()
        log=self.h/"Library/Logs/com.test.project.log"
        log.parent.mkdir(parents=True)
        log.write_text("one")
        self.plist.write_bytes(plistlib.dumps(dict(plistlib.loads(self.plist.read_bytes()),StandardOutPath=str(log))))
        return log

    def test_shared_log_via_service_alias_is_never_moved(self):
        log=self.service_log()
        alias=log.with_name("alias")
        alias.symlink_to(log)
        self.plan()
        (self.plist.parent/"another.plist").write_bytes(plistlib.dumps({"Label":"another","StandardErrorPath":str(alias)}))
        self.assertIn("error",self.do("apply"))
        plan=self.plan()
        self.assertIn(str(log),str(plan["keep"]))
        self.assertNotIn(str(log),str(plan["remove"]))
        self.assertEqual(self.do("apply").get("done"),1)
        self.assertEqual(alias.read_text(),"one")
        self.assertEqual(self.do("restore").get("done"),1)
        self.assertEqual(alias.read_text(),"one")

    def test_log_growth_during_shutdown_restores_service_and_jobs(self):
        log=self.service_log()
        before=self.cron
        self.plan()
        def append(op):
            with log.open("a") as f:f.write(" "+op)
        self.on_service_change=append
        self.assertIn("已恢复原状",self.do("apply")["error"])
        self.assertTrue(self.loaded and self.file.exists() and self.plist.exists() and self.link.exists())
        self.assertEqual(self.cron,before)
        self.assertEqual(log.read_text(),"one bootout bootstrap")
        self.assertEqual(self.listing(),[])

    def test_log_growth_allowed_only_after_restore_to_original_position(self):
        log=self.service_log()
        self.plan()
        self.assertEqual(self.do("apply").get("done"),1)
        base=self.g["DATA"]/"project-recycle"/self.id
        entries=json.loads((base/"plan.json").read_text())["snapshot"]["entries"]
        i=next(i for i,e in enumerate(entries) if e["path"]==str(log))
        stored=base/str(i)
        when=stored.stat().st_mtime_ns
        stored.write_text("one corrupted")
        self.assertIn("error",self.do("restore"))
        self.assertFalse(self.loaded or self.file.exists() or log.exists())
        stored.write_text("one")
        os.utime(stored,ns=(when,when))
        def restart(op):
            with log.open("a") as f:f.write(" "+op)
        self.on_service_change=restart
        self.assertEqual(self.do("restore").get("done"),1)
        self.assertEqual(log.read_text(),"one bootstrap")
        self.assertTrue(self.loaded)

    def test_shared_log_not_moved_and_outside_directory_preserved(self):
        self.deps()
        log=self.h/"Library/Logs/com.test.project.log"
        log.parent.mkdir(parents=True)
        log.write_text("one")
        self.plist.write_bytes(plistlib.dumps(dict(plistlib.loads(self.plist.read_bytes()),StandardOutPath=str(log))))
        (self.plist.parent/"another.plist").write_bytes(plistlib.dumps({"Label":"another","StandardErrorPath":str(log)}))
        (self.root/"external").symlink_to(self.h/"Documents",target_is_directory=True)
        plan=self.plan()
        self.assertIn(str(log),str(plan["keep"]))
        self.assertFalse(self.prompts)
        self.assertEqual(self.do("apply").get("done"),1)
        self.assertTrue(log.exists() and self.other.exists())

    def test_project_expiry_transfers_once_after_full_30_days(self):
        chat=self.chat()
        self.deps()
        self.plan()
        self.assertEqual(self.do("apply").get("done"),1)
        entry=self.listing()[0]
        self.assertGreater(entry["disk"],0)
        self.assertEqual(entry["remaining"],30)
        with patch("time.time",return_value=entry["at"]+30*86400-1):
            self.assertEqual(self.listing()[0]["remaining"],1)
            self.assertEqual(self.fn(["expire"]),{"done":0,"skipped":0})
        with patch("time.time",return_value=entry["at"]+30*86400):
            self.assertEqual(self.listing()[0]["remaining"],0)
            self.trash_fails=True
            self.assertEqual(self.fn(["expire"]),{"done":0,"skipped":1})
            self.trash_fails=False
            self.assertEqual(self.fn(["expire"]),{"done":1,"skipped":0})
            self.assertEqual(self.fn(["expire"]),{"done":0,"skipped":0})
        self.assertFalse(chat.exists() or self.root.exists())
        self.assertTrue((self.h/"FakeTrash/plan.json").exists())
        self.assertEqual(len(list((self.h/"FakeTrash").iterdir())),5)
        self.assertFalse(self.listing())
        self.assertEqual(self.target.read_text(),"untouched")

    def test_project_expiry_preserves_partial_modified_and_conflicting_groups(self):
        self.plan()
        self.assertEqual(self.do("apply").get("done"),1)
        base=self.g["DATA"]/"project-recycle"/self.id
        meta=base/"plan.json"
        plan=json.loads(meta.read_text())
        with patch("time.time",return_value=plan["at"]+31*86400):
            meta.write_text(json.dumps(dict(plan,state="partial")))
            self.assertIsNone(self.listing()[0]["remaining"])
            self.assertEqual(self.fn(["expire"])["done"],0)
            meta.write_text(json.dumps(plan))
            self.root.mkdir()
            self.assertEqual(self.fn(["expire"])["skipped"],1)
            self.root.rmdir()
            (base/"extra").write_text("new")
            self.assertEqual(self.fn(["expire"])["skipped"],1)
            (base/"extra").unlink()
            (base/"0"/"work.py").write_text("changed")
            self.assertEqual(self.fn(["expire"])["skipped"],1)
            self.assertTrue(meta.exists())
            self.assertNotIn("/usr/bin/trash",self.commands)

    def test_bundle_roundtrip(self):
        self.deps()
        before=self.cron
        p=self.plan()
        self.assertEqual(len(p["remove"]),4)
        self.assertEqual(self.prompts,[])
        self.assertTrue(self.file.is_file() and self.loaded)
        self.assertEqual(self.do("apply").get("done"),1)
        self.assertFalse(self.root.exists() or self.plist.exists() or self.link.is_symlink() or self.loaded)
        self.assertEqual(self.target.read_text(),"untouched")
        self.assertEqual(self.cron,b"# untouched\n")
        self.assertEqual(len(self.listing()),1)
        self.assertIn("error",self.do("apply"))
        self.assertEqual(self.do("restore").get("done"),1)
        self.assertEqual(self.link.read_text(),"print(42)")
        self.assertEqual(self.cron,before)
        self.assertTrue(self.loaded)
        self.assertEqual(self.listing(),[])

    def test_stale_cancel_and_occupied(self):
        self.plan()
        self.assertEqual(self.do("cancel")["done"],1)
        self.assertIn("error",self.do("apply"))
        self.plan()
        self.file.write_text("new")
        self.assertIn("error",self.do("apply"))
        self.assertEqual(self.file.read_text(),"new")
        self.plan()
        self.busy=True
        self.assertIn("error",self.do("apply"))
        self.plan("blocked")
        self.assertTrue(self.root.exists())

    def test_restore_does_not_replace(self):
        self.deps()
        self.plan()
        self.assertEqual(self.do("apply")["done"],1)
        self.link.write_text("someone else")
        self.assertIn("error",self.do("restore"))
        self.assertEqual(self.link.read_text(),"someone else")
        self.assertFalse(self.root.exists())
        self.assertEqual(len(self.listing()),1)

    def test_review_is_scoped_and_separate(self):
        (self.other/"tool.py").write_text("# "+str(self.file))
        self.plan("analyzing")
        ticket=self.prompts[0].split("clean-findings ")[1].split()[0]
        self.assertIn("error",self.fn(["clean-review",ticket,"0"]))
        self.assertIn("error",self.do("apply"))
        self.plan("analyzing")
        self.assertEqual(len(self.prompts),1)
        with patch.dict(os.environ,HC_TERMINAL_ID=self.agent):
            self.assertEqual(len(self.fn(["clean-findings",ticket])["checks"]),1)
            self.assertEqual(self.fn(["clean-review",ticket,"0"]).get("done"),1)
            self.assertIn("error",self.do("apply"))
        self.assertEqual(self.do("status")["state"],"ready")
        self.assertTrue(self.file.is_file())
        self.assertEqual(self.do("apply").get("done"),1)

    def test_cancellation_ignores_late_review(self):
        (self.other/"symlink").symlink_to(self.root)
        self.plan("analyzing")
        ticket=self.prompts[0].split("clean-findings ")[1].split()[0]
        self.do("cancel")
        self.assertFalse((self.g["DATA"]/"project-recycle"/self.id).exists())
        with patch.dict(os.environ,HC_TERMINAL_ID=self.agent):
            self.assertIn("error",self.fn(["clean-review",ticket,"0"]))
        self.assertIn("error",self.do("apply"))
        self.assertTrue(self.file.exists())

    def test_shared_link_cannot_be_approved_by_model(self):
        (self.other/"link").symlink_to(self.file)
        self.plan("analyzing")
        ticket=self.prompts[0].split("clean-findings ")[1].split()[0]
        with patch.dict(os.environ,HC_TERMINAL_ID=self.agent):
            self.fn(["clean-review",ticket,"0"])
        self.assertEqual(self.do("status")["state"],"blocked")
        self.assertIn("error",self.do("apply"))

    def test_wrong_project_and_traversal(self):
        self.assertIn("error",self.fn(["clean-restore","../../tmp"]))
        self.assertIn("error",self.fn(["clean-plan",str(self.root)]))
        self.plan()
        self.root.rename(self.root.parent/"原目录")
        self.root.symlink_to(self.other)
        self.assertIn("error",self.do("apply"))
        self.assertTrue(self.target.exists())

    def test_service_failure_stops_before_file_move(self):
        self.deps()
        self.plan()
        self.fail_boot=True
        self.assertIn("error",self.do("apply"))
        self.assertTrue(self.loaded and self.file.exists() and self.link.is_symlink() and self.plist.is_file())

    def test_hermes_scope_and_recovery(self):
        jobs=self.h/".hermes/cron/jobs.json"
        jobs.parent.mkdir(parents=True)
        mine=dict(id="one",command="python3 '"+str(self.file)+"'",schedule="daily")
        other=dict(id="two",prompt="unrelated private content")
        jobs.write_text(json.dumps({"jobs":[mine,other]}))
        self.plan()
        self.assertEqual(self.do("apply").get("done"),1)
        self.assertEqual(json.loads(jobs.read_text())["jobs"],[other])
        meta=self.g["DATA"]/"project-recycle"/self.id/"plan.json"
        self.assertNotIn(other["prompt"],meta.read_text())
        other["enabled"]=False
        jobs.write_text(json.dumps({"jobs":[other]}))
        self.assertEqual(self.do("restore").get("done"),1)
        self.assertEqual(json.loads(jobs.read_text())["jobs"],[mine,other])

    def test_shared_job(self):
        self.cron=("0 8 * * * cat '"+str(self.file)+"' '"+str(self.target)+"'\n").encode()
        self.plan("analyzing")
        ticket=self.prompts[0].split("clean-findings ")[1].split()[0]
        with patch.dict(os.environ,HC_TERMINAL_ID=self.agent):
            self.assertEqual(self.fn(["clean-review",ticket,"1"])["done"],1)
        self.assertIn("error",self.do("apply"))
        self.assertTrue(self.file.exists() and self.target.exists())

    def test_wrong_bot_is_rejected(self):
        (self.other/"read.py").write_text(str(self.file))
        receipt=json.dumps(dict(ok=True,bot="other",address=self.agent,prompt_sent=True))
        old=self.fake
        def wrong(argv,**kw):
            if argv[0].endswith("herdr-new-chat"):
                return subprocess.CompletedProcess(argv,0,receipt,"")
            return old(argv,**kw)
        with patch("subprocess.run",side_effect=wrong):
            self.plan("blocked")
        self.assertIn("error",self.do("apply"))
        self.assertTrue(self.file.exists())

    def test_real_occupancy_filter_uses_only_allowed_pid(self):
        check=runpy.run_path(str(SCRIPT))["_occupied_projects"]
        for pid in ("123","456"):
            sample=subprocess.CompletedProcess([],0,"p"+pid+"\nn"+str(self.file)+"\n","")
            ps=subprocess.CompletedProcess([],0,"  123 python3 "+str(self.file),"")
            with patch("subprocess.run",side_effect=[sample,ps]):
                busy,ok=check([str(self.root)],{123})
                self.assertTrue(ok)
                self.assertEqual(bool(busy),pid!="123")

    def test_review_timeout_and_shared_reference(self):
        (self.other/"app.py").write_text("# "+str(self.file))
        self.plan("analyzing")
        with patch("time.time",return_value=2**32):
            self.assertEqual(self.do("status")["state"],"blocked")
        self.assertIn("error",self.do("apply"))
        self.assertTrue(self.file.exists())

    def test_symlink_alias_and_direct_reference(self):
        self.deps()
        (self.other/"run.sh").write_text("entry --help")
        self.plan("analyzing")
        self.assertEqual(len(self.prompts),1)
        self.assertIn("error",self.do("apply"))
        self.assertTrue(self.link.is_symlink())

    def test_service_only_and_residual_busy(self):
        self.deps()
        def check(paths,managed=()):
            return (set() if self.loaded and managed=={123} else set(paths)),True
        self.g["_occupied_projects"]=check
        self.plan()
        self.assertIn("error",self.do("apply"))
        self.assertTrue(self.loaded and self.link.exists() and self.file.exists())
        self.assertEqual(self.listing(),[])

    def test_move_error_rolls_back(self):
        self.deps()
        self.plan()
        old=self.cron
        lib=__import__("ctypes").CDLL(None,use_errno=True)
        class Broken:
            def renamex_np(self,a,b,flags):
                return -1 if a==os.fsencode(original) else lib.renamex_np(a,b,flags)
            def renameat2(self,fd,a,fd2,b,flags):
                return -1 if a==os.fsencode(original) else lib.renameat2(fd,a,fd2,b,flags)
        original=self.root
        with patch("ctypes.CDLL",return_value=Broken()):
            self.assertIn("error",self.do("apply"))
        self.assertEqual(self.listing(),[])
        self.assertEqual(self.cron,old)
        self.assertTrue(self.file.exists() and self.link.exists() and self.plist.exists() and self.loaded)


if __name__=="__main__":
    unittest.main()
