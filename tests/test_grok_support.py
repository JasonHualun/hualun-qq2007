import json
import runpy
import sys
import unittest
import tempfile
from pathlib import Path
from subprocess import CompletedProcess
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "mods/hualun-chat/bin"))
import talk

wallet = runpy.run_path(str(ROOT / "bin/herdr-wallet"))
new_chat = runpy.run_path(str(ROOT / "bin/herdr-new-chat"))
new_group = runpy.run_path(str(ROOT / "bin/herdr-new-group"))


class GrokSupport(unittest.TestCase):
    def setUp(self):
        talk._GROK_CACHE.clear()
        talk._GROK_BUSY_UNTIL.clear()

    def test_session_id_is_read_from_start_or_resume_flags(self):
        sid = "68c97019-dff6-4328-8d1e-41368a6cd606"
        self.assertEqual(talk.argv_session("grok", ["grok", "--model", "grok-4.7", "--session-id", sid]), sid)
        self.assertEqual(talk.argv_session("grok", ["grok", "--resume", sid]), sid)
        self.assertEqual(talk.argv_session("grok", ["pi", "--prompt", "/grok", "-r", sid]), "")

    def test_foreground_grok_resume_overrides_old_label_and_unknown_is_not_inherited(self):
        old = "68c97019-dff6-4328-8d1e-41368a6cd606"
        new = "bb5a3210-9f12-4bc0-9c01-6d8260fef001"
        base = {"kind": "grok", "pid": "7", "cwd": "/tmp", "hint": old}
        got = talk.sessions_batch([{**base, "addr": "t1", "argv": ["grok", "-r", new]},
                                   {**base, "addr": "t2", "argv": [["grok"], ["grok", "-r", old]]}])
        self.assertEqual(got, {"t1": new, "t2": ""})

    def test_grok_structured_history_and_handover_use_ordered_root(self):
        import hashlib
        import sqlite3
        sid = "11111111-2222-4333-8444-555555555555"
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "session.sqlite"
            con = sqlite3.connect(path)
            con.execute("CREATE TABLE ItemTable(key TEXT PRIMARY KEY, value BLOB)")
            con.execute("CREATE TABLE cursorDiskKV(key TEXT PRIMARY KEY, value BLOB)")
            def add(data):
                key = hashlib.sha256(data).hexdigest()
                con.execute("INSERT INTO cursorDiskKV VALUES(?,?)", ("agentKv:blob:" + key, data))
                return bytes.fromhex(key)
            objects = [
                {"role": "user", "content": [{"type": "text", "text": "<timestamp>Wednesday, Dec 16, 2026, 2:32 AM (UTC+8)</timestamp>\n<user_query>测试问题\n❯ 引用\n## Assistant</user_query>"}]},
                {"role": "tool", "content": [{"type": "text", "text": "工具输出 1:10 PM\n转圈 ⠋"}]},
                {"role": "assistant", "content": [{"type": "reasoning", "text": "秘密思考"}, {"type": "text", "text": "测试回答\n1:11 PM"}]},
            ]
            objects.extend({"role": "user" if i % 2 == 0 else "assistant", "content": [{"type": "text", "text": f"长期记录{i}"}]} for i in range(84))
            refs = [add(json.dumps(x, ensure_ascii=False).encode()) for x in objects]
            root = add(b"\x0a\x20" + refs[0] + b"\xaa\x01\x03xyz" + b"\x78\x01" + b"".join(b"\x0a\x20" + ref for ref in refs[1:]))
            con.execute("INSERT INTO ItemTable VALUES(?,?)", ("agentHost:sessionManifest", json.dumps({"manifestVersion": 1, "sessionId": sid, "latestRootBlobIdHex": root.hex()})))
            con.commit(); con.close()
            with patch.object(talk, "HQ_DATA", folder), patch.object(talk.os.path, "expanduser", return_value=str(path)), patch.object(talk.subprocess, "run", side_effect=AssertionError("unexpected process")):
                data = talk.run_grok("", "", sid=sid)
                self.assertEqual([(x["who"], x["text"]) for x in data["msgs"][:2]], [("me", "测试问题\n❯ 引用\n## Assistant"), ("ai", "测试回答\n1:11 PM")])
                self.assertEqual(len(data["msgs"]), 86)
                self.assertEqual(data["msgs"][0]["t"], "02:32")
                self.assertGreater(data["msgs"][0]["ts"], 0)
                self.assertEqual(data["msgs"][1]["t"], "")
                handover = talk.switch_export("grok", sid)
                self.assertEqual([x["text"] for x in handover["msgs"][:2]], ["测试问题\n❯ 引用\n## Assistant", "测试回答\n1:11 PM"])
                self.assertEqual(len(handover["msgs"]), 86)
                conn2=sqlite3.connect(path)
                extra=json.dumps({"role":"assistant","content":[{"type":"text","text":"新回复"}]},ensure_ascii=False).encode()
                extra_hash=hashlib.sha256(extra).hexdigest();conn2.execute("INSERT INTO cursorDiskKV VALUES (?,?)",("agentKv:blob:"+extra_hash,extra))
                new_root_bytes=b"".join(b"\x0a\x20"+ref for ref in refs)+b"\x0a\x20"+bytes.fromhex(extra_hash)
                new_root=hashlib.sha256(new_root_bytes).hexdigest();conn2.execute("INSERT INTO cursorDiskKV VALUES (?,?)",("agentKv:blob:"+new_root,new_root_bytes))
                conn2.execute("UPDATE ItemTable SET value=? WHERE key=?",(json.dumps({"manifestVersion":1,"sessionId":sid,"latestRootBlobIdHex":new_root}),"agentHost:sessionManifest"));conn2.commit();conn2.close()
                changed=talk.run_grok("","",sid=sid,known_root=data["stamp"])
                self.assertFalse(changed.get("unchanged",False));self.assertEqual(changed["msgs"][-1]["text"],"新回复")
                self.assertFalse((Path(folder) / "grok-history-cache").exists())
                with patch.object(talk.os.path, "isfile", return_value=False):
                    self.assertTrue(talk.run_grok("","",sid=sid).get("noread"))
                self.assertNotIn(sid, talk._GROK_CACHE)

    def test_unknown_root_and_invalid_json_never_become_partial_handover(self):
        import hashlib, sqlite3
        sid = "11111111-2222-4333-8444-555555555555"
        for bad in ("invalid-wire", "manifest-array", "message-array", "bad-content"):
            with self.subTest(bad=bad), tempfile.TemporaryDirectory() as folder:
                path = Path(folder) / "session.sqlite"
                con = sqlite3.connect(path)
                con.execute("CREATE TABLE ItemTable(key TEXT PRIMARY KEY, value BLOB)")
                con.execute("CREATE TABLE cursorDiskKV(key TEXT PRIMARY KEY, value BLOB)")
                def add(data):
                    key=hashlib.sha256(data).hexdigest()
                    con.execute("INSERT OR IGNORE INTO cursorDiskKV VALUES (?,?)",("agentKv:blob:"+key,data))
                    return bytes.fromhex(key)
                item = [] if bad == "message-array" else {"role":"user","content":"unexpected"} if bad == "bad-content" else {"role":"user","content":[{"type":"text","text":"hello"}]}
                ref=add(json.dumps(item).encode())
                rootbytes=b"\x0a\x20"+ref+(b"\x79"+b"\x00"*8+b"\x0a\x20"+ref if bad=="invalid-wire" else b"")
                root=add(rootbytes)
                manifest=[] if bad=="manifest-array" else {"manifestVersion":1,"sessionId":sid,"latestRootBlobIdHex":root.hex()}
                con.execute("INSERT INTO ItemTable VALUES (?,?)",("agentHost:sessionManifest",json.dumps(manifest)))
                con.commit();con.close()
                with patch.object(talk,"HQ_DATA",folder), patch.object(talk.os.path,"expanduser",return_value=str(path)):
                    self.assertTrue(talk.run_grok("","",sid=sid).get("noread"))
                    self.assertEqual(talk.switch_export("grok",sid),{"noread":True})

    def test_grok_root_accepts_unknown_metadata_and_keeps_all_references(self):
        first=b"a"*32;second=b"b"*32
        # field 21 (wire 2), an unknown varint field, and another reference.
        root=b"\x0a\x20"+first+b"\xaa\x01\x03xyz"+b"\x78\x01"+b"\x0a\x20"+second
        self.assertEqual(talk._grok_root_refs(root),[first.hex(),second.hex()])
        for bad in (b"\x08\x01", b"\x0a\x01x", b"\xaa\x01\x05xx"):
            with self.assertRaises(ValueError): talk._grok_root_refs(bad)

    def test_media_processing_occurs_after_sqlite_close_and_unchanged_root_uses_cache(self):
        import hashlib, sqlite3
        sid = "11111111-2222-4333-8444-555555555555"
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/"session.sqlite"
            con=sqlite3.connect(path)
            con.execute("CREATE TABLE ItemTable(key TEXT PRIMARY KEY,value BLOB)")
            con.execute("CREATE TABLE cursorDiskKV(key TEXT PRIMARY KEY,value BLOB)")
            def add(b):
                h=hashlib.sha256(b).hexdigest();con.execute("INSERT INTO cursorDiskKV VALUES (?,?)",("agentKv:blob:"+h,b));return bytes.fromhex(h)
            ref=add(json.dumps({"role":"user","content":[{"type":"text","text":"hello"}]}).encode()); root=add(b"\x0a\x20"+ref)
            con.execute("INSERT INTO ItemTable VALUES (?,?)",("agentHost:sessionManifest",json.dumps({"manifestVersion":1,"sessionId":sid,"latestRootBlobIdHex":root.hex()})))
            con.commit();con.close()
            def media(msgs, **kwargs):
                writer=sqlite3.connect(path,timeout=0);writer.execute("BEGIN EXCLUSIVE");writer.rollback();writer.close()
                return msgs
            with patch.object(talk,"HQ_DATA",folder),patch.object(talk.os.path,"expanduser",return_value=str(path)),patch.object(talk,"attach_media",side_effect=media):
                first=talk.run_grok("","",sid=sid)
                self.assertEqual(first["msgs"][0]["text"],"hello")
                con=sqlite3.connect(path);con.execute("DELETE FROM cursorDiskKV");con.commit();con.close()
                second=talk.run_grok("","",sid=sid)
                self.assertEqual(second["msgs"][0]["text"],"hello")
                talk._GROK_CACHE.clear()
                unchanged=talk.run_grok("","",sid=sid,known_root=first["stamp"])
                self.assertTrue(unchanged["unchanged"])
                self.assertNotIn("msgs",unchanged)
                self.assertTrue(talk.run_grok("","",sid=sid,known_root="0"*64).get("noread"))
                self.assertTrue(talk.run_grok("","",sid=sid,known_root=first["stamp"],full=True).get("noread"))

    def test_concurrent_history_requests_share_media_work(self):
        import hashlib, sqlite3, threading, time
        from concurrent.futures import ThreadPoolExecutor
        sid="11111111-2222-4333-8444-555555555555"
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/"session.sqlite"; con=sqlite3.connect(path)
            con.execute("CREATE TABLE ItemTable(key TEXT PRIMARY KEY,value BLOB)")
            con.execute("CREATE TABLE cursorDiskKV(key TEXT PRIMARY KEY,value BLOB)")
            def add(raw):
                key=hashlib.sha256(raw).hexdigest();con.execute("INSERT INTO cursorDiskKV VALUES (?,?)",("agentKv:blob:"+key,raw));return bytes.fromhex(key)
            ref=add(json.dumps({"role":"user","content":[{"type":"text","text":"hello"}]}).encode());root=add(b"\x0a\x20"+ref)
            con.execute("INSERT INTO ItemTable VALUES (?,?)",("agentHost:sessionManifest",json.dumps({"manifestVersion":1,"sessionId":sid,"latestRootBlobIdHex":root.hex()})))
            con.commit();con.close();entered=threading.Event();release=threading.Event()
            def media(msgs, **kwargs): entered.set();release.wait(2);return msgs
            with patch.object(talk,"HQ_DATA",folder),patch.object(talk.os.path,"expanduser",return_value=str(path)),patch.object(talk,"attach_media",side_effect=media):
                with ThreadPoolExecutor(max_workers=1) as pool:
                    pending=pool.submit(talk.run_grok,"","",sid=sid)
                    self.assertTrue(entered.wait(1))
                    start=time.monotonic();handover=talk.switch_export("grok",sid);elapsed=time.monotonic()-start
                    release.set(); pending.result(timeout=2)
            self.assertEqual(handover["msgs"][0]["text"],"hello")
            self.assertLess(elapsed,.5)

    def test_busy_database_backs_off_and_does_not_spawn_export(self):
        import sqlite3
        sid="11111111-2222-4333-8444-555555555555"
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/"session.sqlite"; writer=sqlite3.connect(path)
            writer.execute("CREATE TABLE ItemTable(key TEXT PRIMARY KEY,value BLOB)");writer.commit()
            writer.execute("BEGIN EXCLUSIVE")
            try:
                with patch.object(talk,"HQ_DATA",folder), patch.object(talk.os.path,"expanduser",return_value=str(path)), \
                     patch.object(talk.subprocess,"run",side_effect=AssertionError("unexpected export")):
                    self.assertEqual(talk.run_grok("","",sid=sid).get("reason"),"busy")
                    with patch.object(talk.sqlite3,"connect",side_effect=AssertionError("must back off")):
                        self.assertEqual(talk.run_grok("","",sid=sid).get("reason"),"busy")
            finally:
                writer.rollback();writer.close()

    def test_pure_attachment_blocks_handover_before_and_after_cache(self):
        import hashlib, sqlite3
        sid="11111111-2222-4333-8444-555555555555"
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/"session.sqlite"; con=sqlite3.connect(path)
            con.execute("CREATE TABLE ItemTable(key TEXT PRIMARY KEY,value BLOB)")
            con.execute("CREATE TABLE cursorDiskKV(key TEXT PRIMARY KEY,value BLOB)")
            def add(data):
                h=hashlib.sha256(data).hexdigest();con.execute("INSERT INTO cursorDiskKV VALUES (?,?)",("agentKv:blob:"+h,data));return bytes.fromhex(h)
            items=[{"role":"user","content":[{"type":"text","text":"问题"}]},
                   {"role":"assistant","content":[{"type":"text","text":"回答"}]},
                   {"role":"user","content":[{"type":"image","data":"fixture"}]}]
            refs=[add(json.dumps(x,ensure_ascii=False).encode()) for x in items]
            root=add(b"".join(b"\x0a\x20"+ref for ref in refs))
            con.execute("INSERT INTO ItemTable VALUES (?,?)",("agentHost:sessionManifest",json.dumps({"manifestVersion":1,"sessionId":sid,"latestRootBlobIdHex":root.hex()})));con.commit();con.close()
            with patch.object(talk.os.path,"expanduser",return_value=str(path)):
                self.assertEqual(talk.switch_export("grok",sid),{"blocked":"media"})
                self.assertEqual(talk.switch_export("grok",sid),{"blocked":"media"})

    def test_handover_blocks_referenced_media_without_generating_thumbnail(self):
        import hashlib, sqlite3
        sid="11111111-2222-4333-8444-555555555555"
        with tempfile.TemporaryDirectory() as folder:
            image=Path(folder)/"fixture.png";image.write_bytes(b"fixture")
            path=Path(folder)/"session.sqlite";con=sqlite3.connect(path)
            con.execute("CREATE TABLE ItemTable(key TEXT PRIMARY KEY,value BLOB)")
            con.execute("CREATE TABLE cursorDiskKV(key TEXT PRIMARY KEY,value BLOB)")
            def add(raw):
                h=hashlib.sha256(raw).hexdigest();con.execute("INSERT INTO cursorDiskKV VALUES (?,?)",("agentKv:blob:"+h,raw));return bytes.fromhex(h)
            ref=add(json.dumps({"role":"user","content":[{"type":"text","text":str(image)}]}).encode());root=add(b"\x0a\x20"+ref)
            con.execute("INSERT INTO ItemTable VALUES (?,?)",("agentHost:sessionManifest",json.dumps({"manifestVersion":1,"sessionId":sid,"latestRootBlobIdHex":root.hex()})));con.commit();con.close()
            original=talk.os.path.expanduser
            def expand(p): return str(path) if str(p).startswith("~/.grok/agent-host/") else original(p)
            with patch.object(talk.os.path,"expanduser",side_effect=expand),patch.object(talk,"make_thumb",side_effect=AssertionError("no thumbnail")):
                self.assertEqual(talk.switch_export("grok",sid),{"blocked":"media"})
                data=talk.run_grok("","",sid=sid)
                self.assertEqual(data["msgs"][0]["media"][0]["name"], "fixture.png")
                self.assertEqual(data["msgs"][0]["media"][0]["thumb"], "")

    def test_grok_handover_reports_missing_history_as_unreadable(self):
        sid = "11111111-2222-4333-8444-555555555555"
        with patch.object(talk.os.path, "isfile", return_value=False):
            self.assertEqual(talk.switch_export("grok", sid), {"noread": True})

    def test_group_does_not_merge_undated_identical_user_messages(self):
        a = "68c97019-dff6-4328-8d1e-41368a6cd606"
        b = "bb5a3210-9f12-4bc0-9c01-6d8260fef001"
        members = [{"addr": "t1", "name": "A", "isGrok": True, "grokArgs": ["grok", "-r", a]},
                   {"addr": "t2", "name": "B", "isGrok": True, "grokArgs": ["grok", "-r", b]}]
        sample = {"stamp": "same", "msgs": [{"who": "me", "text": "一样的问题", "ts": 0, "preview": True}]}
        with patch.object(talk, "run_grok", return_value=sample):
            result = talk.run_group(json.dumps(members))
        self.assertEqual(len(result["msgs"]), 2)
        self.assertNotIn("@全体成员", result["msgs"][0]["text"])

    def test_group_keeps_grok_reply_among_many_dated_messages(self):
        sid="11111111-2222-4333-8444-555555555555"
        members=[{"addr":"t1","name":"Claude","sid":"old"}, {"addr":"t2","name":"Grok","isGrok":True,"grokArgs":["grok","-r",sid]}]
        old={"stamp":"old","msgs":[{"who":"ai","text":f"old{i}","ts":100+i} for i in range(65)]}
        grok={"stamp":"new","msgs":[{"who":"ai","text":"new grok reply","ts":0}]}
        with patch.object(talk,"run_claude",return_value=old), patch.object(talk,"run_grok",return_value=grok):
            result=talk.run_group(json.dumps(members))
        self.assertIn("new grok reply",[m["text"] for m in result["msgs"]])
        self.assertEqual(next(m for m in result["msgs"] if m["text"]=="new grok reply")["t"], "")

    def test_grok_minute_timestamp_not_used_for_group_dedup(self):
        a="11111111-2222-4333-8444-555555555555";b="22222222-2222-4333-8444-555555555555"
        members=[{"addr":"t1","name":"A","isGrok":True,"grokArgs":["grok","-r",a]}, {"addr":"t2","name":"B","isGrok":True,"grokArgs":["grok","-r",b]}]
        sample={"stamp":"x","msgs":[{"who":"me","text":"相同提问","t":"02:32","ts":1797359520,"timePrecision":"minute"}]}
        with patch.object(talk,"run_grok",return_value=sample):result=talk.run_group(json.dumps(members))
        self.assertEqual(len(result["msgs"]),2)
        self.assertTrue(all(m.get("groupTimeUnknown") for m in result["msgs"]))
        self.assertTrue(all(m["t"]=="02:32" for m in result["msgs"]))

    def test_group_caps_undated_history_per_member(self):
        a="11111111-2222-4333-8444-555555555555";b="22222222-2222-4333-8444-555555555555"
        members=[{"addr":"t1","name":"A","isGrok":True,"grokArgs":["grok","-r",a]}, {"addr":"t2","name":"B","isGrok":True,"grokArgs":["grok","-r",b]}]
        def fake(_pid,_cwd,**kw):
            return {"stamp":kw["sid"],"msgs":[{"who":"ai","text":kw["sid"][:1]+str(i),"ts":0} for i in range(50)]}
        with patch.object(talk,"run_grok",side_effect=fake):result=talk.run_group(json.dumps(members))
        texts=[m["text"] for m in result["msgs"]]
        self.assertEqual(len(texts),40)
        self.assertIn("149",texts);self.assertIn("249",texts)
        self.assertNotIn("10",texts);self.assertNotIn("20",texts)

    def test_group_grok_unchanged_transmits_only_member_root(self):
        sid="11111111-2222-4333-8444-555555555555";root="a"*64
        members=[{"addr":"t1","name":"Grok","isGrok":True,"grokArgs":["grok","-r",sid],"grokKnownRoot":root}]
        with patch.object(talk,"run_grok",return_value={"stamp":root,"unchanged":True,"activity":""}) as read:
            result=talk.run_group(json.dumps(members))
        self.assertEqual(read.call_args.kwargs["known_root"],root)
        self.assertEqual(result["msgs"],[])
        self.assertEqual(result["grokUnchanged"],["t1"])
        self.assertEqual(result["grokRoots"]["t1"],{"sid":sid,"root":root})

    def test_usage_text_maps_to_week_sample(self):
        from datetime import datetime
        now = datetime(2026, 12, 15, 12).timestamp()
        fake = CompletedProcess([], 0, "Plan: Premium\nWeekly limit: 12.5%\nNext reset: December 21, 18:29\n", "")
        with patch.object(wallet["shutil"], "which", return_value="/usr/bin/grok"), \
             patch.object(wallet["os"].path, "isfile", return_value=True), \
             patch.object(wallet["subprocess"], "run", return_value=fake) as run:
            result = wallet["grok_week_sample"](now)
        self.assertEqual(result["used"], 12.5)
        self.assertEqual(result["plan"], "Premium")
        self.assertGreater(result["reset"], now)
        self.assertEqual(result["at"], now)
        self.assertEqual(run.call_args.kwargs["timeout"], 20)

    def test_usage_cache_shares_result_and_failure_is_not_stale(self):
        fn = wallet["cached_grok_week"]
        with tempfile.TemporaryDirectory() as folder, patch.dict(fn.__globals__,
                get_data_dir=lambda: Path(folder), grok_week_sample=lambda _: None), \
                patch.object(wallet["shutil"], "which", return_value="/fake/grok"), \
                patch.object(wallet["os"].path, "isfile", return_value=True):
            self.assertEqual(fn(1800000000), {"status": "unavailable"})
            with patch.dict(fn.__globals__, grok_week_sample=lambda _: self.fail("duplicate query")):
                import time
                self.assertEqual(fn(time.time()), {"status": "unavailable"})

    def test_two_wallet_processes_share_one_grok_query(self):
        import multiprocessing
        import time
        fn = wallet["cached_grok_week"]
        with tempfile.TemporaryDirectory() as folder:
            calls = Path(folder) / "calls"
            def fake_query(_):
                with calls.open("a") as out:
                    out.write("query\n")
                time.sleep(0.15)
                return {"used": 12, "at": time.time(), "reset": time.time() + 100}
            ctx = multiprocessing.get_context("fork")
            def read(): fn(time.time())
            with patch.dict(fn.__globals__, get_data_dir=lambda: Path(folder), grok_week_sample=fake_query), \
                    patch.object(wallet["shutil"], "which", return_value="/fake/grok"), \
                    patch.object(wallet["os"].path, "isfile", return_value=True):
                jobs = [ctx.Process(target=read) for _ in range(2)]
                for job in jobs: job.start()
                for job in jobs: job.join(5)
                self.assertEqual([job.exitcode for job in jobs], [0, 0])
            self.assertEqual(calls.read_text().splitlines(), ["query"])

    def test_usage_cache_is_refreshed_at_reset_even_inside_sixty_seconds(self):
        fn=wallet["cached_grok_week"]
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder)/".grok-usage.json").write_text(json.dumps({"checked":100,"sample":{"used":99,"reset":105,"at":100}}))
            new={"used":0,"reset":200,"at":106}
            with patch.dict(fn.__globals__, get_data_dir=lambda:Path(folder), grok_week_sample=lambda _:new), \
                 patch.object(wallet["time"],"time",return_value=106), \
                 patch.object(wallet["shutil"],"which",return_value="/fake/grok"), \
                 patch.object(wallet["os"].path,"isfile",return_value=True):
                self.assertEqual(fn(106),new)

    def test_usage_expired_response_is_not_moved_to_next_year(self):
        from datetime import datetime
        now = datetime(2026, 12, 15, 12).timestamp()
        fake = CompletedProcess([], 0, "Weekly limit: 12%\nNext reset: December 14, 12:00\n", "")
        with patch.object(wallet["shutil"], "which", return_value="/usr/bin/grok"), \
             patch.object(wallet["os"].path, "isfile", return_value=True), \
             patch.object(wallet["subprocess"], "run", return_value=fake):
            self.assertIsNone(wallet["grok_week_sample"](now))

    def test_usage_cross_year_and_failure_paths(self):
        from datetime import datetime
        now = datetime(2026, 12, 30, 12).timestamp()
        binary = patch.object(wallet["shutil"], "which", return_value="/usr/bin/grok")
        exists = patch.object(wallet["os"].path, "isfile", return_value=True)
        with binary, exists:
            good = CompletedProcess([], 0, "Weekly limit: 1%\nNext reset: January 2, 12:00\n", "")
            with patch.object(wallet["subprocess"], "run", return_value=good):
                self.assertGreater(wallet["grok_week_sample"](now)["reset"], now)
            for result in [CompletedProcess([], 1, "", "not logged in"), CompletedProcess([], 0, "unknown format", "")]:
                with patch.object(wallet["subprocess"], "run", return_value=result):
                    self.assertIsNone(wallet["grok_week_sample"](now))
            with patch.object(wallet["subprocess"], "run", side_effect=__import__("subprocess").TimeoutExpired("grok", 20)):
                self.assertIsNone(wallet["grok_week_sample"](now))
        with patch.object(wallet["os"].path, "isfile", return_value=False):
            self.assertIsNone(wallet["grok_week_sample"](now))

    def test_interactive_launchers_avoid_unsupported_permission_mode(self):
        provider = {"id": "grok", "defaultModel": "grok-4.7", "defaultLevel": ""}
        for module in (new_chat, new_group):
            with patch.dict(module, command_exists=lambda _: True):
                argv = module["build_launch_argv"](provider)
            self.assertEqual(argv[:4], ["grok", "--model", "grok-4.7", "--no-auto-update"])
            self.assertNotIn("--permission-mode", argv)

    def test_provider_logic_copies_match_canonical_source(self):
        canonical = (ROOT / "scripts/provider-identity.js").read_bytes()
        for mod in ("hualun-agents", "hualun-chat", "hualun-decide", "hualun-quota"):
            self.assertEqual((ROOT / "mods" / mod / "provider-identity.js").read_bytes(), canonical)


if __name__ == "__main__":
    unittest.main()
