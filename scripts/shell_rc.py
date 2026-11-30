#!/usr/bin/env python3
"""安装 / 卸载脚本用：在 shell 的启动文件（~/.zshrc 等）末尾加一段「重启后自动接回对话」，卸载时整段删掉。

加的这段有明确的起止标记行；卸载时只删这一段（连同安装时为了隔开而补的换行），文件其余部分逐字不动。
安装前文件不存在、是我们新建的，卸载后只剩空文件就把它删掉。

用法：
  shell_rc.py install   <记录文件> <rc 文件>...
  shell_rc.py uninstall <记录文件>
  shell_rc.py has-revive <rc 文件>...     有 Revive 插件加的那段就返回 0
记录文件（JSON）记下改过哪些文件、补了什么换行、是不是新建的。"""
import json
import os
import sys

BEGIN = "# >>> herdr-qq auto-resume >>>"
END = "# <<< herdr-qq auto-resume <<<"
BLOCK = "\n".join([
    BEGIN,
    "# Hualun QQ2007 安装脚本加的：电脑或 Herdr 重启后，在原来的终端里接回 Claude Code 对话。",
    "# 卸载脚本会整段删掉。临时不想接回：export HERDR_QQ_NO_RESUME=1",
    'if [ -n "$HC_TERMINAL_ID" ] && [ -x "$HOME/.local/bin/herdr-resume" ]; then',
    '  __hq_resume="$("$HOME/.local/bin/herdr-resume" check --shell $$ 2>/dev/null)"',
    '  if [ -z "$__hq_resume" ]; then',
    "    unset __hq_resume",
    "  elif [ -n \"$ZSH_VERSION\" ]; then",
    "    # 等启动文件都跑完、第一个提示符出现前再接回，claude 拿到的是完整的环境和终端",
    "    __hq_resume_once() {",
    "      precmd_functions=(${precmd_functions:#__hq_resume_once})",
    '      eval "$__hq_resume"; unset __hq_resume; unfunction __hq_resume_once',
    "    }",
    "    precmd_functions+=(__hq_resume_once)",
    "  elif [ -n \"$BASH_VERSION\" ]; then",
    "    __hq_resume_once() {",
    '      PROMPT_COMMAND="${PROMPT_COMMAND#__hq_resume_once;}"',
    '      eval "$__hq_resume"; unset __hq_resume; unset -f __hq_resume_once',
    "    }",
    '    PROMPT_COMMAND="__hq_resume_once;${PROMPT_COMMAND}"',
    "  else",
    "    unset __hq_resume",
    "  fi",
    "fi",
    END,
]) + "\n"


def read(path):
    try:
        with open(path, encoding="utf-8", newline="") as f:
            return f.read()
    except FileNotFoundError:
        return None


def write(path, text):
    path = os.path.realpath(path)  # 用户的配置可能是软链接（dotfiles），写到它指向的真文件，链接保留
    mode = os.stat(path).st_mode & 0o777 if os.path.exists(path) else 0o644
    tmp = path + ".herdr-qq.tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode)
    with os.fdopen(fd, "w", encoding="utf-8", newline="") as f:
        f.write(text)
    os.chmod(tmp, mode)
    os.replace(tmp, path)


def span(text):
    """我们那一段在文本里的起止位置（含结束标记行的换行），没有返回 None。"""
    i = text.find(BEGIN + "\n")
    if i < 0 or (i and text[i - 1] != "\n"):
        return None
    j = text.find(END, i)
    if j < 0:
        return None
    j += len(END)
    if text[j:j + 1] == "\n":
        j += 1
    return i, j


def install(rec_path, files):
    rec = {}
    try:
        rec = json.load(open(rec_path, encoding="utf-8"))
    except Exception:
        pass
    entries = rec.setdefault("files", {})
    for path in files:
        text = read(path)
        if text is not None and span(text):        # 已经有了：只更新这一段的内容
            i, j = span(text)
            if text[i:j] != BLOCK:
                write(path, text[:i] + BLOCK + text[j:])
            print(f"  {path}：已有自动接回那段（更新为当前版本）")
            entries.setdefault(path, {"prefix": "", "created": False})
            continue
        created = text is None
        text = text or ""
        prefix = "" if not text else ("\n" if text.endswith("\n") else "\n\n")
        os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
        write(path, text + prefix + BLOCK)
        entries[path] = {"prefix": prefix, "created": created}
        print(f"  {path}：末尾加了自动接回那段（有起止标记，卸载时整段删掉）")
    os.makedirs(os.path.dirname(rec_path) or ".", exist_ok=True)
    with open(rec_path, "w", encoding="utf-8") as f:
        json.dump(rec, f, ensure_ascii=False)


def uninstall(rec_path):
    try:
        rec = json.load(open(rec_path, encoding="utf-8"))
    except Exception:
        return
    for path, e in (rec.get("files") or {}).items():
        text = read(path)
        if text is None or not span(text):
            continue
        i, j = span(text)
        prefix = e.get("prefix") or ""
        if prefix and text[i - len(prefix):i] == prefix:
            i -= len(prefix)
        rest = text[:i] + text[j:]
        if e.get("created") and not rest.strip():
            os.remove(path)
        else:
            write(path, rest)
        print(f"  {path}：删掉了自动接回那段")
    os.remove(rec_path)


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) >= 3 and a[0] == "install":
        install(a[1], a[2:])
    elif len(a) == 2 and a[0] == "uninstall":
        uninstall(a[1])
    elif len(a) >= 2 and a[0] == "has-revive":
        sys.exit(0 if any("# >>> herdr-revive >>>" in (read(p) or "") for p in a[1:]) else 1)
    else:
        print(__doc__, file=sys.stderr)
        sys.exit(2)
