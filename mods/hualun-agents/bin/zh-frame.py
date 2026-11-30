# Herdr 每次启动会重写 frame/settings/main.js（设置窗口），这里把其中的英文显示文字换成中文。
# 由 hualun-agents 启动时调用；只替换整段带引号的显示文字，已经是中文就不动。
import os, re
F = os.path.expanduser("~/.config/herdr-app/frame/settings/main.js")
T = {
"A build from source: it updates with git, not here.": "从源码编译的版本：用 git 更新，不在这里更新。",
"A draft: it changes until the day ends (UTC), then goes out once.": "草稿：当天（UTC）结束前会变，之后只发送一次。",
"Add a machine": "添加电脑", "Agents stop when you disconnect. Click for the fix.": "断开连接后对话会停掉，点这里看解决办法。",
"Alerts": "提醒", "An agent finished": "有对话做完了", "An agent needs you": "有对话在等你",
"Appearance": "明暗外观", "Automatic (Alt on US keyboards)": "自动（美式键盘当 Alt）", "Cancel": "取消",
"Cannot read settings.json": "读不了 settings.json", "Check now": "立即检查", "Checking\\u2026": "检查中…",
"Copied": "已复制", "Copy": "复制", "Copying this computer's herdr-core. Its terminals keep running.": "正在复制本机的 herdr-core，那边的终端照常运行。",
"Couldn't read machines.": "读不到电脑列表。", "Dark": "深色", "Everything: terminals, panels, text.": "整体缩放：终端、面板、文字。",
"Exactly what leaves your computer, word for word.": "逐字列出会发出去的内容。",
"For the layout you're in: each layout keeps its own light and dark theme.": "针对当前布局：每个布局各自记住浅色和深色主题。",
"Herdr's sound": "Herdr 自带提示音", "Hide": "收起", "Interface font": "界面字体", "It didn't work.": "没成功。",
"Keyboard": "键盘", "Layout": "布局", "Left Option is Alt": "左 Option 当 Alt", "Light or dark, or as your system is now.": "浅色、深色，或跟随系统。",
"Light": "浅色", "Look": "外观", "Machines": "电脑", "New name (addresses using the old name stop working)": "新名字（用旧名字的地址会失效）",
"No other machines yet.": "还没有其他电脑。", "No successful check. Check your connection and try again.": "没检查成功，请检查网络后重试。",
"Not checked: a build from source looks for no updates.": "未检查：源码编译的版本不查更新。", "Not saved to settings.json": "没保存到 settings.json",
"Nothing is collected or sent while it's off.": "关闭时什么都不收集、不发送。", "Option key": "Option 键", "Play sounds": "播放提示音",
"Play": "试听", "Privacy": "隐私", "Reading machines…": "正在读电脑列表…", "Remove machine": "移除电脑", "Remove": "移除",
"Removing…": "移除中…", "Rename": "改名", "Renaming…": "改名中…", "Reset": "恢复默认", "Restart to update": "重启以更新",
"Right Option is Alt": "右 Option 当 Alt", "Save": "保存", "Send feedback": "发送反馈", "Sent as is, soon.": "会原样尽快发出。",
"Settings": "设置", "Share anonymous usage data": "分享匿名使用数据", "Show": "展开", "Size and fonts": "大小和字体",
"Sounds": "提示音", "System": "跟随系统", "Terminal cell width": "终端字符宽度", "Terminal font weight": "终端字重",
"Terminal font": "终端字体", "Terminal line height": "终端行高", "Terminal scroll speed": "终端滚动速度", "Theme": "主题",
"This computer": "本机", "This layout sets its own; yours shows in the others.": "这个布局自带设置；你的设置在其他布局生效。",
"Today so far": "今天到目前", "Try again": "重试", "Type to search fonts": "输入以搜索字体", "Types characters": "输入特殊字符",
"Up to date": "已是最新", "Update herdr-core": "更新 herdr-core", "Update": "更新", "Updates": "更新", "Updating…": "更新中…",
"Updating\\u2026 your terminals keep running.": "更新中…终端照常运行。", "Usage data": "使用数据",
"Use Option for terminal shortcuts or to type accents and special characters.": "Option 键用来按终端快捷键，或输入带音标的特殊字符。",
"What we send": "我们发送什么", "What's new": "更新内容",
"Your computers, reached over ssh. Their terminals keep running when you disconnect.": "通过 ssh 连接的电脑，断开后那边的终端照常运行。",
"Zoom": "缩放", "needs a login: run": "需要登录：请运行",
}
TPL = [
("`Bold text is ${s.font_weight_bold ?? 700} (font_weight_bold in settings.json).`", "`粗体字重 ${s.font_weight_bold ?? 700}（settings.json 里的 font_weight_bold）。`"),
("`Last sent: ${s.last_sent.report.day}`", "`上次发送：${s.last_sent.report.day}`"),
("`Off for now: ${s.off_because} is set where Herdr started.`", "`暂时关闭：启动 Herdr 的环境里设置了 ${s.off_because}。`"),
("`Remove ${m.name}? Its terminals keep running there.`", "`移除 ${m.name}？那边的终端会照常运行。`"),
("`Removed ${machine}; its terminals keep running there.`", "`已移除 ${machine}，那边的终端照常运行。`"),
("`Renamed ${machine} to ${name.trim()}.`", "`已把 ${machine} 改名为 ${name.trim()}。`"),
("`Sent ${at(s.last_sent.at)}.`", "`已于 ${at(s.last_sent.at)} 发送。`"),
("`The update failed: ${c.error}`", "`更新失败：${c.error}`"),
("`Up to date.${checked}`", "`已是最新。${checked}`"),
("`Waiting to send: ${r.day}`", "`等待发送：${r.day}`"),
("`Default (${def})`", "`默认（${def}）`"),
]
s = open(F, encoding="utf-8").read()
o = s
for en, zh in T.items():
    s = s.replace(f'"{en}"', f'"{zh}"')
for en, zh in TPL:
    s = s.replace(en, zh)
if s != o:
    open(F, "w", encoding="utf-8").write(s)
    print("patched")
else:
    print("unchanged")
