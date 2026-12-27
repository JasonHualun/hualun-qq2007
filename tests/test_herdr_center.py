"""在隔离的临时家目录测试真实管家入口。仅 Git 使用真实进程，终端、占用和废纸篓均为替身。"""
import json
import os
from pathlib import Path
import runpy
import sqlite3
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from uuid import UUID

SCRIPT = Path(__file__).resolve().parents[1] / "bin/herdr-center"
DAY = 86400


def uid(i):
    return str(UUID(int=i, version=4))


class Center(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name).resolve()
        env = patch.dict(os.environ, {
            "HOME": str(self.home), "PATH": os.environ["PATH"], "LC_ALL": "C",
            "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": os.devnull,
            "GIT_CEILING_DIRECTORIES": str(self.home),
        }, clear=True)
        env.start()
        self.addCleanup(env.stop)
        self.main = runpy.run_path(str(SCRIPT))["main"]
        self.g = self.main.__globals__
        self.assertEqual(self.g["HOME"], self.home)
        self.data = self.g["DATA"]
        self.bin = self.g["BIN"]
        self.now = 1800000000
        self.g["time"] = SimpleNamespace(time=lambda: self.now)
        self.live = []
        self.busy = False
        self.trash_error = False
        self.trash = self.home / "FakeTrash"
        self.calls = []
        self.g["subprocess"] = SimpleNamespace(
            run=self.run_command, check_output=self.get_terminal, DEVNULL=subprocess.DEVNULL,
            SubprocessError=subprocess.SubprocessError, TimeoutExpired=subprocess.TimeoutExpired,
            CalledProcessError=subprocess.CalledProcessError,
        )

    def junk(self):
        def run(argv,**opts):
            if argv[0]!="/usr/bin/trash":return self.run_command(argv,**opts)
            for n,src in enumerate(map(Path,argv[1:])):
                self.assertTrue(src.resolve().is_relative_to(self.home))
                self.trash.mkdir(exist_ok=True)
                src.rename(self.trash/(src.name+(f"-{n}" if len(argv)>2 else "")))
        self.g["subprocess"].run=run
        self.g["UI_CONFIRMED"]=True
        return self.g["run_project_junk"]("test",[],lambda:False)

    def test_junk_moves_only_verified_files(self):
        base="Documents/项目中心/长期项目/剪辑/"
        for name in ("成品.mp4","图.png","不同.jpg","近期.mov","笔记.txt","已用.wav"):
            self.file(base+name,body=b"keep")
        video=self.file(base+"临时渲染/成品.mp4",body=b"keep")
        image=self.file(base+"temp/图.png",body=b"keep")
        tmp=self.file(base+"tmp/笔记.txt.tmp",body=b"keep")
        keep=[self.file(base+"tmp/不同.jpg",body=b"xxxx"),self.file(base+"tmp/唯一.mp4"),
              self.file(base+"tmp/近期.mov",age=1,body=b"keep"),self.file(base+"临时素材/已用.wav",body=b"keep")]
        self.file(base+"说明.md",body="临时素材/已用.wav".encode())
        empty=video.parents[1]/"__pycache__"
        empty.mkdir()
        os.utime(empty,(self.now-10*DAY,)*2)
        other=video.parents[1]/"空输出"
        other.mkdir()
        result=self.junk()
        self.assertIn("3 个文件、1 个空目录",result["message"])
        for p in (video,image,tmp,empty):self.assertTrue((self.trash/p.name).exists())
        for p in [*keep,other,video.parents[1]/"成品.mp4"]:self.assertTrue(p.exists())
        self.assertIn("0 个文件",self.junk()["message"])

    def test_junk_preserves_git_and_changed_original(self):
        base="Documents/Codex/projects/example/"
        for name in ("tracked.mp4","other.mp4","changed.mp4"):
            self.file(base+name)
            self.file(base+"temp/"+name)
        project=self.home/base
        for args in (["init","-q"],["add","temp/tracked.mp4"]):
            subprocess.run(["git","-C",str(project),*args],check=True)
        check=self.g["check_handles"]
        def during_check(paths):
            check(paths)
            if paths[0].name=="changed.mp4":(project/"changed.mp4").write_bytes(b"changed")
        self.g["check_handles"]=during_check
        self.assertIn("1 个文件",self.junk()["message"])
        self.assertTrue((project/"temp/tracked.mp4").exists())
        self.assertTrue((project/"temp/changed.mp4").exists())
        self.assertTrue((self.trash/"other.mp4").exists())

    def test_junk_agent_empties(self):
        def folder(rel,age=10):
            p=self.home/rel
            p.mkdir(parents=True)
            os.utime(p,(self.now-age*DAY,)*2)
            return p
        brain=".gemini/antigravity-cli/brain/"
        gone=[folder(brain+uid(1)+"/scratch"),folder(brain+uid(1)+"/.user_uploaded"),
              folder(".codex/visualizations/2026/10/05/"+uid(2)),folder(".claude/session-env/"+uid(3)),
              folder(".local/share/hualun-herdr-dsh/tmpabc")]
        keep=[folder(brain+uid(1)+"/.system_generated/messages/undelivered"),
              folder(brain+uid(4)+"/scratch",age=1),folder(".claude/session-env/"+uid(5)),
              folder(".claude/session-env/"+uid(6)),folder(".codex/visualizations/2026/10/06"),
              folder(".claude/projects/demo"),folder(".hermes/sessions/x")]
        used=self.file(brain+uid(7)+"/scratch/a.txt").parent
        os.utime(used,(self.now-10*DAY,)*2)
        link=self.home/".claude/session-env/link"
        link.symlink_to(keep[-1])
        self.live=[dict(address="t1",state="live",labels={"revive.session":uid(5)})]
        self.ps="/usr/bin/test --resume "+uid(6)
        self.assertEqual(self.main(["junk-empties"])["counts"],{"Antigravity":2,"Codex":1,"Claude":1,"本地模型":1})
        self.assertTrue(all(p.exists() for p in gone))
        self.hc_error=True
        self.assertIn("error",self.main(["junk-empties"]))
        self.assertIn("空目录未处理",self.junk()["message"])
        self.assertTrue(all(p.exists() for p in gone))
        self.hc_error=False
        self.assertIn("5 个空目录",self.junk()["message"])
        for p in gone:self.assertFalse(p.exists())
        for p in [*keep,used,link]:self.assertTrue(p.exists())

    def test_junk_guards(self):
        self.assertIn("error",self.g["run_project_junk"]("test",[],lambda:False))
        self.assertIn("error",self.main(["job-start","project-junk","/"]))
        base="Documents/Codex/projects/demo/"
        self.file(base+"hello.py")
        p=self.file(base+"__pycache__/hello.cpython-311.pyc",body=b"xx\r\n"+bytes(16))
        link=p.with_name("other.cpython-311.pyc")
        link.symlink_to(p)
        self.lsof_error=True
        self.assertIn("error",self.junk())
        self.lsof_error=False
        self.lsof_fn="p7\nn"+str(p)+"\n"
        self.assertIn("跳过 1",self.junk()["message"])
        self.lsof_fn="p1\nn/dev/null\n"
        self.busy=True
        self.assertIn("0 个文件",self.junk()["message"])
        self.busy=False
        self.assertIn("1 个文件",self.junk()["message"])
        self.assertTrue(link.is_symlink())
        self.assertFalse(p.exists())

    def test_resume_codex(self):
        sid=uid(42)
        p=self.file(f".codex/archived_sessions/rollout-2026-12-01T01-02-03-{sid}.jsonl.zst")
        key=self.g["fingerprint"](p,p.stat())
        self.g["index_codex"]=lambda:{sid:(str(self.home/"gone"),0,0,1,None)}
        req=["resume-codex",key,sid]
        self.assertIn("error",self.main(["resume-codex","stale",sid,"original"]))
        self.assertTrue(self.main(req+["original"])["missing"])
        self.hc_error=True
        self.assertIn("error",self.main(req+["readonly"]))
        self.hc_error=False
        def run(argv,**kw):
            if "unarchive" in argv:
                self.assertEqual(argv[1:],["--no-daemon","unarchive",sid])
                p.rename(self.home/"resumed")
                return subprocess.CompletedProcess(argv,0)
            return self.run_command(argv,**kw)
        self.g["subprocess"].run=run
        result=self.main(req+["readonly"])
        self.assertTrue(result["readonly"])
        self.assertEqual(result["session"],sid)
        self.assertTrue(Path(result["cwd"]).is_dir())
        self.assertIn("error",self.main(req+["readonly"]))

    def run_command(self, argv, **kwargs):
        self.calls.append(argv)
        if argv==["/usr/bin/crontab","-l"]:
            return subprocess.CompletedProcess(argv,0,b"",b"")
        if argv[0] == "git":
            self.assertIn("-C", argv)
            self.assertTrue(Path(argv[argv.index("-C")+1]).resolve().is_relative_to(self.home))
            return subprocess.run(argv, **kwargs)
        if argv[:2] == ["hc", "ls"]:
            if getattr(self, "hc_error", False):
                raise OSError("hc unavailable")
            return subprocess.CompletedProcess(argv, 0, json.dumps({"terminals": self.live}), "")
        if argv[0] == "/bin/ps":
            if getattr(self, "ps_error", False):
                return subprocess.CompletedProcess(argv, 1, "", "err")
            return subprocess.CompletedProcess(argv,0,getattr(self,"ps","/usr/bin/test"),"")
        if argv[0] == "/usr/sbin/lsof":
            if "-F" in argv:
                if getattr(self, "lsof_error", False):
                    return subprocess.CompletedProcess(argv, 1, "", "err")
                return subprocess.CompletedProcess(argv, 0, getattr(self, "lsof_fn", "p1\nn/dev/null\n"), "")
            self.assertTrue(Path(argv[-1]).resolve().is_relative_to(self.home))
            return subprocess.CompletedProcess(argv, 0 if self.busy else 1, b"44" if self.busy else b"", b"")
        if argv[0] == "/usr/bin/trash":
            src = Path(argv[-1])
            self.assertEqual(src.resolve().parent, self.bin)
            if self.trash_error:
                raise subprocess.CalledProcessError(1, argv)
            self.trash.mkdir(exist_ok=True)
            src.rename(self.trash / src.name)
            return subprocess.CompletedProcess(argv, 0)
        self.fail("未预期的命令 " + argv[0])

    def get_terminal(self, argv, **kwargs):
        self.assertEqual(argv[:2], ["hc", "get"])
        return json.dumps(next(r for r in self.live if r["address"] == argv[2])).encode()

    def file(self, rel, age=90, body=b"private-session-text"):
        p = self.home / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(body)
        stamp = self.now - age*DAY
        os.utime(p, (stamp, stamp))
        return p

    def claude(self, i=1, **kw):
        return self.file(f".claude/projects/example/{uid(i)}.jsonl", **kw)

    def rows(self, name="history"):
        return self.main([name])["rows"]

    def cached(self,mode="refresh",**filters):
        q=dict(term="",page=0,old=False,source="",days=0,only=False,index=mode)
        return self.main(["history",json.dumps(dict(q,**filters))])

    def test_snapshot_reuse_delta_and_no_content(self):
        self.assertTrue(self.cached("peek")["miss"])
        a=self.claude(1)
        b=self.claude(2)
        c=self.claude(3)
        self.assertEqual(self.cached()["changed"],3)
        cache=self.g["CACHE"]
        self.assertNotIn(b"private-session-text",cache.read_bytes())
        self.assertEqual(cache.stat().st_mode&0o777,0o600)
        a.write_bytes(b"updated")
        b.unlink()
        self.claude(4)
        with patch.dict(self.g,files=lambda:self.fail("筛选不应遍历文件")):
            self.assertEqual(self.cached("peek")["total"],3)
            self.assertEqual(self.cached("read",term=uid(2))["total"],1)
        visited=[]
        original=self.g["file_facts"]
        with patch.dict(self.g,file_facts=lambda src,p,st: (visited.append(p),original(src,p,st))[1]):
            new=self.cached()
        self.assertNotIn(c,visited)
        self.assertEqual((new["total"],new["changed"],new["removed"]),(3,2,2))
        self.assertEqual(self.cached()["changed"],0)
        self.assertEqual(self.cached("read",term=uid(2))["total"],0)
        self.now+=55
        self.claude(5)
        self.assertEqual(self.cached("read")["total"],4)

    def test_live_priority_and_status_groups(self):
        for i in range(1,6):self.claude(i)
        self.file(".codex/archived_sessions/rollout-"+uid(6)+".jsonl")
        self.data.mkdir(parents=True)
        (self.data/"sleep.json").write_text(json.dumps([dict(session=uid(2),agent="claude")]))
        (self.data/"sleep-archive.json").write_text(json.dumps([dict(session=uid(4),agent="claude")]))
        self.live=[dict(address="t"+str(i),agent="claude",state="live",labels={"revive.session":uid(i)},
                        foreground={"name":"claude","pid":42},status={"app":"claude","state":state})
                   for i,state in [(1,"working"),(3,"idle"),(4,"blocked")]]
        data=self.cached()
        self.assertEqual(data["statusCounts"],{"使用中":1,"休眠":1,"待确认":1,"空闲":1,"历史":1,"归档":1})
        self.assertEqual([r["identifier"] for r in data["rows"] if r["can"]],[uid(5)])
        overview=self.cached(view="value",simpleStates=True)
        self.assertEqual(overview["statusCounts"],{"当前打开":3,"休眠":1,"已归档":2})
        self.assertEqual(overview["pending"]+overview["suggested"]+overview["kept"]+overview["protected"],2)
        for label,n in overview["statusCounts"].items():
            detail=self.cached(view="",simpleStates=True,status=label)
            self.assertEqual(detail["total"],n)
            self.assertTrue(all(r["displayState"]==label for r in detail["rows"]))
        for label,key in [("待分析","pending"),("建议保留","kept"),("不参与清理","protected")]:
            detail=self.cached(view="value",simpleStates=True,status=label)
            self.assertEqual(len(detail["rows"]),overview[key])
            self.assertTrue(all(r["displayState"]=="已归档" for r in detail["rows"]))
        g=self.cached("read",view="agent",status="使用中")["groups"][0]
        self.assertEqual(g["states"],{"使用中":1})
        r=self.cached("read",view="agent",group=g["key"],status="空闲")
        self.assertEqual(r["total"],1)
        self.assertNotIn("归档",r["statusCounts"])
        self.live[0]["status"]["state"]="done"
        self.assertEqual(self.cached("read",status="空闲")["total"],2)
        self.live[0]["labels"]["qq.pid"]="99"
        self.assertEqual(self.cached("read",status="空闲")["total"],1)

    def test_finish_review_rejects_terminal_even_after_unset(self):
        original=self.claude()
        args=["finish-review",self.g["archive_scope"]([])]
        with patch.dict(os.environ,HC_TERMINAL_ID="t987"):
            self.assertIn("管家界面",self.main(args)["error"])
            del os.environ["HC_TERMINAL_ID"]
            self.assertIn("管家界面",self.main(args)["error"])
        self.assertEqual(self.calls,[])  # 拒绝发生在查询会话或移动文件前。
        self.assertTrue(original.exists())

    def test_finish_review_only_allows_ui_and_still_checks_scope(self):
        api=self.g["cleanup_api"]()
        api["require_ui_confirmation"].__globals__["parent_executable"]=lambda:Path("/Applications/Herdr.app/Contents/MacOS/Herdr")
        with patch.dict(self.g,cleanup_api=lambda:api):
            args=["finish-review",self.g["archive_scope"]([])]
            with patch.dict(os.environ,HC_TERMINAL_ID="t987"):
                self.assertIn("管家界面",self.main(args)["error"])
            self.assertEqual(self.main(args),dict(done=0,size=0))
            self.assertIn("范围已变化",self.main(["finish-review","0"*64])["error"])

    def test_finish_review_skips_busy_and_cleans_rest(self):
        rows=[dict(key=k,status="归档",can=True,advice="建议清理") for k in "abcd"]
        st=SimpleNamespace(st_size=10)
        paths={k:self.home/k for k in "abcd"}
        def put(p,source,key,active,**kw):
            if key=="b":raise ValueError("该客户端仍在使用")
            return key
        api=dict(require_ui_confirmation=lambda:None,Stop=Exception)
        with patch.dict(self.g,cleanup_api=lambda:api,history=lambda:rows,session_states=lambda:([],True),
                        add_status=lambda r,l:None,project_advice=lambda r:None,attach_advice=lambda r:None,
                        archive_scope=lambda r:"s",files=lambda:[("Codex",p,st) for p in paths.values()],
                        fingerprint=lambda p,st:p.name,live_sessions=lambda:set(),
                        open_paths=lambda ps:{str(paths["c"])},put=put):
            self.assertEqual(self.g["finish_review"]("s"),dict(done=2,size=20,skipped=2))
            with patch.dict(self.g,put=lambda *a,**k:(_ for _ in ()).throw(ValueError("x")),open_paths=lambda ps:set()):
                self.assertIn("本次未回收",self.g["finish_review"]("s")["error"])

    def test_cache_never_authorizes_recycle(self):
        a=self.claude(1)
        row=self.cached()["rows"][0]
        self.assertTrue(row["can"])
        a.write_bytes(b"new")
        os.utime(a, (self.now,self.now))  # 对齐测试用的虚拟时钟
        self.assertEqual(self.main(["put",row["key"]])["done"],0)
        self.assertTrue(a.exists())
        self.now+=100
        self.assertFalse(self.cached("read")["rows"][0]["can"])
        self.g["CACHE"].write_bytes(b"not a database")
        self.assertTrue(self.cached()["cacheUnavailable"])
        self.assertTrue(a.exists())

    def test_sibling_added_without_transcript_change(self):
        a=self.claude(8)
        self.assertTrue(self.cached()["rows"][0]["can"])
        a.with_suffix("").mkdir()
        data=self.cached()
        self.assertEqual(data["changed"],1)
        self.assertFalse(data["rows"][0]["can"])

    def test_local_label_persists_and_does_not_move(self):
        folder=self.home/"Documents/项目中心/长期项目/demo"
        folder.mkdir(parents=True)
        r,=self.rows("projects")
        self.assertEqual(r["category"],"长期项目")
        self.assertTrue(r["review"])
        self.main(["classify",r["key"],"临时项目"])
        self.assertTrue(folder.exists())
        self.assertEqual(self.rows("projects")[0]["category"],"临时项目")
        with self.assertRaises(ValueError):self.main(["classify",r["key"],"bad"])

    def test_temp_roots_and_recent_group_date(self):
        rows=[dict(path=path,days=days,size=0,can=False) for path,days in
              [("/tmp",90),("/private/tmp/",None),("/tmp/sub",2),("/tmp-other",3)]]
        groups=self.g["group_history"](rows,"project")
        self.assertEqual([(g["title"],g["count"],g["days"]) for g in groups],
                         [("临时目录",3,2),("tmp-other",1,3)])
        self.assertEqual(self.g["group_history"](rows[1:3],"project")[0]["days"],2)

    def test_analysis_scope_cache_and_explicit_move(self):
        paths=[self.claude(i) for i in (1,2,3,4)]
        self.file(".claude/herdr-quota/sleep-archive.json",body=json.dumps([
            dict(agent="claude",session=uid(1),at=(self.now-10*DAY)*1000,cwd="/tmp/foo"),
            dict(agent="claude",session=uid(3),at=(self.now-10*DAY)*1000,pinned=True,cwd="/tmp/foo")]).encode())
        self.file(".claude/herdr-quota/sleep.json",body=json.dumps([
            dict(agent="claude",session=uid(4),cwd="/tmp/foo")]).encode())
        calls=[]
        self.g.update(job_update=lambda *a,**kw:None,review_extract=lambda p:calls.append(p) or "过程回执",
                      jev_judge=lambda item:self.fail("unexpected cloud request"))
        d=self.cached(view="value")
        self.assertEqual((d["total"],d["eligible"],d["pending"],d["protected"],d["excluded"]),(4,2,2,1,1))
        run=lambda scope:self.g["run_smart_clean"]("test",[scope],lambda:False)
        self.assertIn("error",run("0"*64))
        self.assertEqual(calls,[])
        self.assertIn("message",run(d["pendingScope"]))
        self.assertCountEqual(calls,paths[:2])
        self.assertTrue(all(p.exists() for p in paths))
        after=self.cached(view="value")
        self.assertEqual((after["pending"],after["suggested"]),(0,2))
        run(after["pendingScope"])
        self.assertEqual(len(calls),2)
        rows=self.cached(view="value",suggestedOnly=True)["rows"]
        key=next(r["key"] for r in rows if r["status"]=="历史")
        self.assertEqual(self.main(["put-advised",key])["done"],1)
        self.assertFalse(paths[1].exists())
        self.assertTrue(all(paths[i].exists() for i in (0,2,3)))

    def test_group_before_pagination_and_unknown_dates_last(self):
        for i in range(32):self.claude(i+1,body=b"" if i==1 else b"ok")
        self.file(".claude/herdr-quota/sleep-archive.json",body=json.dumps([dict(agent="codex",session="missing",cwd="/tmp/foo")]).encode())
        for view in ("project","agent","value"):
            q=dict(view=view,days=0,source="",only=False,old=False,page=0,term="")
            run=lambda **kw:self.main(["history",json.dumps(dict(q,**kw))])
            d=run()
            self.assertEqual(sum(g["count"] for g in d["groups"]),33)
            for g in d["groups"]:
                part=run(group=g["key"])
                self.assertEqual(part["total"],g["count"])
                self.assertTrue(all(x["group"]==g["key"] for x in part["rows"]))
                if view=="value":self.assertTrue(all(r["status"] in ("历史","归档") for r in part["rows"]))
            if view=="value":
                self.assertEqual(d["statusCounts"],{"归档":1,"历史":32})
            self.assertIsNone(run(view="",page=1)["rows"][-1]["days"])

    def test_read_only_across_sources_and_missing_herdr_records(self):
        files = [
            self.claude(), self.file(f".codex/sessions/2026/01/10/rollout-{uid(2)}.jsonl"),
            self.file(f".gemini/antigravity-cli/brain/{uid(3)}/.system_generated/logs/transcript.jsonl"),
            self.file(f".pi/agent/sessions/work/2026_{uid(4)}.jsonl"),
            self.file(f".hermes/sessions/{uid(5)}.json"),
        ]
        self.data.mkdir(parents=True)
        (self.data/"sleep.json").write_text(json.dumps([dict(agent="claude",session=uid(1),title="保留会话")]))
        (self.data/"sleep-archive.json").write_text(json.dumps([dict(agent="codex",session=uid(6),title="旧会话")]))
        old_open = Path.open
        def guarded(p, *args, **kwargs):
            self.assertNotIn(p, files, "读取了会话正文")
            return old_open(p,*args,**kwargs)
        with patch.object(Path, "open", guarded):
            rows = self.rows()
        self.assertEqual({r["source"] for r in rows}, {"Claude","Codex","Gemini","Pi","Hermes","Herdr"})
        self.assertNotIn("private-session-text", json.dumps(rows))
        self.assertEqual([r["source"] for r in rows if r["can"]], ["Pi"])
        self.assertEqual({r["title"] for r in rows if r.get("state")}, {"保留会话","旧会话"})
        self.assertFalse(self.bin.exists())
        self.assertEqual(self.calls, [])

    def test_invalid_index_extra_content_and_backup(self):
        self.file(".claude/projects/example/"+uid(1)+".jsonl.backup.jsonl")
        self.assertFalse(self.rows()[0]["can"])
        self.claude(2)
        key=next(r["key"] for r in self.rows() if r["can"])
        index=self.data/"sleep.json"
        self.data.mkdir(parents=True,exist_ok=True)
        index.write_text('{"wrong":"shape"}')
        with self.assertRaises(ValueError):self.main(["put",key])
        index.write_text("[]")
        self.assertEqual(self.main(["put",key])["done"],1)
        (self.bin/self.rows("recycle")[0]["key"]/"extra").write_bytes(b"keep")
        self.now+=31*DAY
        self.assertEqual(self.main(["expire"])["done"],0)

    def test_restore_preserves_bytes_and_never_overwrites(self):
        orig = self.claude()
        data = orig.read_bytes()
        key = self.rows()[0]["key"]
        self.assertEqual(self.main(["put",key,key]), {"done":1,"skipped":0})
        self.assertFalse(orig.exists())
        entry, = self.rows("recycle")
        self.assertEqual(entry["days"], 0)
        orig.write_bytes(b"newer")
        self.assertEqual(self.main(["restore",entry["key"]])["done"], 0)
        self.assertEqual(orig.read_bytes(), b"newer")
        orig.rename(orig.with_suffix(".keep"))
        self.assertEqual(self.main(["restore",entry["key"]])["done"], 1)
        self.assertEqual(orig.read_bytes(), data)
        self.assertEqual(self.rows("recycle"), [])
        self.assertEqual(self.main(["restore",entry["key"]])["done"], 0)

    def test_expiry_uses_recycle_time_with_retry_and_idempotence(self):
        old = self.file(f".pi/agent/sessions/test/2026_{uid(1)}.jsonl", age=700)
        self.assertEqual(self.main(["put",self.rows()[0]["key"]])["done"],1)
        self.assertFalse(old.exists())
        self.now += 30*DAY-1
        self.assertEqual(self.rows("recycle")[0]["remaining"],1)
        self.assertGreater(self.rows("recycle")[0]["disk"],0)
        self.assertEqual(self.main(["expire"])["done"], 0)
        self.assertFalse(self.trash.exists())
        self.now += 1
        self.trash_error = True
        self.assertEqual(self.rows("recycle")[0]["remaining"],0)
        self.assertEqual(self.main(["expire"]), {"done":0,"skipped":1})
        self.assertEqual(len(self.rows("recycle")), 1)
        self.trash_error = False
        self.assertEqual(self.main(["expire"]), {"done":1,"skipped":0})
        self.assertEqual(self.main(["expire"])["done"], 0)
        self.assertEqual(len(list(self.trash.glob("*/content"))),1)

    def test_protect_new_shared_symlink_companion_and_invalid(self):
        first = self.claude()
        os.link(first, first.with_name(uid(2)+".jsonl"))
        first.with_name(uid(3)+".jsonl").symlink_to(first)
        self.claude(4,age=0)
        self.claude(5).with_suffix("").mkdir()
        self.file(".claude/projects/example/not-a-session.jsonl")
        rows=self.rows()
        self.assertFalse(any(r["can"] for r in rows))
        self.assertEqual(len(rows), 5)
        self.assertEqual(sum(r["size"] for r in rows), 4*first.stat().st_size)
        self.assertEqual(self.main(["put",*[r["key"] for r in rows],"../unsafe"])["done"],0)
        self.assertEqual(self.rows("recycle"), [])

    def test_reread_key_live_reference_and_lsof_before_move(self):
        orig = self.claude()
        stale = self.rows()[0]["key"]
        self.claude(body=b"changed")
        self.assertEqual(self.main(["put",stale])["done"], 0)
        key = self.rows()[0]["key"]
        self.live = [dict(state="live",address="t1",labels={"qq.session": uid(1)})]
        self.assertEqual(self.main(["put",key])["done"], 0)
        self.live = []
        self.ps="/usr/local/bin/claude"
        self.assertEqual(self.main(["put",key])["done"],0)
        self.ps="/usr/bin/test"
        self.busy = True
        self.assertEqual(self.main(["put",key])["done"], 0)
        self.busy = False
        (self.data/"sleep-archive.json").write_text(json.dumps([dict(agent="claude",session=uid(1))]))
        self.assertEqual(self.main(["put",key])["done"], 0)
        self.assertEqual(orig.read_bytes(),b"changed")

    def test_review_remount_preserves_advice_not_move_permission(self):
        p=self.claude()
        self.data.mkdir(parents=True)
        row=self.cached(view="value",status="待分析",simpleStates=True)["rows"][0]
        st=p.stat()
        old=SimpleNamespace(**{k:getattr(st,k) for k in ("st_ino","st_size","st_mtime_ns","st_ctime_ns")},st_dev=st.st_dev+1)
        self.assertNotEqual(row["key"],self.g["fingerprint"](p,old))
        self.assertEqual(row["reviewFile"],self.g["review_fingerprint"](p,old))
        self.g["write_advice"]({row["legacyReviewKey"]:["决策","本机"]})
        self.assertEqual(self.cached(view="value")["kept"],1)
        self.g["write_advice"]({row["reviewKey"]:["决策","本机"]})
        self.assertEqual(self.cached(view="value")["kept"],1)
        self.assertEqual(self.main(["put",self.g["fingerprint"](p,old)])["done"],0)
        p.write_bytes(b"updated")
        self.assertEqual(self.cached(view="value")["kept"],0)

    def test_recycle_remount_accepts_only_unchanged_content(self):
        orig=self.claude()
        self.assertEqual(self.main(["put",self.rows()[0]["key"]])["done"],1)
        key=self.rows("recycle")[0]["key"]
        meta=self.bin/key/"record.json"
        z=json.loads(meta.read_text())
        z["stamp"][0]+=1
        meta.write_text(json.dumps(z))
        self.assertEqual(self.rows("recycle")[0]["key"],key)
        z["stamp"][1]+=1
        meta.write_text(json.dumps(z))
        self.assertFalse(self.rows("recycle"))
        self.assertEqual(self.main(["restore",key])["done"],0)
        z["stamp"][1]-=1
        meta.write_text(json.dumps(z))
        self.assertEqual(self.main(["restore",key])["done"],1)
        self.assertTrue(orig.exists())

    def test_bad_metadata_or_modified_recycle_content_is_never_expired(self):
        self.claude(1)
        self.claude(2)
        self.assertEqual(self.main(["put",*[r["key"] for r in self.rows()]])["done"], 2)
        a,b = [self.bin/x["key"] for x in self.rows("recycle")]
        (a/"record.json").write_text("{")
        (b/"content").write_bytes(b"replacement")
        self.now += 45*DAY
        self.assertEqual(self.main(["expire"])["done"],0)
        self.assertEqual(self.main(["restore",a.name,b.name])["done"],0)
        self.assertTrue((a/"content").exists() and (b/"content").exists())

    def test_manual_protection_rechecks_stale_selection_and_survives_edits(self):
        p=self.claude(age=47)
        before=self.rows()[0]
        self.assertTrue(before["can"])
        guard=before["guard"]
        self.assertEqual(self.main(["protect",guard])["done"],1)
        self.assertEqual(self.main(["put",before["key"]])["done"],0)
        self.assertTrue(p.exists())
        self.claude(age=47,body=b"updated")
        self.file(f".pi/agent/sessions/work/2026_{uid(1)}.jsonl",age=48)
        q=dict(days=47,term="",only=False,source="",old=True,page=5,protectedOnly=True)
        data=self.main(["history",json.dumps(q)])
        self.assertEqual((data["total"],data["page"]),(1,0))
        protected=data["rows"][0]
        self.assertEqual(protected["guard"],guard)
        self.assertTrue(protected["manual"])
        self.assertFalse(protected["can"])
        self.assertEqual(self.main(["history",json.dumps(dict(q,days=48))])["total"],0)
        self.assertEqual(self.main(["unprotect",guard])["done"],1)
        self.assertTrue(all(r["can"] for r in self.rows()))
        (self.data/"center-protected.json").write_text('{}')
        with self.assertRaises(ValueError):self.main(["put",protected["key"]])
        self.assertTrue(p.exists())

    def test_pagination_filter_and_estimated_total_size(self):
        for i in range(1,36):
            self.claude(i,age=i,body=b"x"*i)
        self.file(f".hermes/sessions/{uid(36)}.json")
        def page(**kwargs):
            q=dict(source="Claude",days=3,term="EXAMPLE",only=True,old=True,page=0)
            return self.main(["history", json.dumps({**q, **kwargs})])
        a,b=page(),page(page=1)
        self.assertEqual([len(a["rows"]),len(b["rows"])],[30,3])
        self.assertEqual(a["total"],33)
        self.assertEqual(a["size"],sum(range(3,36)))
        self.assertEqual(a["counts"],{"Claude":35,"Hermes":1})
        self.assertEqual([r["days"] for r in a["rows"]+b["rows"]],list(range(35,2,-1)))
        self.assertEqual(page(old=False)["rows"][0]["days"],3)
        self.assertEqual(page(term="no matching rows")["total"],0)

    def test_archive_guards_only_look_up_requested_ids_without_scanning_history(self):
        keys=[["codex",uid(1)],["agy",uid(1)],["claude",uid(2)],["codex",uid(2)],["ollama",uid(3)]]
        saved=[self.g["digest"]("agy",uid(1)),self.g["digest"]("dsh","session-"+uid(3))]
        self.file(".claude/herdr-quota/center-protected.json",body=json.dumps(saved).encode())
        db=self.home/".codex/state_5.sqlite"
        db.parent.mkdir()
        conn=sqlite3.connect(db)
        try:
            conn.execute("create table threads (id text, is_pinned int)")
            conn.executemany("insert into threads values (?,?)",[(uid(1),1),(uid(2),0)])
            conn.commit()
        finally:
            conn.close()
        self.g["history"]=self.g["files"]=lambda: self.fail("不应读取会话记录")
        out=self.main(["archive-guards",json.dumps(keys)])
        self.assertEqual(out,{"protected":[keys[0],keys[1],keys[4]]})
        self.assertFalse(self.calls)

    def test_bad_protection_file_does_not_authorize_eviction(self):
        self.file(".claude/herdr-quota/center-protected.json",body=b'["bad"]')
        with self.assertRaises(ValueError):
            self.main(["archive-guards",json.dumps([["claude",uid(1)]])])

    def test_codex_metadata_pin_and_recent_activity(self):
        f = self.file(f".codex/archived_sessions/rollout-2026-01-10T10-20-30-{uid(1)}.jsonl")
        db=self.home/".codex/state_5.sqlite"
        conn=sqlite3.connect(db)
        try:
            conn.execute("create table threads (id text, cwd text, updated_at int, is_pinned int, archived int)")
            conn.execute("insert into threads values (?, ?, ?, 1, 1)",(uid(1),"sample-project",self.now-2*DAY))
            conn.commit()
        finally:
            conn.close()
        before=db.read_bytes()
        row,=self.rows()
        self.assertEqual(row["path"], "sample-project")
        self.assertEqual(row["reason"], "置顶")
        self.assertEqual(row["days"],2)
        self.assertFalse(row["can"])
        self.assertEqual(self.main(["put",row["key"]])["done"],0)
        self.assertEqual(db.read_bytes(),before)
        self.assertTrue(f.exists())

    def test_invalid_uuid_wrong_extension_or_multiple_references_never_selectable(self):
        self.claude()
        self.file(f".claude/projects/duplicate/{uid(1)}.jsonl")
        self.file(f".claude/projects/example/{'-'*36}.jsonl")
        self.file(f".pi/agent/sessions/test/2026_{uid(3)}.jsonl.zst")
        self.data.mkdir(parents=True)
        (self.data/"sleep.json").write_text(json.dumps([dict(agent="claude",session=uid(1))]))
        self.assertFalse(any(r["can"] for r in self.rows()))

    def test_failed_link_preserves_original_and_removes_unusable_entry(self):
        orig=self.claude()
        key=self.rows()[0]["key"]
        with patch.dict(self.g,{"move_new":lambda *a: (_ for _ in ()).throw(OSError("cross device"))}):
            self.assertEqual(self.main(["put",key])["done"],0)
        self.assertTrue(orig.exists())
        self.assertEqual(list(self.bin.glob("*/record.json")),[])

    def test_recycle_symlink_does_not_redirect_writes(self):
        orig=self.claude()
        key=self.rows()[0]["key"]
        self.data.mkdir(parents=True)
        self.trash.mkdir()
        self.bin.symlink_to(self.trash)
        with self.assertRaises(ValueError):
            self.main(["put",key])
        self.assertEqual(list(self.trash.iterdir()),[])
        self.assertTrue(orig.exists())

    def test_unambiguous_paths_and_cli_wrapper(self):
        import re
        root=self.home/"Documents/Codex/projects"
        for name in ["测试","试用"]:(root/name).mkdir(parents=True)
        key=re.sub(r"[^a-zA-Z0-9]","-",str(root/"测试"))
        p=self.file(f".claude/projects/{key}/{uid(3)}.jsonl")
        self.assertEqual(self.rows()[0]["path"],key)
        self.ps="node /usr/local/bin/claude"
        self.assertEqual(self.main(["put",self.rows()[0]["key"]])["done"],0)
        self.assertTrue(p.exists())
        self.ps="/Applications/Claude.app/Contents/MacOS/Claude"
        self.assertEqual(self.main(["put",self.rows()[0]["key"]])["done"],1)
        p.parent.rmdir()
        self.assertEqual(self.main(["restore",self.rows("recycle")[0]["key"]])["done"],1)
        self.assertTrue(p.exists())

    def test_live_foreground_and_restore_collision(self):
        p=self.file(f".pi/agent/sessions/work/2026_{uid(9)}.jsonl")
        key=self.rows()[0]["key"]
        self.live=[dict(state="live",address="t1",status={"app":"shell"},foreground={"name":"PI"})]
        self.assertEqual(self.main(["put",key])["done"],0)
        self.live=[]
        self.ps="node --no-warnings /path/bin/pi"
        self.assertEqual(self.main(["put",key])["done"],0)
        self.ps="/bin/example"
        self.assertEqual(self.main(["put",key])["done"],1)
        r=self.rows("recycle")[0]["key"]
        p.with_suffix("").symlink_to(p.parent/"absent")
        self.assertEqual(self.main(["restore",r])["done"],0)
        self.assertEqual(len(self.rows("recycle")),1)

    def test_nonclient_arguments_and_node_options(self):
        is_cli=self.g["client_process"]
        for label,entry in [("Claude","@anthropic-ai/claude-code/cli.js"),("Pi","pi-coding-agent/dist/cli.js")]:
            name=label.lower()
            for line in [name+" code/a.py","/bin/"+name,"node --no-warnings /usr/bin/"+name,"/bin/node --trace-warnings /opt/"+entry]:
                self.assertTrue(is_cli(line,label),line)
            for line in ["node -p claude","node -e pi = 1","node pi.js","node /Documents/pi demo/a.js","/bin/editor /local/"+name,"node /app.js /Documents/claude code/项目","node /Documents/claude code/test.js"]:
                self.assertFalse(is_cli(line,label),line)

    def test_agent_registry_is_not_a_switch(self):
        wiki="Documents/Obsidian Vault/LLM Wiki/"
        registry=self.file(wiki+"shared/Agent名单.md",body=(
            "| App | `agent:doubao`（仅采集） | 无 | 无 |\n"
            "| Tool | `agent:codex` | 无 | 无 |\n"
            "| Cloud | `agent:remote` | 无 | 无 |\n").encode())
        self.file(".codex/AGENTS.md",body=b"<!-- SHARED:START -->rule<!-- SHARED:END -->")
        self.file(".claude/herdr-quota/models.json",body=b'{"providers":[{"id":"new-tool"},{"id":"doubao-cli"},{"id":"agy"},{"id":"remote"}]}')
        self.file(wiki+"raw/外部数据池/AI资讯/抖音/2026-10-28--抖音AI爆款视频.md")
        self.file(wiki+"raw/外部数据池/AI资讯/抖音/2026-12-07--weekly.md")
        before=registry.read_bytes()
        rows={r["id"]:r for r in self.main(["agents"])["rows"]}
        self.assertEqual(rows["doubao-app"]["sharing"],"仅采集 · 未共享")
        self.assertIn("2026-10-28",rows["doubao-app"]["detail"])
        self.assertEqual(rows["doubao"]["sharing"],"未登记")
        self.assertEqual(rows["codex"]["sharing"],"有共享规则")
        self.assertIsNone(rows["new-tool"]["available"])
        self.assertNotIn("doubao-cli",rows)
        self.assertNotIn("agy",rows)
        self.assertEqual(rows["remote"]["sharing"],"身份未核实")
        self.assertIsNone(rows["doubao"]["history"])
        self.assertIsNone(rows["registry-remote"]["available"])
        self.assertIn("registry-remote",rows)
        self.assertFalse((self.data/"model-switch.json").exists())
        self.assertEqual(before,registry.read_bytes())
        self.assertEqual(self.calls,[])
        for bad in ["[]","null",'{"providers":"bad"}','{"providers":[{"id":"ghost"},{}]}']:
            (self.data/"models.json").write_text(bad)
            invalid=self.main(["agents"])
            self.assertNotIn("ghost",[r["id"] for r in invalid["rows"]])
            self.assertIn("自定义入口未核实",invalid["warning"])
        registry.write_text("# broken")
        report=self.main(["agents"])
        self.assertTrue(report["warning"])
        self.assertEqual(next(r for r in report["rows"] if r["id"]=="codex")["sharing"],"未核实")

    def test_agent_filter_matches_readonly_sources(self):
        self.file("Documents/Workbuddy/Projects/test/README.md")
        self.file(".workbuddy/projects/test/"+uid(2)+".jsonl")
        self.file(".dsh/sessions/work/"+uid(3)+"/events.zstd")
        self.file(".claude-deepseek/projects/job/"+uid(4)+".jsonl")
        for key in ["workbuddy","dsh","deepseek"]:
            q=json.dumps(dict(agentFilter=key,source="",days=0,term="",only=False,old=False,page=0))
            row,=self.main(["history",q])["rows"]
            self.assertFalse(row["can"])
            self.assertEqual(row["provider"],key)
            self.assertEqual(len(self.main(["projects",q])["rows"]),int(key=="workbuddy"))
        self.assertFalse(self.bin.exists())

    def test_project_worktrees_and_duplicate_names(self):
        base = self.home/"Documents/项目中心"
        p = base/"长期项目/示例 项目"
        p.mkdir(parents=True)
        (base/"临时项目/示例 项目").mkdir(parents=True)
        (p.parent/"alias").symlink_to(p)
        repo = p/"源码"
        repo.mkdir()
        def git(*args):
            subprocess.run(["git","-C",str(repo),*args], check=True,capture_output=True)
        git("init","-b","main")
        git("-c","user.name=test","-c","user.email=test@example.invalid","commit","--allow-empty","-m","fixture")
        tree = base/"Git工作区/Codex/示例 项目/实验"
        missing=base/"Git工作区/Alpha/old"
        git("worktree","add","-b","old",str(missing))
        git("worktree","add","-b","trial",str(tree))
        missing.rename(missing.with_name("relocated"))
        (tree/"草稿").write_bytes(b"dirty")
        rows=self.rows("projects")
        self.assertEqual(len(rows),2)
        self.assertTrue(all("重名" in r["detail"][0] for r in rows))
        row=next(r for r in rows if r["path"]==str(p))
        self.assertIn(f"{repo} · main · 干净",row["detail"])
        self.assertIn(f"{missing} · old · 工作树状态未知",row["detail"])
        self.assertIn(f"{tree} · trial · 有未提交改动",row["detail"])
        self.assertEqual((tree/"草稿").read_bytes(),b"dirty")

    def test_legacy_category_uncategorized_and_promote_hint(self):
        root=self.home/"Documents/claude code/项目"
        alpha=root/"alpha"
        empty=root/"empty"
        alpha.mkdir(parents=True)
        empty.mkdir(parents=True)
        (alpha/"README.md").write_text("hi")
        enc=str(alpha).replace("/","-")
        self.file(f".claude/projects/{enc}/{uid(1)}.jsonl",age=40)
        self.file(f".claude/projects/{enc}/{uid(2)}.jsonl",age=5)
        rows={r["title"]:r for r in self.rows("projects")}
        self.assertEqual(rows["alpha"]["category"],"未分类")
        self.assertEqual(rows["alpha"]["hint"],"建议转长期")
        self.assertFalse(rows["alpha"]["review"])
        self.assertEqual(rows["empty"]["category"],"未分类")
        self.assertTrue(rows["empty"]["review"])
        self.assertEqual(rows["empty"]["hint"],"")
        self.data.mkdir(parents=True,exist_ok=True)
        (self.data/"center-projects.json").write_text(json.dumps({rows["alpha"]["key"]:"待整理"}))
        self.assertEqual(next(r for r in self.rows("projects") if r["title"]=="alpha")["category"],"未分类")
        self.main(["classify",rows["alpha"]["key"],"待整理"])
        self.assertEqual(next(r for r in self.rows("projects") if r["title"]=="alpha")["category"],"未分类")
        self.main(["classify",rows["alpha"]["key"],"长期项目"])
        promoted=next(r for r in self.rows("projects") if r["title"]=="alpha")
        self.assertEqual((promoted["category"],promoted["hint"]),("长期项目",""))

    def test_gemini_workspace_uri_completion_and_fault_tolerance(self):
        proj_a=self.home/"Documents/项目中心/长期项目/Alpha 项目"
        proj_b=self.home/"Documents/项目中心/临时项目/Beta"
        (proj_a/"src").mkdir(parents=True)
        (proj_b/"sub").mkdir(parents=True)
        for i in range(1,8):
            self.file(f".gemini/antigravity-cli/brain/{uid(i)}/.system_generated/logs/transcript.jsonl")
        self.data.mkdir(parents=True,exist_ok=True)
        (self.data/"sleep.json").write_text(json.dumps([dict(agent="agy",session=uid(5),cwd=str(proj_b))]))
        # 缺库容错：无数据库时正常回退为未匹配项目
        proj_groups=self.main(["history",json.dumps(dict(view="project",days=0,source="",only=False,old=False,page=0,term=""))])["groups"]
        self.assertEqual(next(g["count"] for g in proj_groups if g["title"]=="未匹配项目"),6)
        db=self.home/".gemini/antigravity-cli/conversation_summaries.db"
        conn=sqlite3.connect(db)
        try:
            conn.execute("create table conversation_summaries (conversation_id text, workspace_uris text)")
            conn.executemany("insert into conversation_summaries values (?, ?)", [
                (uid(1), json.dumps([proj_a.as_uri(), "file:///tmp/other"])),
                (uid(2), (proj_b/"sub").as_uri()),
                (uid(3), json.dumps([proj_a.as_uri(), proj_b.as_uri()])),
                (uid(4), json.dumps(["https://example.com/a", "file://otherhost/a"])),
                (uid(5), json.dumps([proj_a.as_uri()])),
                (uid(6), json.dumps(["file://[bad/a", "file:///bad%00path"])),
                (uid(7), json.dumps(["file://[bad/a", "file:///bad%00path", proj_a.as_uri()])),
            ])
            conn.commit()
        finally:
            conn.close()
        before=db.read_bytes()
        rows={r["identifier"]:r for r in self.rows()}
        self.assertEqual(rows[uid(1)]["path"],str(proj_a))
        self.assertEqual(rows[uid(2)]["path"],str(proj_b))
        self.assertEqual(rows[uid(3)]["path"],"logs")
        self.assertEqual(rows[uid(4)]["path"],"logs")
        self.assertEqual(rows[uid(5)]["path"],str(proj_b))
        self.assertEqual(rows[uid(6)]["path"],"logs")
        self.assertEqual(rows[uid(7)]["path"],str(proj_a))
        self.assertEqual(db.read_bytes(),before)
        for view in ("project","value"):
            groups=self.main(["history",json.dumps(dict(view=view,days=0,source="",only=False,old=False,page=0,term=""))])["groups"]
            if view=="value":
                self.assertEqual(sum(g["count"] for g in groups),7)
            else:
                self.assertEqual(next(g["count"] for g in groups if g["title"]=="未匹配项目"),3)
        db.write_bytes(b"corrupt")
        self.assertEqual(len(self.rows()),7)

    def _age_tree(self, root, age_days):
        stamp = self.now - age_days * DAY
        items = [root, *sorted(root.rglob("*"), key=lambda p: len(p.parts), reverse=True)]
        for item in items:
            os.utime(item, (stamp, stamp), follow_symlinks=False)

    def _link_claude(self, folder, idx, age_days):
        enc = str(folder).replace("/", "-")
        return self.file(f".claude/projects/{enc}/{uid(idx)}.jsonl", age=age_days)

    def test_idle_project_cleanup_boundaries_and_empty_vs_unknown(self):
        root = self.home / "Documents/claude code/项目"
        exact60 = root / "exact60"
        day59 = root / "day59"
        empty = root / "empty"
        no_chat = root / "no_chat"
        unknown_only = root / "unknown_only"
        mixed_unknown = root / "mixed_unknown"
        outside_recent = self.file("outside_recent.txt", age=1, body=b"outside-secret")
        for d in (exact60, day59, empty, no_chat, unknown_only, mixed_unknown):
            d.mkdir(parents=True)
        secret_file = exact60 / "sub/note.txt"
        secret_file.parent.mkdir(parents=True)
        secret_file.write_bytes(b"do-not-read-project-content")
        (exact60 / "ext_link").symlink_to(outside_recent)
        (day59 / "a.txt").write_bytes(b"x")
        (no_chat / "a.txt").write_bytes(b"x")
        (unknown_only / "a.txt").write_bytes(b"x")
        (mixed_unknown / "a.txt").write_bytes(b"x")
        for d in (exact60, day59, no_chat, unknown_only, mixed_unknown):
            self._age_tree(d, 60)
        # exact60: 跨度 40 天(100天与60天)，正好满60天边界，应入闲置候选且不再提示转长期
        self._link_claude(exact60, 1, 100)
        self._link_claude(exact60, 2, 60)
        # day59: 跨度 40 天(99天与59天)，未满60天，不入候选，保留建议转长期
        self._link_claude(day59, 3, 99)
        self._link_claude(day59, 4, 59)
        # mixed_unknown: 有90天旧记录 + 一条缺日期记录，不得推断闲置
        self._link_claude(mixed_unknown, 5, 90)
        self.data.mkdir(parents=True, exist_ok=True)
        (self.data / "sleep-archive.json").write_text(json.dumps([
            dict(agent="codex", session=uid(6), cwd=str(unknown_only)),
            dict(agent="codex", session=uid(7), cwd=str(mixed_unknown)),
        ]))
        old_open = Path.open
        def guarded(p, *args, **kwargs):
            self.assertNotEqual(p, secret_file, "不应读取项目文件内容")
            return old_open(p, *args, **kwargs)
        with patch.object(Path, "open", guarded):
            rows = {r["title"]: r for r in self.rows("projects")}
        self.assertTrue(rows["exact60"]["review"])
        self.assertEqual(rows["exact60"]["reviewKind"], "idle")
        self.assertEqual(rows["exact60"]["fileDays"], 60)
        self.assertEqual(rows["exact60"]["hint"], "")
        self.assertIn("60", rows["exact60"]["reviewReason"])
        self.assertEqual(rows["exact60"]["category"], "未分类")
        self.assertTrue(secret_file.exists())

        self.assertFalse(rows["day59"]["review"])
        self.assertEqual(rows["day59"]["hint"], "建议转长期")

        self.assertTrue(rows["empty"]["review"])
        self.assertEqual(rows["empty"]["reviewKind"], "empty")
        self.assertFalse(rows["empty"]["unknownDate"])
        self.assertEqual(rows["empty"]["count"], 0)

        self.assertTrue(rows["no_chat"]["review"])
        self.assertIn("无关联对话",rows["no_chat"]["reviewReason"])
        self.assertEqual(rows["no_chat"]["count"], 0)
        self.assertIsNone(rows["no_chat"]["days"])
        self.assertFalse(rows["no_chat"]["unknownDate"])

        self.assertFalse(rows["unknown_only"]["review"])
        self.assertEqual(rows["unknown_only"]["count"], 1)
        self.assertIsNone(rows["unknown_only"]["days"])
        self.assertTrue(rows["unknown_only"]["unknownDate"])

        self.assertFalse(rows["mixed_unknown"]["review"])
        self.assertTrue(rows["mixed_unknown"]["unknownDate"])

        # 30–59 天的项目仅补查近期活动，不需要跨项目依赖检查。
        self.assertEqual(rows["day59"]["activity"],"暂时闲置")
        self.assertEqual(rows["exact60"]["activity"],"建议清理")
        self.assertEqual(rows["mixed_unknown"]["activity"],"待核实")
        self.assertEqual(rows["empty"]["activity"],"建议清理")
        self.assertEqual(rows["no_chat"]["activity"],"建议清理")
        # 全部在近期有活动的项目无需再做文件遍历或进程检查。
        self.calls.clear()
        self._age_tree(no_chat,29)
        self._link_claude(exact60, 8, 29)
        self._link_claude(day59, 9, 29)
        with patch.dict(self.g, _scan_idle_mtime=lambda *a: self.fail("非达标项目不应扫描文件")):
            after = {r["title"]: r for r in self.rows("projects")}
        self.assertFalse(after["exact60"]["review"])
        self.assertFalse(after["no_chat"]["review"])
        self.assertEqual(self.calls, [])

    def test_activity_boundaries_and_independent_tags(self):
        base=self.home/"Documents/Codex/projects"
        for i,age in enumerate((0,29,30,59,60,90)):
            folder=base/str(age)
            folder.mkdir(parents=True)
            (folder/"note").write_text("test")
            self._age_tree(folder,95)
            self._link_claude(folder,i+1,age)
        self.data.mkdir(parents=True,exist_ok=True)
        key=self.g["digest"](str(base/"30"))
        self.main(["classify",key,"长期项目"])
        before=(self.data/"center-projects.json").read_bytes()
        rows={r["title"]:r for r in self.rows("projects")}
        for age,expected in ((0,"近期活跃"),(29,"近期活跃"),(30,"暂时闲置"),(59,"暂时闲置"),(60,"建议清理"),(90,"建议清理")):
            r=rows[str(age)]
            self.assertEqual(r["activity"],expected)
            self.assertTrue(r["activityReason"])
            self.assertEqual(r["activityDays"],age)
        self.assertEqual(rows["30"]["category"],"长期项目")
        fresh=self.now-4*DAY
        os.utime(base/"30/note",(fresh,fresh))
        rows={r["title"]:r for r in self.rows("projects")}
        self.assertEqual(rows["30"]["activity"],"近期活跃")
        self.assertEqual(rows["30"]["category"],"长期项目")
        self.assertEqual((self.data/"center-projects.json").read_bytes(),before)

    def test_activity_without_chats_uses_nested_change(self):
        root=self.home/"Documents/Codex/projects"
        for name in ("recent","older","hidden"):
            d=root/name
            d.mkdir(parents=True)
            (d/(".cache" if name=="hidden" else "file")).write_text("x")
            self._age_tree(d,44)
        os.utime(root/"recent/file",(self.now-DAY,)*2)
        rows={r["title"]:r for r in self.rows("projects")}
        self.assertEqual(rows["older"]["activity"],"暂时闲置")
        self.assertEqual(rows["older"]["activityDays"],44)
        self.assertEqual(rows["recent"]["activity"],"近期活跃")
        self.assertEqual(rows["hidden"]["activity"],"待核实")
        self.assertFalse(any(r["review"] for r in rows.values()))

    def test_idle_project_exclusions_git_sleep_live_lsof_ps(self):
        root = self.home / "Documents/claude code/项目"
        names = ["clean", "recent_file", "recent_dir", "dirty_git", "bad_git",
                 "sleeping", "live_cwd", "live_sess", "lsof_busy", "ps_busy"]
        dirs = {}
        for i, name in enumerate(names, 1):
            d = root / name
            (d / "sub").mkdir(parents=True)
            (d / "sub/file.txt").write_bytes(b"ok")
            self._age_tree(d, 75)
            self._link_claude(d, i, 80)
            dirs[name] = d
        # clean 旁边建一个前缀相似的目录，验证目录边界不误杀 clean
        clean_other = root / "clean-other"
        clean_other.mkdir(parents=True)
        # recent_file: 嵌套文件近60天修改
        os.utime(dirs["recent_file"] / "sub/file.txt", (self.now - 10 * DAY, self.now - 10 * DAY))
        # recent_dir: 嵌套目录本身近60天修改
        os.utime(dirs["recent_dir"] / "sub", (self.now - 5 * DAY, self.now - 5 * DAY))
        # dirty_git: Git 有未提交改动
        subprocess.run(["git", "-C", str(dirs["dirty_git"]), "init", "-b", "main"], check=True, capture_output=True)
        self._age_tree(dirs["dirty_git"], 75)
        # bad_git: .git 损坏 -> 状态未知
        (dirs["bad_git"] / ".git").write_text("broken-gitdir")
        self._age_tree(dirs["bad_git"], 75)
        # sleeping: 休眠对话
        self.data.mkdir(parents=True, exist_ok=True)
        (self.data / "sleep.json").write_text(json.dumps([
            dict(agent="claude", session=uid(names.index("sleeping") + 1), cwd=str(dirs["sleeping"]))
        ]))
        # live_cwd (普通 zsh 终端) 与 live_sess (活动会话) + clean-other 不应误伤 clean
        self.live = [
            dict(state="live", address="t1", agent="zsh", cwd=str(dirs["live_cwd"] / "sub"), foreground={"name": "zsh"}),
            dict(state="live", address="t2", agent="claude", cwd=str(clean_other),
                 labels={"revive.session": uid(names.index("live_sess") + 1)},
                 foreground={"name": "claude", "pid": 77}, status={"app": "claude", "state": "idle"}),
        ]
        # lsof 与 ps 含敏感进程信息与相似前缀路径，验证只排除精确目录且不泄露原始进程信息
        self.lsof_fn = f"p9001\nn{dirs['lsof_busy']}/sub/file.txt\np9002\nn{clean_other}/sub/file.txt\n"
        self.ps = f"python3 --dir={dirs['ps_busy']} --secret-token=TOPSECRET\nnode {clean_other}/app.js\n"
        self.calls.clear()
        payload = self.main(["projects"])
        rows = {r["title"]: r for r in payload["rows"]}
        self.assertTrue(rows["clean"]["review"])
        self.assertEqual(rows["clean"]["reviewKind"], "idle")
        for blocked in names[1:]:
            self.assertFalse(rows[blocked]["review"], f"{blocked} 应被排除")
        for k in ("live_cwd","live_sess","lsof_busy","ps_busy"):
            self.assertEqual(rows[k]["activity"],"近期活跃")
        # lsof 和 ps 按批只各调用一次
        self.assertEqual(sum(1 for c in self.calls if c[0] == "/usr/sbin/lsof"), 1)
        self.assertEqual(sum(1 for c in self.calls if c[0] == "/bin/ps"), 1)
        # 不得输出原始进程信息
        dumped = json.dumps(payload, ensure_ascii=False)
        self.assertNotIn("TOPSECRET", dumped)
        self.assertNotIn("p9001", dumped)

    def test_idle_project_conservative_on_errors_and_limits(self):
        root = self.home / "Documents/claude code/项目"
        d = root / "old_proj"
        (d / "sub").mkdir(parents=True)
        for i in range(5):
            (d / "sub" / f"f{i}.txt").write_bytes(b"ok")
        self._age_tree(d, 90)
        self._link_claude(d, 1, 90)
        # 基线应达标
        self.assertTrue(self.rows("projects")[0]["review"])
        # hc / lsof / ps 任一失败均保守跳过
        for flag in ("hc_error", "lsof_error", "ps_error"):
            setattr(self, flag, True)
            self.assertFalse(self.rows("projects")[0]["review"], f"{flag} 应保守跳过")
            setattr(self, flag, False)
        # scandir 超条目上限不推荐
        with patch.dict(self.g, SCAN_MAX_ENTRIES=2):
            self.assertFalse(self.rows("projects")[0]["review"])
        # scandir 超时不推荐
        with patch.dict(self.g, SCAN_PROJECT_TIMEOUT=-1):
            self.assertFalse(self.rows("projects")[0]["review"])
        # scandir 遇 OSError 不推荐
        real_scandir = os.scandir
        def fail_proj(path):
            if str(path).startswith(str(d)):
                raise OSError("perm")
            return real_scandir(path)
        with patch("os.scandir", side_effect=fail_proj):
            self.assertFalse(self.rows("projects")[0]["review"])

    def test_unlinked_old_files_but_new_commit_and_dirty_tree(self):
        repo=self.home/"Documents/Codex/projects/recent"
        repo.mkdir(parents=True)
        def git(*args):
            subprocess.run(["git","-C",str(repo),*args],capture_output=True,check=True,
                           env={**os.environ,"GIT_COMMITTER_DATE":str(self.now-DAY)+" +0800"})
        git("init","-b","main")
        (repo/"file.txt").write_text("file")
        git("add","file.txt")
        git("-c","user.name=t","-c","user.email=t@example.com","commit","-m","first")
        self._age_tree(repo,95)
        row=self.rows("projects")[0]
        self.assertFalse(row["review"])
        self.assertIn("提交",row["auditReason"])
        (repo/"file.txt").write_text("changed")
        self._age_tree(repo,95)
        row=self.rows("projects")[0]
        self.assertFalse(row["review"])
        self.assertIn("未提交",row["auditReason"])

    def test_idle_project_deep_nested_git_and_skip_git_internal_mtime(self):
        root = self.home / "Documents/claude code/项目"
        deep_clean = root / "deep_clean"
        deep_dirty = root / "deep_dirty"
        deep_unknown = root / "deep_unknown"
        for i, d in enumerate((deep_clean, deep_dirty, deep_unknown), 1):
            (d / "layer1/layer2").mkdir(parents=True)
            self._link_claude(d, i, 90)
        # 1) deep_clean: 根目录下两层嵌套干净仓库，且模拟 Git 后台刷新更新 .git/FETCH_HEAD 与 .git 目录为 1 天前
        repo_clean = deep_clean / "layer1/layer2"
        subprocess.run(["git", "-C", str(repo_clean), "init", "-b", "main"], check=True, capture_output=True)
        (repo_clean / "code.py").write_text("print(1)\n")
        subprocess.run(["git", "-C", str(repo_clean), "add", "code.py"], check=True, capture_output=True)
        subprocess.run(["git", "-C", str(repo_clean), "-c", "user.name=t", "-c", "user.email=t@example.com",
                        "commit", "-m", "init"], check=True, capture_output=True)
        self._age_tree(deep_clean, 80)
        recent_stamp = self.now - 1 * DAY
        (repo_clean / ".git/FETCH_HEAD").write_text("refreshed\n")
        os.utime(repo_clean / ".git/FETCH_HEAD", (recent_stamp, recent_stamp))
        os.utime(repo_clean / ".git", (recent_stamp, recent_stamp))

        # 2) deep_dirty: 根目录下两层嵌套仓库有未提交改动（即便所有文件 mtime 都在 80 天前）
        repo_dirty = deep_dirty / "layer1/layer2"
        subprocess.run(["git", "-C", str(repo_dirty), "init", "-b", "main"], check=True, capture_output=True)
        (repo_dirty / "draft.txt").write_text("untracked\n")
        self._age_tree(deep_dirty, 80)

        # 3) deep_unknown: 根目录下两层嵌套 .git 损坏（状态未知）
        repo_unknown = deep_unknown / "layer1/layer2"
        (repo_unknown / ".git").write_text("gitdir: /nonexistent\n")
        self._age_tree(deep_unknown, 80)

        rows = {r["title"]: r for r in self.rows("projects")}
        self.assertTrue(rows["deep_clean"]["review"])
        self.assertEqual(rows["deep_clean"]["reviewKind"], "idle")
        self.assertEqual(rows["deep_clean"]["fileDays"], 80)
        self.assertTrue(any("干净" in line for line in rows["deep_clean"]["detail"]))

        self.assertFalse(rows["deep_dirty"]["review"])
        self.assertTrue(any("有未提交改动" in line for line in rows["deep_dirty"]["detail"]))

        self.assertFalse(rows["deep_unknown"]["review"])
        self.assertTrue(any("状态未核实" in line for line in rows["deep_unknown"]["detail"]))

        # 深层仓库数超过上限时保守排除
        with patch.dict(self.g, SCAN_MAX_DEEP_REPOS=0):
            limited = {r["title"]: r for r in self.rows("projects")}
        self.assertFalse(limited["deep_clean"]["review"])

    def test_background_job_needs_steward_ui_and_token(self):
        # 只有管家界面能发起后台任务；后台进程没有口令不能放行回收确认。
        self.assertIn("error", self.main(["job-start", "smart-clean"]))
        self.assertEqual(self.main(["job-start", "rm", "x"]), {"error": "不支持的任务"})
        self.g["jobs_write"]([dict(id="abcdef123456", kind="smart-clean", status="running", pid=os.getpid(), auth="0" * 64)])
        out = subprocess.run([str(SCRIPT), "job-run", "abcdef123456"], input="guess\n", capture_output=True, text=True)
        self.assertEqual(json.loads(out.stdout), {"error": "任务未授权"})

    def test_background_job_runs_detached_and_reports(self):
        self.g["cleanup_api"] = lambda: dict(require_ui_confirmation=lambda: None, Stop=RuntimeError)
        self.g["time"] = __import__("time");self.g["subprocess"] = subprocess
        jid = self.main(["job-start", "restore", "a" * 64])["id"]
        self.assertIn("error", self.main(["job-start", "restore", "b" * 64]))
        import time as clock
        for _ in range(100):
            jobs = self.main(["job-status"])["jobs"]
            if jobs[0]["status"] != "running":break
            clock.sleep(0.1)
        job = jobs[0]
        self.assertEqual(job["id"], jid)
        self.assertIn(job["status"], ("done", "failed"))
        self.assertTrue(job["message"])
        self.assertNotIn("auth", job)
        self.main(["job-notified", jid]);self.main(["job-ack"])
        job = self.main(["job-status"])["jobs"][0]
        self.assertTrue(job["notified"] and job["acked"])


if __name__ == "__main__":
    unittest.main()
