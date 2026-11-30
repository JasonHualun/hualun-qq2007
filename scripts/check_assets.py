#!/usr/bin/env python3
"""发布前素材检查：仓库里每个图片、声音都必须在 docs/assets.tsv 登记，指纹（SHA-256）要对得上。
用法：python3 scripts/check_assets.py          检查
      python3 scripts/check_assets.py --list   打印未登记文件的指纹，方便补登记"""
import hashlib, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXT = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".wav", ".mp3", ".ogg", ".m4a", ".ico"}
SKIP_DIRS = {".git", "node_modules", "__pycache__", "paste", "thumbs"}
reg = {}
tsv = os.path.join(ROOT, "docs", "assets.tsv")
for line in open(tsv, encoding="utf-8"):
    if line.startswith("#") or not line.strip():
        continue
    path, sha, kind, *_ = line.rstrip("\n").split("\t")
    reg[path] = (sha, kind)
bad, seen = 0, set()
for d, dirs, files in os.walk(ROOT):
    dirs[:] = [x for x in dirs if x not in SKIP_DIRS]
    for f in sorted(files):
        if os.path.splitext(f)[1].lower() not in EXT:
            continue
        p = os.path.join(d, f)
        rel = os.path.relpath(p, ROOT)
        sha = hashlib.sha256(open(p, "rb").read()).hexdigest()
        seen.add(rel)
        if rel not in reg:
            bad += 1
            print(f"[未登记] {rel}" + (f"\t{sha}" if "--list" in sys.argv else ""))
        elif reg[rel][0] != sha:
            bad += 1
            print(f"[指纹不符] {rel}（文件改过，重新登记来源）")
        elif reg[rel][1] == "待替换":
            bad += 1
            print(f"[待替换] {rel}（登记为发布前必须替换）")
for rel in sorted(set(reg) - seen):
    bad += 1
    print(f"[登记了但文件不在] {rel}")
print("素材检查：通过" if not bad else f"素材检查：{bad} 处问题")
sys.exit(1 if bad else 0)
