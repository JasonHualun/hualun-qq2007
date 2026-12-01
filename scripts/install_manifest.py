#!/usr/bin/env python3
"""安装清单：install.sh 装完生成「数据文件夹/安装清单.md」，uninstall.sh 用它列出帮装软件的删法。

用法：
  install_manifest.py write <数据文件夹> <仓库目录> <指针文件>   生成 安装清单.md
  install_manifest.py helped <数据文件夹>                          打印帮装软件各自怎么删（卸载时用）

「帮装软件怎么删」只在这里写一份，安装清单和卸载提示都从这里出。
"""
import json
import os
import sys
from datetime import datetime

HOME = os.path.expanduser("~")


def tilde(p):
    """把家目录写成 ~，读起来短；路径里有空格的照原样。"""
    if p == HOME:
        return "~"
    if p.startswith(HOME + "/"):
        return "~" + p[len(HOME):]
    return p


def helped_lines(data):
    """按 .herdr-qq-helped 的记录，返回 [(名字, 怎么删)]。"""
    f = os.path.join(data, ".herdr-qq-helped")
    tools = tilde(os.path.join(data, "tools"))
    out = []
    try:
        items = [x.strip() for x in open(f, encoding="utf-8") if x.strip()]
    except Exception:
        return out
    text = {
        "herdr": ("Herdr", "退出 Herdr，把 ~/Applications/Herdr.app 拖进废纸篓，再删 ~/.local/bin 里的 herdr-app、herdr-core、hc；设置在 ~/.config/herdr-app"),
        "claude:npm": ("Claude Code（npm）", "npm uninstall -g --prefix ~/.local @anthropic-ai/claude-code（设置和聊天记录在 ~/.claude、~/.claude.json）"),
        "claude:native": ("Claude Code（官方安装器）", "rm -f ~/.local/bin/claude && rm -rf ~/.local/share/claude（设置和聊天记录在 ~/.claude、~/.claude.json）"),
        "claude:npm-tools": ("Claude Code（用帮装的 Node 装）", f"rm -f ~/.local/bin/claude，再删 {tools}/npm-global 里的 @anthropic-ai/claude-code（设置和聊天记录在 ~/.claude、~/.claude.json）"),
        "codex:npm": ("Codex（npm）", "npm uninstall -g --prefix ~/.local @openai/codex（设置在 ~/.codex）"),
        "codex:native": ("Codex（官方安装器）", "rm -f ~/.local/bin/codex，再删 ~/.codex/packages（整个 ~/.codex 是它的设置和记录）"),
        "codex:npm-tools": ("Codex（用帮装的 Node 装）", f"rm -f ~/.local/bin/codex，再删 {tools}/npm-global 里的 @openai/codex（设置在 ~/.codex）"),
        "pi:npm": ("Pi（npm）", "npm uninstall -g --prefix ~/.local @earendil-works/pi-coding-agent（设置、Key 和聊天记录在 ~/.pi）"),
        "pi:npm-tools": ("Pi（用帮装的 Node 装）", f"rm -f ~/.local/bin/pi，再删 {tools}/npm-global 里的 @earendil-works/pi-coding-agent（设置、Key 和聊天记录在 ~/.pi）"),
        "agy:native": ("Gemini（agy）", "rm -f ~/.local/bin/agy（设置在 ~/.gemini/antigravity-cli）"),
        "node:tools": ("Node.js（只给本插件帮装的 AI 工具用）", f"删掉 {tools} 里的 node 和 node-v*-darwin-arm64（先删上面用它装的 AI 工具）；没碰系统里的 Node"),
        # 旧版本会帮装 Ollama，记录里可能还有
        "ollama:native": ("Ollama", "退出 Ollama，把 /Applications/Ollama.app 拖进废纸篓，删 /usr/local/bin/ollama（可能要开机密码）；下载的模型在 ~/.ollama"),
    }
    for h in items:
        out.append(text.get(h, (h, "")))
    return out


DIR_NOTES = [
    ("profile.json", "你的称呼（AI 怎么叫你）"),
    ("friends.json", "好友（Bot）名单和人设"),
    ("models.json", "本机接上的 AI 工具和模型"),
    ("quick-commands.json", "聊天窗「▶ 快捷」按钮"),
    ("me.json", "（可选）侧栏你自己的资料卡"),
    ("bots/", "每个 Bot 的记忆本（bots/<id>/MEMORY.md）和记忆规矩"),
    ("teams/", "几个 Bot 一起干活时的班子记忆"),
    ("personas/", "开对话时生成的人设提示词（可删，会再生成）"),
    ("sessions/、ctx/、quota.json、gemini-quota.json、hualun-desk.json", "额度栏、上下文占比、侧栏的运行数据（可删，会再生成）"),
    ("sleep.json、sleep-archive.json、close-log.jsonl", "休眠、归档的对话列表"),
    ("paste/", "聊天窗粘贴的图片（7 天后自动进废纸篓）"),
    ("tools/", "帮你装的 Node.js 和用它装的 AI 工具（只有帮装过才有）"),
    ("flow-app/", "Flow 出图出视频程序 hualun-flow（选了 Gemini 才有；卸载时移除）"),
    ("flow/", "hualun-flow 的队列（state/）和生成的图片视频（outputs/），卸载不删"),
    (".herdr-qq-*", "安装记录：装了什么、改了什么，卸载靠它们（别删）"),
]


def write(data, repo, pointer):
    L = []
    a = L.append
    a("# Hualun QQ2007 安装清单")
    a("")
    a(f"更新时间：{datetime.now().strftime('%Y-%m-%d %H:%M')}（每次运行 install.sh 都会重写这份）。")
    a("给人看，也给 AI 看：换哪家 AI，让它读这一份就能找到本插件装的全部东西。")
    a("")
    a("## 数据文件夹")
    a("")
    a(f"- 位置：`{data}`")
    if os.path.exists(pointer):
        a(f"- 位置记在指针文件 `{pointer}`（`dataDir` 一项）。插件、命令都先读它（`dataDir` 可以写绝对路径，也可以 `~/` 开头）；没有这个文件就用旧位置 `~/.claude/herdr-quota`。")
    else:
        a(f"- 用的是旧位置，没有指针文件（插件、命令找不到 `{pointer}` 时就用 `~/.claude/herdr-quota`）。")
    a("- 想搬家：退出 Herdr，把整个文件夹挪到新位置，改指针文件里的 `dataDir`（没有就新建：`{\"dataDir\": \"新的绝对路径\"}`），再重新运行 install.sh（Skill 里写的路径会跟着换）。")
    a("")
    a("| 里面的东西 | 干什么的 |")
    a("|---|---|")
    for k, v in DIR_NOTES:
        a(f"| `{k}` | {v} |")
    a("")

    a("## 装到固定位置的东西")
    a("")
    a("这些位置是 Herdr、Claude Code 等软件规定的，不能挪；卸载时按安装记录挪进 `~/.herdr-qq-backup/<时间>-uninstalled/`，不直接删。")
    a("")
    groups = {}
    try:
        for line in open(os.path.join(data, ".herdr-qq-installed"), encoding="utf-8"):
            line = line.rstrip("\n")
            if not line or line.startswith("#"):
                continue
            groups.setdefault(os.path.dirname(line), []).append(os.path.basename(line))
    except Exception:
        pass
    labels = [
        (os.path.join(HOME, ".config/herdr-app/mods"), "Herdr 插件"),
        (os.path.join(HOME, ".config/herdr-app/layouts"), "Herdr 布局"),
        (os.path.join(HOME, ".config/herdr-app/themes"), "Herdr 主题（皮肤）"),
        (os.path.join(HOME, ".local/bin"), "命令（命令文件夹）"),
        (os.path.join(HOME, ".claude/mods"), "Claude Code 插件"),
        (os.path.join(HOME, ".gemini/config/skills"), "Gemini（agy）Skill"),
    ]
    shown = set()
    for d, name in labels:
        if d in groups:
            a(f"- **{name}** `{tilde(d)}/`：" + "、".join(sorted(groups[d])))
            shown.add(d)
    skills = sorted(d for d in groups if d.startswith(os.path.join(HOME, ".claude/skills")))
    if skills:
        sk = sorted({os.path.relpath(d, os.path.join(HOME, ".claude/skills")).split("/")[0] for d in skills})
        a("- **Claude Code Skill** `~/.claude/skills/`：" + "、".join(sk))
        shown.update(skills)
    for d in sorted(set(groups) - shown):
        a(f"- `{tilde(d)}/`：" + "、".join(sorted(groups[d])))
    a(f"- **指针文件** `{tilde(pointer)}`：记数据文件夹在哪（卸载时保留）" + ("" if os.path.exists(pointer) else "（本机没有，用旧位置）"))
    a("")

    a("## 改过的你的配置（卸载时只撤我们加的，别的不动）")
    a("")
    rec = lambda n: os.path.exists(os.path.join(data, n))
    changed = []
    if rec(".herdr-qq-keys-added.json"):
        changed.append("`~/.config/herdr-app/keys.json`：合并了快捷键（记录 `.herdr-qq-keys-added.json`）")
    changed.append("`~/.config/herdr-app/shared.json`：切到「hualun」布局（卸载时切回原来的布局）")
    if rec(".herdr-qq-cc-settings.json"):
        changed.append("`~/.claude/settings.json`：状态栏命令、两个会话钩子、进度条插件（记录 `.herdr-qq-cc-settings.json`，和安装前一样就逐字放回原文件）")
    if rec(".herdr-qq-cc-settings-deepseek.json"):
        changed.append("`~/.claude-deepseek/settings.json`：deepseek-code 的状态栏和会话钩子")
    if rec(".herdr-qq-cc-settings-agy.json"):
        changed.append("`~/.gemini/antigravity-cli/settings.json`：agy 的状态栏命令")
    if rec(".herdr-qq-gateway"):
        changed.append("`~/.claude/settings.json` 的 env：`ANTHROPIC_BASE_URL`、`ANTHROPIC_AUTH_TOKEN`（DeepSeek / API 网关）")
    if rec(".herdr-qq-dskey"):
        changed.append("`~/.claude-deepseek/deepseek-key`：deepseek-code 的 Key（权限 600；卸载时挪进备份）")
    if rec(".herdr-qq-perms.json"):
        changed.append("放开 Agent 权限：`~/.claude/settings.json`、`~/.claude-deepseek/settings.json`、`~/.gemini/antigravity-cli/settings.json`、`~/.codex/config.toml` 里改过的项和自动信任的文件夹（原值记在 `.herdr-qq-perms.json`）")
    try:
        rc = json.load(open(os.path.join(data, ".herdr-qq-shell-rc.json"), encoding="utf-8")).get("files") or {}
        for p in rc:
            changed.append(f"`{tilde(p)}`：末尾加了「重启后自动接回」一段（`# >>> herdr-qq auto-resume >>>` 到 `# <<< herdr-qq auto-resume <<<`，卸载时整段删掉）")
    except Exception:
        pass
    for c in changed:
        a(f"- {c}")
    a("")

    a("## 帮你装的软件")
    a("")
    hl = helped_lines(data)
    if hl:
        a("卸载本插件不会删它们（已经是你自己的软件了）。要删照下面做：")
        a("")
        for n, how in hl:
            a(f"- **{n}**：{how}")
    else:
        a("没有帮装任何软件。")
    a("")

    a("## 怎么卸载")
    a("")
    a(f"在项目文件夹运行 `{repo}/uninstall.sh`（不提问加 `--yes`；想拿回安装前被盖掉的同名文件加 `--restore`）。")
    a("会挪走上面「固定位置」的东西、撤回「改过的配置」，并列出帮装软件的删法。")
    a(f"数据文件夹 `{data}`（好友、记忆本）和指针文件 `{pointer}` 都保留，重装会自动用回这个位置、不再问路径；想彻底删就删掉这两样。")
    a("")
    out = os.path.join(data, "安装清单.md")
    tmp = out + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write("\n".join(L))
    os.replace(tmp, out)
    print(f"  写好 {out}")


def main():
    if len(sys.argv) >= 5 and sys.argv[1] == "write":
        write(sys.argv[2], sys.argv[3], sys.argv[4])
    elif len(sys.argv) >= 3 and sys.argv[1] == "helped":
        for n, how in helped_lines(sys.argv[2]):
            print(f"  · {n}：{how}" if how else f"  · {n}")
    else:
        print(__doc__, file=sys.stderr)
        sys.exit(2)


if __name__ == "__main__":
    main()
