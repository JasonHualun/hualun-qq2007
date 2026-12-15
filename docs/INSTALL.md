# 安装与卸载

## 前提

必须有：

- **Apple 芯片（M1 及以后）的 Mac**：Herdr 官网（https://herdr.dev ）写明 macOS 版只支持 Apple 芯片。脚本一开头就查，Intel Mac 直接说明原因退出
- Herdr（`~/.config/herdr-app` 和 `~/.local/bin/hc` 存在）。没装也行，见下面「帮你装 Herdr」
- 一个 AI Agent 命令行：`claude`（Claude Code）、`agy`（Gemini）、`codex` 或 `ollama`（本地模型：至少 `ollama pull` 过一个模型，ollama 服务要开着）
  - 没装的可以让脚本帮你装，见下面「帮你装 AI 工具」。**在中国大陆等用不了 Claude 的地方选 DeepSeek**（见下面「用 DeepSeek 的 API 跑 Claude Code」）
- `python3` 3.9 或更新（macOS 自带的就够；没有的话运行 `xcode-select --install`）

可选（没有也能装，只是对应功能用不了）：

| 依赖 | 用在哪 | 没有会怎样 |
|---|---|---|
| Google Chrome（装在 `/Applications`） | 抽屉里的网页预览、贴边浏览器小窗 | 网页预览截不了图，浏览器小窗打不开 |
| `ffmpeg` | 聊天窗里视频的缩略图 | 视频不显示缩略图 |
| `zstd`（`brew install zstd`） | 读 Codex 对话的聊天记录（会话是 zstd 压缩的） | Codex 对话只能在终端视图里看；Python 3.14+ 也能读，不用装 |

上面这些可选依赖，安装脚本不会替你装。它只会在你同意时帮你装 Herdr 和你勾选的 AI 工具（见下面两节）。

### 帮你装 Herdr

没找到 Herdr 时，脚本先问一句「要帮你装 Herdr 吗？」（`--yes` 时直接装），同意就运行 Herdr 官方安装命令 `curl -fsSL https://releases.herdr.dev/app/install.sh | sh`（来源 https://herdr.dev 首页），安装过程照常显示给你看：

- 它下载最新版、校验 SHA-256，把 `Herdr.app` 放进 `~/Applications`，`herdr-app`、`herdr-core`、`hc` 放进 `~/.local/bin`，**不需要管理员密码**。
- 装完脚本自动打开一次 Herdr，等 `~/.config/herdr-app` 和 `hc` 出现（最多 3 分钟）再往下装。等不到就提示你手动打开一次 Herdr、再重新运行脚本。
- 已经装了但没打开过的，不重装，只帮你打开一次。
- 下载失败：提示你手动下载 https://releases.herdr.dev/app/Herdr.dmg 安装。

### 帮你装 AI 工具

脚本查完本机有哪些 Agent，把没装的列成菜单，你输编号（可多选，用空格或逗号隔开；直接回车跳过）：

| 编号 | 选项 | 要什么 | 怎么装（官方方式） |
|---|---|---|---|
| 1 | Claude Code | Claude 账号（Pro / Max 等订阅）或 Anthropic API | 先用官方原生安装器 `curl -fsSL https://claude.ai/install.sh \| bash`（不需要 Node.js），不行再用 npm 装 `@anthropic-ai/claude-code`（要 Node.js 22+）；都装在你的用户目录（[来源](https://code.claude.com/docs/en/setup)） |
| 2 | DeepSeek | DeepSeek API Key（按量付费）。**中国大陆等用不了 Claude 的地方选这个** | 先装 Claude Code，再走下面「用 DeepSeek 的 API 跑 Claude Code」的 Key 流程 |
| 3 | Gemini（agy） | Google 账号 | `curl -fsSL https://antigravity.google/cli/install.sh \| bash`，装到 `~/.local/bin/agy`（[来源](https://antigravity.google/docs/install?tab=cli)） |
| 4 | Codex | ChatGPT 账号（Plus 及以上） | 先用官方原生安装器 `curl -fsSL https://chatgpt.com/codex/install.sh \| sh`（装到 `~/.local/bin`，不需要 Node.js），不行再用 npm 装 `@openai/codex`（要 Node.js 16+，[来源](https://github.com/openai/codex/blob/main/codex-cli/package.json)） |
| 5 | Pi | 任意一家的 API Key（DeepSeek、Kimi、智谱、MiniMax、通义千问、OpenRouter 等），装完运行 `pi` 输入 `/login` 填 | 只有 npm 一条路：`@earendil-works/pi-coding-agent`（要 Node.js 22.19+，MIT，[来源](https://www.npmjs.com/package/@earendil-works/pi-coding-agent)）。国内选它会自动走 npmmirror。第一次启动 Pi 会自己从 GitHub 下 fd、ripgrep 两个小工具，国内可能下不来（没实测，下不来时搜文件慢一点） |

Ollama 不在菜单里（它的官方安装要开机密码）：自己去 https://ollama.com 装好、`ollama pull` 一个模型，再运行本脚本就会自动接上。

- Claude 能不能用由你自己判断，脚本不探测你在哪个地区。
- 登录、填 Key 都由你自己来：装完脚本会把每家下一步怎么登录列在最后（DeepSeek 直接问你要 Key）。
- 下载失败（网络不通或超时）时：npm 装的会问你「要改用国内镜像 https://registry.npmmirror.com 重试吗」，你同意才换，只换这一次，不改你的 npm 设置；Gemini 没有可靠的国内镜像，会告诉你失败原因和手动装法。加 `--mirror` 就一开始直接走国内镜像（Claude Code、Codex 改成先走 npm 镜像，Node.js 从 npmmirror 下；`--yes` 时也生效）。
- **国内网络不用自己加 `--mirror`**：选了 DeepSeek，或者开装前试连官方地址（nodejs.org、registry.npmjs.org，装 Claude Code 时还有 claude.ai）5 秒内连不上，脚本会自动当成 `--mirror`，直接走国内镜像，不用先失败一次。Claude Code 的 npm 包和苹果芯片主程序在 npmmirror 上都有，装完不连 Anthropic 的网址。
- **Node.js 按需处理**：只有要用 npm 装时才看 Node.js。你电脑上的 `node` / `npm` 版本够（Claude Code 要 22+，Codex 要 16+）就直接用，什么都不装、不提示；没有或太旧，才说明情况并问你要不要帮装。帮装的是 nodejs.org 官方的 Node.js 22 最新版（darwin-arm64，`--mirror` 时从 npmmirror 下，校验值仍尽量用官方的），下载后核对 SHA256，放进 `数据文件夹/tools/`，不动系统、不要管理员密码、不覆盖你原有的 Node；用它装的 AI 工具在 `数据文件夹/tools/npm-global/`，并在 `~/.local/bin` 放一个小启动脚本直接用这份 Node 跑，不改 PATH，你自己的 `node` 照旧。`--yes` 时不帮装 Node.js（`--install-agents` 不加 `--yes` 时照样会问）。
- **同时勾了 Claude Code 和 DeepSeek**（或者 claude 已经登录了 Claude 订阅）：用并存模式，Key 校验通过后写进 `~/.claude-deepseek/deepseek-key`（权限 600），`claude` 保持原样走 Claude 账号，另加一家「DeepSeek」用 `deepseek-code` 启动（见下面「同时用 Claude 订阅和 DeepSeek」）。只勾 DeepSeek 的，`claude` 整个走 DeepSeek。
- 所有提问都从键盘（`/dev/tty`）读，所以 `curl … | bash` 这样跑也能回答；没有终端时才读标准输入。
- `--yes` 时不弹菜单、不帮装；脚本化部署用 `--install-agents claude,deepseek,gemini,codex,pi` 指定要装哪几家（DeepSeek 还要配 `--deepseek-key-file`）。
- 帮你装了什么记在 `数据文件夹/.herdr-qq-helped`，也写进 `数据文件夹/安装清单.md`；卸载时不删这些软件，只告诉你怎么删。

### 数据文件夹

好友、记忆本、快捷按钮、安装记录都放在一个「数据文件夹」里：

- **新装**：先问「数据放 `~/hualun-qq2007` 可以吗？回车确认，或输入别的路径」。路径可以带空格、中文、`~`；不存在就建；已存在且里面有东西会再确认一次。`--yes` 用默认位置，`--data-dir 路径` 直接指定。
- **以前装过的**（有 `~/.claude/herdr-quota`）：不问、不搬，照旧用它。
- 位置记在指针文件 `~/.config/herdr-app/hualun-qq2007.json`（`{"dataDir": "绝对路径"}`，也可以写成 `~/` 开头）。重装时有指针就直接用，不再问路径；卸载也保留它。插件、命令、Skill 都先读它，没有这个文件就用旧位置 `~/.claude/herdr-quota`。
- 想搬家：退出 Herdr，把整个文件夹挪走，改指针文件里的 `dataDir`（没有就新建），再重新运行 `./install.sh`（Skill 里写的路径会跟着换）。
- 每次安装结束都会在数据文件夹里重写一份 `安装清单.md`：每个子目录干什么、装到 Herdr / Claude / 命令文件夹等固定位置的东西、帮装的软件和删法、改过的配置和卸载怎么还原。换哪家 AI，让它读这一份就能找到全部东西。

下文写的 `数据文件夹/…`，老用户就是 `~/.claude/herdr-quota/…`。

### 每日本机备份

插件每天把数据文件夹里的个人数据复制一份到本机，不上传任何地方：`friends.json`、`models.json`、`quick-commands.json`、`profile.json`、`me.json`、`personal.json`、`sleep.json`、`sleep-archive.json`，以及 `bots/`、`teams/`、`personas/` 三个文件夹。密钥、安装记录这些不备。

- 默认放 `~/Backups/hualun-qq2007/<日期>/`，留最近 30 份，更旧的移进废纸篓（只动名字是「年-月-日」的文件夹）。
- 每 6 小时看一次，当天已经有就跳过。脚本是 `hualun-agents/bin/backup.py`，也可以手动跑：`python3 ~/.config/herdr-app/mods/hualun-agents/bin/backup.py`。
- 改位置、份数、时区，或者关掉：见下面「个人设置（可选）」的 `backup` 段。

## 安装

```bash
git clone https://github.com/JasonHualun/hualun-qq2007.git
cd hualun-qq2007
./install.sh
```

脚本会依次做这些事：

1. 检查系统（Apple 芯片的 Mac）和 python3 版本；新装时问数据放哪（见上面「数据文件夹」）；再看 Herdr（没装就问你要不要帮装）。
2. 查找本机有哪些 Agent 命令行，没装的列菜单让你勾（见上面「帮你装 AI 工具」），装完再查一遍，只接入已经装好的。默认 Agent 按 claude > agy > codex > ollama 的顺序选第一个找到的。ollama 装了但还没有模型时不接入。
   - `--yes` 时不弹菜单。这时一个都没有就退出；只有 ollama、或装了 claude 但没登录过时，加了 `--deepseek` 才会接 DeepSeek。
3. 问你想让 AI 怎么称呼你（直接回车就叫「你」），写进 `数据文件夹/profile.json`。
4. 在 `数据文件夹/` 生成配置：
   - `models.json`：可选的模型，只列你装了的 Agent
   - `friends.json`：8 个自带 Bot，分三组：「★我的AI小伙伴灬」项目管家、写手小葵、查资料百事通、冷少·项目总控；「暖阳·☆成长生活圈灬」大肥鱼（陪聊）；「天机·ミ参谋智囊团灬」MrBeast 操盘手、芒格合伙人、润之军师（开工先读各自的视角 Skill：mrbeast-perspective、munger-perspective、hualun-run-perspective，随本脚本装进 `~/.claude/skills/`）。冷少用你主力 AI 的最强档，其余都用默认 Agent 的默认档
   - `bots/记忆规矩.md`：Bot 记忆本的规矩
   - `teams/班子记忆规矩.md`：拉群时群主读的班子记忆规矩
   - `quick-commands.json`：聊天窗「▶ 快捷」按钮（自带一个「查天气」示例，不要就删掉）。每项 `{"id","name","cmd","cwd"}`，点一下在后台开终端跑（适合要一直开着的服务）；加 `"once": true` 就直接跑完、把输出弹出来（适合打开网站、查天气这类），例如：
     `{"id": "weather", "name": "🌤 天气预报", "cmd": "herdr-weather 上海", "cwd": "~", "once": true}`、
     `{"id": "video", "name": "📺 视频网站", "cmd": "open https://www.youku.com", "cwd": "~", "once": true}`
   已经有的文件会先备份，再问你要不要覆盖，默认保留。
5. 把插件 `mods/hualun-*`、汉化界面插件 `mods/zh-*` 和通知样式 `mods/toast-edited` 复制到 `~/.config/herdr-app/mods/`（汉化插件见下面「汉化界面插件」），命令 `bin/*` 复制到 `~/.local/bin/`，四个 Skill 复制到 `~/.claude/skills/`（里面的称呼换成你设的）：
   - `hualun-dispatcher`：项目总控，接活、拆任务、派给 Bot 或子对话、验收。
   - `herdr-subchat`：用 `hc` 开挂在当前对话下的子对话、开分身、多个 AI 一起讨论、开新对话和拉群。
   - `herdr-gemini`：开 Gemini（agy）子对话，派活给 Gemini、收回报。
   - `hualun-qq-friends`：建 Bot、改人设、管好友分类（带 `scripts/check_bots.py` 自查）。
   同名 Skill 目录如果是你自己接的软链接，就跳过不装。
   - 选了 Gemini（或本机已有 `agy`）时，另装 Flow 出图出视频技能 `hualun-flow`：从 GitHub 下载 [hualun-hajimi-flow](https://github.com/JasonHualun/hualun-hajimi-flow) 的固定提交 `b84d248`（MIT）到数据文件夹的 `flow-app/`，入口命令 `~/.local/bin/hualun-flow`，队列和生成的图片视频放数据文件夹的 `flow/`，Skill 装进 agy 的全局 Skill 目录 `~/.gemini/config/skills/hualun-flow/`。下载失败只提示、不影响别的。Ego 浏览器是第三方应用，不帮装：要自己装 [Ego](https://lite.ego.app/)、在里面登录 Google 账号并打开 Google Flow。最好用登 Gemini 的那个有会员订阅的账号，Flow 每月约 1000 点，新号点数很少；国内网络要能连上 Google。
   然后问你三件事（`--yes` 时都默认接；没装 Claude Code、只装了 Gemini 等的，后两件不问、直接跳过）：
   - 要不要把 Agent 接上 Herdr QQ：在 Claude Code 的 `~/.claude/settings.json` 里加状态栏命令和两个会话钩子，在 agy 的设置里加状态栏命令。为什么要接、接了什么、你已有状态栏怎么办，见下面「底部额度栏和会话钩子」。
   - 要不要装自带的进度条插件 plan-progress，见下面「群顶部「📌 群任务清单」和侧栏进度条」。
   - 要不要开「重启后自动接回对话」（上一项选了接才问），见下面「电脑或 Herdr 重启后自动接回对话」。

   最后问要不要放开 Agent 权限（直接回车 = 放开），见下面「放开 Agent 权限」。
6. 装界面：`herdr-config/layouts/` 里的布局复制到 `~/.config/herdr-app/layouts/`，`herdr-config/themes/` 里的主题复制到 `~/.config/herdr-app/themes/`，`herdr-config/keys.json` 里的快捷键合并进你的 `~/.config/herdr-app/keys.json`（不整个覆盖，见下面「快捷键」一节）：只加你还没用的键；同一个键你已经绑了别的，就保留你的、在屏幕上提示冲突。最后切到 `hualun` 布局（Herdr 开着就直接切，没开就下次打开时生效；随时可以按 `ctrl-shift-l` 换布局）。
7. 在数据文件夹里写 `安装清单.md`（见上面「数据文件夹」）。

覆盖前的旧文件都会备份到 `~/.herdr-qq-backup/<时间>/`。第一次安装前你原有的同名插件、命令、布局、主题单独记作「原版备份」，卸载时可以恢复；装到一半中断再重装也不会弄丢它。

参数：

| 参数 | 作用 |
|---|---|
| `--yes` | 不提问，全按默认（已有配置一律保留；数据放默认位置；没装 Herdr 直接帮装；不弹 AI 工具菜单、不帮装、不装 Node.js） |
| `--data-dir 路径` | 新装时数据文件夹放这里（默认 `~/hualun-qq2007`）；已经装过的照旧用原位置，这个参数不生效 |
| `--install-agents 列表` | 不弹菜单，直接帮装这几家，逗号隔开：`claude,deepseek,gemini,codex,pi` |
| `--mirror` | 帮装时走国内镜像：npm 用 `https://registry.npmmirror.com`，Node.js 用 npmmirror（`--yes` 时也生效）；不加时，选了 DeepSeek 或官方地址 5 秒连不上也会自动走镜像 |
| `--call-name 名字` | 直接指定称呼；已经装过时，用它重新运行就能改称呼（旧的 `profile.json` 先备份）。示例 Bot 人设里的称呼是第一次安装时写进去的，不会跟着改 |
| `--deepseek` | 接入 DeepSeek（本机没装 Claude Code 会先帮你装） |
| `--no-deepseek` | 不接 DeepSeek，也不问 |
| `--deepseek-key-file 文件` | 从这个文件读 API Key，适合脚本化部署；读完不删文件 |
| `--gateway 地址` | 不用 DeepSeek，接别的兼容 Anthropic 接口的 API 网关，见下面「接别的 API 网关」 |
| `--gateway-name 名字` | 给上面的网关起个名字，聊天界面里显示它；不填显示网址的域名 |
| `--no-open-permissions` | 不放开 Agent 权限、也不问（默认会问，回车或 `--yes` 都是放开），见下面「放开 Agent 权限」 |

### 工作台巡检扫哪些文件夹

`herdr-worktree-check` 每小时找一次没收尾的 git worktree。默认扫 `~/Documents`、`~/Projects`、`~/code`、`~/dev`、`~/src`、`~/workspace`、`~/GitHub` 里存在的那些，各往下 3 层。想改就在 `数据文件夹/profile.json` 里加一项：

```json
{ "callName": "你", "worktreeRoots": ["~/work", "~/Documents/项目"] }
```

只有 Herdr 建的工作台（在 `~/.herdr/worktrees/` 下面）才会自动删：已合并、没有没保存改动、超过 1 天没动、也没有对话在里面的，连分支一起删（被 `.gitignore` 忽略的文件比如 `.env` 也会一起没）。别处的工作台（你自己建的）永远不自动删，超过 1 天没动只在侧栏提醒；没合并的也永远不删，只提醒。查不到哪些对话在用（`hc` 不通）时这一轮一个都不删。

装完还要：

1. 如果提示 `~/.local/bin` 不在 PATH 里：运行 `echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc`，然后重开终端。
2. 想用窗口抖动：打开「系统设置 → 隐私与安全性 → 辅助功能」，给 Herdr 打开权限。
3. 完全退出并重新打开 Herdr。

## 用 DeepSeek 的 API 跑 Claude Code

Claude Code 支持把请求发到任何兼容 Anthropic 接口的服务，DeepSeek 官方就提供了一个：`https://api.deepseek.com/anthropic`。本项目的做法是把地址和 Key 写进 Claude Code 的配置，**Herdr 里所有 `claude` 会话自动走 DeepSeek**，不需要额外的启动脚本或环境变量。

什么时候会问：

| 本机情况 | 安装脚本怎么做 |
|---|---|
| AI 工具菜单里勾了 DeepSeek（或 `--install-agents deepseek`） | 需要的话先装 Claude Code，再问你要 Key |
| 没弹菜单（`--yes` 等），加了 `--deepseek` | 照接（`--yes` 时要配 `--deepseek-key-file`） |
| 装了 `claude`，已经登录 Claude 订阅 | 不问、不碰（想接就加 `--deepseek`） |

要准备的：一个 DeepSeek API Key，去 https://platform.deepseek.com 申请。

流程：

1. 需要的话先装 Claude Code，装到 `~/.local/bin`，不需要管理员密码。
2. 提示时粘贴 Key，按回车。输入不会显示、不回显，也不会写进任何日志。
3. 立刻用这个 Key 发一条测试消息。失败会告诉你原因（Key 不对、没钱、网络不通），不会把坏 Key 写进配置。
4. 通过后写进 `~/.claude/settings.json` 的 `env` 块（原有配置先备份，只加这两项，权限设成 600）：

```json
{
  "env": {
    "ANTHROPIC_BASE_URL": "https://api.deepseek.com/anthropic",
    "ANTHROPIC_AUTH_TOKEN": "sk-你的-key"
  }
}
```

注意：

- Key 是明文存在这个文件里的，权限 600，只有你自己能读。
- 模型名不用配：DeepSeek 会把 `claude-opus*` 映射成 `deepseek-v4-pro`，`claude-sonnet*` / `claude-haiku*` 映射成 `deepseek-flash`。想固定住，可以在这两行旁边再加 `ANTHROPIC_DEFAULT_OPUS_MODEL` 等变量。
- 想换 Key：`./install.sh --deepseek`。想撤掉：删掉 `env` 里那两项，或者跑 `./uninstall.sh`。
- 不想被问：`./install.sh --no-deepseek`。
- 脚本化部署：`./install.sh --deepseek-key-file ~/key.txt`。
- Key 只经过安装脚本，不经过 AI；安装脚本不读、不打印、不记录 Key 的内容。

## 接别的 API 网关（不用 DeepSeek）

安装脚本只内置 DeepSeek。想用别家兼容 Anthropic 接口的网关（中转站、公司自建网关、其他模型厂商的 Anthropic 兼容地址），装好后跟你的 AI 说一句「帮我接别的 API 网关」就行；也可以自己直接跑：

```bash
./install.sh --gateway https://你的网关地址/anthropic --gateway-name 我的中转站
```

**界面里显示什么**：插件按 `~/.claude/settings.json` 里的网关地址认（只读地址，不读 Key）。没接网关显示 Claude；DeepSeek 官方地址显示 DeepSeek 图标；Kimi、智谱 GLM、通义千问、MiniMax 的官方地址显示对应名字和插头图标；别的一律当中转站，显示 `--gateway-name` 起的名字，没起就显示网址的域名。中转站背后到底是哪个模型，光看地址认不出来，所以不猜。换了网关，10 秒内界面跟上，已经开着的对话也按新网关显示。

要 Key、测试、写配置、卸载撤回，全部和 DeepSeek 一样；卸载只撤安装脚本写进去的那一个网关，你自己配的别的不碰。

### 给帮用户接网关的 AI 看的

用户说要接别的 API 网关时，按这个顺序做：

1. **问网关地址**：要兼容 Anthropic 接口的那个地址（常见是以 `/anthropic` 结尾的），不是 OpenAI 格式的 `/v1`。用户拿不准就让他把网关文档里写的地址发给你，你来认。
2. **问它叫什么**：让用户给这个网关起个顺口的名字（比如「公司网关」「XX 中转」），运行时加 `--gateway-name 名字`，界面里就显示这个名字；用户不想起就不加，显示网址的域名。
3. **问模型名要不要固定**：有的网关认 `claude-opus*` 这类名字自动映射，有的必须写它自己的模型名。需要的话，接好后在 `~/.claude/settings.json` 的 `env` 里补 `ANTHROPIC_DEFAULT_OPUS_MODEL` / `ANTHROPIC_DEFAULT_SONNET_MODEL` / `ANTHROPIC_DEFAULT_HAIKU_MODEL`。
4. **Key 绝不在聊天里要**：不要让用户把 Key 发给你。让用户自己在终端运行 `./install.sh --gateway <地址> --gateway-name <名字>`（在 Claude Code 里可以在前面加 `! ` 直接跑），由安装脚本用不显示的输入框收 Key、发一条测试消息，通过才写进配置。
5. **看结果**：测试没通过就把脚本给的原因告诉用户（Key 不对、没余额、地址不对、网络不通），改好再跑一次。

## 汉化界面插件

左侧栏顶部按钮、标签栏、对话标题栏、文件和改动面板、底部状态、「添加电脑」和「新建」菜单，Herdr 自带的是英文。仓库 `mods/` 里的 8 个 `zh-*` 插件是照 Herdr 自带的同名插件（`workspace-chrome`、`tabs`、`pane`、`files`、`changes`、`workspace-status`、`machine-add`、`new-menu`）改的中文版，`zh-pane` 另加了 QQ 皮肤的对话标题栏；`toast-edited` 是通知样式，屏蔽 Herdr 自动弹出的英文「needs you / finished」通知（插件自己会发中文通知）。QQ 布局 `hualun.json` 用的就是这几个。

- 它们是照 **Herdr 0.1.18** 自带的插件改的（每个插件的 `mod.json` 里 `cloned_from` 记着原版名字和版本）。Herdr 升级后，自带插件要是改了按钮或接口，汉化版可能显示不对或缺新功能：先重新运行 `./install.sh`（仓库更新过的话会带上新版），还不对就回报 Issue，附上 Herdr 版本号。临时想用回英文原版：在 Herdr 里按 `ctrl-shift-l` 换回 `main` 布局。
- 许可：这几个插件是 Herdr 代码的衍生品，**仍按 Apache-2.0**，不适用本项目的非商用许可，见 `NOTICE.md`、`licenses/Herdr-Apache-2.0.txt`。

## 底部额度栏和会话钩子

QQ 布局最底下一条是额度栏（插件 `hualun-quota`）：Claude 订阅 5 小时 / 本周用了多少、多久后重置，Gemini 的同样两格，聊天窗正在看的对话用了多少上下文，今天按 API 价折算的花费，最右边是右栏开关。用到 90% 会弹一次提醒。

- **只显示你装了的**：按 `数据文件夹/models.json` 里有哪几家。只装 Gemini 就只有 Gemini 两格；只装 Codex / 本地模型的，只剩上下文和右栏开关（这两家没有额度数据）。聚焦哪个对话，就优先显示那家。
- **Claude 的数据从哪来**：Claude Code 每次刷新底部状态栏，会把额度、上下文占比、累计花费交给状态栏命令。安装脚本把 `~/.claude/settings.json` 的 `statusLine` 设成 `herdr-statusline`（`bin/` 里带，python3 写的，不用 jq），它写 `数据文件夹/quota.json`、`sessions/<会话号>.json`、`ctx/pid-<进程号>.json`。用 API Key 或 DeepSeek 的没有订阅额度，额度格一直空着是正常的，上下文和花费照常。
- **Gemini 的数据从哪来**：额度由插件自带的 `agy_usage.py` 跑官方的 `agy -p "/usage"` 查，缓存 3 分钟（`gemini-quota.json`），每 5 分钟刷新一次，点 ↻ 立即刷新；没装 agy 就不查。上下文占比靠 agy 的状态栏：安装脚本在 `~/.gemini/antigravity-cli/settings.json` 里把 `statusLine` 设成 `herdr-statusline`（这个目录要先打开过一次 agy 才有）。
- **你已经有自己的状态栏命令**：安装脚本不覆盖，只提示。想两个都要，在你自己的状态栏脚本开头加一句，再照常往下走：
  ```sh
  input=$(cat); printf '%s' "$input" | ~/.local/bin/herdr-statusline --quiet
  # 下面照常用 "$input"，比如 printf '%s' "$input" | jq ...
  ```
- **会话钩子 `herdr-session-label`**：聊天窗读 Claude 的聊天记录、休眠后点一下接着聊、归档，都要先知道这个终端里跑的是哪个 Claude 会话。安装脚本在 `~/.claude/settings.json` 的 `hooks` 里加 `SessionStart`、`SessionEnd` 两个钩子，Claude Code 开始或结束一个会话时，它把会话号、文件夹和要带上的启动参数贴到 Herdr 终端的标签上（`revive.session` 等）。不接的话，聊天窗看不到 Claude 的聊天记录（终端视图照常），也不能休眠接着聊。
  - 在 macOS 上，已有 **Revive** 标准钩子时，同意接入后，安装器用 `herdr-session-label --check-owner` 检查调用者，再运行原命令。只有终端前台的交互式 Claude 能改标签，嵌套调用和 `claude -p` 会跳过。重启接回仍由 Revive 负责。自定义命令保持原样，卸载时只还原安装器加过且未被改写的命令。
- **DeepSeek（deepseek-code）**：它用单独的配置目录 `~/.claude-deepseek`，安装脚本对那里的 `settings.json` 做同样的接法。
- **撤回**：卸载时只撤安装脚本加的那几项；撤完和安装前一样，就把安装前的原文件逐字放回（安装前的那份抄在 `数据文件夹/.herdr-qq-cc-settings.json.orig`，权限 600，卸载后删掉）。
- **不想接 / 以后再接**：安装时选 n；想接了重新运行 `./install.sh`。手动接的话，照上面把 `statusLine.command` 设成 `"$HOME/.local/bin/herdr-statusline"`，`hooks.SessionStart` 和 `hooks.SessionEnd` 各加一个 `{"type": "command", "command": "\"$HOME/.local/bin/herdr-session-label\"", "timeout": 10}`。

## 放开 Agent 权限

Claude Code、Gemini、Codex 默认每要改文件、跑命令都先问你；在 Herdr 里好几个对话一起干活时，你得挨个去点。安装时会问一句要不要放开：**直接回车就是放开**，`--yes` 也放开，加 `--no-open-permissions` 就不放开、也不问。只改你装了的那几家：

| Agent | 改哪 | 改成什么 | 意味着什么 |
|---|---|---|---|
| Claude Code | `~/.claude/settings.json`（`deepseek-code` 是 `~/.claude-deepseek/settings.json`） | `permissions.defaultMode` = `"auto"` | 自动模式：大多数操作自己做，危险操作仍会拦下来问你。不用 `bypassPermissions`（全放）。你原来就是 `bypassPermissions` 的不改 |
| Gemini（agy） | `~/.gemini/antigravity-cli/settings.json` | `toolPermission` = `"always-proceed"` | 所有工具调用自动同意。这个目录要先打开过一次 agy 才有，没有就先不改 |
| Codex | `~/.codex/config.toml` | `approval_policy = "never"`、`sandbox_mode = "danger-full-access"` | 不再要你批准、不再隔离运行，**可能直接改动或删除文件** |

**文件夹信任**：放开后，用 `herdr-new-chat`、`herdr-new-group` 开对话、拉群，或在好友面板点开 Bot、新建对话、拉群时，把**即将进去的那一个文件夹**标成信任，省掉第一次进文件夹时的「信任这个文件夹吗」：Claude 写 `~/.claude.json` 的 `projects.<文件夹>.hasTrustDialogAccepted`（`deepseek-code` 是 `~/.claude-deepseek/.claude.json`），agy 加进 `trustedWorkspaces`，Codex 在 `config.toml` 加一段 `[projects."<文件夹>"]` `trust_level = "trusted"`。家目录和根目录不标；没放开就什么都不标；还没启动过 Claude Code（没有 `~/.claude.json`）的不替它新建。

**卸载**：每一项只撤安装脚本改的——装前的原值记在 `数据文件夹/.herdr-qq-perms.json`，卸载时值还是安装脚本写的那个，就还原成原值（原来没有就删掉）；你后来自己改过的不动。自动标过信任的文件夹也一一撤掉。撤完和改之前一样的设置文件，原文件逐字放回。

**想改回每步都问**：卸载重装时加 `--no-open-permissions`；或者自己把上表那几项改回去（Claude 在会话里按 Shift+Tab 也能临时切模式）。

## 电脑或 Herdr 重启后自动接回对话

Herdr 开的对话终端都是「保活」的（`hc` 的 keep）：电脑或 Herdr 重启后，herdr-core 不会重跑原来的命令，而是在**原来那个终端**（编号、标签不变）里换上一个新的 shell。安装时选了接，就会在 shell 的启动文件末尾加一段代码：新 shell 起来时调用 `herdr-resume` 看这个终端上原来是哪个 Claude 会话，在第一个提示符出现前用**原会话号、原文件夹、原启动参数**（模型、思考等级、权限模式、Bot 人设文件）跑 `claude --resume`，带人设的 Bot、子对话、群成员都一样续上。用 `deepseek-code` 开的，用 `deepseek-code` 续。

- **不会拉起来的**：你自己 `/exit` 退掉的（钩子已经把会话标签撤了）；休眠、归档的（在 `数据文件夹/sleep.json`、`sleep-archive.json` 里的）；一句话都没说过的；原来的文件夹没了、不是你的或别人能写的；上次自动接回几秒内就失败的（不反复试）；你在终端里手动再开的 shell。
- **带的启动参数只认白名单**：`--model`、`--effort`、`--permission-mode`、`--agent`、`--append-system-prompt-file`、`--dangerously-skip-permissions`、`--allow-dangerously-skip-permissions`，每个值都要合规（人设文件要是你自己的普通文件），会话号要是标准格式，否则整个不接、只提示一行原因。每个词都加了引号，标签里塞别的字符也拼不出别的命令。
- **改了哪个文件**：用 zsh 的（macOS 默认）是 `~/.zshrc`（设了 `ZDOTDIR` 就是那里的 `.zshrc`）；你的登录 shell 是 bash 的，另加到 `~/.bash_profile`（已有 `.bash_login` 或 `.profile` 就加到先找到的那个，因为 Herdr 开的 bash 是登录 shell，不读 `.bashrc`）。加的那段以 `# >>> herdr-qq auto-resume >>>` 开头、`# <<< herdr-qq auto-resume <<<` 结尾，卸载时整段删掉，文件其余部分逐字不动。fish 等别的 shell 不支持。
- **临时不想接回**：在启动文件里这段**前面**加 `export HERDR_QQ_NO_RESUME=1`。
- **装了 Revive 插件的**：安装脚本不加这段，由 Revive 接，不会重复接两次。
- **Gemini（agy）、Codex 不支持**：本项目只给 Claude Code 接了会话钩子，重启后它们的终端只剩一个空 shell，要自己重开。
- **没接上怎么查**：在那个终端里运行 `herdr-resume check --shell $$`，有输出就是会接，没输出就是判断为不该接；`hc get $HC_TERMINAL_ID --json` 看 `labels` 里有没有 `revive.session`。

## 群顶部「📌 群任务清单」和侧栏进度条（自带：plan-progress 插件）

侧栏对话下面的进度条、群聊顶部的「📌 群任务清单」，数据来自 Claude Code 的 **plan-progress** 插件：Claude 干多步骤的活时，用它在输入框上方建一条进度条，插件把进度存在 `~/.claude/plugins/store/plan-progress_*.json`，`hualun-agents/bin/scan.py` 每 20 秒读一次。

- **已自带**：仓库 `claude-plugins/plan-progress/` 是这个插件的中文本地版（第三方插件，源自 GitHub 上 zycck 的 claude-mods 仓库，**仍按 MIT 许可**，见 `NOTICE.md`）。安装时问你要不要装（`--yes` 默认装）：复制到 `~/.claude/mods/plan-progress/`，在 `~/.claude/settings.json` 的 `env` 里加 `CLAUDE_CODE_PLUGIN_DIRS`（已有这一项就用 `:` 接在后面）。没装 Claude Code 的跳过；你已经装了别的 plan-progress（`~/.claude/mods/plan-progress` 已经有、`CLAUDE_CODE_PLUGIN_DIRS` 里已有、或 `enabledPlugins` 里有）就不动。卸载时挪走插件、撤掉那一项。
- **怎么验证**：重开 Claude Code，让它干一件多步骤的活，输入框上方出现进度条、`~/.claude/plugins/store/` 里出现 `plan-progress_*.json` 就是好了；侧栏那个对话下面、群顶部也会跟着显示。
- ⚠️ **它用的是 Claude Code 的试验性插件接口**（`CLAUDE_CODE_PLUGIN_DIRS`、`$.tool.register` 这些），不是正式公开的功能，Claude Code 升级后可能改掉或去掉。
- **失效了怎么办**：表现是没有进度条，或 Claude 启动时报插件加载错误。先升级本项目、重新运行 `./install.sh`（仓库更新过插件的话会带上新版）；还不行就先关掉：从 `~/.claude/settings.json` 的 `env.CLAUDE_CODE_PLUGIN_DIRS` 里删掉 `…/.claude/mods/plan-progress` 那一段（或者重新安装时对这一问回答 n 再卸载重装），然后回报 Issue，附上 Claude Code 版本号（`claude --version`）。
- **不装也能用**：没有进度条、群顶部不显示清单，群主会改成在群里列个简短清单，不报错。

## 同时用 Claude 订阅和 DeepSeek（deepseek-code）

上面「用 DeepSeek 的 API 跑 Claude Code」是把所有 `claude` 都改走 DeepSeek。想 **Claude 订阅照常用、另外加一家 DeepSeek**（新对话、子对话里能选「DeepSeek」），用 `bin/` 里带的 `deepseek-code` 启动器：

1. 把 DeepSeek 的 API Key 放进 `~/.claude-deepseek/deepseek-key`（只放一行 `sk-…`），再 `chmod 600 ~/.claude-deepseek/deepseek-key`。Key 由你自己放，不要贴进聊天。也可以改用环境变量 `DEEPSEEK_API_KEY`（但从 Finder 打开的 Herdr 读不到终端里设的变量，所以推荐文件）。
2. 重新运行 `./install.sh`：它看到这个文件，会在 `models.json` 里加一家「DeepSeek」（已有 `models.json` 时会问要不要覆盖，选 y；或者手动把 `templates/models.providers.json` 里的 `deepseek` 一项加进去）。
3. `deepseek-code` 用单独的配置目录 `~/.claude-deepseek`：**不读** `~/.claude` 里的 CLAUDE.md、记忆和 Skill（这些不会发给 DeepSeek），聊天记录也存在那边。第一次跑可能要选一次主题。
4. 模型默认 `deepseek-v4-pro`（对应 opus）和 `deepseek-v4-flash`（sonnet / haiku），可用环境变量 `DEEPSEEK_PRO_MODEL`、`DEEPSEEK_FLASH_MODEL` 改。

侧栏会给 `deepseek-code` 开的对话换 DeepSeek 图标。

## 后来又装了新的 Agent

`models.json` 已存在时不会自动改。重新运行 `./install.sh`，在问到 `models.json` 时回答 `y` 覆盖（旧的会先备份）；或者参照 `templates/models.providers.json` 自己加一段。

命令行工具（`herdr-new-chat`、`herdr-new-group`）只认 `models.json` 里有的 Agent：指定了没有的、或本机没装对应命令，会直接报错，不会悄悄换成别家。新对话里的 AI 没能启动时，它们也会报错、不发首条消息。

## 快捷键

安装时合并进 `keys.json` 的 6 个快捷键（都在 `global` 一节）：

| 键 | 作用 |
|---|---|
| ⌘1 / ⌘2 / ⌘3 | 拍板卡上选第 1 / 2 / 3 项 |
| ⌘E | 跳到下一张等你拍板的卡 |
| ⌘⇧K | 换下一套 QQ 皮肤 |
| ⌘⇧J | 打开 / 收起抽屉 |

注意：⌘1、⌘2、⌘3 在 Herdr 里默认是「切到第 1 / 2 / 3 个标签」。如果你没改过它们，安装会改成拍板用（屏幕上会提示，卸载时还原成默认）；如果你自己改绑过，安装不会动，只提示冲突，这时拍板只能用鼠标点。⌘4 到 ⌘9 切标签不受影响。

## 「我」的资料卡（可选）

左上角你自己的头像那块，鼠标移上去会弹出你的 QQ 资料卡。想改它，三种办法随便挑：

1. **点资料卡上的「✎ 编辑」**：能改昵称、头像（经典 QQ 头像或你自己的图片）、个性签名、标签（星座、MBTI、城市、爱好，可增删）、擅长领域、QQ 空间网址和按钮字。点「🎲 随机一个」能一键随机一套，满意再保存。保存后马上生效，不用重开。
2. **跟 AI 说「帮我填一下资料卡」**：它会一项项问你，然后帮你写好。
3. **手改 `数据文件夹/me.json`**（字段都可以不填）：

```json
{
  "name": "卡上显示的昵称",
  "avatar": "a1",
  "group": "我的分组名",
  "modelLabel": "资料卡上显示的模型说明",
  "profile": "标签一 · 标签二 · 标签三",
  "sig": "个性签名",
  "skills": "会做什么",
  "qzoneUrl": "http://127.0.0.1:8080/",
  "qzoneLabel": "我的空间"
}
```

- **火星文**：编辑窗里「转成火星文」默认开着，点一下，框里的昵称和签名直接换成 2007 年的非主流写法（比如「的」变「の」、「我」变「偶」，前后加 ╰☆ 灬 这类装饰），换完还能接着手改；再点一下变回原文。框里是什么卡上就显示什么，原文另存在 `nameRaw`、`sigRaw`。AI 叫你用的称呼（`profile.json` 的 `callName`）不受影响。
- 命令行也能转：`herdr-martian "不要迷恋哥"`，签名加 `--sig`；`herdr-martian --where` 打印 me.json 在哪。
- `avatar` 填 `a1`～`a131`（经典头像），或编辑窗里选的自己的图片。
- `profile` 用 ` · ` 分隔，会显示成几个小标签。
- 填了 `qzoneUrl` 才会出现「空间」按钮，点了打开这个网址；`qzoneLabel` 是按钮上的字。
- 第一次打开 Herdr 时如果还没有 me.json，会自动弹出编辑窗问一次；点「先跳过」以后就不再自动弹（记号是数据文件夹里的 `.me-asked`）。

## 个人设置（可选）

只跟你自己有关的习惯开关放在 `数据文件夹/personal.json`。这个文件 `install.sh` 和 `uninstall.sh` 都不碰，没有它一切按默认来。照 `templates/personal.example.json` 复制一份再改；让你的 Agent 照这个模板帮你建也行。

| 字段 | 默认 | 作用 |
|---|---|---|
| `backup.enabled` / `dir` / `keep` / `timezone` | 开 / `~/Backups/hualun-qq2007` / 30 / 本机时间 | 每日本机备份，见上面「每日本机备份」 |
| `spawn.defaultKey` | 跟 `models.json` 的默认大模型 | 「开子代理」默认选哪个模型，写成 `提供商:模型`，比如 `claude:sonnet` |
| `drawer.devtoolsPort` | 不开 | 给抽屉「贴边小窗」的 Chrome 开本机调试端口（1024-65535） |
| `ollama.startCmd` | 自动 `ollama serve` | 开本地模型前先跑的启动命令，比如你自己用 launchd 管 Ollama 的启动脚本 |

称呼不在这里改，在 `profile.json`（`./install.sh --call-name 名字`）；资料卡在 `me.json`（见上一节）。改完不用重装，重开 Herdr 生效。

## 卸载

```bash
./uninstall.sh            # 会问要不要恢复安装前的旧版本
./uninstall.sh --restore  # 直接恢复
./uninstall.sh --yes      # 不提问，不恢复
```

- 先切回你安装前用的布局（没记录就切回 `main`）。
- 装上去的插件、命令、布局、主题挪到 `~/.herdr-qq-backup/<时间>-uninstalled/`，不直接删除，确认不要了再自己删。只会挪安装目录里、名字是本项目的那些文件。
- 合并进 `keys.json` 的快捷键撤掉（你后来改过的那几个不动）。
- 四个 Skill（`hualun-dispatcher`、`herdr-subchat`、`herdr-gemini`、`hualun-qq-friends`）从 `~/.claude/skills/` 挪走（软链接的不碰）。
- 装过 `hualun-flow` 的：`~/.gemini/config/skills/hualun-flow`（软链接的不碰）、`~/.local/bin/hualun-flow` 和数据文件夹里的 `flow-app/` 一起挪走；数据文件夹里的 `flow/`（队列和生成的图片视频）不删。
- 汉化插件（仓库里那几个 `zh-*` 和 `toast-edited`）一起挪走；你自己别的 `zh-*` 插件不碰。
- 接进 Claude Code / agy 设置里的状态栏命令、会话钩子和进度条插件撤回（只撤安装脚本加的；你自己的状态栏、你自己装的 plan-progress 不碰），见上面「底部额度栏和会话钩子」；`~/.claude/mods/plan-progress` 挪进备份。
- 启动文件（`~/.zshrc` 等）里「重启后自动接回」那一段整段删掉，其余逐字不动。
- 放开的 Agent 权限、自动标过信任的文件夹撤回（只撤安装脚本改的，见上面「放开 Agent 权限」）。
- 安装脚本写进 `~/.claude/settings.json` 的 DeepSeek 配置撤掉（只删 `ANTHROPIC_BASE_URL` 和 `ANTHROPIC_AUTH_TOKEN` 两项；你自己配的别的网关不碰），原文件备份到 `~/.herdr-qq-backup/<时间>-uninstalled/claude/`。
- 你的数据文件夹（好友、模型、称呼、记忆本）保留不动，最后会提示位置；彻底不要了再手动删掉。指针文件 `~/.config/herdr-app/hualun-qq2007.json` 也留着，重装自动用回这个位置；想彻底删就把数据文件夹和指针都删掉。`安装清单.md` 挪进备份。
- 安装脚本以并存模式写的 `~/.claude-deepseek/deepseek-key` 挪到 `~/.herdr-qq-backup/<时间>-uninstalled/claude-deepseek/`（权限 600）；你自己放的不碰。
- 安装时帮你装的 Herdr、AI 工具（Claude Code、Gemini、Codex）和 Node.js 不会卸，已经是你自己的软件了。卸载最后会按安装时记的（`数据文件夹/.herdr-qq-helped`）列出「这些是安装时帮你装的，要删的话这样删」，照着做就行。
- 卸载后完全退出并重新打开 Herdr。

## 模板

`templates/` 里是生成配置用的模板，可以直接改：

- `models.providers.json`：每家 Agent 的模型和档位
- `friends.example.json`：示例 Bot，`__MODEL__`、`__CALLNAME__`、`__HOME__` 安装时会替换
- `记忆规矩.md`、`班子记忆规矩.md`、`quick-commands.json`
- `personal.example.json`：个人设置样例（安装不会自动生成，要用自己复制）

## 自定义素材

默认的头像、表情、桌面宠物、提示音和图标都可以换成你自己的：替换 `~/.config/herdr-app/mods/` 下对应位置的文件，文件名不变，然后重启 Herdr。重新运行 `install.sh` 会用仓库里的版本覆盖回去（覆盖前会备份），想长期保留就同时替换仓库里 `mods/` 下的同名文件。

| 素材 | 位置（`mods/` 下） | 文件名 | 格式和大小 |
|---|---|---|---|
| 好友头像 | `hualun-agents/avatars/` | `a1.png`、`a2.png`……；Bot 的 `avatar` 字段写 `a17` 就用 `a17.png`，`a1` 留给你自己 | PNG，正方形，96×96 |
| 头像分组 | `hualun-agents/avatars/分类.json` | 按「男 / 女 / 动物」列头像编号，新建 Bot 时按它挑 | JSON |
| 聊天表情 | `hualun-chat/faces/` | 数字编号，如 `0.png`、`1.png` | PNG，128×128 |
| 桌面宠物动画 | `hualun-pet/frames/` | `<动作>_<帧号>.png`；动作有 `idle`、`running`、`running-left`、`running-right`、`jumping`、`waving`、`waiting`、`review`、`failed`，帧号从 0 开始连续编 | PNG 透明底，128×128 |
| 宠物静态图 | `hualun-pet/` | `cat.png`、`penguin.png` | PNG 透明底，约 150×180、120×129 |
| 顶栏图标 | `hualun-qqbar/` | `logo.png` | PNG 透明底，120×129（显示成 20×21） |
| 提示音 | `hualun-qqbar/sounds/` | `didi.wav`（消息提示）、`knock.wav`（新对话上线）、`cough.wav`（加好友成功） | WAV，1 秒左右 |

尽量用同样的尺寸，尺寸不同会被缩放。每个默认素材的来源登记在 `docs/assets.tsv`。
