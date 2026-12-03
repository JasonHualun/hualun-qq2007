# PR #4：Windows 安装验收

入口仍然是 Git Bash 的 `bash install.sh`。安装、卸载共用的 Windows 实现在 `platform/windows/install.sh`；聊天、通知的 Windows 实现分别在 `mods/hualun-chat/windows.js`、`mods/hualun-agents/windows.js`，音乐在 `bin/herdr_qqmusic_windows.py`。Windows 路径以外的公共文件仍请 @JasonHualun 审核；本 PR 中的 CODEOWNERS 分工是提议。

## 实测范围

Windows 10 build 19045、Herdr Desktop 0.1.18、Python 3.13.12、Git for Windows 2.48.1、Git Bash 5.2.37。使用本机已安装的官方 Herdr 和 Agent 可执行文件；不是重装操作系统。运行 `python -X utf8 tests/windows/install_smoke.py`，每次新建含中文和空格的临时用户目录和独立 core 会话，不读取现用用户的好友或密钥。

- 启动原版桌面生成配置，再以 `--yes --no-deepseek --no-open-permissions --data-dir <临时目录>` 安装。确认安装清单、数据指针、好友、模型、快捷键、布局和独立平台文件存在，`.cmd` 能从自定义位置读数据。
- 重装后好友文件逐字节不变。安装副本通过 Herdr 的 chat、agents、friend 模块检查。重启图形桌面，`herdr-app status` 报 `layout: hualun`、`errors: []`，截图命令成功。卸载移除了聊天插件和受测命令包装器，好友数据保留。
- Pi 聊天记录、QQ 音乐、备份、好友资料卡回归通过。Pi 群聊用构造的会话记录验证同目录多成员归属，不代表真实群窗口收发已经验收。
- 未做人工交互验收：未代发消息，未实点好友编辑、附件、通知或音乐播放。测试保留临时目录及日志供复查。
