#!/usr/bin/env python3
"""Bot 档案自查：做法要写在 Skill 里，Bot 只写指向。

查三件事，只提醒不改文件：
1. role / output / sig / skills 里有没有像「具体做法」的字眼（几秒、几步、先…再…、停下确认）。
2. 指向的 Skill（写成 Skill「名字」）在 ~/.claude/skills/ 里存不存在。
3. role 里有没有【红线】。

用法：python3 check_bots.py [friends.json 路径]
"""
import json
import re
import sys
from pathlib import Path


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

FRIENDS = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(HQ_DATA) / "friends.json"
SKILLS = Path.home() / ".claude/skills"
# 安装时下面这个占位符会换成用户设的称呼；没换（直接在仓库里跑）也不影响其他检查
CALL = re.escape("__CALLNAME__")

DETAIL = [
    (r"\d+\s*[–\-~到至]?\s*\d*\s*(秒|分钟|小时|步|轮|次|张|版)", "写了具体数量"),
    (r"先[^，。；「」]{1,15}再", "写了先后顺序"),
    (r"第[一二三四五六七八九十\d]+步", "写了第几步"),
    (rf"(列给|发给|给)(用户|{CALL})(确认|过目|定调)|停下(来)?问", "写了在哪停下问用户"),
]
FIELDS = ["role", "output", "sig", "skills"]


def main() -> int:
    data = json.loads(FRIENDS.read_text(encoding="utf-8"))
    problems = 0
    for f in data.get("friends", []):
        notes = []
        role = f.get("role", "")
        if "【红线】" not in role:
            notes.append("role 里缺【红线】")
        for name in re.findall(r"(?<!该 )(?<!该)Skill\s*[「`]([^」`]+)[」`]", role):
            if not (SKILLS / name).exists():
                notes.append(f"指向的 Skill「{name}」不在 {SKILLS}")
        for key in FIELDS:
            text = f.get(key, "")
            if key == "role":  # 【人物】是性格，不查
                text = re.sub(r"【人物】.*?(?=【|$)", "", text, flags=re.S)
            for pat, why in DETAIL:
                for m in re.finditer(pat, text):
                    s = max(0, m.start() - 12)
                    notes.append(f"{key}：{why} …{text[s:m.end() + 12]}…")
        if notes:
            problems += len(notes)
            print(f"■ {f.get('id')} {f.get('name')}")
            for n in notes:
                print(f"  - {n}")
    if problems:
        print(f"\n共 {problems} 处要看：对照 Skill 原文，是做法就挪进 Skill、Bot 只留指向；确实是 Skill 原话的红线可以留。")
    else:
        print("全部干净：Bot 只写指向，没发现抄进来的做法。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
