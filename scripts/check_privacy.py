#!/usr/bin/env python3
"""发布前隐私检查：扫出个人电脑路径、邮箱、各类密钥格式就报错。
另可在仓库根目录放 .privacy-words（已在 .gitignore，不会上传），一行一个私人词（真名、家人名等），也一起拦。
用法：python3 scripts/check_privacy.py"""
import os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKIP_DIRS = {".git", "node_modules", "__pycache__"}
BIN = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".wav", ".mp3", ".ico", ".zip"}
RULES = [
    ("个人电脑路径", re.compile(r"/Users/(?!\$|<|\{|you\b|me\b|USER\b|example\b)[A-Za-z0-9._-]+/")),
    ("临时目录路径", re.compile(r"/private/tmp/claude-\d+|/var/folders/[A-Za-z0-9._/-]+")),
    ("邮箱", re.compile(r"\b[A-Z0-9._%+-]+@(?!example\.|anthropic\.com)[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I)),
    ("私钥", re.compile(r"BEGIN (?:OPENSSH |RSA |EC )?PRIVATE KEY")),
    ("GitHub 令牌", re.compile(r"gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}")),
    ("API 密钥", re.compile(r"\bsk-[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16}|AIza[0-9A-Za-z_-]{30,}")),
]
words_file = os.path.join(ROOT, ".privacy-words")
if os.path.exists(words_file):
    for w in open(words_file, encoding="utf-8").read().split("\n"):
        w = w.strip()
        if w and not w.startswith("#"):
            RULES.append((f"私人词「{w[:1]}…」", re.compile(re.escape(w))))
found = 0
for d, dirs, files in os.walk(ROOT):
    dirs[:] = [x for x in dirs if x not in SKIP_DIRS]
    for f in files:
        p = os.path.join(d, f)
        rel = os.path.relpath(p, ROOT)
        if rel in (".privacy-words", ".git") or os.path.splitext(f)[1].lower() in BIN:
            continue
        try:
            text = open(p, encoding="utf-8").read()
        except (UnicodeDecodeError, OSError):
            continue
        for i, line in enumerate(text.split("\n"), 1):
            for name, rx in RULES:
                if rx.search(line):
                    found += 1
                    print(f"[{name}] {rel}:{i}")
print("隐私检查：通过" if not found else f"隐私检查：发现 {found} 处，先处理再发布")
sys.exit(1 if found else 0)
