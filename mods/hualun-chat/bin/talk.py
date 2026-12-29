# 把 Claude 或 Antigravity(Gemini) 对话记录整理成聊天消息 JSON（最近 30 轮）：[{who: me|ai, t: "09:05", text, tools}]
# 用法：
#   talk.py claude <session_id>            （或兼容旧写法：talk.py <session_id>）
#   talk.py agy <pid> <cwd> [created_ms]   读取 Antigravity 对话记录 + 标题
#   talk.py agy-title <pid> <cwd> [created_ms]  只取 Antigravity 自动生成的对话标题
#   talk.py agy|codex|pi <pid> <cwd> [created_ms] [argv_json] [session]  读记录；启动参数里的会话号 / 侧栏贴的会话号优先
#   talk.py sids '<json: [{addr, kind, pid, cwd, cms, argv, hint}]>'  侧栏一次查全部终端的会话号（互相排除，不串台）
#   talk.py btw-pi <pid> <cwd> <created_ms> <argv_json> <session> <问题>  Pi 顺便问（分叉到临时目录问完即删）
#   talk.py sid agy|codex|pi <pid> <cwd> [created_ms] [argv_json] [session]  只查这个对话的会话号（侧栏休眠、归档、复活用）
import json, re, sys, glob, os, sqlite3, subprocess, hashlib, shutil
from datetime import datetime
from urllib.parse import unquote
from zoneinfo import ZoneInfo


def _hq_data():
    """Hualun QQ2007 的数据文件夹：先看指针 ~/.config/herdr-app/hualun-qq2007.json 里的 dataDir，没有就用旧位置 ~/.claude/herdr-quota。"""
    import json as _j, os as _o
    try:
        with open(_o.path.expanduser("~/.config/herdr-app/hualun-qq2007.json"), encoding="utf-8") as fh:
            d = _j.load(fh).get("dataDir")
        if isinstance(d, str) and d.startswith("~/"):
            d = _o.path.expanduser("~") + d[1:]
        if isinstance(d, str) and d.startswith("/"):
            return d.rstrip("/") or "/"
    except Exception:
        pass
    return _o.path.expanduser("~/.claude/herdr-quota")


HQ_DATA = _hq_data()

def _call_name():
    # 用户称呼：<数据文件夹>/profile.json 的 callName，没填默认「你」
    try:
        with open(os.path.join(HQ_DATA, "profile.json"), encoding="utf-8") as fh:
            v = str(json.load(fh).get("callName") or "").strip()
            return v or "你"
    except Exception:
        return "你"

CALL_NAME = _call_name()
BJ = ZoneInfo("Asia/Shanghai")
UUID_RE = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.I)
IMG_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif"}
VID_EXTS = {".mp4", ".mov", ".mkv", ".webm"}
AUD_EXTS = {".wav", ".mp3", ".m4a", ".aac", ".ogg", ".flac"}
_MEDIA_EXT_PAT = r"png|jpe?g|webp|gif|mp4|mov|mkv|webm|wav|mp3|m4a|aac|ogg|flac"
MEDIA_QUICK_RE = re.compile(rf"\.(?:{_MEDIA_EXT_PAT})\b", re.I)
MEDIA_PATTERNS = [
    re.compile(rf"file://([^)\s\"'<>]+?\.(?:{_MEDIA_EXT_PAT}))", re.I),
    re.compile(rf"\]\(((?:/|~/)[^)\n]+?\.(?:{_MEDIA_EXT_PAT}))\)", re.I),
    re.compile(rf"`((?:/|~/)[^`\n]+?\.(?:{_MEDIA_EXT_PAT}))`", re.I),
    re.compile(rf"^\[(?:图片|视频|音频)\]\s+(.+?\.(?:{_MEDIA_EXT_PAT}))\s*$", re.I | re.M),
    re.compile(rf"((?:/|~/)[^\n\"'<>`()\[\]]+?\.(?:{_MEDIA_EXT_PAT}))", re.I),
]
THUMBS_DIR = os.path.expanduser("~/.config/herdr-app/mods/hualun-chat/thumbs")

def find_ffmpeg():
    for cand in (shutil.which("ffmpeg"), "/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"):
        if cand and os.path.isfile(cand):
            return cand
    return None

def make_thumb(path, kind):
    try:
        st = os.stat(path)
        key = hashlib.md5(f"{path}:{int(st.st_mtime)}:{st.st_size}".encode("utf-8", "ignore")).hexdigest()[:14]
        os.makedirs(THUMBS_DIR, exist_ok=True)
        name = f"{key}.png"
        dst = os.path.join(THUMBS_DIR, name)
        rel = f"mods/hualun-chat/thumbs/{name}"
        if os.path.isfile(dst) and os.path.getsize(dst) > 0:
            return rel
        if kind == "image":
            sips = shutil.which("sips") or ("/usr/bin/sips" if os.path.isfile("/usr/bin/sips") else None)
            if sips:
                subprocess.run([sips, "-s", "format", "png", "-Z", "320", path, "--out", dst],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=5)
                if os.path.isfile(dst) and os.path.getsize(dst) > 0:
                    return rel
            ff = find_ffmpeg()
            if ff:
                subprocess.run([ff, "-y", "-i", path, "-vframes", "1", "-vf", "scale='min(320,iw)':-2", dst],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=6)
                if os.path.isfile(dst) and os.path.getsize(dst) > 0:
                    return rel
        else:
            ff = find_ffmpeg()
            if ff:
                for ss in ("0.5", "0"):
                    subprocess.run([ff, "-y", "-ss", ss, "-i", path, "-vframes", "1", "-vf", "scale='min(360,iw)':-2", dst],
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=8)
                    if os.path.isfile(dst) and os.path.getsize(dst) > 0:
                        return rel
    except Exception:
        pass
    return ""

def extract_media(text):
    if not text or not MEDIA_QUICK_RE.search(text):
        return []
    found = []
    seen = set()
    for pat in MEDIA_PATTERNS:
        for m in pat.finditer(text):
            raw = unquote(m.group(1)).strip()
            p = os.path.normpath(os.path.expanduser(raw))
            if p in seen or not os.path.isfile(p):
                continue
            ext = os.path.splitext(p)[1].lower()
            kind = "image" if ext in IMG_EXTS else ("video" if ext in VID_EXTS else ("audio" if ext in AUD_EXTS else ""))
            if not kind:
                continue
            seen.add(p)
            thumb = "" if kind == "audio" else make_thumb(p, kind)
            found.append({"kind": kind, "file": p, "name": os.path.basename(p), "thumb": thumb})
            if len(found) >= 6:
                return found
    return found

def attach_media(msgs):
    for m in msgs:
        txt = m.get("text") or ""
        if isinstance(txt, str) and txt:
            med = extract_media(txt)
            if med:
                m["media"] = med
    return msgs

def hm(ts):
    if not ts:
        return ""
    try:
        if isinstance(ts, (int, float)) or (isinstance(ts, str) and ts.strip().isdigit()):
            v = float(ts)
            if v > 1e11:
                v /= 1000.0
            return datetime.fromtimestamp(v, tz=BJ).strftime("%H:%M")
        return datetime.fromisoformat(str(ts).replace("Z", "+00:00")).astimezone(BJ).strftime("%H:%M")
    except Exception:
        return ""

def tool_label(name):
    n = str(name or "").lower()
    if any(k in n for k in ("run_command", "bash", "exec", "shell", "terminal")): return "执行命令"
    if any(k in n for k in ("read_file", "read", "view", "grep", "glob", "find", "list")): return "查看文件"
    if any(k in n for k in ("edit_file", "write_file", "edit", "write", "replace")): return "修改代码"
    if any(k in n for k in ("search_web", "web", "browser", "fetch")): return "上网查找资料"
    if any(k in n for k in ("image", "shot", "screenshot")): return "处理图片"
    if any(k in n for k in ("subagent", "agent", "workflow")): return "派子助手干活"
    if "update_steps" in n: return "整理任务清单"
    return f"调用 {name}" if name else "思考回复"

def doing_of(name, inp):
    if name == "AskUserQuestion":
        parts = []
        for q in (inp.get("questions") or [])[:2]:
            parts.append(f"问你「{q.get('question', '')}」")
        return "；".join(parts) or "问你一个问题"
    desc = inp.get("description") or inp.get("file_path") or inp.get("command") or inp.get("prompt") or ""
    return tool_label(name) + (f"：{str(desc)[:120]}" if desc else "")

_NICK = {}
def relay_nick(attr):
    """<hc from="t70 f_clip_02_5330_1"> → 那个 Bot 的 QQ 昵称；查不到就用 Bot 编号"""
    parts = attr.split()
    addr, bid = (parts + ["", ""])[:2]
    if attr in _NICK:
        return _NICK[attr]
    name = title = ""
    try:
        g = json.loads(subprocess.run(["hc", "get", addr, "--json"], capture_output=True, text=True, timeout=3).stdout)
        name = (g.get("labels") or {}).get("qq.nick", "")
        title = re.sub(r"^[^\w\u4e00-\u9fff]+", "", str(g.get("title") or "")).strip()
    except Exception:
        pass
    if not name:
        try:
            fr = json.load(open(os.path.join(HQ_DATA, "friends.json"), encoding="utf-8"))
            fr = fr if isinstance(fr, list) else fr.get("friends", [])
            name = next((f.get("name", "") for f in fr if bid.startswith(f.get("id", "\0") + "_") or bid == f.get("id")), "")
        except Exception:
            pass
    _NICK[attr] = name or (f"另一个对话（{title}）" if title else "") or bid or "另一个对话"
    return _NICK[attr]

RELAY_ONE = re.compile(r'<hc\s+from="([^"]*)"[^>]*>([\s\S]*?)(?:</hc>|$)')
def tidy_relay(q):
    """把成员经 hc 转来的汇报去掉标签，返回 (正文, 发送者昵称或空)"""
    hits = RELAY_ONE.findall(q)
    if not hits:
        return q, ""
    rest = RELAY_ONE.sub("", q).strip()
    if len(hits) == 1 and not rest:
        return hits[0][1].strip(), relay_nick(hits[0][0])
    lines = [f"{relay_nick(a)}：{b.strip()}" for a, b in hits]
    return "\n".join(lines + ([rest] if rest else [])), "成员汇报"

def is_boot_persona(q):
    """开 Bot 时由插件自动注入的开场人设消息（Gemini/Codex 没有系统提示词参数时走首条消息注入）。"""
    s = (q or "").strip()
    return bool(re.match(r"你现在的固定身份是", s) and ("【Herdr 对话口吻】" in s or "请先简短用你的身份跟我打个招呼" in s))

SYS_TAGS = re.compile(r"<(system-reminder|task-notification|agent-message|teammate-message|command-[a-z]+|local-command-[a-z]+)[^>]*>[\s\S]*?</\1>")
def clean_user(q):
    """用户这一侧要显示的话：去掉终端/系统塞进来的标签。返回 (正文, 发送者)；正文为空就整条不显示。"""
    q = SYS_TAGS.sub("", q or "").strip()
    if re.match(r"\s*<(agent-message|teammate-message)\b", q):  # 子代理回报是系统塞进来的，不是用户说的
        return "", ""
    q = re.sub(r"<hc>[\s\S]*?(?:</hc>|$)", "", q).strip()  # 不带发送者的 <hc> 是 Herdr 系统通知（某对话卡住了等），终端里看
    q = re.sub(r"</?pasted_content\b[^>]*>", "", q).strip()  # 粘贴块的包装标签，只留内容
    q, relay_from = tidy_relay(q)
    if re.match(r"\s*你现在的固定身份是", q) and (relay_from or is_boot_persona(q)):  # 开 Bot 时塞进去的人设（转发的或直接注入的），不是对话
        return "", ""
    return q, relay_from

def to_ts(ts):
    if not ts:
        return 0.0
    try:
        if isinstance(ts, (int, float)) or (isinstance(ts, str) and ts.strip().isdigit()):
            v = float(ts)
            return v / 1000.0 if v > 1e11 else v
        return datetime.fromisoformat(str(ts).replace("Z", "+00:00")).timestamp()
    except Exception:
        return 0.0

# 停下来问用户/等拍板的工具：同轮附带的正文是拍板依据，不能当普通调工具前的碎碎念滤掉
USER_PROMPT_TOOLS = {"AskUserQuestion", "ask_question", "ExitPlanMode", "notify_user"}

# 聊天窗单条消息展示上限（不影响实际发给 AI 的完整内容）；真超过时在末尾标明，不再静默截断
USER_MSG_MAX = 20000
AI_MSG_MAX = 20000

class SwitchMedia(Exception):
    pass


def check_switch_media(parts):
    for part in parts if isinstance(parts, list) else []:
        if isinstance(part, dict) and part.get("type") in (
                "image", "input_image", "image_url", "document", "input_file", "file", "audio", "input_audio", "video"):
            raise SwitchMedia()


def clip_msg(text, limit, is_user=False):
    if len(text) <= limit:
        return text
    tip = (
        f"\n\n……（共 {len(text)} 字，已完整发给 AI，仅折叠后半段显示）"
        if is_user
        else f"\n\n……（共 {len(text)} 字，仅折叠后半段显示）"
    )
    return text[:limit] + tip

def run_claude(sid, full=False):
    files = glob.glob(os.path.expanduser(f"~/.claude/projects/*/{sid}.jsonl")) or glob.glob(os.path.expanduser(f"~/.claude-deepseek/projects/*/{sid}.jsonl"))  # 后者是 DeepSeek（deepseek-code）的记录
    if not files:
        return {"stamp": "", "msgs": [], "activity": ""}
    f = files[0]
    def text(c):
        if isinstance(c, str):
            return c
        return "\n\n".join(x.get("text", "") for x in (c or []) if x.get("type") == "text")
    panel = TaskPanel()
    rounds = []
    last_tool = ""
    last_doing = ""  # 最近一次工具调用的大白话说明（被打断时告诉用户它在干嘛）
    last_mid = ""    # 最近一段干活中途的话（不进聊天框，被打断时才拿出来）
    last_mid_id = ""  # 上面那段话属于哪条消息（同一条消息里随后出现提问工具时要补显示）
    with open(f, encoding="utf-8", errors="ignore") as fh:
        for line in fh:
            if '"type":"user"' not in line and '"type":"assistant"' not in line and '"type":"queued_command"' not in line:
                continue
            try:
                e = json.loads(line)
            except Exception:
                continue
            c = (e.get("message") or {}).get("content")
            if full:
                check_switch_media(c)
            if e.get("type") == "user":
                if e.get("isMeta") or e.get("isCompactSummary"):
                    continue
                if isinstance(c, list) and any(x.get("type") == "tool_result" for x in c):
                    continue
                q, relay_from = clean_user(text(c))
                if re.search(r"\[Request interrupted by user", q):  # Claude 内部英文提示，换成中文并说明打断时它在干嘛
                    q = re.sub(r"\[Request interrupted by user[^\]]*\]", "", q).strip()
                    if rounds and not full:
                        rounds[-1][1].pop("_mid", None)  # 下面的「它刚说到」会带上，不重复显示
                    q = q if full else ("（打断了）" + (f"\n它当时正在：{last_doing}" if last_doing else "") + (f"\n它刚说到：{last_mid[:300]}" if last_mid else "") + (f"\n{q}" if q else "")).strip()
                if not q or q.startswith("This session is being continued"):
                    continue
                last_tool = last_doing = last_mid = ""
                ts = to_ts(e.get("timestamp", ""))
                me = {"who": "me", "t": hm(e.get("timestamp", "")), "ts": ts, "text": q if full else clip_msg(q, USER_MSG_MAX, True)}
                if relay_from:
                    me.update({"sender": relay_from, "color": "#7a5af5", "relay": True})
                rounds.append([me, {"who": "ai", "t": "", "ts": ts + 0.01, "text": [], "tools": 0}])
            elif e.get("type") == "attachment":
                # Claude Code 在干活中途被插队（absorbed_mid_turn）的用户消息，会记成 attachment/queued_command 而不是普通 user
                att = e.get("attachment") or {}
                if att.get("type") == "queued_command" and att.get("commandMode", "prompt") == "prompt":
                    q, relay_from = clean_user(str(att.get("prompt") or ""))
                    if q:
                        last_tool = ""
                        raw_ts = att.get("timestamp") or e.get("timestamp", "")
                        ts = to_ts(raw_ts)
                        me = {"who": "me", "t": hm(raw_ts), "ts": ts, "text": q if full else clip_msg(q, USER_MSG_MAX, True)}
                        if relay_from:
                            me.update({"sender": relay_from, "color": "#7a5af5", "relay": True})
                        rounds.append([me, {"who": "ai", "t": "", "ts": ts + 0.01, "text": [], "tools": 0, "_inserted": True}])
                        last_mid = ""
            elif rounds:
                ai = rounds[-1][1]
                sr = (e.get("message") or {}).get("stop_reason")
                a = panel.text(text(c).strip(), e.get("timestamp"))
                # 只把最终回复（或同轮调提问/拍板工具时附带的说明）展示到聊天框；干活中的过程只记工具次数和当前动作。
                has_prompt_tool = isinstance(c, list) and any(
                    isinstance(x, dict) and x.get("type") == "tool_use" and x.get("name") in USER_PROMPT_TOOLS
                    for x in c
                )
                mid = (e.get("message") or {}).get("id") or ""
                # Claude Code 把同一条消息的各块分行写：正文一行、AskUserQuestion 下一行。
                # 正文那行单看像「干活中途的话」；等到同一条消息里出现提问工具，再把它补进聊天框。
                if has_prompt_tool and not a and last_mid and mid and mid == last_mid_id:
                    ai["text"].append(last_mid if full else clip_msg(last_mid, AI_MSG_MAX))
                    last_mid = ""
                if a and (sr != "tool_use" or has_prompt_tool):
                    ai["text"].append(a if full else clip_msg(a, AI_MSG_MAX))
                    ai.pop("_inserted", None)
                    last_mid = ""
                elif a and ai.pop("_inserted", False):
                    # 干活途中插队问的话，它答完会接着干活；这第一句就是回答，必须留在聊天框
                    ai["text"].append(a if full else clip_msg(a, AI_MSG_MAX))
                    last_mid = ""
                elif a:
                    last_mid, last_mid_id = a, mid
                    ai["_mid"] = a
                if not ai["t"]:
                    ai["t"] = hm(e.get("timestamp", ""))
                    t_ai = to_ts(e.get("timestamp", ""))
                    if t_ai:
                        ai["ts"] = t_ai
                if isinstance(c, list):
                    for x in c:
                        if x.get("type") == "tool_use":
                            ai["tools"] += 1
                            panel.tool(x, e.get("timestamp"))
                            last_tool = x.get("name", "")
                            last_doing = doing_of(last_tool, x.get("input") or {})
            if not full and len(rounds) > 80:
                rounds = rounds[-30:]
    msgs = []
    for me, ai in (rounds if full else rounds[-30:]):
        ai.pop("_inserted", None)
        mid = ai.pop("_mid", "")
        if mid and not ai["text"] and not full:  # 还没有正式回复：先显示它最近说的一句，正式回复出来后自动替换
            ai["text"].append(clip_msg(mid, AI_MSG_MAX))
        if me:
            msgs.append(me)
        if ai["text"] or ai["tools"]:
            ai["text"] = "\n\n".join(ai["text"])
            msgs.append(ai)
    native = None if full else native_progress(sid)
    if native:
        panel.accept(native, 0)
        panel.plan["native"] = True
    return {"stamp": str(os.path.getmtime(f)), "msgs": attach_media(msgs), "activity": tool_label(last_tool), **panel.fields()}

def agy_db_path():
    return os.path.expanduser("~/.gemini/antigravity-cli/conversation_summaries.db")

def agy_open_ids(pid):
    ids = set()
    for path in _open_files(pid, "/antigravity-cli/"):
        match = re.search(r"/antigravity-cli/(?:conversations|brain)/([0-9a-fA-F-]+)(?:[./]|$)", path)
        if match and UUID_RE.fullmatch(match[1]):
            ids.add(match[1])
    return ids

def find_agy_cid(pid, sid="", *, opened=None):
    # 只核对当前进程和明确绑定的会话。即使只有一份记录，也可能是子任务。
    if opened is None:
        opened = agy_open_ids(pid)
    candidates = opened or ({sid} if UUID_RE.fullmatch(sid or "") else set())
    if not candidates:
        return ""
    try:
        con = sqlite3.connect(f"file:{agy_db_path()}?mode=ro", uri=True, timeout=2)
        try:
            marks = ",".join("?" for _ in candidates)
            rows = con.execute(
                f"SELECT conversation_id, parent_conversation_id FROM conversation_summaries WHERE conversation_id IN ({marks})",
                tuple(candidates),
            ).fetchall()
        finally:
            con.close()
    except sqlite3.Error:
        return ""
    roots = {cid for cid, parent in rows if not (parent or "").strip()}
    if sid in roots:
        return sid
    if len(rows) == len(candidates) and len(roots) == 1:
        return next(iter(roots))
    return ""

def get_agy_title(cid):
    db = agy_db_path()
    if not cid or not os.path.exists(db):
        return ""
    try:
        con = sqlite3.connect(f"file:{db}?mode=ro", uri=True, timeout=2)
        row = con.execute("SELECT title FROM conversation_summaries WHERE conversation_id = ?", (cid,)).fetchone()
        con.close()
        return (row[0] or "").strip() if row else ""
    except Exception:
        return ""

def clean_agy_system_noise(raw):
    if not raw:
        return ""
    # 只剥离 Antigravity 真正的行级后台通知块（必须成对闭合），避免误伤正文里引用的标签字面量
    s = re.sub(
        r"(?m)(?:^\s*USER_MESSAGE_END\s*\n)?(?:^\s*The following is a <SYSTEM_MESSAGE>[^\n]*\n+)?^\s*<SYSTEM_MESSAGE>[\s\S]*?</SYSTEM_MESSAGE>\s*",
        "",
        raw,
    )
    s = re.sub(r"(?m)^\s*USER_MESSAGE_END\s*$", "", s)
    return s.strip()

def extract_agy_user_text(raw):
    if not raw:
        return ""
    m = re.search(r"<USER_REQUEST>\s*([\s\S]*?)\s*</USER_REQUEST>", raw)
    if m:
        return clean_agy_system_noise(m.group(1))
    cleaned = re.sub(r"<(ADDITIONAL_METADATA|USER_SETTINGS_CHANGE)>[\s\S]*?</\1>", "", raw)
    return clean_agy_system_noise(cleaned)

def has_cjk(s):
    return bool(re.search(r"[\u4e00-\u9fff]", s or ""))

def first_user_cn(f):
    if not os.path.exists(f):
        return ""
    try:
        with open(f, encoding="utf-8", errors="ignore") as fh:
            for line in fh:
                if '"USER_INPUT"' not in line:
                    continue
                e = json.loads(line)
                if e.get("type") == "USER_INPUT":
                    q = extract_agy_user_text(e.get("content", ""))
                    if q and not q.startswith("/") and not is_boot_persona(q):
                        first = q.splitlines()[0].strip()
                        first = re.sub(r"^(请|帮我|麻烦|你能|能不能|给我|把|一下)+", "", first).strip()
                        return first[:12]
    except Exception:
        pass
    return ""

def _agy_parse_arg(args, key):
    if not isinstance(args, dict) or key not in args:
        return None
    val = args.get(key)
    if isinstance(val, str):
        try:
            return json.loads(val)
        except Exception:
            return val
    return val

def _agy_prompt_fallback(tcs, artifacts):
    """Gemini 只写方案文档或直接弹拍板卡而未输出聊天正文时，兜底拼出方案摘要、文件路径与完整选项。"""
    parts = []
    for art_path, art_summary in artifacts:
        name = os.path.basename(art_path) if art_path else "方案文档"
        block = [f"📄 已生成方案文档：{name}"]
        if art_summary:
            block.append(f"摘要：{art_summary}")
        elif art_path and os.path.isfile(art_path):
            try:
                with open(art_path, encoding="utf-8", errors="ignore") as af:
                    preview = af.read(600).strip()
                if preview:
                    block.append(preview)
            except Exception:
                pass
        if art_path:
            block.append(art_path)
        parts.append("\n".join(block))
    for tc in tcs:
        if not isinstance(tc, dict):
            continue
        tname = tc.get("name") or ""
        if tname not in USER_PROMPT_TOOLS:
            continue
        args = tc.get("args") or {}
        if tname in ("ask_question", "AskUserQuestion"):
            qs = _agy_parse_arg(args, "questions")
            if isinstance(qs, list):
                for qobj in qs:
                    if not isinstance(qobj, dict):
                        continue
                    qtxt = str(qobj.get("question") or "").strip()
                    opts = qobj.get("options") or []
                    lines = []
                    if qtxt:
                        lines.append(f"❓ {qtxt}")
                    for idx, opt in enumerate(opts, 1):
                        if isinstance(opt, dict):
                            lbl = str(opt.get("label") or opt.get("text") or "").strip()
                            desc = str(opt.get("description") or "").strip()
                            otxt = f"{lbl} — {desc}" if lbl and desc else (lbl or desc)
                        else:
                            otxt = str(opt).strip()
                        if otxt:
                            lines.append(f"{idx}. {otxt}")
                    if lines:
                        parts.append("\n".join(lines))
        elif tname == "notify_user":
            msg = _agy_parse_arg(args, "Message")
            if isinstance(msg, str) and msg.strip():
                parts.append(msg.strip())
    return "\n\n".join(p for p in parts if p)

def run_agy(pid, cwd, created_ms=0, title_only=False, sid="", full=False):
    # 进程开着的会话优先（agy 里 /new 换了对话也跟得上），找不到再用启动参数 / 侧栏记下的会话号
    cid = find_agy_cid(pid, sid)
    if not cid:
        return {"stamp": "", "cid": "", "title": "", "msgs": []}
    title = get_agy_title(cid)
    # 优先读 transcript_full.jsonl，避免 compact 版把长回复截成 <truncated N bytes>
    log_dir = os.path.expanduser(f"~/.gemini/antigravity-cli/brain/{cid}/.system_generated/logs")
    f_full = os.path.join(log_dir, "transcript_full.jsonl")
    f_compact = os.path.join(log_dir, "transcript.jsonl")
    f = f_full if os.path.exists(f_full) else f_compact
    # 保证起名优先是中文：若数据库自动标题是纯英文，就从用户第一句中文消息提炼短标题
    if not title or not has_cjk(title):
        cn = first_user_cn(f)
        if cn and has_cjk(cn):
            title = cn
    if title_only:
        return {"cid": cid, "title": title}
    if not os.path.exists(f):
        return {"stamp": "", "cid": cid, "title": title, "msgs": []}
    panel = TaskPanel()
    rounds = []
    last_tool = ""
    round_artifacts = []
    awaiting_answer = False
    with open(f, encoding="utf-8", errors="ignore") as fh:
        for line in fh:
            if not awaiting_answer and '"USER_INPUT"' not in line and '"PLANNER_RESPONSE"' not in line:
                continue
            was_asked, awaiting_answer = awaiting_answer, False
            try:
                e = json.loads(line)
            except Exception:
                continue
            et = e.get("type")
            # ask_question 的选择和自由输入都记作 GENERIC。只接紧随提问的完成记录。
            if et == "PLANNER_RESPONSE":
                awaiting_answer = any(isinstance(tc, dict) and tc.get("name") == "ask_question"
                                      for tc in e.get("tool_calls") or [])
            elif was_asked and et == "GENERIC" and e.get("status") == "DONE":
                raw = e.get("content") or ""
                completed = re.search(r"(?m)^Completed At: (\S+)", raw)
                answer = re.search(r"(?m)^A1:[ \t]*", raw)
                if not completed or not answer or completed.end() >= answer.start():
                    continue
                parts = re.split(r"(?m)^A\d+:[ \t]*", raw[answer.start():])
                body = "\n".join(x.strip() for x in parts if x.strip())
                if not body:
                    continue
                et = "USER_INPUT"
                e = {"content": body, "created_at": completed.group(1)}
            if et == "USER_INPUT":
                raw_q = extract_agy_user_text(e.get("content", ""))
                # 开场人设（常被 hc 转发包一层 <hc from=...>）不显示，但要留这一轮，不然 AI 的第一条回复整条丢掉
                boot = is_boot_persona(raw_q) or bool(re.search(r"你现在的固定身份是", raw_q[:600]))
                q, relay_from = clean_user(raw_q)
                media = e.get("media") or []
                if full and media:
                    raise SwitchMedia()
                if media:
                    q = (q + f"\n[附带 {len(media)} 张图片]").strip()
                if not q and not boot:
                    continue
                last_tool = ""
                round_artifacts = []
                ts = to_ts(e.get("created_at", ""))
                me = None
                if q:
                    me = {"who": "me", "t": hm(e.get("created_at", "")), "ts": ts, "text": q if full else clip_msg(q, USER_MSG_MAX, True)}
                    if relay_from:
                        me.update({"sender": relay_from, "color": "#7a5af5", "relay": True})
                rounds.append([
                    me,
                    {"who": "ai", "t": "", "ts": ts + 0.01, "text": [], "tools": 0},
                ])
            elif et == "PLANNER_RESPONSE" and rounds:
                ai = rounds[-1][1]
                tcs = e.get("tool_calls") or []
                for tc in tcs:
                    if not isinstance(tc, dict):
                        continue
                    panel.tool(tc, e.get("created_at"))
                    if (tc.get("name") or "") in ("write_file", "edit_file"):
                        meta = _agy_parse_arg(tc.get("args"), "ArtifactMetadata")
                        apath = _agy_parse_arg(tc.get("args"), "Path")
                        if isinstance(meta, dict) and meta.get("UserFacing") is not False and isinstance(apath, str) and apath.strip():
                            ap = apath.strip()
                            summ = str(meta.get("Summary") or "").strip()
                            round_artifacts = [x for x in round_artifacts if x[0] != ap] + [(ap, summ)]
                c = panel.text(clean_agy_system_noise(e.get("content") or ""), e.get("created_at"))
                # 只把最终回复（或同轮调提问/拍板工具时附带的说明）展示到聊天框，滤掉调普通工具前的中间碎碎念。
                has_prompt_tool = any(isinstance(tc, dict) and (tc.get("name") or "") in USER_PROMPT_TOOLS for tc in tcs)
                if c and (not tcs or has_prompt_tool):
                    ai["text"].append(c if full else clip_msg(c, AI_MSG_MAX))
                elif not full and has_prompt_tool and not ai["text"]:
                    fb = _agy_prompt_fallback(tcs, round_artifacts)
                    if fb:
                        ai["text"].append(clip_msg(fb, AI_MSG_MAX))
                if not ai["t"]:
                    ai["t"] = hm(e.get("created_at", ""))
                    t_ai = to_ts(e.get("created_at", ""))
                    if t_ai:
                        ai["ts"] = t_ai
                ai["tools"] += len(tcs)
                if tcs:
                    last_tool = tcs[-1].get("name", "")
            if not full and len(rounds) > 80:
                rounds = rounds[-30:]
    msgs = []
    for me, ai in (rounds if full else rounds[-30:]):
        if me:
            msgs.append(me)
        if ai["text"] or ai["tools"]:
            ai["text"] = "\n\n".join(ai["text"])
            msgs.append(ai)
    return {"stamp": str(os.path.getmtime(f)), "cid": cid, "title": title, "msgs": attach_media(msgs), "activity": tool_label(last_tool), **panel.fields()}

# ---------- Codex ----------
# Codex 的会话记录在 ~/.codex/sessions/YYYY/MM/DD/rollout-<本地时间>-<id>.jsonl[.zst]。
# 新版本默认 zstd 压缩；解压优先用系统 zstd 命令，其次 Python 3.14+ 的 compression.zstd，
# 再其次 pip 的 zstandard。都没有就返回空（界面提示看终端），不影响别的功能。
CODEX_INJECT_PREFIXES = (
    "# AGENTS.md instructions", "# Files mentioned by the user:", "<user_instructions",
    "<environment_context", "<external_codex", "<turn_aborted", "<INSTRUCTIONS>",
)

def codex_sessions_root():
    return os.path.expanduser("~/.codex/sessions")

def _codex_read(path):
    """读 Codex 会话文件（可能是 zstd 压缩）。读不了返回 None。"""
    if path.endswith(".zst"):
        z = shutil.which("zstd")
        if z:
            try:
                r = subprocess.run([z, "-dc", path], capture_output=True, timeout=20)
                if r.returncode == 0:
                    return r.stdout.decode("utf-8", "ignore")
            except Exception:
                pass
        try:  # Python 3.14+
            from compression import zstd as _zstd
            with open(path, "rb") as fh:
                return _zstd.decompress(fh.read()).decode("utf-8", "ignore")
        except Exception:
            pass
        try:  # pip install zstandard
            import zstandard
            with open(path, "rb") as fh:
                return zstandard.ZstdDecompressor().decompress(fh.read()).decode("utf-8", "ignore")
        except Exception:
            return None
    try:
        with open(path, encoding="utf-8", errors="ignore") as fh:
            return fh.read()
    except Exception:
        return None

def _codex_header(path):
    """即使是压缩文件也只取首行，不调用读取正文的 _codex_read。"""
    limit = 2 * 1024 * 1024
    if not path.endswith(".zst"):
        with open(path, "rb") as stream:
            return stream.readline(limit)
    try:
        from compression import zstd
    except ImportError:
        try:
            import zstandard as zstd
        except ImportError:
            cmd = shutil.which("zstd") or "/opt/homebrew/bin/zstd"
            with subprocess.Popen([cmd, "-dc", "--", path], stdout=subprocess.PIPE,
                                  stderr=subprocess.DEVNULL) as proc:
                try:
                    return proc.stdout.readline(limit)
                finally:
                    if proc.poll() is None:
                        proc.kill()
    with zstd.open(path, "rb") as stream:
        return stream.readline(limit)


def _codex_meta(path):
    try:
        event = json.loads(_codex_header(path))
        meta = event.get("payload")
        if event.get("type") == "session_meta" and isinstance(meta, dict):
            return meta
    except Exception:
        pass
    return {}

def clean_codex_user(q):
    """Codex 会把 AGENTS.md 和一堆内部 XML 当 user 消息记下来，这些不显示。"""
    s = (q or "").strip()
    if not s:
        return "", ""
    for pre in CODEX_INJECT_PREFIXES:
        if s.startswith(pre):
            return "", ""
    if s.startswith("<") and re.match(r"^<[a-z_]+>[\s\S]*</[a-z_]+>$", s):
        return "", ""
    s = re.sub(r'\n\n<herdr_model source="(?:session|launch|unknown)" id="[A-Za-z0-9_./:-]{0,100}">[^<>\n]+</herdr_model>$', "", s)
    return clean_user(s)

def codex_windows(limits):
    if not isinstance(limits, dict) or limits.get("limit_id") not in (None, "codex"):
        return []
    windows = []
    for key in ("primary", "secondary"):
        w = limits.get(key)
        if not isinstance(w, dict):
            continue
        minutes, pct = w.get("window_minutes"), w.get("used_percent")
        if type(minutes) is not int or minutes <= 0 or type(pct) not in (int, float) or not 0 <= pct <= 100:
            continue
        label = {300: "5小时", 10080: "本周"}.get(minutes)
        if not label:
            label = f"{minutes // 60}小时" if minutes % 60 == 0 else f"{minutes}分"
        reset = w.get("resets_at")
        windows.append([label, {"used_percentage": pct, "resets_at": reset if type(reset) in (int, float) else None}])
    return windows


def codex_reply_matches(text, card):
    if not card or not isinstance(text, str):
        return False
    m = re.fullmatch(r"<send_user_message_question_reply>(.*?)</send_user_message_question_reply>", text.strip(), re.S)
    if not m:
        return False
    try:
        rows = json.loads(m[1])
        if not isinstance(rows, list):
            return False
        answered = set()
        for row in rows:
            kind, call, index = json.loads(row["questionItemId"])
            if kind == "request_user_input_async" and call == card["id"] and type(index) is int and row.get("answer") is not None:
                answered.add(index)
        return answered == set(range(len(card.get("questions") or [card])))
    except (KeyError, TypeError, ValueError):
        return False


def codex_question(p):
    # 一次调用对应一张待答卡，多道选择题在客户端逐题回答后合并提交。
    try:
        qs = json.loads(p["arguments"])["questions"]
        if not isinstance(qs, list) or not qs:
            return None
        items = []
        for q in qs:
            title, opts = q["title"], q["options"]
            if not isinstance(title, str) or not title.strip() or not isinstance(opts, list) or not 2 <= len(opts) <= 9:
                return None
            if not all(isinstance(x, str) and x.strip() for x in opts):
                return None
            items.append({"title": title, "options": opts})
        card = {"id": p["call_id"], **items[0]}
        if len(items) > 1:
            card["questions"] = items
        return card
    except (KeyError, TypeError, ValueError, IndexError):
        return None


def codex_plan(steps):
    if not isinstance(steps, list) or not steps:
        return None
    items = []
    for step in steps:
        if not isinstance(step, dict) or step.get("status") not in ("pending", "in_progress", "completed"):
            return None
        title = step.get("step")
        if not isinstance(title, str) or not title.strip():
            return None
        items.append({"title": title.strip()[:120], "status": step["status"]})
    done = sum(x["status"] == "completed" for x in items)
    active = next((x["title"] for x in items if x["status"] == "in_progress"), "")
    title = active or next((x["title"] for x in items if x["status"] == "pending"), "全部完成")
    return {"title": title, "done": done, "total": len(items), "items": items,
            "state": "done" if done == len(items) else "active"}


class TaskPanel:
    """只在本次读记录时归并进度，不为任务另存文件。"""
    heading = re.compile(r"(?:#{1,6}\s+)?(?:📌\s*)?(?:\*\*)?(任务面板|群任务清单)(?:\*\*)?[：:]?")
    check = re.compile(r"[-*]\s+\[([ xX])\]\s+(.+)")

    def __init__(self):
        self.plan = None
        self.time = 0

    def accept(self, plan, ts):
        if plan and plan.get("total", 0) >= 2:
            self.plan = plan
            self.time = to_ts(ts)

    def text(self, text, ts):
        if not text or ("任务面板" not in text and "群任务清单" not in text):
            return text
        lines = text.splitlines()
        keep = []
        fenced = False
        i = 0
        while i < len(lines):
            raw = lines[i]
            i += 1
            line = raw.strip()
            if line.startswith(("\x60\x60\x60", "~~~")):
                fenced = not fenced
            if fenced or raw.startswith(("    ", "\t")):
                keep.append(raw)
                continue
            if line == "任务面板已取消":
                self.plan, self.time = {"state":"cancelled"}, to_ts(ts)
                continue
            heading = self.heading.fullmatch(line)
            if heading:
                j, steps = i, []
                while j < len(lines):
                    row = lines[j].strip()
                    if row:
                        match = self.check.fullmatch(row)
                        if not match:
                            break
                        steps.append({"step":match[2], "status":"pending" if match[1] == " " else "completed"})
                    j += 1
                if len(steps) >= 2:
                    self.accept(codex_plan(steps), ts)
                    if heading[1] == "任务面板":
                        i = j
                        continue
            keep.append(raw)
        return "\n".join(keep).strip()

    def tool(self, call, ts):
        if not isinstance(call, dict):
            return
        fun = call.get("function")
        if isinstance(fun, dict):
            call = fun
        name = str(call.get("name") or "").lower()
        if name not in ("todowrite", "todo_write", "write_todos", "update_plan"):
            return
        args = call.get("input") or call.get("arguments") or call.get("args")
        if isinstance(args, str):
            try:
                args = json.loads(args)
            except ValueError:
                return
        if not isinstance(args, dict):
            return
        rows = _agy_parse_arg(args, "plan" if name == "update_plan" else "todos")
        if rows == []:
            self.plan, self.time = {"state":"cancelled"}, to_ts(ts)
        elif isinstance(rows, list) and all(isinstance(r, dict) for r in rows):
            self.accept(codex_plan([{"step":r.get("step") or r.get("content") or r.get("title"),
                                     "status":r.get("status")} for r in rows]), ts)

    def fields(self):
        return {"plan":self.plan, "planTime":self.time}


def codex_markdown_plan(text):
    panel = TaskPanel()
    panel.text(text, 0)
    return panel.plan


def native_progress(sid):
    # 从已有插件读取当前会话的步骤；不复制进工作台文件。
    if not sid:
        return None
    for path in glob.glob(os.path.expanduser("~/.claude/plugins/store/plan-progress_*.json")):
        try:
            with open(path, encoding="utf-8") as stream:
                plans = json.load(stream).get("plans:" + sid, [])
            for record in reversed(plans):
                if record.get("state") in ("done", "completed", "cancelled", "canceled", "aborted", "archived"):
                    continue
                steps = [step for stage in record.get("stages", []) for step in stage.get("steps", [])]
                statuses = {"done":"completed", "skipped":"completed", "active":"in_progress"}
                plan = codex_plan([{"step":step.get("title"), "status":statuses.get(step.get("status"), "pending")}
                                   for step in steps])
                if plan and plan["total"] >= 2 and plan["state"] != "done":
                    plan["title"] = record.get("title") or plan["title"]
                    return plan
        except (OSError, ValueError, AttributeError, TypeError):
            continue
    return None


def terminal_panel(addr):
    # 仅供没有记录读取器的本地对话。屏幕上只有明确的任务面板标记才会生效。
    if not re.fullmatch(r"t[a-z0-9]+", addr):
        return {}
    try:
        text = subprocess.check_output(["hc", "read", addr], text=True, timeout=3, stderr=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError):
        return {}
    panel = TaskPanel()
    panel.text(text, 0)
    return panel.fields()


def codex_agent_states(payload, states):
    kind = payload.get("type")
    labels = {"pending_init": "启动中", "running": "执行中", "completed": "已完成",
              "errored": "出错", "failed": "出错", "shutdown": "已关闭", "interrupted": "已中断"}
    def record(key, status, nickname=None):
        if isinstance(status, dict):
            status = next(iter(status), "")
        if not key or not isinstance(key, str) or not isinstance(status, str) or status not in labels:
            return
        name = states.get(key, {}).get("name") or f"子代理 {len(states) + 1}"
        if isinstance(nickname, str) and nickname.strip():
            name = nickname.strip()[:32]
        states[key] = {"name": name, "state": labels[status]}
    if kind == "collab_agent_spawn_end":
        record(payload.get("new_thread_id"), payload.get("status"), payload.get("new_agent_nickname"))
    elif kind == "collab_waiting_end" and isinstance(payload.get("statuses"), dict):
        for key, status in payload["statuses"].items():
            record(key, status)
    elif kind == "collab_close_end":
        record(payload.get("receiver_thread_id"), payload.get("status"))


# 只在显示时剥离 Codex 回复末尾的记忆来源，不改原始记录或正文示例。
_CODEX_MEMORY_FOOTER = re.compile(
    r"<oai-mem-citation>\s*<citation_entries>[^<]*</citation_entries>"
    r"\s*<rollout_ids>[^<]*</rollout_ids>\s*</oai-mem-citation>\s*\Z"
)


def codex_display_answer(text):
    # 引用块可能紧贴最后一个字。只处理回复末尾结构完整的标注。
    return _CODEX_MEMORY_FOOTER.sub("", text).strip()


def codex_model_event(e):
    payload = e.get("payload") or {}
    candidate = None
    if e.get("type") in ("turn_context", "token_usage_record"):
        candidate = payload.get("model")
    elif e.get("type") == "event_msg" and payload.get("type") == "thread_settings_applied":
        settings = payload.get("thread_settings")
        if isinstance(settings, dict):
            candidate = settings.get("model")
    if isinstance(candidate, str) and re.fullmatch(r"[A-Za-z0-9_./:-]{1,100}", candidate):
        return candidate

def codex_model_info(path, enabled):
    if not enabled:
        return {}
    raw = _codex_read(path) or ""
    for line in reversed(raw.splitlines()):
        try:
            model = codex_model_event(json.loads(line))
        except (ValueError, AttributeError):
            continue
        if model:
            return {"model": model}
    return {}


def _codex_launch_task(argv):
    if not argv:
        return ""
    args = _cli_args("codex", argv[0] if isinstance(argv[0], list) else argv)
    # 只认有明确单条启动提问的命令，不能把选项值、resume 或 fork 当提问。
    while len(args) >= 2 and args[0] in ("-m", "--model", "-s", "--sandbox", "-a", "--ask-for-approval",
                                        "-C", "--cd", "-c", "--config", "-p", "--profile"):
        args = args[2:]
    if len(args) != 1 or not args[0] or args[0].startswith("-") or args[0] in ("resume", "fork", "exec", "review"):
        return ""
    return args[0]


def codex_server_transcript(pid, cwd, created_ms, argv):
    """app-server 持有记录时，按前台 TUI 首发任务匹配唯一记录，供显示和发送前核验。"""
    from pathlib import Path
    task = _codex_launch_task(argv)
    if not cwd or not created_ms or not task:
        return ""
    root = Path(codex_sessions_root()).parent
    logs = {Path(p) for p in _open_files(pid, "/.codex/log/tui/")
            if Path(p).parent == root/"log/tui" and p.endswith(".log")}
    if len(logs) != 1:
        return ""
    try:
        # 信任目录可能耗时，线程创建和首帧调度先后不定，不能用终端创建时刻猜最近记录。
        with logs.pop().open(encoding="utf-8", errors="replace") as stream:
            line = next((l for l in stream.read(65536).splitlines()
                         if " INFO tui startup initial frame scheduled " in l), "")
        start = int(to_ts(line.partition(" ")[0]) * 1000)
        if start < created_ms:
            return ""
        db = sqlite3.connect((root/"state_5.sqlite").as_uri()+"?mode=ro", uri=True, timeout=0.25)
        try:
            rows = db.execute("""SELECT id FROM threads WHERE created_at_ms BETWEEN ? AND ?
                AND cwd=? AND first_user_message=? AND thread_source='user' AND archived=0 LIMIT 2""",
                (max(created_ms, start - 1000), start + 1000, cwd, task)).fetchall()
        finally:
            db.close()
    except (OSError, sqlite3.Error, ValueError):
        return ""
    if len(rows) != 1 or not isinstance(rows[0][0], str):
        return ""
    path = codex_file_by_id(rows[0][0])
    meta = _codex_meta(path) if path else {}
    return path if meta.get("cwd") == cwd and meta.get("originator") == "codex-tui" else ""


def run_codex(pid, cwd, created_ms=0, sid="", *, argv=None, exact_file=None, card_only=False, full=False):
    records = [] if exact_file else codex_open_records(pid)
    f = exact_file or codex_file_of(pid, cwd, created_ms, sid, records)
    if not f and not records and not sid and argv:
        f = codex_server_transcript(pid, cwd, created_ms, argv)
    if not f:
        return {"stamp": "", "msgs": [], "activity": ""}
    raw = _codex_read(f)
    if raw is None:
        return {"stamp": "", "msgs": [], "activity": "", "noread": True}
    rounds = []
    last_tool = ""
    seen_questions = set()
    windows, question, resolved_question = [], None, None
    model = None
    prediction_sid = prediction_turn = prediction_source = prediction_finished = None
    panel, agents = TaskPanel(), {}
    ctx = None  # 上下文占比：最近一次 token_count 事件里「这一轮用了多少 / 上限多大」
    for line in raw.splitlines():
        try:
            e = json.loads(line)
        except Exception:
            continue
        # 按时间顺序读取。两轮之间手动换模时，设置事件先于下一轮用量记录。
        payload = e.get("payload") or {}
        if e.get("type") == "session_meta" and payload.get("model_provider") == "openai" and payload.get("thread_source") == "user":
            prediction_sid = payload.get("id")
        model = codex_model_event(e) or model
        if e.get("type") == "event_msg" and (e.get("payload") or {}).get("type") == "token_count":
            limits = e["payload"].get("rate_limits")
            if isinstance(limits, dict) and limits.get("limit_id") in (None, "codex"):
                windows = codex_windows(limits)
            info = (e.get("payload") or {}).get("info") or {}
            used = (info.get("last_token_usage") or {}).get("total_tokens")
            win = info.get("model_context_window")
            if isinstance(used, (int, float)) and isinstance(win, (int, float)) and win > 0:
                ctx = max(0, min(100, round(used * 100 / win)))
            continue
        if e.get("type") == "event_msg":
            event = e.get("payload") or {}
            if event.get("type") == "turn_aborted" and question:
                resolved_question, question = question["id"], None
            if event.get("type") == "user_message" and isinstance(event.get("message"), str):
                text, sender = clean_codex_user(event["message"])
                if question and ((text and not sender) or codex_reply_matches(event["message"], question)):
                    resolved_question, question = question["id"], None
            # 完结或中断的轮次不把漏勾的清单带到后续对话。拍板本身另行处理。
            if event.get("type") in ("task_complete", "turn_aborted"):
                panel = TaskPanel()
                last_tool = ""
            if event.get("type") == "task_complete" and prediction_sid and prediction_turn and event.get("turn_id") == prediction_turn and event.get("last_agent_message"):
                prediction_source = [prediction_sid, prediction_turn]
                prediction_finished = int((to_ts(e.get("timestamp", "")) or 0) * 1000)
            if event.get("type") == "turn_aborted":
                prediction_turn = prediction_source = None
            if event.get("type") == "task_started":
                prediction_source = None
                prediction_turn = event.get("turn_id") if event.get("collaboration_mode_kind") == "default" else None
                agents = {}
                if panel.plan and panel.plan["state"] == "done":
                    panel = TaskPanel()
            if event.get("type") == "plan_update":
                panel.accept(codex_plan(event.get("plan")), e.get("timestamp"))
            codex_agent_states(event, agents)
        if e.get("type") != "response_item":
            continue
        p = e.get("payload") or {}
        t = p.get("type")
        ts_raw = e.get("timestamp", "")
        if full and t == "message" and p.get("role") in ("user","assistant"):
            check_switch_media(p.get("content"))
        if t == "message" and p.get("role") == "user":
            c = "\n".join(x.get("text", "") for x in (p.get("content") or []) if x.get("type") == "input_text")
            q, relay_from = clean_codex_user(c)
            if question and ((q and not relay_from) or codex_reply_matches(c, question)):
                resolved_question, question = question["id"], None
            boot = is_boot_persona(c) or bool(re.search(r"你现在的固定身份是", c[:600]))  # 开场人设不显示，但留这一轮，免得 AI 第一条回复丢掉
            if not q and not boot:
                continue
            last_tool = ""
            ts = to_ts(ts_raw)
            me = None
            if q:
                me = {"who": "me", "t": hm(ts_raw), "ts": ts, "text": q if full else clip_msg(q, USER_MSG_MAX, True)}
                if relay_from:
                    me.update({"sender": relay_from, "color": "#7a5af5", "relay": True})
            rounds.append([me, {"who": "ai", "t": "", "ts": ts + 0.01, "text": [], "tools": 0}])
        elif t == "message" and p.get("role") == "assistant" and rounds:
            ai = rounds[-1][1]
            a = "\n".join(x.get("text", "") for x in (p.get("content") or []) if x.get("type") == "output_text").strip()
            a = codex_display_answer(a)
            a = panel.text(a, ts_raw)
            if a:
                field = "progress" if p.get("phase") == "commentary" else "text"
                ai.setdefault(field, []).append(a if full else clip_msg(a, AI_MSG_MAX))
            if not ai["t"]:
                ai["t"] = hm(ts_raw)
                t_ai = to_ts(ts_raw)
                if t_ai:
                    ai["ts"] = t_ai
        elif t in ("function_call", "custom_tool_call") and rounds:
            ai = rounds[-1][1]
            ai["tools"] += 1
            last_tool = p.get("name", "")
            panel.tool(p, ts_raw)
            if last_tool == "request_user_input_async":
                card = codex_question(p)
                if card and isinstance(card["id"], str) and card["id"] not in seen_questions:
                    seen_questions.add(card["id"])
                    question = card
                    if not card_only and not full:
                        # 底栏只保留待答题。把紧邻提问的说明和选项留在原轮次，答完也能回看。
                        if ai.get("progress"):
                            ai["text"].append(ai["progress"].pop())
                        for item in card.get("questions", [card]):
                            options = "\n".join(f"{i}. {opt}" for i, opt in enumerate(item["options"], 1))
                            ai["text"].append(f'**拍板**　{item["title"]}\n\n{options}')
        if not full and len(rounds) > 80:
            rounds = rounds[-30:]
    msgs = []
    # 按时间和目录猜出的文件只能显示历史，不能产生或撤销拍板。
    if not exact_file and (question or resolved_question):
        primary = codex_primary_files(pid, records)
        if primary != [f] and not (not primary and sid and codex_file_by_id(sid) == f):
            question = resolved_question = None
    if card_only:
        return {"question": question, "resolvedQuestion": resolved_question}
    if agents and rounds:
        rounds[-1][1]["codexAgents"] = list(agents.values())
    for me, ai in (rounds if full else rounds[-30:]):
        if me:
            msgs.append(me)
        progress = ai.pop("progress", [])
        if progress and ai["text"]:
            ai["progress"] = "\n\n".join(progress)
        elif progress and not full:
            ai["text"] = progress
        if ai["text"] or ai["tools"] or ai.get("codexAgents"):
            ai["text"] = "\n\n".join(ai["text"])
            msgs.append(ai)
    # 新显示规则也要刷新已打开的旧对话，即使记录文件的修改时间未变。
    side = codex_side_pair(records)
    return {"stamp": f"codex-v2:{os.path.getmtime(f)}:{len(raw)}", "msgs": attach_media(msgs), "activity": tool_label(last_tool),
            "ctx": ctx, "windows": windows, "model": model, "question": question,
            "predictionSource": prediction_source if model and not question else None,
            "predictionFinishedAt": prediction_finished if prediction_source else None,
            "predictingTurn": [prediction_sid, prediction_turn] if prediction_sid and prediction_turn and not prediction_source else None,
            **panel.fields(), "resolvedQuestion": resolved_question,
            "sideOpen": any(_codex_side(m) for _, m in records) if records else None,
            "sideId": side[2] if side else None}

# Pi（pi-coding-agent）的会话记录：~/.pi/agent/sessions/--<工作目录>--/<时间>_<会话号>.jsonl，格式官方写在 docs/session-format.md。
# 第一行 {"type":"session","cwd":...}；对话是 {"type":"message","message":{"role":"user|assistant|toolResult",...}}。
def pi_sessions_root():
    return os.environ.get("PI_CODING_AGENT_SESSION_DIR") or os.path.join(os.path.expanduser("~"), ".pi", "agent", "sessions")

def find_pi_file(cwd, created_ms=0, exclude=()):
    root = pi_sessions_root()
    if not os.path.isdir(root):
        return ""
    start = (created_ms or 0) / 1000.0
    want = os.path.normpath(cwd or "")
    cands = []
    for f in glob.glob(os.path.join(root, "*", "*.jsonl")):
        try:
            mt = os.path.getmtime(f)
            if start and mt < start - 120:
                continue
            with open(f, encoding="utf-8") as fh:
                head = json.loads(fh.readline() or "{}")
        except Exception:
            continue
        if head.get("type") != "session":
            continue
        if want and os.path.normpath(str(head.get("cwd") or "")) != want:
            continue
        try:
            t0 = datetime.fromisoformat(str(head.get("timestamp", "")).replace("Z", "+00:00")).timestamp()
        except Exception:
            t0 = mt
        if start and t0 < start - 120:
            continue
        if exclude and str(head.get("id") or "") in exclude:  # 别的终端已经认领的会话
            continue
        cands.append((t0, f))
    if not cands:
        return ""
    cands.sort()
    # 有开终端时间：取开终端之后最早建的那份（同目录下更晚的是别的 Pi 对话）；没有就取最新的
    return cands[0][1] if start else cands[-1][1]

def run_pi(pid, cwd, created_ms=0, sid="", full=False):
    f = pi_file_of(pid, cwd, created_ms, sid)
    if not f:
        return {"stamp": "", "msgs": [], "activity": ""}
    panel = TaskPanel()
    rounds = []
    last_tool = ""
    title = ""
    try:
        lines = open(f, encoding="utf-8").read().splitlines()
    except Exception:
        return {"stamp": "", "msgs": [], "activity": ""}
    for line in lines:
        try:
            e = json.loads(line)
        except Exception:
            continue
        if e.get("type") == "session_info" and e.get("name"):
            title = str(e.get("name"))
            continue
        if e.get("type") != "message":
            continue
        m = e.get("message") or {}
        role = m.get("role")
        ts_raw = e.get("timestamp", "")
        content = m.get("content")
        if isinstance(content, str):
            parts = [{"type": "text", "text": content}]
        else:
            parts = content or []
        if full and role in ("user","assistant"):
            check_switch_media(parts)
        if role == "user":
            c = "\n".join(x.get("text", "") for x in parts if x.get("type") == "text")
            q, relay_from = clean_user(c)
            boot = is_boot_persona(c) or bool(re.search(r"你现在的固定身份是", c[:600]))
            if not q and not boot:
                continue
            last_tool = ""
            ts = to_ts(ts_raw)
            me = None
            if q:
                me = {"who": "me", "t": hm(ts_raw), "ts": ts, "text": q if full else clip_msg(q, USER_MSG_MAX, True)}
                if relay_from:
                    me.update({"sender": relay_from, "color": "#7a5af5", "relay": True})
            rounds.append([me, {"who": "ai", "t": "", "ts": ts + 0.01, "text": [], "tools": 0}])
        elif role == "assistant" and rounds:
            ai = rounds[-1][1]
            a = "\n".join(x.get("text", "") for x in parts if x.get("type") == "text").strip()
            a = panel.text(a, ts_raw)
            if a:
                ai["text"].append(a if full else clip_msg(a, AI_MSG_MAX))
            for x in parts:
                if x.get("type") == "toolCall":
                    panel.tool(x, ts_raw)
                    ai["tools"] += 1
                    last_tool = x.get("name", "")
            if not ai["t"]:
                ai["t"] = hm(ts_raw)
                t_ai = to_ts(ts_raw)
                if t_ai:
                    ai["ts"] = t_ai
        if not full and len(rounds) > 80:
            rounds = rounds[-30:]
    msgs = []
    for me, ai in (rounds if full else rounds[-30:]):
        if me:
            msgs.append(me)
        if ai["text"] or ai["tools"]:
            ai["text"] = "\n\n".join(ai["text"])
            msgs.append(ai)
    return {"stamp": str(os.path.getmtime(f)), "title": title, "msgs": attach_media(msgs), "activity": tool_label(last_tool), **panel.fields()}

# CodeBuddy CLI（~/.codebuddy/projects/<编码后的工作目录>/<会话号>.jsonl）
def codebuddy_projects_root():
    return os.path.expanduser("~/.codebuddy/projects")

def codebuddy_file_by_id(sid):
    if not (sid and UUID_RE.fullmatch(str(sid))):
        return ""
    hits = glob.glob(os.path.join(codebuddy_projects_root(), "*", f"{sid}.jsonl"))
    return hits[0] if hits else ""

def find_codebuddy_file(cwd, created_ms=0, exclude=()):
    root = codebuddy_projects_root()
    if not os.path.isdir(root):
        return ""
    start = (created_ms or 0) / 1000.0
    want = os.path.normpath(cwd or "")
    enc = want.lstrip("/").replace("/", "-") if want else ""
    files = glob.glob(os.path.join(root, enc, "*.jsonl")) if enc else []
    check_cwd = False
    if not files:
        files = glob.glob(os.path.join(root, "*", "*.jsonl"))
        check_cwd = bool(want)
    cands = []
    for f in files:
        try:
            st = os.stat(f)
            if st.st_size <= 0:
                continue
            if start and st.st_mtime < start - 120:
                continue
            with open(f, encoding="utf-8") as fh:
                head = json.loads(fh.readline() or "{}")
        except Exception:
            continue
        if check_cwd and os.path.normpath(str(head.get("cwd") or "")) != want:
            continue
        sid = str(head.get("sessionId") or "")
        if not UUID_RE.fullmatch(sid):
            m = UUID_RE.search(os.path.basename(f))
            sid = m.group(0) if m else ""
        if exclude and sid in exclude:
            continue
        t0 = to_ts(head.get("timestamp")) or st.st_mtime
        if start and t0 < start - 120:
            continue
        cands.append((t0, f))
    if not cands:
        return ""
    cands.sort()
    return cands[0][1] if start else cands[-1][1]

def codebuddy_file_of(pid, cwd, created_ms=0, sid=""):
    if sid:
        f = codebuddy_file_by_id(sid)
        if f:
            return f
    fs = [p for p in _open_files(pid, "/.codebuddy/projects/") if p.endswith(".jsonl") and os.path.isfile(p)]
    if fs:
        return fs[0]
    return find_codebuddy_file(cwd, pid_start_ms(pid) or created_ms)

def run_codebuddy(pid, cwd, created_ms=0, sid="", full=False):
    f = codebuddy_file_by_id(sid) if full else codebuddy_file_of(pid, cwd, created_ms, sid)
    if not f:
        return {"stamp": "", "msgs": [], "activity": ""}
    panel = TaskPanel()
    rounds = []
    last_tool = ""
    ctx = None
    try:
        lines = open(f, encoding="utf-8").read().splitlines()
    except Exception:
        return {"stamp": "", "msgs": [], "activity": ""}
    for line in lines:
        try:
            e = json.loads(line)
        except Exception:
            continue
        tp = e.get("type")
        if tp in ("file-history-snapshot", "session-meta", "reasoning"):
            continue
        ts_raw = e.get("timestamp", "")
        if tp == "message":
            role = e.get("role")
            content = e.get("content")
            parts = [{"type": "text", "text": content}] if isinstance(content, str) else (content or [])
            if full and role in ("user","assistant"):
                check_switch_media(parts)
            if role == "user":
                c = "\n".join(str(x.get("text", "")) for x in parts if isinstance(x, dict) and x.get("type") in ("input_text", "text"))
                c = re.sub(r"<system-reminder\b[^>]*>[\s\S]*?(?:</system-reminder>|$)", "", c).strip()
                q, relay_from = clean_user(c)
                boot = is_boot_persona(c) or bool(re.search(r"你现在的固定身份是", c[:600]))
                if not q and not boot:
                    continue
                last_tool = ""
                ts = to_ts(ts_raw)
                me = None
                if q:
                    me = {"who": "me", "t": hm(ts_raw), "ts": ts, "text": q if full else clip_msg(q, USER_MSG_MAX, True)}
                    if relay_from:
                        me.update({"sender": relay_from, "color": "#7a5af5", "relay": True})
                rounds.append([me, {"who": "ai", "t": "", "ts": ts + 0.01, "text": [], "tools": 0}])
            elif role == "assistant" and rounds:
                ai = rounds[-1][1]
                a = "\n".join(str(x.get("text", "")) for x in parts if isinstance(x, dict) and x.get("type") in ("output_text", "text")).strip()
                a = panel.text(a, ts_raw)
                if a:
                    ai["text"].append(a if full else clip_msg(a, AI_MSG_MAX))
                for x in parts:
                    if isinstance(x, dict) and x.get("type") in ("tool_use", "toolCall", "function_call"):
                        ai["tools"] += 1
                        panel.tool(x, ts_raw)
                        last_tool = x.get("name") or (x.get("function") or {}).get("name") or last_tool
                if not ai["t"]:
                    ai["t"] = hm(ts_raw)
                    t_ai = to_ts(ts_raw)
                    if t_ai:
                        ai["ts"] = t_ai
                pd = e.get("providerData") if isinstance(e.get("providerData"), dict) else {}
                usage = pd.get("usage") or e.get("usage")
                if isinstance(usage, dict):
                    used = usage.get("totalTokens")
                    if not isinstance(used, (int, float)):
                        used = (usage.get("inputTokens") or 0) + (usage.get("outputTokens") or 0)
                    model_id = str(pd.get("model") or pd.get("requestModelId") or "").lower()
                    win = 960000 if "hy4" in model_id else 1000000
                    if isinstance(used, (int, float)) and used > 0:
                        ctx = max(0, min(100, round(used * 100 / win)))
        elif tp in ("function_call", "custom_tool_call", "tool_use") and rounds:
            ai = rounds[-1][1]
            ai["tools"] += 1
            panel.tool(e, ts_raw)
            last_tool = e.get("name", "") or last_tool
        if not full and len(rounds) > 80:
            rounds = rounds[-30:]
    msgs = []
    for me, ai in (rounds if full else rounds[-30:]):
        if me:
            msgs.append(me)
        if ai["text"] or ai["tools"]:
            ai["text"] = "\n\n".join(ai["text"])
            msgs.append(ai)
    out = {"stamp": str(os.path.getmtime(f)), "msgs": attach_media(msgs), "activity": tool_label(last_tool), **panel.fields()}
    if ctx is not None:
        out["ctx"] = ctx
    return out

# ---------- 会话号：休眠、归档、原地复活都靠它（2026-12 实测 agy 1.5.21 / codex 0.154 / pi 1.7.0） ----------
# 接回命令：agy [...] --resume <id>、codex [...] resume <id>、pi [...] --session <id>。
def _flag_val(argv, names):
    """启动参数里某个带值的参数（--x v 或 --x=v），没有返回空。"""
    for i, w in enumerate(argv):
        w = str(w)
        for n in names:
            if w == n and i + 1 < len(argv):
                return str(argv[i + 1])
            if w.startswith(n + "="):
                return w[len(n) + 1:]
    return ""

def _cli_args(kind, argv):
    """从整条启动命令里切出这个 CLI 自己的参数（跳过外面包的 zsh -lic 之类）。"""
    for i, w in enumerate(argv or []):
        word = str(w).replace("\\", "/")
        base = word.rsplit("/", 1)[-1]
        if (base == kind or
                (kind == "pi" and re.search(r"(?:^|/)(?:pi\.(?:cmd|exe)|pi-coding-agent/dist/(?:bundle/)?cli\.js)$", word, re.I)) or
                (kind == "codebuddy" and (base in ("codebuddy", "cbc") or "@tencent-ai/codebuddy-code" in word.lower()))):
            return [str(x) for x in argv[i + 1:]]
    return []

def argv_session(kind, argv):
    """启动参数里直接写着的会话号（复活出来的对话都带着）。argv 可以是一条命令，也可以是几条候选（前台命令、终端启动命令）。"""
    if argv and all(isinstance(x, list) for x in argv):
        for one in argv:
            v = argv_session(kind, one)
            if v:
                return v
        return ""
    a = _cli_args(kind, argv)
    if kind == "agy":
        v = _flag_val(a, ["--resume", "--conversation", "-r"])
    elif kind == "codex":
        v = ""
        if "resume" in a:
            rest = a[a.index("resume") + 1:]
            k = 0
            while k < len(rest):
                w = rest[k]
                if w in ("-c", "--config", "-m", "--model", "-p", "--profile", "-s", "--sandbox", "-a", "--ask-for-approval",
                         "-C", "--cd", "-i", "--image", "--enable", "--disable", "--add-dir", "--local-provider"):
                    k += 2
                    continue
                if not w.startswith("-"):
                    v = w
                    break
                k += 1
    elif kind == "pi":
        v = _flag_val(a, ["--session", "--session-id"])
        if "/" in v:  # 给的是会话文件路径：取文件名里的会话号
            m = UUID_RE.search(os.path.basename(v))
            v = m.group(0) if m else ""
    elif kind == "codebuddy":
        v = _flag_val(a, ["--session-id", "--resume", "-r"])
    elif kind == "doubao":
        v = _flag_val(a, ["--resume"])
        return v if re.fullmatch(r"\d{6,30}", v or "") else ""
    else:
        v = ""
    return v if UUID_RE.fullmatch(v or "") else ""

DOUBAO_SID_RE = re.compile(r"^\d{6,30}$")

def _doubao_bin():
    for p in (shutil.which("doubao"), os.path.expanduser("~/.local/bin/doubao"), "/opt/homebrew/bin/doubao", "/usr/local/bin/doubao"):
        if p and os.path.isfile(p):
            return p
    return ""

def _doubao_list(limit=15):
    b = _doubao_bin()
    if not b:
        return []
    try:
        r = subprocess.run([b, "--list", "--limit", str(limit), "--json"], capture_output=True, text=True, timeout=8)
        for line in reversed((r.stdout or "").splitlines()):
            line = line.strip()
            if line.startswith("{") and '"session_list"' in line:
                j = json.loads(line)
                return ((j.get("result") or {}).get("sessions")) or []
    except Exception:
        pass
    return []

def find_doubao_session(cwd, created_ms=0, exclude=()):
    want = os.path.normpath(cwd or "") if cwd else ""
    start = (created_ms or 0) / 1000.0
    cands = []
    for s in _doubao_list(15):
        sid = str(s.get("session_id") or "")
        if not DOUBAO_SID_RE.fullmatch(sid) or (exclude and sid in exclude):
            continue
        scwd = os.path.normpath(str(s.get("cwd") or "")) if s.get("cwd") else ""
        if want and scwd and scwd != want:
            continue
        if want and not scwd:
            continue
        t = to_ts(s.get("updated_at"))
        if start and t and t < start - 15:
            continue
        cands.append((t, sid, str(s.get("title") or "")))
    if not cands:
        return "", ""
    cands.sort(reverse=True)
    return cands[0][1], cands[0][2]

def run_doubao(pid, cwd, created_ms=0, sid="", full=False):
    b = _doubao_bin()
    if not b:
        return {"stamp": "", "msgs": [], "activity": ""}
    title = ""
    if not (sid and DOUBAO_SID_RE.fullmatch(str(sid))):
        sid, title = find_doubao_session(cwd, pid_start_ms(pid) or created_ms)
    if not sid:
        return {"stamp": "", "msgs": [], "activity": ""}
    try:
        r = subprocess.run([b, "--export", str(sid)], capture_output=True, text=True, timeout=8)
        raw = (r.stdout or "").strip()
        i = raw.find("[")
        arr = json.loads(raw[i:]) if i >= 0 else []
    except Exception:
        return {"stamp": "", "msgs": [], "activity": ""}
    panel = TaskPanel()
    msgs = []
    for item in arr if isinstance(arr, list) else []:
        if not isinstance(item, dict):
            continue
        q = str(item.get("query") or "").strip()
        a = panel.text(str(item.get("response") or "").strip(), item.get("timestamp"))
        ts = to_ts(item.get("timestamp"))
        if q:
            msgs.append({"who": "me", "t": "", "ts": ts, "text": q})
        if a:
            msgs.append({"who": "ai", "t": "", "ts": ts, "text": a, "tools": 0})
    import hashlib
    stamp = hashlib.md5(json.dumps(msgs, ensure_ascii=False).encode("utf-8")).hexdigest()[:16] if msgs else ""
    out = {"stamp": stamp, "msgs": attach_media(msgs if full else msgs[-60:]), "activity": "", **panel.fields()}
    if title:
        out["title"] = title
    return out

def pid_start_ms(pid):
    """进程启动时间（毫秒）：同一个终端里重开过 CLI 时，比终端创建时间更准。"""
    if not (pid and str(pid).isdigit()):
        return 0
    try:
        out = subprocess.check_output(["ps", "-o", "etime=", "-p", str(pid)], text=True, timeout=3).strip()
        d, _, hms = out.rpartition("-")
        parts = [int(x) for x in hms.split(":")]
        while len(parts) < 3:
            parts.insert(0, 0)
        secs = (int(d) if d else 0) * 86400 + parts[0] * 3600 + parts[1] * 60 + parts[2]
        return int((datetime.now().timestamp() - secs) * 1000)
    except Exception:
        return 0

def _open_files(pid, needle, *, strict=False):
    if not (pid and str(pid).isdigit()):
        if strict:
            raise ValueError("无效进程号")
        return []
    try:
        out = subprocess.check_output(["lsof", "-Fn", "-p", str(pid)], stderr=subprocess.DEVNULL, text=True, timeout=3)
        if strict and "p"+str(pid) not in out.splitlines():
            raise ValueError("未核实进程")
    except Exception:
        if strict:
            raise
        return []
    return [l[1:] for l in out.splitlines() if l.startswith("n") and needle in l]

def _codex_side(meta):
    # 旁问占用输入框，明确标为子代理的附属记录不占用。未知的附属线程仍按旁问拦截。
    return meta.get("thread_source") == "tui_side_chat" or (bool(meta.get("attached_thread")) and not _codex_subagent(meta))


def _codex_subagent(meta):
    source = meta.get("source")
    return (meta.get("thread_source") == "subagent" or source == "subagent"
            or (isinstance(source, dict) and "subagent" in source))


def codex_open_records(pid, *, strict=False):
    # 发送核验要区分“根本没有打开记录”和“只打开了子代理记录”。
    files = _open_files(pid, "/.codex/sessions/", strict=True) if strict else _open_files(pid, "/.codex/sessions/")
    paths = [p for p in files if "rollout-" in os.path.basename(p)]
    records = []
    for path in dict.fromkeys(paths):
        meta = _codex_meta(path)
        if not strict and _codex_subagent(meta):
            continue
        records.append((path, meta))
    return records


def codex_primary_files(pid, records=None):
    if records is None:
        records = codex_open_records(pid)
    return [p for p, m in records if m and not _codex_side(m) and not _codex_subagent(m)]


def codex_recent_events(path):
    # 只往回读本轮所需的行。大附件及命令输出不交给界面。
    with open(path, "rb") as f:
        pos = f.seek(0, 2)
        rest = b""
        while pos:
            size = min(pos, 65536)
            pos -= size
            f.seek(pos)
            lines = (f.read(size) + rest).split(b"\n")
            rest = lines.pop(0) if pos else b""
            for line in reversed(lines):
                if not line or b'"type"' not in line[:512]:
                    continue
                if re.match(rb'\s*\{[^{}]*"payload"\s*:\s*\{\s*"type"\s*:\s*"(custom_tool|function)_call_output"',line[:256]):
                    yield {"type":"response_item","payload":{"type":"function_call_output"}}
                    continue
                try:
                    event = json.loads(line)
                except (ValueError, UnicodeError):
                    continue
                if isinstance(event, dict) and isinstance(event.get("payload"), dict):
                    yield event


def codex_sidebar(events, blocked=False):
    panel = TaskPanel()
    activity = "等你确认" if blocked else ""
    for event in events:
        item = event["payload"]
        kind = item.get("type")
        if event.get("type") == "event_msg":
            if kind in ("task_complete", "turn_aborted"):
                return None
            if kind == "task_started":
                break
            if kind == "plan_update":
                panel.accept(codex_plan(item.get("plan")), event.get("timestamp"))
        elif event.get("type") == "response_item":
            if not activity and kind in ("function_call_output","custom_tool_call_output","reasoning","message"):
                activity = "思考回复"
            if kind == "message" and item.get("role") == "assistant":
                text = "\n".join(x.get("text","") for x in item.get("content",[]) if x.get("type")=="output_text")
                panel.text(codex_display_answer(text.strip()), event.get("timestamp"))
            elif kind in ("function_call","custom_tool_call"):
                panel.tool(item, event.get("timestamp"))
                name = item.get("name","")
                if not activity:
                    label = tool_label(name)
                    if name in ("exec","exec_command","shell_command"):
                        # 只返回动作类别，不让命令、文件路径或工具参数出现在侧栏。
                        cmd = item.get("input") or item.get("arguments") or ""
                        if re.search(r"\b(?:pytest|unittest|node --test|npm test)\b",str(cmd)):
                            label = "运行测试"
                        elif re.search(r"\b(?:apply_patch|write_text|writeFile)\b",str(cmd)):
                            label = "修改文件"
                        elif re.search(r"\b(?:rg|grep|sed -n|cat|read_text|readFile)\b",str(cmd)):
                            label = "查看文件"
                    if name=="apply_patch":label="修改文件"
                    if name=="update_plan":label="整理任务清单"
                    activity = "调用工具" if label.startswith("调用 ") else label
        if panel.plan:
            break
    plan = panel.plan or {}
    result = {"activity":activity or "思考回复"}
    if plan.get("state") == "active":
        result.update({k:plan[k] for k in ("title","done","total","state")})
    return result


def codex_progress(addresses):
    result = {}
    for addr in addresses:
        if not re.fullmatch(r"t[a-z0-9]+",addr):
            continue
        try:
            g = json.loads(subprocess.check_output(["hc","get",addr,"--json"],timeout=2,stderr=subprocess.DEVNULL))
            st = g.get("status") or {}
            pid = (g.get("foreground") or {}).get("pid")
            if (g.get("address")!=addr or g.get("state")!="live" or not pid or
                st.get("app")!="codex" or st.get("state") not in ("working","blocked")):
                continue
            records = codex_open_records(pid,strict=True)
            primary = codex_primary_files(pid, records)
            labels = g.get("labels") or {}
            if len(primary)==1:
                path = primary[0]
            elif not records and labels.get("qq.agent")=="codex":
                sid = labels.get("qq.session","")
                if not _tagged_codex_target(pid,sid,labels.get("qq.pid")).get("ready"):
                    continue
                path = codex_file_by_id(sid)
            else:
                continue
            if not path.endswith(".jsonl"):
                continue
            summary = codex_sidebar(codex_recent_events(path),st["state"]=="blocked")
            if summary:
                result[addr]=dict(summary,pid=pid,turn=g.get("turn"),created=g.get("created_ms"))
        except (OSError, ValueError, TypeError, KeyError, AttributeError, subprocess.SubprocessError):
            continue
    return result


def codex_card(pid):
    """只向后台卡片返回题目或撤卡依据，不输出消息正文、工具记录或附件。"""
    records = codex_open_records(pid)
    primary = codex_primary_files(pid, records)
    if len(primary) != 1 or len(records) != 1:
        return {}
    data = run_codex(pid, "", exact_file=primary[0], card_only=True)
    return {key: data.get(key) for key in ("question", "resolvedQuestion")}


def _tagged_codex_target(pid, sid, tagged_pid, with_model=False):
    """闲置或由后台服务持有文件时，前台可能没有打开记录。只认同一进程标记的唯一主线。"""
    denied = {"ready": False, "sideOpen": False, "empty": False}
    if not UUID_RE.fullmatch(sid or "") or str(pid) != str(tagged_pid):
        return denied
    root = codex_sessions_root()
    files = [p for p in glob.glob(os.path.join(root, "*", "*", "*", f"rollout-*{sid}.jsonl*"))
             if p.endswith((f"-{sid}.jsonl", f"-{sid}.jsonl.zst"))]
    if len(files) != 1 or not os.path.isfile(files[0]) or os.path.islink(files[0]):
        return denied
    if not os.path.realpath(files[0]).startswith(os.path.realpath(root) + os.sep):
        return denied
    meta = _codex_meta(files[0])
    if _codex_side(meta):
        return {**denied, "sideOpen": True}
    if meta.get("id") != sid or _codex_subagent(meta):
        return denied
    return {"ready": True, "sideOpen": False, "fromLabel": True, **codex_model_info(files[0], with_model)}


def codex_target(pid, include_question=False, sid="", tagged_pid="", *, with_model=False, cwd="", created_ms=0, argv=None):
    """普通消息仅在没有打开的 rollout 时按标签或首发任务核验。回答卡片仍须命中打开的主线。"""
    try:
        opened = codex_open_records(pid, strict=not include_question)
    except (OSError, ValueError, subprocess.SubprocessError):
        return None if include_question else {"ready": False, "sideOpen": False, "empty": False}
    if not include_question and not opened:
        if sid or tagged_pid:
            return _tagged_codex_target(pid, sid, tagged_pid, with_model)
        if _codex_launch_task(argv):
            # 已带首发任务，匹配失败也不能当作首轮空窗口放行。
            path = codex_server_transcript(pid, cwd, created_ms, argv)
            sid = _codex_meta(path).get("id") if path else ""
            return _tagged_codex_target(pid, sid, pid, with_model)
    records = [(p,m) for p,m in opened if not _codex_subagent(m) or _codex_side(m)]
    primary = codex_primary_files(pid, records)
    if len(primary) != 1 or len(records) != 1:
        if include_question:
            return {"sideOpen": True} if any(_codex_side(m) for _, m in records) else None
        return {"ready": False, "sideOpen": any(_codex_side(m) for _, m in records), "empty": not opened}
    if include_question:
        return run_codex(pid, "", exact_file=primary[0], card_only=True).get("question")
    if (sid or tagged_pid) and (str(pid) != str(tagged_pid) or records[0][1].get("id") != sid):
        return {"ready": False, "sideOpen": False, "empty": False}
    return {"ready": True, "sideOpen": False, **codex_model_info(primary[0], with_model)}


def codex_side_pair(records):
    """只认唯一主线和由它派生的一条原生旁问。"""
    if len(records) != 2:
        return None
    mains = [m.get("id") for _, m in records if not _codex_side(m) and not _codex_subagent(m)]
    if len(mains) != 1 or not mains[0]:
        return None
    for path, meta in records:
        if (meta.get("thread_source") == "tui_side_chat" and meta.get("forked_from_id") == mains[0]
                and meta.get("id") and meta["id"] != mains[0]):
            return mains[0], path, meta["id"]
    return None


def codex_side_answer(path, question):
    # 只读本次旁问的最后一轮，不把主线摘要、工具内容或中间进度当作答案。
    answer = ""
    matched = complete = False
    for line in (_codex_read(path) or "").splitlines():
        try:
            event = json.loads(line)
        except ValueError:
            continue
        p = event.get("payload") or {}
        if event.get("type") == "response_item" and p.get("type") == "message":
            if p.get("role") == "user":
                text = "\n".join(x.get("text", "") for x in p.get("content", []) if x.get("type") == "input_text")
                matched, answer, complete = question is None or text.strip() == question.strip(), "", False
            elif matched and p.get("role") == "assistant" and p.get("phase") == "final_answer":
                answer = "\n".join(x.get("text", "") for x in p.get("content", []) if x.get("type") == "output_text")
        elif event.get("type") == "event_msg" and matched and p.get("type") == "task_complete":
            complete = True
        elif event.get("type") == "event_msg" and p.get("type") in ("task_started", "turn_aborted"):
            complete = False
    return codex_display_answer(answer) if complete and matched else ""


def codex_side_screen(text):
    """0.177.4 右栏只有在获得焦点时才在右下角显示快捷键。隐藏标签仍占用记录。"""
    lines = text.splitlines()
    # 新版确认框覆盖在右栏上方，底下仍能读到输入框，必须先判菜单。
    if "This will remove it from Side chats" in text and "Archive this session?" in text:
        if all(x in text for x in ("1. No, don't archive", "2. Yes, archive", "enter select", "esc back")):
            if "› 1. No, don't archive" in text:
                return "archive-no"
            if "› 2. Yes, archive" in text:
                return "archive-yes"
        return ""
    if all(x in text for x in ("This will remove it from Side chats", "Enter confirm", "Cancel", "Archive")):
        return "confirm"
    if all(x in text for x in ("Side from main thread", "⌃c to archive", "Ask a follow-up question")):
        return "legacy"
    right = [line.rpartition("│")[2].strip() if "│" in line else "" for line in lines]
    if not any("×" in line and "+" in line for line in right[:3]):
        return ""
    if any(re.fullmatch(r"›\s*Ask a follow-up question", line) for line in right[-10:]) and any(
            "? for shortcuts" in line for line in right[-3:]):
        return "focused"
    if any("⌃/ for side" in line.partition("│")[0] for line in lines[-3:]):
        return "main"
    return ""


def close_codex_side(addr, pid, side_id, *, opened=None):
    import time
    failed = {"ok": False, "error": "未确认追问已关闭。请在终端核对右栏的归档提示，消息仍在排队"}
    if os.environ.get("HC_TERMINAL_ID") or not re.fullmatch(r"t[a-z0-9]+", addr):
        return failed
    def hc(*args):
        return subprocess.check_output(["hc", *args], text=True, timeout=3, stderr=subprocess.DEVNULL)

    def current(after_close=False):
        g = json.loads(hc("get", addr, "--json"))
        status = g.get("status") or {}
        return (g.get("address", addr) == addr and g.get("state") == "live"
                and str((g.get("foreground") or {}).get("pid")) == str(pid)
                and status.get("app") == "codex" and (status.get("state") in ("idle", "done")
                    or (after_close and status.get("state") == "working")))

    def screen():
        if not current() or codex_side_pair(codex_open_records(pid)) != pair:
            return ""
        return codex_side_screen(hc("read", addr))

    try:
        pair = codex_side_pair(codex_open_records(pid))
        if not pair or pair[2] != side_id or (opened is not None and pair != opened):
            return failed
        if opened is None and (not side_id or not codex_side_answer(pair[1], None)):
            return {"ok": False, "error": "旁问还没答完，未关闭"}
        mode = screen()
        # 只在用户点关闭时才从主栏移到右栏。Ctrl+X S 会切换，不能用它保证焦点。
        if mode == "main" and opened is None:
            hc("keys", addr, "ctrl+x", "right")
            time.sleep(0.35)
            mode = screen()
        if mode in ("focused", "legacy"):
            hc("keys", addr, "ctrl+c")
            time.sleep(0.5)
            mode = screen()
        if mode == "confirm":
            hc("keys", addr, "right")
            time.sleep(0.2)
            if screen() != "confirm":
                return failed
        elif mode in ("archive-no", "archive-yes"):
            if mode == "archive-no":
                hc("keys", addr, "down")
                time.sleep(0.25)
            if screen() != "archive-yes":
                return failed
        else:
            return failed
        hc("keys", addr, "enter")
        for _ in range(5):
            time.sleep(0.4)
            remaining = codex_open_records(pid)
            if len(remaining) == 1 and remaining[0][1].get("id") == pair[0] and current(after_close=True):
                return {"ok": True}
    except (OSError, subprocess.SubprocessError, ValueError, AttributeError):
        pass
    return failed


def lite_codex(model, question):
    """One isolated text question. Never resume a thread or send to a terminal."""
    import tempfile
    if not question.strip() or (model and not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_./:-]{0,99}", model)):
        return {"ok": False, "error": "请检查问题和 Codex 型号"}
    # A direct quick question also needs a fresh check, even if the chat predates a pause.
    switch = os.path.expanduser("~/.local/bin/herdr-model-switch")
    try:
        route = subprocess.run([switch, "resolve", "codex"], text=True,
                               capture_output=True, timeout=8, check=True).stdout.strip()
    except (OSError, ValueError, subprocess.SubprocessError):
        return {"ok": False, "error": "无法核实管家模型开关，顺便问未发送"}
    if route != "codex":
        return {"ok": False, "error": "管家未放行 Codex，接替模型无法保证顺便问的只读沙箱，未发送"}
    exe = shutil.which("codex", path=os.path.expanduser("~/.local/bin") + ":/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", ""))
    if not exe:
        return {"ok": False, "error": "找不到 Codex 命令"}
    env = {k:v for k,v in os.environ.items() if not k.startswith(("HC_", "CODEX_THREAD", "CODEX_SESSION", "CODEX_TOOL_CALL"))}
    try:
        with tempfile.TemporaryDirectory(prefix="herdr-lite-") as root:
            prompt = os.path.join(root, "prompt")
            with open(prompt, "w", encoding="utf-8") as out:
                out.write("简短回答用户问题，默认简体中文。禁止使用工具或执行操作。")
            args = [exe, "exec", "--json", "--ephemeral", "--skip-git-repo-check",
                    "--sandbox", "read-only", "--ignore-user-config"]
            if model:
                args += ["--model", model]
            for feature in ("apps", "plugins", "shell_tool", "multi_agent", "memories",
                            "sleep_tool", "tool_suggest", "unified_exec"):
                args += ["--disable", feature]
            for option in ("model_instructions_file=" + json.dumps(prompt, ensure_ascii=False),
                           "project_doc_max_bytes=0", 'web_search="disabled"',
                           "skills.include_instructions=false", "skills.max_context_tokens=1",
                           "include_environment_context=false", "include_collaboration_mode_instructions=false",
                           "include_apps_instructions=false"):
                args += ["-c", option]
            proc = subprocess.run(args + ["-"], cwd=root, env=env, input=question, text=True,
                                  stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=110)
        answer = ""
        usage = None
        for line in proc.stdout.splitlines():
            event = json.loads(line)
            item = event.get("item") or {}
            if event.get("type") == "item.completed" and item.get("type") == "agent_message":
                answer = item.get("text", "").strip()
            if event.get("type") == "turn.completed":
                usage = event.get("usage") or {}
        if proc.returncode == 0 and answer and usage is not None:
            return {"ok": True, "text": answer, "input_tokens": usage.get("input_tokens")}
    except subprocess.TimeoutExpired:
        return {"ok": False, "error": "顺便问超时，未转发到主对话"}
    except (OSError, ValueError):
        pass
    return {"ok": False, "error": "顺便问失败，请检查 Codex 版本、登录或额度。未转发到主对话"}


def btw_codex(addr, pid, question):
    import time
    def hc(*args):
        return subprocess.check_output(["hc", *args], text=True, timeout=6, stderr=subprocess.DEVNULL)

    def current():
        g = json.loads(hc("get", addr, "--json"))
        status = g.get("status") or {}
        return (g.get("state") == "live" and str((g.get("foreground") or {}).get("pid")) == str(pid)
                and status.get("app") == "codex" and status.get("state") in ("working", "idle", "done"))

    def fail(reason):
        return {"ok": False, "error": reason, "submitted": submitted}

    submitted = False
    answer = ""
    warning = "旁问还开着，请回原聊天点「关闭旁问」后再提交"
    try:
        records = codex_open_records(pid)
        if len(records) != 1 or _codex_side(records[0][1]) or not current():
            return fail("请先回到一个已就绪的 Codex 主对话")
        parent = records[0][1].get("id")
        if not parent or not question.strip() or os.environ.get("HC_TERMINAL_ID") or not re.fullmatch(r"t[a-z0-9]+", addr):
            return fail("当前环境不能直接发送旁问，未提交")
        submitted = True
        hc("send", addr, "/side " + question)
        deadline = time.monotonic() + 85
        for _ in range(85):
            if time.monotonic() >= deadline:
                break
            time.sleep(1)
            pair = codex_side_pair(codex_open_records(pid))
            if not pair or pair[0] != parent:
                continue
            answer = codex_side_answer(pair[1], question)
            if answer:
                break
        if not answer:
            return fail("未确认旁问结果，" + warning)
        if close_codex_side(addr, pid, pair[2], opened=pair)["ok"]:
            return {"ok": True, "text": answer}
        warning = "追问已回答，未确认归档。请点「关闭旁问」，如仍失败请检查 Codex 右栏界面是否变化"
    except (OSError, subprocess.SubprocessError, ValueError, AttributeError):
        pass
    if answer:
        return {"ok": True, "text": answer, "warning": warning}
    return fail("未确认旁问送达，" + warning)


def codex_file_by_id(sid):
    if not UUID_RE.fullmatch(sid or ""):
        return ""
    fs = glob.glob(os.path.join(codex_sessions_root(), "*", "*", "*", f"rollout-*{sid}.jsonl*"))
    fs = [p for p in fs if p.endswith((f"-{sid}.jsonl", f"-{sid}.jsonl.zst"))]
    if len(fs) != 1:
        return ""
    meta = _codex_meta(fs[0])
    return fs[0] if meta.get("id") == sid and not _codex_side(meta) and not _codex_subagent(meta) else ""

def codex_file_of(pid, cwd, created_ms=0, sid="", records=None):
    # 新窗口首发前没有记录。同目录同一时刻可能有别的主会话和子任务。
    files = codex_primary_files(pid, records)
    if len(files) == 1:
        return files[0]
    saved = codex_file_by_id(sid)
    return saved if not files or saved in files else ""

def pi_file_by_id(sid):
    if not UUID_RE.fullmatch(sid or ""):
        return ""
    fs = glob.glob(os.path.join(pi_sessions_root(), "*", f"*_{sid}.jsonl"))
    return max(fs, key=os.path.getmtime) if fs else ""

def pi_file_of(pid, cwd, created_ms=0, sid=""):
    # Pi 不一直占着记录文件，还会改写自己的进程名（ps 里看不到 --session）：
    # 先认会话号（侧栏巡检贴的标签、开终端时的 --session-id / --session，巡检保证不串台），没有再按进程启动时间猜
    if sid:
        return pi_file_by_id(sid)  # 新会话尚未落盘时宁可等，不串读同目录其他好友。
    start = pid_start_ms(pid) if os.name != "nt" else 0
    return find_pi_file(cwd, start or created_ms)

def btw_pi(pid, cwd, cms, argv, sid, q):
    """Pi 顺便问：Pi 没有 /btw，就把当前会话分叉到临时目录、后台问一句、拿回答后删掉分叉；
    原会话一个字不动，终端里正在干的活也不打断（2026-12 实测 pi 1.7.0）。"""
    import tempfile
    f = pi_file_of(pid, cwd, cms, sid)
    if not f:
        return {"ok": False, "error": "没找到这个 Pi 对话的记录，先跟它聊一句再顺便问"}
    cands = argv if argv and all(isinstance(x, list) for x in argv) else [argv or []]
    ca = next((c for c in (_cli_args("pi", x) for x in cands) if c), [])
    extra = []
    for n in ("--model", "--provider", "--thinking"):
        v = _flag_val(ca, [n])
        if v:
            extra += [n, v]
    pi = shutil.which("pi") or os.path.expanduser("~/.local/bin/pi")
    tmp = tempfile.mkdtemp(prefix="pi-btw-")
    prompt = "（顺便问一句：只回答下面的问题，不改文件、不接着干主线的活）\n" + q
    try:
        r = subprocess.run([pi, "-p", "--fork", f, "--session-dir", tmp, *extra, "--tools", "read,grep,find,ls", prompt],
                           cwd=cwd if cwd and os.path.isdir(cwd) else None, capture_output=True, text=True, timeout=170)
    except subprocess.TimeoutExpired:
        return {"ok": False, "error": "等了快三分钟没答完，换个短点的问题再试"}
    except Exception as e:
        return {"ok": False, "error": str(e)[:200]}
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    text = (r.stdout or "").strip()
    if r.returncode != 0 or not text:
        return {"ok": False, "error": ((r.stderr or "").strip()[-200:] or "没答出来")}
    return {"ok": True, "text": text}

def session_of(kind, pid, cwd, created_ms=0, argv=None, hint=""):
    """这个对话现在的会话号；还没有（比如 Gemini 新对话一句话都没说）返回空。hint：侧栏上次记下的会话号。"""
    # 侧栏贴的标签比开终端时的命令新（原地复活、对话里换过会话），先认标签
    sid = hint or argv_session(kind, argv or [])
    if kind == "agy":
        return find_agy_cid(pid, sid)
    if kind == "codex":
        f = codex_file_of(pid, cwd, created_ms, sid)
        if not f:
            return ""
        got = str(_codex_meta(f).get("id") or "")
        if UUID_RE.fullmatch(got):
            return got
        m = UUID_RE.search(os.path.basename(f))
        return m.group(0) if m else ""
    if kind == "pi":
        f = pi_file_of(pid, cwd, created_ms, sid)
        if not f:
            return ""
        try:
            with open(f, encoding="utf-8") as fh:
                got = str(json.loads(fh.readline() or "{}").get("id") or "")
        except Exception:
            got = ""
        if UUID_RE.fullmatch(got):
            return got
        m = UUID_RE.search(os.path.basename(f))
        return m.group(0) if m else ""
    if kind == "codebuddy":
        f = codebuddy_file_of(pid, cwd, created_ms, sid)
        if not f:
            return ""
        return _file_sid(f)
    if kind == "doubao":
        if sid and DOUBAO_SID_RE.fullmatch(str(sid)):
            return str(sid)
        dsid, _ = find_doubao_session(cwd, pid_start_ms(pid) or created_ms)
        return dsid
    return ""

def _file_sid(f):
    """会话文件对应的会话号：Codex 看 session_meta，CodeBuddy 看 sessionId，Pi 看第一行，都没有就取文件名里的。"""
    got = ""
    try:
        if "/.codex/" in f:
            got = str(_codex_meta(f).get("id") or "")
        elif "/.codebuddy/" in f:
            with open(f, encoding="utf-8") as fh:
                got = str(json.loads(fh.readline() or "{}").get("sessionId") or "")
        else:
            with open(f, encoding="utf-8") as fh:
                got = str(json.loads(fh.readline() or "{}").get("id") or "")
    except Exception:
        got = ""
    if UUID_RE.fullmatch(got):
        return got
    m = UUID_RE.search(os.path.basename(f))
    return m.group(0) if m else ""

def sessions_batch(items):
    """侧栏一次交来所有 Gemini/Codex/Pi 终端：[{addr, kind, pid, cwd, cms, argv, hint}] → {addr: 会话号}。
    先认「写死的」：进程开着的记录文件（agy、codex）、侧栏标签、启动参数；
    剩下没着落的才按「进程启动后新建的会话」去猜，而且排除别的终端已经认领的，同一文件夹开好几个也不串。"""
    out, known = {}, {}
    for it in items:
        kind, pid, cwd = it.get("kind"), str(it.get("pid") or ""), str(it.get("cwd") or "")
        cms = int(it.get("cms") or 0)
        hint = it.get("hint") if (UUID_RE.fullmatch(it.get("hint") or "") or (kind == "doubao" and DOUBAO_SID_RE.fullmatch(it.get("hint") or ""))) else ""
        argv_sid = argv_session(kind, it.get("argv") or [])
        sid = ""
        if kind == "agy":
            if str(it.get("hintPid") or "") != pid:
                hint = ""
            opened = agy_open_ids(pid)
            sid = find_agy_cid(pid, hint or argv_sid, opened=opened)
            if sid:
                known[it.get("addr")] = (sid, 3 if opened else 2 if sid == argv_sid else 1)
            continue
        elif kind == "codex":
            if it.get("hintPid") and str(it["hintPid"]) != pid:
                hint = ""
            fs = codex_primary_files(pid)
            if len(fs) == 1:
                sid = _file_sid(fs[0])
            elif len(fs) > 1 and codex_file_by_id(hint or argv_sid) not in fs:
                continue
        elif kind == "codebuddy":
            fs = [p for p in _open_files(pid, "/.codebuddy/projects/") if p.endswith(".jsonl")]
            sid = _file_sid(fs[0]) if fs else ""
        if not sid and kind == "pi" and hint:
            # 标签比启动参数新（原地复活时侧栏当场贴的）；但它要是早于这个进程、而这个进程又新建了会话，说明是在同一终端里重开的新 Pi
            hf = pi_file_by_id(hint)
            start = pid_start_ms(pid)
            if hf and start and os.path.getmtime(hf) * 1000 < start - 5000:
                hint = ""
        # 来源强弱：进程开着的文件 3 > 启动参数 2 > 标签 1（标签可能是以前猜错的）
        rank = 3 if sid else 0
        if not sid:
            sid, rank = (hint, 1) if hint else (argv_sid, 2) if argv_sid else ("", 0)
            if kind == "pi" and hint and argv_sid == hint:
                rank = 2
        if kind == "codex" and sid and not codex_file_by_id(sid):
            sid = ""
        if sid:
            known[it.get("addr")] = (sid, rank)
    # 同一个会话号被两个终端认领：来源强的留下，弱的重新查
    best = {}
    for addr, (sid, rank) in known.items():
        if sid not in best or rank > best[sid][1]:
            best[sid] = (addr, rank)
    known = {addr: sid for addr, (sid, rank) in known.items() if best[sid][0] == addr}
    taken = set(known.values())
    for it in items:
        addr = it.get("addr")
        if addr in known:
            out[addr] = known[addr]
            continue
        kind, pid, cwd = it.get("kind"), str(it.get("pid") or ""), str(it.get("cwd") or "")
        if kind in ("agy", "codex"):
            out[addr] = ""
            continue
        start = pid_start_ms(pid) or int(it.get("cms") or 0)
        f = ""
        if kind == "pi":
            f = find_pi_file(cwd, start, exclude=taken)
        elif kind == "codebuddy":
            f = find_codebuddy_file(cwd, start, exclude=taken)
        elif kind == "doubao":
            dsid, _ = find_doubao_session(cwd, start, exclude=taken)
            if dsid and dsid not in taken:
                out[addr] = dsid
                taken.add(dsid)
            else:
                out[addr] = ""
            continue
        sid = _file_sid(f) if f else ""
        if sid and sid not in taken:
            out[addr] = sid
            taken.add(sid)
        else:
            out[addr] = ""
    return out

GROUP_COLORS = ["#0b5cb8", "#7c3aed", "#b45309", "#0f766e", "#be185d", "#4338ca"]

HC_RELAY = re.compile(r"<hc\b[^>]*>[\s\S]*?(</hc>|$)")

def run_group(members_json):
    try:
        members = json.loads(members_json)
    except Exception:
        return {"stamp": "", "msgs": []}
    # 计算最早一个子对话的创建时间（往前宽限 90 秒，保留拉群指令，滤掉更早的旧单聊）
    # 2026-11-29：成员是「用原会话 id 重新拉回来」的时，终端创建时间是新造的时间，会把群里的旧消息全滤掉，
    # 群看起来像空的。这种情况改用它那个会话里最早一条消息的时间当初点（拿不到就还按创建时间）。
    kid_starts = []
    for _m in members:
        if _m.get("isParent"):
            continue
        _cms = int(_m.get("created_ms") or 0) / 1000.0
        _start = _cms if _cms > 0 else 0.0
        _sid = _m.get("sid") or ""
        if _sid and not _m.get("isHarness") and not _m.get("isDoubao") and not _m.get("isAgy") and not _m.get("isCodex") and not _m.get("isPi") and not _m.get("isCodebuddy"):
            try:
                _ts0 = [x.get("ts") for x in run_claude(_sid).get("msgs", []) if x.get("ts")]
                if _ts0 and (_start == 0.0 or min(_ts0) < _start):
                    _start = min(_ts0)
            except Exception:
                pass
        if _start > 0:
            kid_starts.append(_start)
    since_ts = (min(kid_starts) - 90.0) if kid_starts else 0.0

    merged = []
    stamps = []
    host_plan, host_codex = None, None
    codex_claimed = set()
    bound_sessions = set()
    def pi_sid(m):
        return m.get('piHint') or argv_session('pi', m.get('piArgs') or [])
    def cb_sid(m):
        return m.get('cbHint') or argv_session('codebuddy', m.get('cbArgs') or [])
    claimed = {pi_sid(m) for m in members if m.get('isPi')} - {''}
    cb_claimed = {cb_sid(m) for m in members if m.get('isCodebuddy')} - {''}
    for idx, m in enumerate(members):
        is_parent = bool(m.get("isParent"))
        is_agy = bool(m.get("isAgy"))
        name = m.get("name") or m.get("addr") or "成员"
        color = GROUP_COLORS[idx % len(GROUP_COLORS)]
        # 同目录群成员只能用绑定的会话号，不按最新修改时间猜测。
        if m.get("isHarness") or m.get("isDoubao"):
            local = bool(m.get("isHarness"))
            sid = str(m.get("harnessHint" if local else "doubaoHint") or "")
            if not (UUID_RE if local else DOUBAO_SID_RE).fullmatch(sid) or sid in bound_sessions:
                continue
            bound_sessions.add(sid)
            res = run_local_dsh(sid) if local else run_doubao(m.get("pid", ""), "", sid=sid)
        elif is_agy:
            res = run_agy(m.get("pid", ""), m.get("cwd", ""), int(m.get("created_ms") or 0), title_only=False)
        elif m.get("isCodex"):
            # 同目录多个成员不能用目录和启动时间猜会话，优先前台文件，其次已绑定的会话号。
            pid = m.get("pid", "")
            active = codex_primary_files(pid)
            hint = codex_file_by_id(m.get("codexHint") or "")
            path = active[0] if len(active) == 1 else hint if hint and (not active or hint in active) else ""
            if not path or path in codex_claimed or _codex_side(_codex_meta(path)):
                continue
            codex_claimed.add(path)
            res = run_codex(pid, "", exact_file=path)
            if is_parent:
                host_codex = {k: res.get(k) for k in ("windows", "ctx", "model", "question", "resolvedQuestion")}

        elif m.get("isPi"):
            sid = pi_sid(m)
            if not sid:
                cms = int(m.get('created_ms') or 0)
                file = find_pi_file(m.get('cwd'), cms, exclude=claimed) if m.get('cwd') and cms else ''
                sid = _file_sid(file) if file else ''
            if sid:
                claimed.add(sid)
            res = run_pi('', '', sid=sid) if sid else {'stamp': '', 'msgs': []}
        elif m.get("isCodebuddy"):
            sid = cb_sid(m)
            if not sid:
                cms = int(m.get('created_ms') or 0)
                file = find_codebuddy_file(m.get('cwd'), cms, exclude=cb_claimed) if m.get('cwd') and cms else ''
                sid = _file_sid(file) if file else ''
            if sid:
                cb_claimed.add(sid)
            res = run_codebuddy(m.get("pid", ""), m.get("cwd", ""), int(m.get("created_ms") or 0), sid=sid)
        else:
            res = run_claude(m.get("sid", "")) if m.get("sid") else {"stamp": "", "msgs": []}
        if is_parent and res.get("plan") and (res["plan"].get("native") or (res.get("planTime") or 0) >= since_ts):
            host_plan = res["plan"]
        stamps.append(f"{m.get('addr')}:{res.get('stamp', '')}")
        for msg in res.get("msgs", []):
            ts = msg.get("ts") or 0.0
            if since_ts > 0 and ts > 0 and ts < since_ts:
                continue
            if msg.get("who") == "me":
                if msg.get("relay"):
                    continue  # 成员经 hc 转给群主的汇报，成员自己的回复已单独显示
                # 经 hc 转来的（群主派活、成员互相汇报）带 <hc from=…> 标记，不算用户发言；剩下的才是用户自己打的字
                t = HC_RELAY.sub("", str(msg.get("text") or ""))
                t = re.sub(r"</?pasted_content[^>]*>", "", t).strip()
                if not t:
                    continue
                core = t
                if not is_parent:
                    t = f"@{name} {t}"  # 用户在群里 @ 单个成员发的话
                merged.append({**msg, "text": t, "sender": CALL_NAME, "badge": "群主老板", "color": "#008a2e", "_core": core})
            else:
                if not msg.get("text") and not msg.get("tools") and not msg.get("codexAgents"):
                    continue
                badge = "👑 群主" if is_parent else "成员"
                merged.append({**msg, "sender": name, "badge": badge, "color": color})
    merged.sort(key=lambda x: x.get("ts") or 0.0)
    # @全体成员是给每个成员各发一份，每个人的记录里都有这句：15 秒内正文相同的用户发言合并成一条，标成 @全体成员
    deduped = []
    for msg in merged:
        core = msg.pop("_core", None)
        if core is not None:
            prev = next((x for x in reversed(deduped[-12:]) if x.get("_core2") == core and abs((x.get("ts") or 0) - (msg.get("ts") or 0)) < 15), None)
            if prev is not None:
                prev["_hits"] = prev.get("_hits", 1) + 1
                prev["text"] = f"@全体成员 {core}"
                continue
            msg["_core2"] = core
        deduped.append(msg)
    for msg in deduped:
        msg.pop("_core2", None)
        msg.pop("_hits", None)
    merged = deduped
    return {"stamp": "|".join(stamps), "msgs": merged[-60:], "hostPlan": host_plan, "hostCodex": host_codex}

def run_local_dsh(sid, full=False):
    """Use only the session explicitly labelled by this terminal, never the latest project session."""
    blank = {"stamp": "", "msgs": []}
    if not re.fullmatch(r"[0-9a-f-]{36}", sid):
        return blank
    folder = os.path.expanduser("~/.local/share/hualun-herdr-dsh/sessions")
    files = glob.glob(os.path.join(folder, "*", "session-"+sid, "session.v4.jsonl.zstd"))
    if len(files) != 1:
        return blank
    file = files[0]
    try:
        from compression import zstd
        with zstd.open(file, "rt") as f:
            lines = f.readlines()
    except (ImportError, OSError, EOFError, ValueError):
        binary = shutil.which("zstd") or "/opt/homebrew/bin/zstd"
        if not os.path.isfile(binary):
            return blank
        lines = subprocess.run([binary, "-dc", file], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=4).stdout.decode("utf-8","replace").splitlines()
    panel = TaskPanel()
    msgs = []
    tools = 0
    for line in lines:
        try:
            e = json.loads(line)
        except ValueError:
            continue
        d = e.get("data") or {}
        if e.get("type") == "tool/call":
            tools += 1
            continue
        if e.get("type") == "user/message" and (d.get("source") or {}).get("kind") == "user":
            who = "me"
            tools = 0
        elif e.get("type") == "assistant/message":
            who = "ai"
            d = d.get("message") or {}
        else:
            continue
        if full:
            check_switch_media(d.get("content"))
        body = "\n".join(b.get("text","") for b in d.get("content",[]) if isinstance(b,dict) and b.get("type") == "text")
        if who == "ai":
            body = panel.text(body, e["time"] / 1000)
        if not body.strip():
            continue
        ts = e["time"] / 1000
        msgs.append({"who":who, "text":body, "t":datetime.fromtimestamp(ts).strftime("%H:%M"), "ts":ts, "tools":tools})
    return {"stamp":sid+":"+str(os.stat(file).st_mtime_ns), "msgs":msgs if full else msgs[-60:], **panel.fields()}


def switch_text(msgs, limit=50000):
    """只交接用户原话和回答。先检查全文，再按 Unicode 字符数留首尾。"""
    rows = []
    relay = False
    for msg in msgs:
        who = msg.get("who")
        if who == "me":
            relay = bool(msg.get("relay"))
        if relay or who not in ("me", "ai"):
            continue
        text = str(msg.get("text") or "").strip()
        if msg.get("media") or re.search(r"直接看视频|听音频", text):
            return {"blocked": "media"}
        if re.search(r"token|cookie|api[\s_.-]*key|\bsk-|password|passwd|bearer\s+|密钥|密码|验证码|银行卡|身份证", text, re.I):
            return {"blocked": "credentials"}
        if re.search(r"[\x00-\x08\x1b]", text):
            return {"blocked": "controls"}
        if text:
            rows.append({"who":who, "text":text})
    total = sum(len(m["text"]) for m in rows)
    if total <= limit:
        return {"msgs":rows}

    # 留开头三轮（最长占三成），余量全部给最近的对话。单条很长时也保留两端。
    head = 0
    questions = 0
    for row in rows:
        questions += row["who"] == "me"
        if questions > 3:
            break
        head = min(head + len(row["text"]), limit * 3 // 10)
    def take(items, budget, tail=False):
        result = []
        for row in items:
            if budget <= 0:
                break
            text = row["text"][-budget:] if tail else row["text"][:budget]
            result.append({"who":row["who"], "text":text})
            budget -= len(text)
        return result
    omitted = {"who":"omitted", "text":f"中间省略 {total-limit} 字"}
    return {"msgs":take(rows,head) + [omitted] + take(reversed(rows),limit-head,True)[::-1]}


def switch_export(kind, sid):
    # 不沿用聊天窗的最近 30 轮和单条折叠上限，也不按目录猜另一条会话。
    if not (DOUBAO_SID_RE if kind=="doubao" else UUID_RE).fullmatch(sid):
        return {"noread":True}
    try:
        if kind == "codex":
            f = codex_file_by_id(sid)
            if not f:
                return {"noread":True}
            data = run_codex("", "", exact_file=f, full=True)
        elif kind in ("claude","ollama"):
            data = (run_claude if kind=="claude" else run_local_dsh)(sid, full=True)
        else:
            run = {"agy":run_agy,"pi":run_pi,"codebuddy":run_codebuddy,"doubao":run_doubao}[kind]
            data = run("", "", sid=sid, full=True)
        if data.get("noread"):
            return {"noread":True}
        return switch_text(data["msgs"])
    except SwitchMedia:
        return {"blocked":"media"}


def clean_switch_context(name=""):
    """仅限本功能创建的私有文件。无指定文件时只清理超过七天的文件。"""
    import stat, time
    folder = os.path.join(HQ_DATA, "model-switch-handover", "context")
    if os.path.islink(os.path.dirname(folder)) or os.path.islink(folder):
        raise ValueError("交接目录异常")
    if not os.path.isdir(folder):
        return {"removed":0}
    cutoff = time.time()-7*86400
    removed = 0
    for item in ([name] if name else os.listdir(folder)):
        if not re.fullmatch(r"turns-[a-zA-Z0-9_-]+\.json", item):
            continue
        path = os.path.join(folder,item)
        try:
            info = os.lstat(path)
            if stat.S_ISREG(info.st_mode) and (name or info.st_mtime < cutoff):
                os.unlink(path)
                removed += 1
        except FileNotFoundError:
            pass
    return {"removed":removed}


def main():
    args = sys.argv[1:]
    if not args:
        print(json.dumps({"stamp": "", "msgs": []}))
        return
    mode = args[0]

    def tail(a):
        """<pid> <cwd> [created_ms] [argv_json] [session]"""
        pid = a[0] if len(a) > 0 else ""
        cwd = a[1] if len(a) > 1 else ""
        cms = int(a[2]) if len(a) > 2 and a[2].isdigit() else 0
        try:
            argv = json.loads(a[3]) if len(a) > 3 and a[3] else []
        except Exception:
            argv = []
        hint = a[4] if len(a) > 4 and (UUID_RE.fullmatch(a[4] or "") or DOUBAO_SID_RE.fullmatch(a[4] or "")) else ""
        return pid, cwd, cms, argv if isinstance(argv, list) else [], hint

    if mode == "switch-export":
        res = switch_export(*args[1:3])
    elif mode == "switch-clean":
        res = clean_switch_context(*args[1:2])
    elif mode == "terminal-panel":
        res = terminal_panel(args[1])
    elif mode == "lite-codex":
        res = lite_codex(*args[1:3])
    elif mode == "btw-codex":
        res = btw_codex(*args[1:4])
    elif mode == "close-codex-side":
        res = close_codex_side(*args[1:4])
    elif mode == "codex-progress":
        res = codex_progress(args[1:])
    elif mode == "codex-card":
        res = codex_card(args[1])
    elif mode in ("codex-question", "codex-target", "codex-target-model"):
        # <pid> [session tagged_pid [cwd created_ms argv_json]]
        pid, cwd, cms, argv, _ = tail([args[1], *args[4:]])
        res = codex_target(pid, mode == "codex-question", *args[2:4], with_model=mode == "codex-target-model",
                           cwd=cwd, created_ms=cms, argv=argv)
    elif mode == "ollama":
        res = run_local_dsh(args[-1])
    elif mode == "claude":
        res = run_claude(args[1] if len(args) > 1 else "")
    elif mode in ("agy", "agy-title", "codex", "pi", "codebuddy", "doubao"):
        kind = "agy" if mode == "agy-title" else mode
        pid, cwd, cms, argv, hint = tail(args[1:])
        sid = hint or argv_session(kind, argv)
        if kind == "agy":
            res = run_agy(pid, cwd, cms, title_only=(mode == "agy-title"), sid=sid)
        elif kind == "codex":
            res = run_codex(pid, cwd, cms, sid, argv=argv)
        elif kind == "codebuddy":
            res = run_codebuddy(pid, cwd, cms, sid)
        elif kind == "doubao":
            res = run_doubao(pid, cwd, cms, sid)
        else:
            res = run_pi(pid, cwd, cms, sid)
    elif mode == "sid":
        kind = args[1] if len(args) > 1 else ""
        pid, cwd, cms, argv, hint = tail(args[2:])
        res = {"session": session_of(kind, pid, cwd, cms, argv, hint) if kind in ("agy", "codex", "pi", "codebuddy", "doubao") else ""}
    elif mode == "sids":
        try:
            items = json.loads(args[1]) if len(args) > 1 else []
        except Exception:
            items = []
        res = sessions_batch([x for x in items if isinstance(x, dict) and x.get("kind") in ("agy", "codex", "pi", "codebuddy", "doubao")])
    elif mode == "btw-pi":
        # talk.py btw-pi <pid> <cwd> <created_ms> <argv_json> <session> <问题>
        pid, cwd, cms, argv, hint = tail(args[1:6])
        res = btw_pi(pid, cwd, cms, argv, hint or argv_session("pi", argv), args[6] if len(args) > 6 else "")
    elif mode == "group":
        res = run_group(args[1] if len(args) > 1 else "[]")
    else:
        res = run_claude(mode)
    print(json.dumps(res, ensure_ascii=False))

if __name__ == "__main__":
    # stdout 是 Herdr 读取的 UTF-8 JSON 管道，不是 Windows 的 GBK 控制台。
    sys.stdout.reconfigure(encoding="utf-8")
    main()
