# Hualun QQ2007

中文 | [English](README.en.md)

> 作者：花伦 · 免费公开源码 · **可以二改，禁止商用**（[PolyForm Noncommercial 1.0.0](LICENSE)）
>
> 非官方怀旧项目，与腾讯、QQ、Herdr 无隶属、授权或背书关系。详见 [NOTICE.md](NOTICE.md)。
>
> **维护说明**：目前主要更新 Mac 版。Windows 版停留在早期版本：我没有时间，也没有 Windows 设备去维护。Windows 用户遇到 Bug，欢迎提 [Issue](../../issues) 或直接提 PR；Mac 这边同样欢迎提 Issue 和 PR。我不是科班出身的程序员，能做到的会尽量满足。

把 [Herdr](https://herdr.dev) 变成一个 2007 年风格的 QQ：你的每个 AI Agent 都是一个好友，有头像、人设和个性签名，能单聊、拉群、开子对话、互相派活，还能抖动窗口催进度。

![好友列表和聊天窗](docs/screenshots/overview.png)

| QQ 群：几个 Bot 一起聊 | 拍板卡：点一下就行 |
| --- | --- |
| ![QQ 群](docs/screenshots/group.png) | ![拍板卡](docs/screenshots/decide.png) |

## 能做什么

- **好友列表**：每个 Bot 是一个有人设的好友，分组、头像、签名、在线 / 挂机状态
- **我的资料卡**：点资料卡上的「✎ 编辑」改自己的昵称、头像、签名和标签，可一键转成 2007 非主流火星文，或「🎲 随机一个」
- **聊天窗**：QQ 2007 样式的对话窗，粘贴或拖入图片、视频，表情，⚡ 抖动；聊太久了点「🗜 压缩」，AI 把前面的对话整理成摘要接着聊，重点不丢，聊天记录也还在
- **任务面板**：单聊、子对话和群聊共用标题下的一条进度栏，点击展开。只显示至少两步的进行中任务，完成或取消后隐藏。支持原生计划和已有的 plan-progress。其他 Agent 可单独一行写「任务面板」，随后用 Markdown 复选框报告全部步骤，取消时单独写「任务面板已取消」。不另存任务文件。
- **群聊**：几个 Bot 拉进一个群，一起讨论或分工；自由探讨群里直接说话，所有成员都能收到；群可以📌置顶
- **拖动排序**：会话、好友、群聊都能按住拖动换位置，好友还能直接拖进别的分类
- **拍板卡**：AI 需要你确认时，卡片弹出来点一下就行；选项都不对，就点「改口 / 自己说」直接在卡片里打字
- **工作台巡检**：几个对话各开 git worktree 并行改同一个项目，Herdr 建的工作台合完自动清掉（你自己建的只提醒不删），没收尾的在侧栏挂一条黄条，点一下开个对话帮你查清楚再决定合并还是丢掉
- **接你已有的 Agent**：Claude Code、Gemini（agy）、Codex、Pi、CodeBuddy（腾讯）、豆包（字节）、本地模型，装了哪个用哪个（支持程度见下面「目前的限制」）
- **总控好友**：内置「冷少·项目总控」，帮你把一件活拆成任务、排好先后、派给别的 Bot、盯着验收。别的 Bot 遇到大活也会提议交给它。**冷少最好用你电脑上最强的模型**（安装时默认设成你主力 AI 的最强档：Claude 用 Opus、DeepSeek 用 V4 Pro），第一次用时它会先盘点你装了哪些 AI、各自擅长什么，写成档案给你过目
- **自带 8 个好友**：冷少·项目总控、项目管家、写手小葵、查资料百事通（「★我的AI小伙伴灬」），陪聊解闷的大肥鱼（「暖阳·☆成长生活圈灬」），MrBeast 操盘手、芒格合伙人、润之军师三位参谋（「天机·ミ参谋智囊团灬」，各带一个视角 Skill）。除冷少外都用你本机默认的 AI
- **子对话 / 分身**：让一个对话派出挂在它下面的子对话去干活，干完回报；也能开同一个 Bot 的分身
- **记忆本**：每个 Bot 有自己的记忆本，换个对话还记得你的偏好
- **快捷按钮**：常用的命令（开预览、查天气、开网站、开 QQ 音乐放 90 后怀旧歌单）放进聊天窗「▶ 快捷」，点一下就跑，不经过 AI，跑完由 Q宠冒气泡告诉你结果
- **🧰 管家中心（⏰ 后台 / ⚔️ 武器库 / 📒 记忆本 / 💰 额度）**：标题栏「🧰 管家」一窗四切（好友资料卡、聊天窗与底栏也可直达）：
  - **项目与上下文（macOS）** 管家顶栏可直接切换项目、上下文和回收站。项目页按活跃度自动分为「近期活跃」「暂时闲置」「待核实」「建议清理」四组互斥筛选并显示依据；点项目名展开查看分支、工作树与未提交状态，也可手动打标「长期项目」「临时项目」或取消标记（标签保存在本机、不移动目录，仅存在手动标签时单独显示标签筛选），跨度满 30 天的非长期项目在展开项提示建议转长期；建议清理仅列出空目录和满 60 天闲置候选（仅提示不删不移，自动排除近期有改动、Git 有未提交或状态未知、日期未知、对话活动/休眠及终端或进程占用的项目，且候选不同时提示转长期）。没有关联对话的项目按文件、目录和代码提交时间核对，满 60 天且未发现占用或依赖时标为「按文件判断」。仅隐藏项或证据不足时显示待核实。项目列表支持逐项「检查并清理」，先生成清理清单展示将移入管家回收站的项目与独占配套、保留的共享项（含仅存的 Codex 原信任记录，不改配置）、阻塞原因与检查范围，复杂情况由冷少自动分析并轮询更新意见，退出或返回列表仍保留进度，重新进入项目页会置顶显示并可继续查看清单，阻塞清单可直接「重新检查」，仅就绪状态可确认清理，主动点击取消本次清理才使计划失效。上下文先显示本机缓存，再增量更新文件索引，并只读本地元数据为唯一命中已知项目的 Gemini 记录补全项目归属。可按使用中、待确认、空闲、已打开、休眠、归档或历史筛选。未匹配到运行状态的普通记录归入历史，回收前仍实时核对。可按项目、Agent 或清理价值分组，切视图自动重置可回收与保护筛选，未归属项目的记录标为未匹配项目，建议清理仅提示可回收的空记录。按来源或自定义闲置天数查找历史，手动保护重要对话以排除批量清理，从 Herdr 归档续聊。一键归档纳入休眠会话，保留置顶，忙碌会话等待结束。归档列表分页浏览。
  - **归档清理（macOS）** 在管家「上下文」点「一键智能清理」，按项目分析全部归档，跳过普通历史，复用未变化的判断。脱敏片段发往收费 Jev，疑难项交 Codex。置顶、已保护和不符合回收条件的记录保留。只有全部分析完成且复核通过后，才自动将清理项移入管家回收站，不再二次确认。分析中停止、关窗或出错不会触发回收。可在管家回收站恢复。
  - **回收站（macOS）** 会话记录和项目清理分栏显示剩余天数、每项及本栏磁盘占用。会话回收支持 Claude、Pi、Codex、Gemini 和 CodeBuddy，保留置顶、休眠、占用、手动保护及未满一天的记录。到期前可恢复原位置。启用每日任务 `herdr-center expire` 后，两栏均从移入时起算，满 30 天后在下次检查时移到系统废纸篓。项目连同配套整组移走，跳过中断、内容变化或无法核实的批次。不会清空系统废纸篓。
  - **随项目回收（macOS）** 管家根据项目目录、工作区和归档索引核对专属聊天，不读取聊天正文。清单列出可独立移动的聊天、可恢复的归档入口、项目链接指向的已核实外部文件及专属服务日志。共享、受保护或无法安全拆分的内容留在原处。归属存疑时自动交给冷少核实，未核清不能确认。只有你点「确认清理」并通过复查后才会移动。恢复时还原原路径和归档入口，不覆盖已有内容。检查范围不包括所有动态引用和未登记目录。
  - **后台批量管理（macOS）** 预览并暂停可核验的定时任务，按原状态恢复。运行中、只读或配置改变的任务会跳过，crontab 只读。支持立即休眠空闲会话、查看整机内存压力、预览并释放符合条件的本地静态预览服务和空闲模型。只有在数据目录 `bg-config.json` 的 `releasablePreviewPorts` 中明确列出的回环静态预览端口（如 `[8123]`）才会进入候选。仅处理数据目录 `bg-config.json` 的 `releasableModels` 数组明确列出的 Ollama 型号。
  - **⏰ 后台**：查看本机定时任务（macOS LaunchAgents、crontab、项目内提醒表等）与常驻/抓取脚本，自动按项目归属好友、显示实时内存与运行时长，支持带二次确认的启停、重启与安全删除（移进废纸篓）
  - **本地模型（macOS）** 已配置 DeepSeek Harness 的 headless 时，Ollama 走本地 Harness，支持项目和临时目录读写、命令执行、续聊和聊天记录。搜索词发送至 Bing，网页由 Harness 读取。只读群成员以及从家目录、根目录启动的会话保留只读，不开放联网搜索。未配置时保留 Ollama 直聊。
  - **Agent 管理（macOS）** 在「管家 → Agent 管理」查看本机入口、共享规则、关联项目和上下文，保留模型切换与接替功能。只读核对 Obsidian 名单和本机规则标记，不改共享权限。豆包 App 的采集身份与豆包 CLI 分开显示。检测到入口不代表正在运行。可暂停 Claude、Codex、Gemini、Pi、CodeBuddy、豆包或本地模型，选择另一家接班。恢复后新任务使用原首选。所有对话都可点开交接，包括私密岗位和没有 Bot ID 的普通对话。重启时，已暂停模型的对话先进入休眠区，点开才将最近一问一答交给接替模型，文字中的本机路径也会随之传递。检测到凭据标记时会停止交接。退出待核实满两分钟后，点开会先检查原进程，确认已退出才另开标签。原音视频岗位、附件、只读和群聊等受限情况仍需单独处理。定时脚本须通过 Herdr 启动器或在调用前读取 `herdr-model-switch resolve claude`（可换为 `codex`、`gemini`）。
  - **⚔️ 武器库**：统一管理本机 Skill（全员共享 / 部分共享 / 单家独有 / 候选 Skill）、MCP 与本地工具及其关联 Skill；支持拖拽或一键转共享、按 Agent 开关接入、点「📎 用这个」直接插进聊天框
    - MCP 点 Agent 名称确认关联或解除，点垃圾桶确认从列出的所有 Agent 删除同名配置。绿勾表示配置启用，不代表服务在线。仅有缓存的项目不显示。支持 Claude、Gemini、Codex、Hermes、WorkBuddy 和 dsh 的 Herdr 无界面配置。含私密凭据的连接需在目标端单独设置。
  - **📒 记忆本**：4 层统一视图（全员共享规则 / 各 Agent 独立规则 / Bot 记忆本 / 按项目分的项目层），支持在线编辑保存（自动备份）、单条项目记忆一键挪窝、新增变动 **★ 金星高亮**与已读消除
  - **💰 额度**：Codex 周额度显示剩余比例、预计可用时长和重置倒计时。按本轮重置以来的平均消耗估算，含休息时间，额度页打开期间每分钟更新。内置 **📊 Token 总账**（自动汇总 Claude / Gemini / Codex / DeepSeek(Pi) / CodeBuddy 本地用量，支持今日 / 7 天 / 1 个月 / 3 个月 / 全部切换、各大模型分开统计与走势柱状图，增量缓存并持久化留档）；自动按账号追踪 Claude / Gemini 多个账号的 5 小时与本周重置倒计时（切号后旧号满血自动亮绿灯提醒切回）、支持按账号设置会员到期日并提前 7 天自动提醒续费、实时直连 DeepSeek 官方钱包余额，并支持登记 CodeBuddy / 豆包等平台积分
- **接网关和本地模型**：没有订阅可以接 DeepSeek 或别家 API 网关；也能接 Ollama 本地模型
- **重启后自动接回**：电脑或 Herdr 重启后，原来开着的 Claude、Gemini、Codex、Pi、CodeBuddy、豆包对话在原终端里自动续上（/exit 退掉的、休眠和归档的不拉）
- **放开权限**：安装时一问（回车就放开），AI 做事不再一步步问你；开对话时只把要进的那个文件夹标成信任，卸载撤回
- **Q宠**：标题栏「Q宠」叫出桌面企鹅，干久了提醒你喝水、起来动动
- **Codex 群聊**：群主可用「群任务清单」标题和 Markdown 复选框更新进度。记录中有原生子代理状态时，聊天窗会显示进展。新建群的 Codex 普通成员默认使用本地命令只读沙箱，由主持人收取回复，不能加入自由讨论。外接工具不在此保证范围。
- **Codex 聊天**：新对话和好友编辑按本机 Codex 目录展示型号及对应推理档位，目录不可用时沿用原配置。底栏按当前会话显示已上报的订阅用量和重置倒计时。回复可展开过程、单独复制结论。单聊点停止会暂停待发消息，在消息气泡里点「继续排队」恢复。macOS 上可在拍板卡手动回答 Codex 选择题。多道题会逐题显示，选完最后一题后一起提交。支持“其他 / 自己填写”、返回上一题和“先问清楚”，切题时保留草稿。macOS 可用「顺便问」打开 Codex 原生文字旁问，答案单独显示，确认结束后自动归档该旁问。
- **额度栏**：窗口底部显示 Claude / Gemini 订阅还剩多少额度、今天花了多少、当前对话上下文用了多少
- **❓ 帮助**：标题栏右上角的「❓ 帮助」打开一页功能说明，装完先看这个

## 要求

- **Apple 芯片（M1 及以后）的 Mac**：Herdr 的 macOS 版只支持 Apple 芯片，Intel Mac 装不了
- **或 Windows（已在 Windows 10 实测）**：先装好 Windows 版 Herdr 并打开一次，再装 Git for Windows 和 Python 3，在 Git Bash 里运行 `bash install.sh`；验收范围和没测到的地方见 [docs/WINDOWS-ACCEPTANCE.md](docs/WINDOWS-ACCEPTANCE.md)。**Windows 版停在早期版本，暂不跟进维护**，见开头「维护说明」
- Herdr：没装也行，安装脚本会问一句，帮你用官方命令装最新版并打开一次
- 一个 AI Agent 命令行：Claude Code、DeepSeek（借 Claude Code 外壳）、Gemini（agy）、Codex、Pi、CodeBuddy（`@tencent-ai/codebuddy-code`）、豆包（`@bytedance/doubao-cli`）或 Ollama（本地模型要先 `ollama pull` 一个模型）
  - 没装的，安装脚本会列出来让你勾，勾哪个装哪个（都装在你自己的用户目录，不要管理员密码）；登录、填 Key 由你自己来。Ollama 不帮装，自己装好、下了模型，安装脚本会自动接上
  - **在中国大陆等用不了 Claude 的地方，选 DeepSeek**：用 DeepSeek 的 API 跑（按量付费），你只需要一个 DeepSeek API Key
- python3 3.9 或更新（macOS 自带的就够）
- 可选：Google Chrome（抽屉网页预览、浏览器小窗）、ffmpeg（视频缩略图）
- 已自带：Claude Code 的进度条插件 plan-progress（侧栏进度条、聊天顶部「任务面板」，MIT 许可的第三方插件，安装时问你要不要装）。⚠️ 它用的是 Claude Code 的**试验性插件接口**，Claude Code 升级后可能失效，见 [docs/INSTALL.md](docs/INSTALL.md)「群任务清单」一节
- ⚠️ 安装时默认**放开 Agent 权限**（回车 = 放开，`--yes` 也放开，`--no-open-permissions` 不放开）：Claude Code 用自动模式，Gemini 全部自动同意，Codex 不再要你批准、不隔离运行，**可能直接改动或删除文件**，见 [docs/INSTALL.md](docs/INSTALL.md)「放开 Agent 权限」
- ⚠️ 界面汉化插件（`zh-*`）是照 Herdr 0.1.18 自带的插件改的，Herdr 升级后界面可能对不上；到时重新运行 `./install.sh`，还不对就回报 Issue

详细见 [docs/INSTALL.md](docs/INSTALL.md)。

## 目前的限制

各家 Agent 的支持程度不一样，Claude Code 和 Gemini（agy）最完整：

Pi（[pi-coding-agent](https://www.npmjs.com/package/@earendil-works/pi-coding-agent)，MIT）是 Claude Code 装不上或不想用时的备选：一个外壳接 DeepSeek、Kimi、智谱、MiniMax、通义千问等各家 API Key，国内 npm 镜像装得上；开好友时在 Pi 下面的模型写成「厂家/模型」（如 `deepseek/deepseek-flash`），空着就用 Pi 里 `/login` 设好的默认模型。底栏的上下文占比读的是 Pi 自己状态栏上的数。

| 功能 | Claude Code | Gemini（agy） | Codex | Pi | 本地模型（Ollama） |
|---|---|---|---|---|---|
| 开对话、拉群、拍板卡 | ✅ | ✅ | ✅ | ✅（Pi 默认不问权限，基本不出拍板卡） | ✅ |
| QQ 聊天窗里看聊天记录 | ✅ | ✅ | ✅（需要 zstd） | ✅ | ❌ 只能在终端视图里看 |
| 群聊汇总里显示它的发言 | ✅ | ✅ | ✅（需要 zstd） | ✅ | ❌ |
| 在图形界面里点好友开对话时带上人设 | ✅ | ✅ | ✅ | ✅ | ❌ 没有人设（用命令行 `herdr-new-chat --bot` 开、或当群成员时有） |
| 侧栏卡片第二行显示「在聊什么」 | ✅ | ✅ | ❌ 见下 | ❌ 见下 | ❌ 见下 |
| 休眠、点一下接着聊 | ✅ | ✅ | ✅ | ✅ | ❌ |
| 电脑或 Herdr 重启后自动接回对话 | ✅（zsh；bash 要求登录 shell 是 bash） | ✅ | ✅（未实测） | ✅（未实测） | ❌ |
| 任务面板 | 原生清单及通用格式 | 通用格式 | 原生计划及通用格式 | 通用格式 | 仅屏幕可识别的通用格式 |
| 子对话、分身、Gemini 子对话这几个 Skill | ✅ | ❌ 要本机有 claude 命令 | ❌ 同左 | ❌ 同左 | ❌ 同左 |

选了 Gemini（或本机已有 agy）会顺带给 Gemini 装 Flow 出图出视频技能 hualun-flow（程序来自 [hualun-hajimi-flow](https://github.com/JasonHualun/hualun-hajimi-flow)，MIT）；要自己装 [Ego 浏览器](https://lite.ego.app/) 并在里面登录 Google 账号、打开 Google Flow。最好用登 Gemini 的那个有会员订阅的账号，Flow 每月约 1000 点，新号点数很少。

侧栏卡片第二行的话题，按这个顺序取：终端标题（Claude Code 自己会写）→ QQ 聊天窗读到的对话标题 → Gemini 的对话总结标题。Codex、本地模型和其他 Agent 不写终端标题，第二行就空着；想要的话，让你的 Agent 把当前话题写进终端标题（OSC 0/2 转义序列），这里会自动显示，或者照 `mods/hualun-chat/bin/talk.py` 里 Gemini 的读法给它加一个标题来源。

Gemini、Codex、Pi 的重启接回由侧栏插件做：Herdr 开起来后 5 分钟内，它把「重启丢掉的」对话（终端还在、只剩空 shell、shell 比对话开得晚）按记下的会话号在原终端接回；你 /exit 退掉的、休眠和归档的不接；接不上的放进休眠区，点一下再试。刚开、一句话还没说的 Gemini 对话没有会话号，接不回。挂在别的对话下面的子对话，父对话一停就跟着关了，不会自动接回。

侧栏的 DeepSeek 图标只认用 `deepseek-code` 启动的对话；用安装脚本接的 DeepSeek 会显示成 Claude Code，不影响使用。

这几处以后会单独补。想用 DeepSeek 的 API 跑 Claude Code，安装时会问你要不要接，步骤见 [docs/INSTALL.md](docs/INSTALL.md#用-deepseek-的-api-跑-claude-code)。想用别家的 API 网关，装好后跟你的 AI 说「帮我接别的 API 网关」，或者运行 `./install.sh --gateway 网关地址`，见 [docs/INSTALL.md](docs/INSTALL.md#接别的-api-网关不用-deepseek)。

## 安装

```bash
git clone https://github.com/JasonHualun/hualun-qq2007.git
cd hualun-qq2007
./install.sh
```

装完完全退出 Herdr 再打开。详细说明见 [docs/INSTALL.md](docs/INSTALL.md)。安装脚本会：

- 没装 Herdr：问你要不要装，同意就用官方命令装最新版、自动打开一次（`--yes` 时直接装）
- 查你电脑上有哪些 Agent，没装的列成菜单让你勾（可多选，回车跳过）；下载失败时问你要不要改用国内镜像重试，不会自己偷偷换源
- 第一次装会问数据（好友、记忆本）放哪，默认 `~/hualun-qq2007`，回车就行；也可以 `--data-dir 路径` 直接指定。以前装过的照旧用原来的位置，不问也不搬
- 优先用各家官方安装器（不需要 Node.js）；只有要用 npm 装、而你电脑上没有或 Node.js 太旧时，才问你要不要帮装一份 Node.js（放进数据文件夹，不动系统、不要密码）
- `--yes` 时不弹菜单、不帮装 AI 工具和 Node.js；脚本化部署用 `--install-agents claude,deepseek,gemini,codex,pi` 指定要装的，加 `--mirror` 直接走国内镜像
- 装完在数据文件夹里生成一份 `安装清单.md`：装了什么、放在哪、改了哪些配置、怎么删，人和 AI 都能看懂
- Claude Code 和 DeepSeek 都勾：Claude 照常用你的账号，DeepSeek 另作一家（`deepseek-code`）
- 卸载不会删帮你装的 Herdr、AI 工具和 Node.js（已经是你的软件了），也不删数据文件夹里你的数据，只在最后告诉你怎么删

## macOS 权限排查（遇到 `Operation not permitted`）

在 macOS 上（尤其是更新过 Herdr 或系统后），如果 Agent 读写 `~/Documents/`（如 Obsidian 知识库、桌面或文稿里的项目）时报 `Operation not permitted`，只给桌面上的 `Herdr.app` 开权限往往不够——实际拉起终端和 Agent 的后台核心进程是 **`Herdr Core.app`**，它藏在隐藏目录里，访达默认搜不到：

1. 打开 **系统设置 → 隐私与安全性 → 完全磁盘访问权限**，点左下角 `+` 号；
2. 在弹出的文件选择窗里按 **`⌘ + Shift + G`**，粘贴 `~/.local/share/herdr-core/active/` 后回车；
3. 选中里面的 **`Herdr Core.app`** 点「打开」，把开关打开；
4. **重启后台核心进程**（只 ⌘Q 退出 `Herdr.app` 不会重启后台 `herdr-core`）：在外部终端执行 `killall herdr-core` 后重新打开 Herdr，或直接重启电脑即可生效。

## 版本和反馈

当前版本见 [VERSION](VERSION)，每版改了什么见 [CHANGELOG.md](CHANGELOG.md)。遇到问题或有建议，到 [Issues](../../issues) 里提，报 Bug 时写上版本号。

## 发布前检查（维护者）

```bash
python3 scripts/check_privacy.py   # 个人路径、邮箱、密钥
python3 scripts/check_assets.py    # 每个素材都已登记来源、指纹对得上
node scripts/check_undefined.mjs   # 插件里用了但没定义的名字（要装 TypeScript）
node tests/mecard.test.mjs         # 资料卡火星文、随机、读写
```

改版本号时同时改三处：`VERSION`、`CHANGELOG.md`、`mods/hualun-qqbar/help.html` 底部。

## 致谢

感谢 [RinKokawa](https://github.com/RinKokawa) 贡献了早期 Windows 适配与路径解析修复（[#2](https://github.com/JasonHualun/hualun-qq2007/pull/2)、[#4](https://github.com/JasonHualun/hualun-qq2007/pull/4)）。

## 许可

作者：花伦。代码、脚本和文档采用 [PolyForm Noncommercial 1.0.0](LICENSE)：**个人用、学习、二改、免费分享都可以，禁止商用**；分享时保留 LICENSE 和作者署名。它不是 OSI 认定的开源许可，准确说是「源码公开、非商用」。

界面汉化插件（`zh-*`、`toast-edited`）是 Herdr 代码的衍生作品，仍按 Apache-2.0；自带的进度条插件 plan-progress、参谋视角 Skill mrbeast-perspective 和 munger-perspective（作者花叔）是第三方作品，仍按 MIT；「大肥鱼」头像来自 YunYueSama 的 codex-deepseek-pet，按其署名许可。QQ 时代怀旧素材不在许可范围内，版权归各自权利人；违反许可商用引起的纠纷由行为人自行承担，与作者无关。详见 [NOTICE.md](NOTICE.md)。
