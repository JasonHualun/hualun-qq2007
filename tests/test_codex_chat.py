import io,json,sqlite3,sys,unittest
import shutil,subprocess,tempfile
from unittest.mock import patch
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'mods/hualun-chat/bin'))
import talk

def read(*events):
    raw = '\n'.join(json.dumps({'type': 'event_msg' if p['type'] in ('token_count','turn_aborted','task_complete','task_started','user_message') else 'response_item','payload':p}) for p in events)
    with patch.object(talk, 'relay_nick',return_value='member'), patch.object(talk,'_codex_read',return_value=raw), patch.object(talk.os.path,'getmtime',return_value=1):
        return talk.run_codex(0,'',exact_file='example')

def msg(phase, text):
    return dict(type='message',role='assistant',phase=phase,content=[dict(type='output_text',text=text)])

user = dict(type='message',role='user',content=[dict(type='input_text',text='test')])
question = dict(type='function_call',name='request_user_input_async',call_id='q1',
    arguments=json.dumps(dict(questions=[dict(title='Pick', options=['A','B'])])))

class CodexChat(unittest.TestCase):
    def test_server_held_record_matches_only_exact_launch(self):
        sid='11111111-2222-4333-8444-555555555555'
        start=1797739200000  # 2026-12-20T04:00:00Z
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp).resolve()/'.codex'
            log=root/'log/tui/one.log'
            record=root/'sessions/2026/12/20'/f'rollout-x-{sid}.jsonl'
            for p in (log,record):p.parent.mkdir(parents=True)
            log.write_text('2026-12-20T04:00:00.000Z  INFO tui startup initial frame scheduled now\n')
            def meta(**extra):
                record.write_text(json.dumps(dict(type='session_meta',payload=dict(
                    id=sid,cwd='/work',originator='codex-tui',**extra)))+'\n')
            meta()
            db=sqlite3.connect(root/'state_5.sqlite')
            self.addCleanup(db.close)
            db.execute('CREATE TABLE threads(id,created_at_ms,cwd,first_user_message,thread_source,archived)')
            def rows(*items):
                db.execute('DELETE FROM threads')
                db.executemany("INSERT INTO threads VALUES(?,?,?,?,'user',0)",items)
                db.commit()
            def find(argv=('codex','-m','gpt','修一下'),cwd='/work',created=start-5000,logs=(str(log),)):
                with patch.object(talk,'codex_sessions_root',return_value=str(root/'sessions')), \
                     patch.object(talk,'_open_files',return_value=list(logs)):
                    return talk.codex_server_transcript(42,cwd,created,list(argv))
            def target(mode="codex-target", labels=("", ""), opened=()):
                argv=[["codex","-m","gpt","修一下"],["zsh"]]
                args=["talk.py",mode,"42",*labels,"/work",str(start-5000),json.dumps(argv)]
                with patch.object(sys,"argv",args), patch("builtins.print") as output, \
                     patch.object(talk,"codex_sessions_root",return_value=str(root/"sessions")), \
                     patch.object(talk,"codex_open_records",return_value=opened), \
                     patch.object(talk,"_open_files",return_value=[str(log)]):
                    talk.main()
                    return json.loads(output.call_args.args[0])
            hit=(sid,start+200,'/work','修一下')
            rows(hit)
            self.assertEqual(find(),str(record))
            ready=dict(ready=True,sideOpen=False,fromLabel=True)
            self.assertEqual(target(),ready)
            self.assertEqual(target(labels=(sid,"42")),ready)
            self.assertFalse(target(labels=(sid,"41"))["ready"])
            side=target(opened=[("side",dict(thread_source="tui_side_chat"))])
            self.assertTrue(side["sideOpen"])
            self.assertFalse(side["ready"])
            event=dict(type="turn_context",payload=dict(model="example"))
            record.write_text(record.read_text()+json.dumps(event)+"\n")
            self.assertEqual(target("codex-target-model"),dict(ready,model="example"))
            for argv in (('codex',),('codex','resume'),('codex','resume',sid),('codex','--yolo'),('codex','别的任务')):
                self.assertEqual(find(argv),'')
            self.assertEqual(find(cwd='/other'),'')
            self.assertEqual(find(created=start+1),'')
            self.assertEqual(find(logs=()),'')
            rows(hit,('other',start,'/work','修一下'))
            self.assertEqual(find(),'')
            denied=dict(ready=False,sideOpen=False,empty=False)
            self.assertEqual(target(),denied)
            rows((sid,start+5000,'/work','修一下'))
            self.assertEqual(find(),'')
            self.assertEqual(target(),denied)
            rows(hit)
            record.write_text(record.read_text().replace('codex-tui','other'))
            self.assertEqual(find(),'')

    def test_model_question_uses_last_valid_setting(self):
        rows = [
            dict(type='token_usage_record',payload={'model':'gpt-6.3-astra'}),
            dict(type='event_msg',payload={'type':'thread_settings_applied','thread_settings':{'model':'gpt-6-luna'}}),
            dict(type='response_item',payload={'model':'untrusted'})]
        raw = '\n'.join(map(json.dumps,rows))+'\n{'
        with patch.object(talk,'_codex_read',return_value=raw) as reader:
            self.assertEqual(talk.codex_model_info('mock',False),{})
            reader.assert_not_called()
            self.assertEqual(talk.codex_model_info('mock',True),{'model':'gpt-6-luna'})
        q='你是什么模型'
        suffix='\n\n<herdr_model source="session" id="gpt-6-luna">会话型号</herdr_model>'
        self.assertEqual(talk.clean_codex_user(q+suffix),talk.clean_codex_user(q))

    def test_model_follows_session_not_message_text(self):
        rows = []
        def step(kind, payload):
            rows.append(json.dumps(dict(type=kind, payload=payload)))
            with patch.object(talk, '_codex_read', return_value='\n'.join(rows)):
                return talk.run_codex(0, '', exact_file=__file__)['model']
        self.assertIsNone(step('response_item', msg('final_answer', 'gpt-6-luna')))
        self.assertEqual(step('turn_context', {'model':'gpt-6.3-astra'}), 'gpt-6.3-astra')
        self.assertEqual(step('event_msg', {'type':'thread_settings_applied',
            'thread_settings':{'model':'gpt-6-luna'}}), 'gpt-6-luna')
        self.assertEqual(step('token_usage_record', {'model':'gpt-6.3-astra'}), 'gpt-6.3-astra')
        self.assertEqual(step('event_msg', {'type':'token_count'}), 'gpt-6.3-astra')

    def test_memory_footer_only_in_assistant_display(self):
        footer = ('<oai-mem-citation>\n<citation_entries>\nnotes/test.md:1-1|note=[test]\n'
                  '</citation_entries>\n<rollout_ids>\n</rollout_ids>\n</oai-mem-citation>')
        for phase, tail in [(None, footer), ('final_answer', footer.replace('\n', ' ')),
                            ('final_answer', footer.replace('<rollout_ids>', '<rollout_ids>abc'))]:
            self.assertEqual(read(user, msg(phase, '正文\n\n'+tail))['msgs'][-1]['text'], '正文')
        for separator in ("", " ", "\n", "\r\n"):
            text = "正文。" + separator + footer
            old = read(user, msg("final_answer", text), user, msg("final_answer", "下一轮"))
            self.assertEqual(old["msgs"][1]["text"], "正文。")
            self.assertEqual(old["msgs"][-1]["text"], "下一轮")
            self.assertNotEqual(old["stamp"], "1")
        for text in ("English MEMORY.md:1-2", "示例 `"+footer+"`", "正文"+footer+"后文", '普通正文', '示例\n```\n'+footer+'\n```', footer+'\n下文', '正文\n'+footer[:-1]):
            self.assertEqual(read(user, msg('final_answer', text))['msgs'][-1]['text'], text)
        quoted = dict(user, content=[dict(type='input_text',text='用户引用\n'+footer)])
        self.assertEqual(read(quoted)['msgs'][0]['text'], '用户引用\n'+footer)

    def test_windows(self):
        weekly = dict(window_minutes=10080, used_percent=0, resets_at=1900000000)
        five = dict(window_minutes=300, used_percent=13)
        self.assertEqual(talk.codex_windows(None),[])
        self.assertEqual(talk.codex_windows(dict(primary=weekly))[0][1]['used_percentage'],0)
        data=read(dict(type='token_count', rate_limits=dict(primary=five,secondary=weekly)),
                  dict(type='token_count', rate_limits=None))
        self.assertEqual([w[0] for w in data['windows']],['5小时','本周'])
        self.assertEqual(talk.codex_windows(dict(limit_id='other',primary=weekly)),[])
    def test_progress(self):
        steps=[user,msg('commentary','one'),msg('commentary','two')]
        self.assertEqual(read(*steps)['msgs'][-1]['text'],'one\n\ntwo')
        answer=read(*steps,msg('final_answer','end'))['msgs'][-1]
        self.assertEqual((answer['text'],answer['progress']),('end','one\n\ntwo'))
        self.assertEqual(read(user,msg(None,'old'))['msgs'][-1]['text'],'old')
    def test_question(self):
        self.assertEqual(read(user,question)['question']['options'],['A','B'])
        done = [user,question,msg('final_answer','done'),dict(type='task_complete')]
        self.assertEqual(read(*done)['question']['id'],'q1')
        for extra in (dict(type="task_started"), dict(type="user_message"),
                      dict(type="user_message", message="<hc>任务结束</hc>"),
                      dict(type="message", role="user", content=[dict(type="input_text",text='<hc from="t1">回报</hc>')])):
            self.assertEqual(read(*done, extra)["question"]["id"], "q1")
        for end in (user,dict(type='turn_aborted'),dict(type='user_message',message='我选第1项：A')):
            self.assertIsNone(read(*done,end)['question'])
            self.assertIsNone(read(user,question,end)['question'])
        self.assertIsNone(talk.codex_question(dict(arguments='bad')))

    def test_decision_keeps_proposal_question_and_options_in_history(self):
        proposal = "拟加入的条文\n\n> 操作电脑时优先使用自带能力。"
        events = [user, msg("commentary", "正在查重"), msg("commentary", proposal), question]
        for tail in ([], [msg("final_answer","等你拍板")], [dict(type="turn_aborted")],
                     [msg("final_answer","等你拍板"), user]):
            data = read(*events, *tail)
            answer = data["msgs"][1]
            text = answer["text"]
            self.assertEqual(text.count(proposal), 1)
            self.assertIn("Pick", text)
            self.assertIn("1. A", text)
            self.assertIn("2. B", text)
            self.assertEqual(answer["progress"], "正在查重")
            self.assertEqual(data["question"] is None, bool(tail and tail[-1] in [user,dict(type="turn_aborted")]))
            self.assertEqual(data["msgs"], read(*events,*tail)["msgs"])

    def test_question_history_does_not_reopen_or_duplicate_cards(self):
        q2 = dict(question, call_id="q2", arguments=json.dumps({"questions":[{"title":"Next","options":["C","D"]}]}))
        result = read(user, question, question, q2, msg("final_answer","完成"))
        self.assertEqual(result["msgs"][1]["text"].count("Pick"),1)
        self.assertIn("Next",result["msgs"][1]["text"])
        self.assertEqual(result["question"]["id"],"q2")
        self.assertIsNone(read(user,question,q2,user)["question"])

    def test_structured_reply_only_closes_its_question(self):
        def reply(call):
            rows = [{"questionItemId":json.dumps(["request_user_input_async",call,0]),"answer":"A"}]
            text = "<send_user_message_question_reply>"+json.dumps(rows)+"</send_user_message_question_reply>"
            return dict(user,content=[dict(type="input_text",text=text)])
        self.assertEqual(read(user,question,reply("other"))["question"]["id"],"q1")
        result = read(user,question,reply("q1"),dict(type="task_complete"))
        self.assertIsNone(result["question"])
        self.assertEqual(result["resolvedQuestion"],"q1")
        self.assertEqual(read(user,question,reply("q1"),dict(question,call_id="q2"))["question"]["id"],"q2")

    def test_grouped_questions(self):
        items = [dict(title=t, options=["甲", "乙"]) for t in ["仓库", "会话", "盘点"]]
        event = dict(question, arguments=json.dumps(dict(questions=items)))
        result = read(user, event, event, msg("final_answer", "等待"))
        self.assertEqual(result["question"]["questions"], items)
        for item in items:
            self.assertEqual(result["msgs"][1]["text"].count(item["title"]), 1)
        for end in [user, dict(type="turn_aborted")]:
            self.assertIsNone(read(user, event, end)["question"])
        items[1]["options"] = []
        self.assertIsNone(talk.codex_question(dict(question, arguments=json.dumps(dict(questions=items)))))

    def test_guessed_history_does_not_create_card(self):
        raw = "\n".join(json.dumps(dict(type="response_item",payload=x)) for x in [user,question])
        with patch.object(talk,"codex_open_records",return_value=[]), patch.object(talk,"codex_file_of",return_value="guess"), patch.object(talk,"_codex_read",return_value=raw):
            self.assertIsNone(talk.run_codex(1,"/tmp",card_only=True)["question"])
            self.assertEqual(talk.run_codex(1,"/tmp",card_only=True,exact_file="guess")["question"]["id"],"q1")

    def test_question_file_ownership(self):
        meta = {"main":{"id":"m"}, "kid":{"source":{"subagent":{}}},
                "side":{"thread_source":"tui_side_chat"}, "other":{"id":"o"}}
        with patch.object(talk,"_codex_meta",side_effect=lambda f: meta[f[8:]]), patch.object(talk,"run_codex",return_value={"question":"valid"}):
            for files,ok in [(["main","main","kid"],True),(["main","side"],False),(["other","main"],False),([],False)]:
                with patch.object(talk,"_open_files",return_value=["rollout-"+x for x in files]):
                    self.assertEqual(talk.codex_target(1,True)=="valid",ok)

    def test_plan_survives_followup(self):
        a = read(user,msg("final_answer","群任务清单\n- [x] 一\n- [ ] 二"),dict(type="task_started"),user)
        self.assertEqual(a["plan"]["done"],1)
        b = read(user,msg("final_answer","群任务清单\n- [x] 一"),dict(type="task_started"))
        self.assertIsNone(b["plan"])

    def test_side_archive_checks_selection_before_enter(self):
        calls = []
        meta = {"main":{"id":"parent"}, "child":{"source":{"subagent":{}}},
                "side":{"id":"s","thread_source":"tui_side_chat","forked_from_id":"parent"}}
        def opened(*args):
            paths = ["main", "child"]
            if calls and calls[-1] != "enter":
                paths.append("side")
            return ["rollout-" + p for p in paths]
        def hc(argv, **kwargs):
            if argv[1] == "get":
                return json.dumps({"state":"live","foreground":{"pid":42},
                                   "status":{"app":"codex","state":"done"}})
            if argv[1] == "read":
                if calls[-1] == "right" and switched:
                    return "main"
                if calls[-1] in ("ctrl+c","right"):
                    return "This will remove it from Side chats. Cancel Archive Enter confirm"
                return "Side from main thread · ⌃c to archive · Ask a follow-up question"
            calls.append(argv[-1])
            return ""
        for switched in (False,True):
            calls.clear()
            with patch.dict("os.environ",{"HC_TERMINAL_ID":""}), patch("time.sleep"), \
                 patch.object(talk,"_codex_meta",side_effect=lambda f:meta[f[8:]]), \
                 patch.object(talk,"_open_files",side_effect=opened), \
                 patch.object(talk,"codex_side_answer",return_value="answer"), \
                 patch.object(talk.subprocess,"check_output",side_effect=hc):
                result = talk.btw_codex("t1","42","question")
            self.assertEqual(result["text"],"answer")
            self.assertEqual(calls.count("enter"),0 if switched else 1)
            self.assertEqual("warning" in result,switched)

    def test_side_separation(self):
        primary = ("main", {"id": "parent"})
        side = ("side", {"id": "child", "forked_from_id": "parent",
                         "thread_source": "tui_side_chat", "attached_thread": True})
        self.assertEqual(talk.codex_primary_files(1, [side, primary]), ["main"])
        self.assertEqual(talk.codex_primary_files(1, [side]), [])

    def test_split_side_close_verified_keys(self):
        main = ("parent", {"id":"p"})
        side = ("child", {"id":"s","thread_source":"tui_side_chat","forked_from_id":"p"})
        header = "main │ 解释时间… ×     +  ›\n"
        focused = header + "      │› Ask a follow-up question\n      │ ← for agents · ? for shortcuts"
        left = header + "›     │\n? for shortcuts · ⌃/ for side │"
        dialog = "This will remove it from Side chats. Archive “时间”? Cancel Archive Enter confirm"
        self.assertEqual(talk.codex_side_screen(left),"main")
        self.assertEqual(talk.codex_side_screen(focused),"focused")
        self.assertEqual(talk.codex_side_screen("› Ask a follow-up question\n? for shortcuts"),"")
        for mode in ("auto","manual","wrong","unfinished","changed","draft","lost","busy","stillOpen","noFocus"):
            with self.subTest(mode=mode):
                keys = []
                def records(*args):
                    if keys and keys[-1]==["enter"] and mode!="stillOpen":
                        return [main]
                    if keys and mode=="changed":
                        return [main,("other",{**side[1],"id":"new"})]
                    return [main,side]
                def hc(argv,**kw):
                    if argv[1]=="get":
                        return json.dumps({"state":"live","address":"t1","foreground":{"pid":42},
                                           "status":{"app":"codex","state":"working" if mode=="busy" else "idle"}})
                    if argv[1]=="read":
                        if keys and keys[-1] == ["right"] and mode=="lost":
                            return "returned to main"
                        if keys and keys[-1] in (["ctrl+c"],["right"]):
                            return dialog
                        if mode=="noFocus" or (mode=="manual" and not keys):
                            return left
                        return focused.replace("Ask a follow-up question","draft") if mode=="draft" else focused
                    self.assertEqual(argv[1],"keys")
                    keys.append(argv[3:])
                    return ""
                with patch.dict("os.environ",{"HC_TERMINAL_ID":""}), patch("time.sleep"), \
                     patch.object(talk,"codex_open_records",side_effect=records), \
                     patch.object(talk,"codex_side_answer",return_value="" if mode=="unfinished" else "answer"), \
                     patch.object(talk.subprocess,"check_output",side_effect=hc):
                    result=talk.close_codex_side("t1","42","old" if mode=="wrong" else "s",
                                                 opened=("p","child","s") if mode=="auto" else None)
                self.assertEqual(result["ok"],mode in ("auto","manual"))
                expected=[["ctrl+c"],["right"],["enter"]]
                self.assertEqual(keys,{"auto":expected,"manual":[["ctrl+x","right"],*expected],
                    "noFocus":[["ctrl+x","right"]],"changed":expected[:1],"lost":expected[:2],
                    "stillOpen":expected}.get(mode,[]))

    def test_numbered_archive_menu_and_working_parent(self):
        pair = [("main", {"id":"p"}), ("side", {"id":"s", "forked_from_id":"p", "thread_source":"tui_side_chat"})]
        menu = "Archive this session?\nThis will remove it from Side chats.\n› 1. No, don't archive\n2. Yes, archive\nenter select · esc back"
        yes = menu.replace("› 1.", "1.").replace("2. Yes", "› 2. Yes")
        for mode in ("resume","auto","stuck","lost"):
            keys = []
            def hc(argv, **kw):
                if argv[1] == "get":
                    return json.dumps(dict(state="live",foreground=dict(pid=42),status=dict(app="codex",state="working" if "enter" in keys else "idle")))
                if argv[1] == "read":
                    if not keys and mode == "auto":
                        return "main │ tab × +\n │› Ask a follow-up question\n │ ? for shortcuts"
                    if "down" not in keys or mode=="stuck":
                        return menu
                    return "" if mode=="lost" else yes
                keys.append(argv[-1])
                return ""
            with patch.dict("os.environ",{"HC_TERMINAL_ID":""}), patch("time.sleep"), \
                 patch.object(talk,"codex_open_records",side_effect=lambda pid:pair[:1] if "enter" in keys else pair), \
                 patch.object(talk,"codex_side_answer",return_value="answer"), patch.object(talk.subprocess,"check_output",side_effect=hc):
                result = talk.close_codex_side("t1", "42", "s", opened=("p","side","s") if mode=="auto" else None)
            self.assertEqual(result["ok"],mode in ("resume","auto"))
            self.assertEqual(keys, (["ctrl+c"] if mode=="auto" else []) + ["down"] + (["enter"] if result["ok"] else []))

    def test_open_side_is_not_a_changed_question(self):
        main=("m",{"id":"p"})
        side=("s",{"id":"s","thread_source":"tui_side_chat","forked_from_id":"p"})
        with patch.object(talk,"codex_open_records",return_value=[main,side]):
            self.assertEqual(talk.codex_target(1,True),{"sideOpen":True})
            self.assertFalse(talk.codex_target(1)["ready"])
        self.assertIsNone(talk.codex_side_pair([main,("s",{**side[1],"forked_from_id":"other"})]))
        self.assertIsNone(talk.codex_side_pair([main,side,side]))

    def test_side_answer_requires_matching_completed_turn(self):
        events = [dict(type="response_item", payload=x) for x in
                  [user, msg("commentary", "working"), msg("final_answer", "answer")]]
        def result(question):
            with patch.object(talk, "_codex_read", return_value="\n".join(map(json.dumps, events))):
                return talk.codex_side_answer("side", question)
        self.assertEqual(result("test"), "")
        events.append(dict(type="event_msg", payload=dict(type="task_complete")))
        self.assertEqual(result("other"), "")
        self.assertEqual(result("test"), "answer")
        events.append(dict(type="response_item",payload=user))
        self.assertEqual(result("test"), "")
        self.assertEqual(result(None), "")
        events.pop()
        footer = ("<oai-mem-citation><citation_entries>MEMORY.md:1-2|note=[demo]</citation_entries>"
                  "<rollout_ids>abc</rollout_ids></oai-mem-citation>")
        for body, shown in [("回答"+footer,"回答"), ("回答\n"+footer,"回答"),
                            ("示例"+footer+"下文","示例"+footer+"下文")]:
            events[2]["payload"] = msg("final_answer", body)
            self.assertEqual(result("test"), shown)

class ServerTranscript(unittest.TestCase):
    def test_live_first_turn_and_shared_directory(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(talk.os.environ, HOME=tmp):
            root = Path(tmp)/".codex"
            folder = root/"sessions/2026/01/01"
            folder.mkdir(parents=True)
            logs = root/"log/tui"
            logs.mkdir(parents=True)
            cwd = str(Path(tmp)/"中文 项目")
            db = sqlite3.connect(root/"state_5.sqlite")
            db.execute("create table threads(id, cwd, created_at_ms, first_user_message, thread_source, archived)")
            def create(i, prompt, second, offset_ms=2):
                sid = f"01234567-89ab-cdef-0123-{i:012d}"
                path = folder/f"rollout-test-{sid}.jsonl"
                log = logs/f"{sid}.1.log"
                log.write_text(f"2026-01-01T00:00:{second:02d}.000Z INFO tui startup initial frame scheduled duration_ms=5\n")
                db.execute("insert into threads values(?,?,?,?,?,0)",
                           (sid,cwd,1767225600000+second*1000+offset_ms,prompt,"user"))
                db.commit()
                path.write_text(json.dumps(dict(type="session_meta",payload=dict(
                    id=sid,cwd=cwd,originator="codex-tui",thread_source="user")))+"\n")
                append(path,dict(type="message",role="user",content=[dict(type="input_text",text=prompt)]))
                return path,log
            def append(path,payload):
                with path.open("a") as stream:
                    print(json.dumps(dict(type="response_item",payload=payload)),file=stream)
            def view(log,prompt):
                args=["codex","-m","example","-s","workspace-write","-a","never",prompt]
                argv=["talk.py","codex","42",cwd,"1767225600000",json.dumps([args,args]),""]
                with patch.object(talk.subprocess,"check_output",return_value=f"p42\nn{log}\n"), \
                     patch.object(sys,"argv",argv), patch("sys.stdout",new_callable=io.StringIO) as out:
                    talk.main()
                    return json.loads(out.getvalue())
            a,log = create(1,"alpha",15)
            b,other = create(2,"beta",15)
            before = view(log,"alpha")
            self.assertEqual([m["text"] for m in before["msgs"]],["alpha"])
            append(a,msg("commentary","running"))
            after = view(log,"alpha")
            self.assertNotEqual(before["stamp"],after["stamp"])
            self.assertEqual(after["msgs"][-1]["text"],"running")
            self.assertEqual(view(other,"beta")["msgs"][0]["text"],"beta")
            _,later = create(3,"alpha",25)
            self.assertEqual(len(view(later,"alpha")["msgs"]),1)
            for i, (second, offset, expected) in enumerate([
                (15, -1, True), (15, -450, True), (15, -1000, True),
                (15, -1001, False), (15, 1001, False), (0, -1, False),
            ], start=5):
                with self.subTest(second=second, offset_ms=offset):
                    prompt = f"case-{i}"
                    _, case_log = create(i, prompt, second, offset)
                    self.assertEqual(bool(view(case_log, prompt)["msgs"]), expected)
            # 同一首句在首帧前后各命中一次，不能选其中任何一条。
            create(4,"alpha",15,-1)
            db.close()
            self.assertEqual(view(log,"alpha")["msgs"],[])
            self.assertEqual(view(log,"unknown")["msgs"],[])


class IdleCodexTarget(unittest.TestCase):
    sid = "01234567-89ab-cdef-0123-123456789abc"

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)/".codex/sessions"
        folder = self.root/"2026/12/15"
        folder.mkdir(parents=True)
        self.path = folder/f"rollout-2026-12-15T12-00-00-{self.sid}.jsonl"
        for target in (patch.object(talk,"codex_sessions_root",return_value=str(self.root)),
                       patch.object(talk,"_codex_read",side_effect=AssertionError("不能读取会话正文"))):
            target.start()
            self.addCleanup(target.stop)

    def write(self, **fields):
        meta = {"type":"session_meta","payload":{"id":self.sid,"source":"cli",**fields}}
        self.path.write_bytes((json.dumps(meta)+"\n").encode()+b"\xff\xfe\n")

    def check(self, *opened, pid="42", sid=None):
        files = "p42\nn/tmp/other\n"+"".join(f"n{p}\n" for p in opened)
        with patch.object(talk.subprocess, "check_output", return_value=files):
            return talk.codex_target("42",False,self.sid if sid is None else sid,pid)

    def test_new_window_never_borrows_project_history(self):
        item = dict(addr="new",kind="codex",pid="42",cwd="/project",hintPid="42")
        with patch.object(talk,"codex_open_records",return_value=[]):
            self.write(cwd="/project")
            self.assertEqual(talk.run_codex("42","/project")["msgs"], [])
            self.assertEqual(talk.sessions_batch([item]), {"new":""})
            item["hint"] = self.sid
            self.assertEqual(talk.sessions_batch([item]), {"new":self.sid})
            self.assertEqual(talk.sessions_batch([dict(item,hintPid="41")]), {"new":""})
            self.write(cwd="/project",thread_source="subagent")
            self.assertEqual(talk.run_codex("42","/project",sid=self.sid)["msgs"], [])
            self.assertEqual(talk.sessions_batch([item]), {"new":""})

    def test_idle_unique_main_and_fresh_untagged(self):
        self.write()
        self.assertEqual(self.check(),{"ready":True,"sideOpen":False,"fromLabel":True})
        self.assertTrue(self.check(sid="",pid="")["empty"])
        with patch.object(talk, "_open_files", return_value=[]):
            self.assertIsNone(talk.codex_target("42",True,self.sid,"42"))

    def test_zstd_only_first_line(self):
        self.write()
        payload=self.path.read_bytes()
        try:
            from compression import zstd
            compressed=zstd.compress(payload)
        except ImportError:
            if not shutil.which("zstd"):
                self.skipTest("zstd unavailable")
            compressed=subprocess.check_output(["zstd","-c"],input=payload)
        self.path.unlink()
        self.path.with_suffix(".jsonl.zst").write_bytes(compressed)
        self.assertTrue(self.check()["ready"])

    def test_mismatch_duplicate_missing_or_wrong_header(self):
        self.assertFalse(self.check()["ready"])
        self.write()
        for labels in (dict(pid="43"),dict(pid=""),dict(sid=""),dict(sid="*")):
            self.assertFalse(self.check(**labels)["ready"])
            self.assertFalse(self.check(**labels)["empty"])
        duplicate=self.path.with_suffix(".jsonl.zst")
        duplicate.touch()
        self.assertFalse(self.check()["ready"])
        duplicate.unlink()
        self.write(id="other")
        self.assertFalse(self.check()["ready"])
        for bad in ("bad",json.dumps({"type":"response_item","payload":{"id":self.sid}})):
            self.path.write_text(bad)
            self.assertFalse(self.check()["ready"])

    def test_attached_side_subagent_and_live_conflicts(self):
        for fields in (dict(thread_source="tui_side_chat"),dict(attached_thread=True),
                       dict(source={"subagent":{}}),dict(thread_source="subagent")):
            self.write(**fields)
            self.assertFalse(self.check()["ready"])
        self.write()
        other=self.path.with_name("rollout-other.jsonl")
        for fields in ({"thread_source":"tui_side_chat"},{"source":{"subagent":{}}},{"id":"other"}):
            other.write_text(json.dumps(dict(type="session_meta",payload=fields)))
            result=self.check(other)
            self.assertFalse(result["ready"])
            self.assertFalse(result["empty"])
            if "source" not in fields:
                self.assertFalse(self.check(self.path,other)["ready"])
        self.assertTrue(self.check(self.path)["ready"])

    def test_main_with_multiple_subagents_but_not_a_side_chat(self):
        self.write()
        paths = [self.path]
        for i, fields in enumerate([{"thread_source":"subagent"}, {"source":{"subagent":{"thread_spawn":{}}}},
                                    {"source":"subagent","attached_thread":True}]):
            child = self.path.with_name(f"rollout-child-{i}.jsonl")
            child.write_text(json.dumps(dict(type="session_meta",payload={"id":str(i),**fields})))
            paths.append(child)
        self.assertTrue(self.check(*paths)["ready"])
        self.assertFalse(self.check(*paths[1:])["ready"])
        side=self.path.with_name("rollout-side.jsonl")
        side.write_text(json.dumps(dict(type="session_meta",payload={"id":"s","thread_source":"tui_side_chat",
                                                                    "forked_from_id":self.sid})))
        result=self.check(*paths,side)
        self.assertTrue(result["sideOpen"])
        self.assertFalse(result["ready"])

    def test_failed_lsof_is_not_a_verified_empty_list(self):
        self.write()
        for result in ({"side_effect":OSError()},{"return_value":"p43\n"},{"return_value":""}):
            with patch.object(talk.subprocess,"check_output",**result):
                r=talk.codex_target("42",False,self.sid,"42")
                self.assertFalse(r["ready"] or r["empty"])


if __name__=='__main__':
    unittest.main()
