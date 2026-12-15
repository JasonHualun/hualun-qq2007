#!/usr/bin/env python3
"""安装 / 卸载脚本用：把 Herdr QQ 要的两样接进 Claude Code 的 ~/.claude/settings.json，卸载时撤回。

- statusLine：设成 herdr-statusline（底部额度栏、上下文占比、今日花费的数据来源）。
  你已经有自己的 statusLine 就不覆盖，只打印怎么把两个合起来。
- hooks：SessionStart / SessionEnd 加 herdr-session-label（聊天窗读 Claude 聊天记录、休眠、归档要靠它）。
  已有标准 Revive 钩子时，只为原命令加前台进程核验，不再接第二套标签写入。

- env.CLAUDE_CODE_PLUGIN_DIRS：用 --plugin-dir 时加上自带的 plan-progress 插件目录（已有这一项就用 : 接在后面）。
  已经接过别的 plan-progress（这一项里已有 …/plan-progress，或 enabledPlugins 里有 plan-progress@…）就不加。
状态栏或钩子命令写 - 表示这一样不接。

Gemini 的 agy 也有一样的 statusLine（~/.gemini/antigravity-cli/settings.json），用 --agy 只接状态栏、不加钩子，
并带上 stack_with_default（agy 自己的状态栏照常显示）。

用法：
  cc_settings.py install   <settings.json> <记录文件> <statusLine 命令|-> <钩子命令|-> [--agy] [--plugin-dir 目录]
  cc_settings.py uninstall <settings.json> <记录文件>
记录文件记下我们加了什么；第一次改之前把原文件抄一份（<记录文件>.orig，权限 600），
卸载时撤掉我们加的，剩下的和原文件一样就把原文件逐字放回（连空格、顺序都不变）。"""
import json
import os
import shutil
import sys


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def save(path, data):
    path = os.path.realpath(path)  # 用户的配置可能是软链接（dotfiles），写到它指向的真文件，链接保留
    mode = os.stat(path).st_mode & 0o777 if os.path.exists(path) else 0o600
    tmp = f"{path}.herdr-qq.tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")
    os.chmod(tmp, mode)
    os.replace(tmp, path)


def hook_actions(d):
    for ev, groups in (d.get("hooks") or {}).items():
        for g in groups if isinstance(groups, list) else []:
            for h in (g.get("hooks") or []) if isinstance(g, dict) else []:
                if isinstance(h, dict):
                    yield ev, h


def standard_revive(command):
    # Revive 原版的可移植路径和本机绝对路径。自定义脚本、管道、额外参数不改。
    suffix = "/.config/herdr-app/mods/revive/revive.mjs"
    paths = ['"$HOME' + suffix + '"', "'" + os.path.expanduser("~") + suffix + "'"]
    return any(command == "node " + path + " hook" + option
               for path in paths for option in ("", " --agent claude"))


def install(sp, rp, status_cmd, hook_cmd, agy=False, plugin_dir=None):
    existed = os.path.exists(sp)
    try:
        d = load(sp) if existed else {}
    except Exception:
        print(f"⚠️  {sp} 不是合法的 JSON，没改它；额度栏和聊天窗读记录要等你修好后重新运行安装脚本。", file=sys.stderr)
        return
    if not isinstance(d, dict):
        print(f"⚠️  {sp} 格式不认识，没改它。", file=sys.stderr)
        return
    try:
        rec = load(rp)
    except Exception:
        rec = {}
    if not rec:
        rec = {"created": not existed}
        if existed:  # 第一次改之前抄一份原文件，卸载时能逐字放回
            orig = rp + ".orig"
            shutil.copyfile(sp, orig)
            os.chmod(orig, 0o600)
            rec["orig"] = orig
    changed = False

    sl = d.get("statusLine")
    cur = sl.get("command") if isinstance(sl, dict) else None
    if status_cmd == "-":
        pass
    elif sl is None:
        d["statusLine"] = {"type": "command", "command": status_cmd}
        if agy:
            d["statusLine"]["stack_with_default"] = True
        rec["statusline"] = status_cmd
        changed = True
        print("  状态栏：接上 herdr-statusline（底部额度栏有数据了）")
    elif cur == status_cmd:
        print("  状态栏：已经是 herdr-statusline")
    else:
        rec.pop("statusline", None)
        print(f"  状态栏：你已经有自己的 statusLine（{cur or sl}），没覆盖。")
        print("    想让底部额度栏也有数据，在你的状态栏命令开头加一句：")
        print("      input=$(cat); printf '%s' \"$input\" | ~/.local/bin/herdr-statusline --quiet")
        print("    然后照常用 \"$input\" 往下走（详见 docs/INSTALL.md「底部额度栏」）。")

    actions = list(hook_actions(d))
    cmds = [(ev, str(h.get("command") or "")) for ev, h in actions]
    if agy or hook_cmd == "-":
        pass
    elif any("revive.mjs" in c for _ev, c in cmds):
        for ev, h in actions:
            cmd = h.get("command")
            if (ev in ("SessionStart", "SessionEnd") and h.get("type") == "command"
                    and "herdr-session-label.cmd" not in hook_cmd and standard_revive(cmd)):
                wrapped = f"if {hook_cmd} --check-owner; then {cmd}; fi"
                rec.setdefault("revive_guards", {})[wrapped] = cmd
                h["command"] = wrapped
                changed = True
        print("  会话钩子：保留 Revive 写标签，已加前台进程核验" if rec.get("revive_guards")
              else "  会话钩子：保留已有 Revive 命令，未改自定义配置")
    else:
        hooks = d.setdefault("hooks", {})
        if not isinstance(hooks, dict):
            print("⚠️  settings.json 里的 hooks 格式不认识，没加会话钩子。", file=sys.stderr)
        else:
            for ev in ("SessionStart", "SessionEnd"):
                if (ev, hook_cmd) in cmds:
                    continue
                lst = hooks.setdefault(ev, [])
                if not isinstance(lst, list):
                    print(f"⚠️  hooks.{ev} 格式不认识，没加。", file=sys.stderr)
                    continue
                lst.append({"hooks": [{"type": "command", "command": hook_cmd, "timeout": 10}]})
                changed = True
            rec["hooks"] = hook_cmd
            print("  会话钩子：接上 herdr-session-label（聊天窗能读 Claude 聊天记录、能休眠接着聊）")

    if plugin_dir:
        env = d.get("env")
        made_env = env is None
        if made_env:
            env = d["env"] = {}
        cur = env.get("CLAUDE_CODE_PLUGIN_DIRS") if isinstance(env, dict) else None
        parts = [x for x in str(cur or "").split(":") if x]
        enabled = d.get("enabledPlugins") if isinstance(d.get("enabledPlugins"), dict) else {}
        if not isinstance(env, dict) or (cur is not None and not isinstance(cur, str)):
            print("⚠️  settings.json 里的 env 格式不认识，没接 plan-progress 插件。", file=sys.stderr)
        elif plugin_dir in parts:
            print("  进度条插件 plan-progress：已经接上")
        elif any(os.path.basename(x.rstrip("/")) == "plan-progress" for x in parts) or any(str(k).startswith("plan-progress@") for k in enabled):
            print("  进度条插件 plan-progress：你已经装了别的 plan-progress，没再加")
        else:
            env["CLAUDE_CODE_PLUGIN_DIRS"] = ":".join(parts + [plugin_dir])
            rec["plugin_dir"] = plugin_dir
            changed = True
            print("  进度条插件 plan-progress：接上（输入框上方的进度条、群任务清单）")
        if made_env and not env:
            d.pop("env")

    if changed:
        os.makedirs(os.path.dirname(sp) or ".", exist_ok=True)
        save(sp, d)
    os.makedirs(os.path.dirname(rp) or ".", exist_ok=True)
    with open(rp, "w", encoding="utf-8") as f:
        json.dump(rec, f, ensure_ascii=False)


def uninstall(sp, rp):
    try:
        rec = load(rp)
    except Exception:
        return
    orig = rec.get("orig")
    if os.path.exists(sp):
        try:
            d = load(sp)
        except Exception:
            print(f"⚠️  {sp} 不是合法的 JSON，没撤回状态栏和会话钩子（记录留着，修好后再卸一次）。", file=sys.stderr)
            sys.exit(1)
        if isinstance(d, dict):
            guards = rec.get("revive_guards", {})
            if guards:
                for ev, h in hook_actions(d):
                    cmd = h.get("command")
                    if ev in ("SessionStart", "SessionEnd") and isinstance(cmd, str) and cmd in guards:
                        h["command"] = guards[cmd]
            sl = d.get("statusLine")
            if rec.get("statusline") and isinstance(sl, dict) and sl.get("command") == rec["statusline"]:
                d.pop("statusLine")
                print("  撤回状态栏 herdr-statusline")
            hc = rec.get("hooks")
            hooks = d.get("hooks")
            if hc and isinstance(hooks, dict):
                for ev in list(hooks):
                    groups = hooks[ev]
                    if not isinstance(groups, list):
                        continue
                    keep = []
                    for g in groups:
                        if isinstance(g, dict) and isinstance(g.get("hooks"), list):
                            g["hooks"] = [h for h in g["hooks"] if not (isinstance(h, dict) and h.get("command") == hc)]
                            if not g["hooks"]:
                                continue
                        keep.append(g)
                    if keep:
                        hooks[ev] = keep
                    else:
                        del hooks[ev]
                if not hooks:
                    d.pop("hooks")
                print("  撤回会话钩子 herdr-session-label")
            pd = rec.get("plugin_dir")
            env = d.get("env")
            if pd and isinstance(env, dict) and isinstance(env.get("CLAUDE_CODE_PLUGIN_DIRS"), str):
                parts = env["CLAUDE_CODE_PLUGIN_DIRS"].split(":")
                if pd in parts:
                    parts = [x for x in parts if x != pd]
                    if any(parts):
                        env["CLAUDE_CODE_PLUGIN_DIRS"] = ":".join(parts)
                    else:
                        env.pop("CLAUDE_CODE_PLUGIN_DIRS")
                    if not env:
                        d.pop("env")
                    print("  撤回进度条插件 plan-progress")
            same = False
            if orig and os.path.exists(orig):
                try:
                    same = load(orig) == d
                except Exception:
                    same = False
            if same:
                mode = os.stat(sp).st_mode & 0o777
                shutil.copyfile(orig, sp)   # 和安装前一样：逐字放回原文件
                os.chmod(sp, mode)
            elif rec.get("created") and not d:
                os.remove(sp)
            else:
                save(sp, d)
    for f in (rp, orig):
        if f and os.path.exists(f):
            os.remove(f)


if __name__ == "__main__":
    a = sys.argv[1:]
    agy = "--agy" in a
    a = [x for x in a if x != "--agy"]
    plugin = None
    if "--plugin-dir" in a:
        k = a.index("--plugin-dir")
        plugin = a[k + 1] if k + 1 < len(a) else None
        a = a[:k] + a[k + 2:]
    if len(a) == 5 and a[0] == "install":
        install(*a[1:], agy=agy, plugin_dir=plugin)
    elif len(a) == 3 and a[0] == "uninstall":
        uninstall(*a[1:])
    else:
        print(__doc__, file=sys.stderr)
        sys.exit(2)
