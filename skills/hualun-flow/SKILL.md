---
name: hualun-flow
description: 通过 Ego 浏览器里已登录的 Google Flow 网页生成图片和视频；hualun-flow 命令读取报价、串行排队、防重复提交、恢复并验证真实文件。支持文字/首帧/首尾帧/素材（图片、本人视频）视频、360p/720p/1080p 下载、图片 x1–x4。不使用 Google Cloud/Vertex API。触发：用 Flow 出图、用 Flow 生成视频、Nano Banana 出图、Omni 视频、首帧/首尾帧视频。
---

# hualun-flow

署名：AI训练师花伦。程序来自开源仓库 JasonHualun/hualun-hajimi-flow（MIT），安装脚本已装好入口命令 `hualun-flow`；队列和锁在 `__DATA__/flow/state/`，生成的文件在 `__DATA__/flow/outputs/`。

**浏览器一律用 Ego**（`ego-browser`）：`hualun-flow` 自己调 Ego，不用另写浏览器脚本；要直接看页面时先跑 `ego-browser skill` 看用法。需要理解 Flow 控件、官方教程和各功能验收情况时读 [界面功能与实现范围](references/界面功能与实现范围.md)。网页支持不等于此命令已验收。

## 第一次用

1. 先查 `command -v hualun-flow` 和 `command -v ego-browser`（或 `~/.local/bin/ego-browser`）。
   - 没有 `hualun-flow`：告诉__CALLNAME__重新运行 Hualun QQ2007 的安装脚本并勾选 Gemini（拉取 Flow 程序要能连上 GitHub）。
   - 没有 `ego-browser`：告诉__CALLNAME__去 https://lite.ego.app/ 下载安装 Ego 浏览器。Ego 是第三方应用，不替__CALLNAME__装。
2. 还要：在 Ego 里登录__CALLNAME__登 Gemini 用的那个 Google 账号（有 Google AI 会员订阅的，Flow 每月约有 1000 点；没订阅的新号点数很少，不够用），能打开 https://flow.google.com/ ；国内网络要能连上 Google。
3. 命令报未登录、人机验证或使用权确认（输出里有 `handOff`）时：**停下，明确告诉__CALLNAME__去 Ego 里登录 Google 账号并打开 Flow（或完成验证），**用登 Gemini 的那个有会员的账号**，新号点数不够**，等__CALLNAME__说好了，再运行同一条命令，它会接回同一个空间。不绕路、不换浏览器、不代为勾选、不代输密码。

## 安全规矩

- 不导出 Cookie、Token，不碰账号凭证；登录、验证、切换账号只由__CALLNAME__本人做。
- 每次提交前核对 `quote` 的模型、数量、点数；任何充值、购买，或模型/数量/费用超出需求和授权，都停下问__CALLNAME__。
- 只上传有权使用的素材。`--own-media` 只用于__CALLNAME__本人拍的视频和本人照片。

## 调用顺序

1. `hualun-flow tabs` 列出本空间里的页；没有 Flow 项目页就 `hualun-flow open --new-project`（或 `--url https://flow.google.com/project/项目编号`）。返回的 `tab`（如 `p1`，不是数字）就是之后的 `--tab`。新的一件事先开自己的新项目，不借别的任务的项目。不同项目同时用时设 `HUALUN_FLOW_SPACE=项目名`，免得抢同一页。
2. `configure` 选控件并回读报价、不提交。视频例：`configure --tab TAB --kind video --mode frames --model 'Omni 1.2 Flash' --aspect 9:16 --resolution 720 --duration 4 --count 1`；图片例：`configure --tab TAB --kind image --model 'Nano Banana 2 Lite' --aspect 1:1 --count 2`。页面没有某选项就停；用视频当素材时时长随素材，不硬填秒数。
3. 引用已有资产：`assets --tab TAB [--kind image]`，再 `attach --tab TAB --slot start|end|ingredient --asset UUID`（start/end 是「帧」模式，ingredient 是「素材」模式），按资源编号核对。
4. 上传本地文件：`attach-file --tab TAB --slot ... --file /绝对路径` 只上传，再 `select-uploaded --tab TAB --slot ... --filename 文件名` 放进槽位。帧槽有旧图先 `clear-frame --tab TAB --slot start|end`；上传文件名在项目里要唯一（用任务编号起名）。上传结果不明先查资源列表，不重复上传。弹「使用权」确认时，本人素材加 `--own-media`，别人的素材不加、交给本人处理。图片模式也能放参考照片（`--slot ingredient`）。
5. `quote --tab TAB > /绝对路径/quote.json`，核对模型、输出类型、数量、帧/素材编号与点数。
6. `enqueue --tab TAB --prompt-file /绝对路径/prompt.txt --quote-file /绝对路径/quote.json --approve-credits N --request-id 稳定业务编号` 入队。引用本地文件时加 `--start-image-file`、`--end-image-file` 或按顺序重复 `--ingredient-file`。视频 `--output-resolution 1080` 只取已有高清地址；图片用 `--image-resolution 1K|2K|4K`。
7. `work --timeout 180` 串行处理。超时或下载失败用同一编号 `recover 编号 --timeout 180`，不换编号重提；原标签页没了先 `open --url 项目地址` 拿新页，再 `recover 编号 --tab 新页`。`status --summary` 看队列，`status --id 编号` 看单项。`retry-preflight` 只用于确定从未提交的预检失败。
8. 任务报 `uncertain` 时马上用 Ego 截图看页面：提示词还在输入框、没有新卡片 → 没提交没扣点，`abandon 编号 --reason "截图核对：没提交"` 后修好重做；有生成中或已生成的卡片 → `reconcile 原编号` 认领，不重提。
9. 下载已有作品：视频 `download --tab TAB --asset UUID --output /新文件.mp4 --resolution 360|720|1080`；图片 `download-image --tab TAB --asset UUID --output /新文件 [--resolution 1K|2K|4K]`。2K/4K/1080 要等 Flow 高清重塑。`verify /绝对路径/文件` 解码检查通过才交付，交付时给出文件位置。

## 已知边界

- 拿视频当素材时 Flow 会重新生成整段画面和声音，嘴型与 Flow 自带声音对得上，不要换回原片录音；个别字可能被改，交付前听一遍。生成完一条 Flow 会清空素材槽，下一条用 `attach --asset` 放回。
- 只处理当前项目可见资产；卡片超过 100 条或资产无法唯一匹配时停下，在新项目里继续。不再处理的任务用 `abandon 编号 --reason 原因` 标成放弃。
- **点数不够先看是不是账号用错了**：生成按钮变成「点数不足」时，先别降时长或数量，问__CALLNAME__是不是登错了账号（Flow 页面右上角头像可在已登录的账号间切换，地址里的 `/u/0/`、`/u/1/` 对应不同账号）。切到点数多的账号后，在那个账号的 Flow 首页新建项目再 `open --url` 接上，重新取标签页和报价。
- 进程锁只管共用此命令的 Agent，挡不住人或别的工具同时操作该页。换账号只能本人做，换后重新取标签页和报价；A 账号结果不明的任务不能在 B 账号重做。
- 网页改版可能让命令失效；以当前页面和 `quote` 为准。
