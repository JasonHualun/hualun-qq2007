"""给 hualun-agents / hualun-chat 汇总侧栏要用的数据，写到 <数据文件夹>/hualun-desk.json（单独一个文件名，不和别的插件的 desk.json 抢）。

hualun-agents 每 20 秒跑一次。只读本机已有的文件，缺哪样就少显示哪样，不报错：
- projects：最近用过的项目文件夹（新对话里的「最近项目」）。来源：Herdr 里开着的终端的文件夹，
  加上 ~/.claude/projects 里 14 天内的 Claude Code 会话记录。
- sessions：开在 Herdr 里的 Claude Code 对话，带上它们的进度条（侧栏进度条、群顶部「群任务清单」）。
  来源：hc 列出的终端 → 前台进程号 → ~/.claude/sessions/<pid>.json 里的会话号；
  进度条来自 plan-progress 插件的存档（没装这个插件就没有进度条）。
- today：今天按 API 价折算的花费（底部额度栏显示）。来源：Claude Code 状态栏命令 herdr-statusline 写的
  <数据文件夹>/sessions/<会话号>.json 里的累计花费；没接状态栏就是 0，额度栏不显示。
  算法：每个对话当前累计花费 − 今天第一次看到它时的累计花费（今天才出现的从 0 算）。
"""
import glob
import json
import os
import shutil
import subprocess
import time
from datetime import datetime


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

HOME = os.path.expanduser("~")
DIR = HQ_DATA
OUT = os.path.join(DIR, "hualun-desk.json")
HC = shutil.which("hc") or os.path.join(HOME, ".local", "bin", "hc")
now = time.time()


def load(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def hc(*args):
    try:
        r = subprocess.run([HC, *args], capture_output=True, text=True, timeout=5)
        return json.loads(r.stdout) if r.returncode == 0 else None
    except Exception:
        return None


def first_cwd(path):
    """会话记录前 50 行里第一次出现的 cwd（会话最初打开的文件夹）。"""
    try:
        with open(path, "rb") as f:
            for i, raw in enumerate(f):
                if b'"cwd"' in raw:
                    return json.loads(raw).get("cwd")
                if i > 50:
                    break
    except Exception:
        pass
    return None


# 开在 Herdr 里的终端
terms = [t for t in (hc("ls") or {}).get("terminals", []) if t.get("state") == "live"]

# Claude Code 对话：终端前台进程号 → 会话号
sessions = []
for t in terms:
    if t.get("agent") != "claude-code":
        continue
    pid = ((hc("get", t["address"]) or {}).get("foreground") or {}).get("pid")
    info = load(os.path.join(HOME, ".claude", "sessions", f"{pid}.json"), {}) if pid else {}
    sid = info.get("sessionId")
    if not sid:
        continue
    cwd = info.get("cwd") or t.get("cwd")
    sessions.append({"id": sid, "cwd": cwd, "name": os.path.basename(cwd or "?"), "terminal": t["address"], "plans": []})

# 进度条（plan-progress 插件存档，可选）
store = {}
for path in glob.glob(os.path.join(HOME, ".claude", "plugins", "store", "plan-progress_*.json")):
    store = load(path, {}) or {}
    break
for s in sessions:
    for p in store.get("plans:" + s["id"]) or []:
        steps = [x for st in p.get("stages", []) for x in st.get("steps", [])]
        s["plans"].append({
            "title": p.get("title") or p.get("id"),
            "state": p.get("state"),
            "done": sum(x.get("status") in ("done", "skipped") for x in steps),
            "total": len(steps),
            "active": next((x["title"] for x in steps if x.get("status") == "active"), None),
            "note": p.get("note"),
        })

# 今日花费
SESS = os.path.join(DIR, "sessions")
CACHE = os.path.join(DIR, "hualun-cost-cache.json")
day = datetime.now().strftime("%Y-%m-%d")
cache = load(CACHE, {}) or {}
if cache.get("date") != day:   # 新的一天：昨天最后的累计值就是今天的起点
    cache = {"date": day, "base": dict(cache.get("last") or {}), "last": dict(cache.get("last") or {})}
base, last, today = cache.setdefault("base", {}), cache.setdefault("last", {}), 0.0
for path in glob.glob(os.path.join(SESS, "*.json")):
    st = load(path, None)
    if not isinstance(st, dict):
        continue
    upd = st.get("updated") or os.path.getmtime(path)
    if now - upd > 7 * 86400:
        try:
            os.remove(path)
        except OSError:
            pass
        continue
    sid = st.get("session_id")
    cost = (st.get("cost") or {}).get("total_cost_usd") or 0
    if not sid or not isinstance(cost, (int, float)):
        continue
    if sid not in base:
        base[sid] = 0 if datetime.fromtimestamp(upd).strftime("%Y-%m-%d") == day else cost
    if cost < base[sid]:
        base[sid] = 0  # 会话被清空重来
    last[sid] = cost
    today += cost - base[sid]
try:
    tmpc = f"{CACHE}.{os.getpid()}"
    with open(tmpc, "w", encoding="utf-8") as f:
        json.dump(cache, f)
    os.replace(tmpc, CACHE)
except OSError:
    pass

# 最近项目：开着的终端优先，再补 Claude Code 会话记录
recent = [(now, t.get("cwd")) for t in terms]
for path in glob.glob(os.path.join(HOME, ".claude", "projects", "*", "*.jsonl")):
    try:
        mt = os.path.getmtime(path)
    except OSError:
        continue
    if now - mt > 14 * 86400:
        continue
    recent.append((mt, first_cwd(path)))
recent.sort(key=lambda x: -x[0])
projects, seen = [], set()
skip = ("/private/", "/tmp/", "/var/", os.path.join(HOME, "Library") + "/", os.path.join(HOME, ".") )
for _mt, cwd in recent:
    if not cwd or cwd in seen or cwd in (HOME, "/") or cwd.startswith(skip) or not os.path.isdir(cwd):
        continue
    seen.add(cwd)
    projects.append({"cwd": cwd, "name": os.path.basename(cwd)})
    if len(projects) >= 8:
        break

os.makedirs(DIR, exist_ok=True)
tmp = f"{OUT}.{os.getpid()}"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump({"updated": int(now), "today": round(today, 2), "sessions": sessions, "projects": projects}, f, ensure_ascii=False)
os.replace(tmp, OUT)
