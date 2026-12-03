#!/usr/bin/env python3
"""Bot 档案自查：做法要写在 Skill 里，Bot 只写指向。

查三件事：
1. role / output / sig / skills 里有没有像「具体做法」的字眼（几秒、几步、先…再…、停下确认）。
   以下不算：「」里的口头禅和原话；output 里讲回复格式的先后（如「先给结论，再列下一步」）；
   在它指向的 Skill 原文里一字不差能找到的句子（那是摘来的红线）。
2. 指向的 Skill（写成 Skill「名字」、Skill `名字`、`名字` Skill）在 ~/.claude/skills/ 里存不存在。
3. role 里有没有【红线】。

用法：python3 check_bots.py [--id <Bot id>] [friends.json 路径]
有问题时退出码为 1：新建或改 Bot 时，必须查到 0 处才写进 friends.json。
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

args = sys.argv[1:]
ONLY = None
if "--id" in args:
    i = args.index("--id"); ONLY = args[i + 1]; del args[i:i + 2]
FRIENDS = Path(args[0]) if args else Path(HQ_DATA) / "friends.json"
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
POINTER = [r"(?<!该 )(?<!该)Skill\s*[「`]([^」`]+)[」`]", r"`([^`]+)`\s*Skill"]
squash = lambda s: re.sub(r"\s+", "", s)


def skill_text(names):
    out = ""
    for n in names:
        d = SKILLS / n
        if d.exists():
            out += "".join(p.read_text(encoding="utf-8", errors="ignore") for p in d.rglob("*.md"))
    return squash(out)


def main() -> int:
    data = json.loads(FRIENDS.read_text(encoding="utf-8"))
    problems = 0
    for f in data.get("friends", []):
        if ONLY and f.get("id") != ONLY:
            continue
        notes = []
        role = f.get("role", "")
        if "【红线】" not in role:
            notes.append("role 里缺【红线】")
        names = {m for pat in POINTER for m in re.findall(pat, role)}
        for name in sorted(names):
            if not (SKILLS / name).exists():
                notes.append(f"指向的 Skill「{name}」不在 {SKILLS}")
        src = skill_text(names)
        for key in FIELDS:
            text = f.get(key, "")
            if key == "role":  # 【人物】是性格，不查
                text = re.sub(r"【人物】.*?(?=【|$)", "", text, flags=re.S)
            text = re.sub(r"「[^」]*」", "「」", text)  # 口头禅、原话不查
            for pat, why in DETAIL:
                if key == "output" and why == "写了先后顺序":
                    continue  # 回复格式的先后可以写
                for m in re.finditer(pat, text):
                    a = max(text.rfind(c, 0, m.start()) for c in "；。\n") + 1
                    b = min([x for x in (text.find(c, m.end()) for c in "；。\n") if x >= 0] or [len(text)])
                    clause = text[a:b].strip("（）() ")
                    if len(squash(clause)) >= 6 and squash(clause) in src:
                        continue  # Skill 原文里有，是摘来的
                    notes.append(f"{key}：{why} …{clause[:40]}…（Skill 原文里找不到这句）")
        if notes:
            problems += len(notes)
            print(f"■ {f.get('id')} {f.get('name')}")
            for n in notes:
                print(f"  - {n}")
    if problems:
        print(f"\n共 {problems} 处没过：要么挪进 Skill（改 Skill 先报用户批），要么从 Bot 里删掉。不能留着不管。")
        return 1
    print("全部干净：Bot 只写指向，没发现抄进来的做法。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
