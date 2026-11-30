# 通过 Antigravity 官方 CLI `agy -p "/usage"` 获取 Gemini 5小时 / 本周真实额度百分比与重置时间。
# 带 3 分钟本地缓存（<数据文件夹>/gemini-quota.json），传 --force 强制立即刷新。
import json, os, re, shutil, subprocess, sys, time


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

CACHE = os.path.join(HQ_DATA, "gemini-quota.json")
TTL = 180  # 3 分钟缓存，既实时又省资源

def read_cache():
    if not os.path.exists(CACHE):
        return None
    try:
        with open(CACHE, encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:
        return None

def agy_path():
    # Herdr 从 Finder 打开时 PATH 里常常没有 ~/.local/bin，补找一下
    return shutil.which("agy") or next((p for p in (os.path.expanduser("~/.local/bin/agy"), "/opt/homebrew/bin/agy", "/usr/local/bin/agy") if os.access(p, os.X_OK)), None)

def fetch_live():
    agy = agy_path()
    if not agy:  # 没装 Gemini（agy）：不查，额度栏那边也不会显示 Gemini
        return None
    r = subprocess.run([agy, "-p", "/usage"], capture_output=True, text=True, timeout=25)
    if r.returncode != 0:
        return None
    windows = []
    five_hour = None
    weekly = None
    for line in (r.stdout or "").splitlines():
        parts = [p.strip() for p in line.split("\t")]
        if len(parts) < 4:
            continue
        group, metric, pct_s, reset_at = parts[0], parts[1], parts[2], parts[3]
        if "gemini" not in group.lower():
            continue
        m = re.search(r"(\d+(?:\.\d+)?)\s*%", pct_s)
        if not m:
            continue
        rem = float(m.group(1))
        used = max(0.0, min(100.0, round(100.0 - rem, 1)))
        item = {"used_percentage": used, "remaining_percentage": rem, "resets_at": reset_at}
        ml = metric.lower()
        if "five hour" in ml or "5" in ml:
            five_hour = item
        elif "week" in ml:
            weekly = item
    if five_hour:
        windows.append(["5小时", five_hour])
    if weekly:
        windows.append(["本周", weekly])
    if not windows:
        return None
    data = {"at": int(time.time() * 1000), "windows": windows}
    os.makedirs(os.path.dirname(CACHE), exist_ok=True)
    tmp = f"{CACHE}.tmp.{os.getpid()}"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False)
    os.replace(tmp, CACHE)
    return data

def main():
    force = "--force" in sys.argv[1:]
    cached = read_cache()
    if not force and cached and (time.time() * 1000 - cached.get("at", 0)) < TTL * 1000:
        print(json.dumps(cached, ensure_ascii=False))
        return
    live = None
    try:
        live = fetch_live()
    except Exception:
        pass
    out = live or cached or {"at": 0, "windows": []}
    print(json.dumps(out, ensure_ascii=False))

if __name__ == "__main__":
    main()
