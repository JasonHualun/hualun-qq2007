# 声明 / Notice

作者：花伦　·　免费公开源码　·　禁止商用

本项目是非官方的怀旧作品，与腾讯（Tencent）、QQ、Herdr 以及各家 AI 厂商均无隶属、授权或背书关系。

## 代码许可：可以二改，不能商用

代码、脚本和文档采用 [PolyForm Noncommercial 1.0.0](LICENSE)（下面是大白话摘要，以英文原文为准）：

- ✅ 可以：个人使用、学习、研究，改成你自己的版本（二改），免费分享给别人。
- ✅ 分享或二改后再分享时，要带上 `LICENSE` 原文和里面以 `Required Notice:` 开头的署名行，不能删掉作者署名。
- ❌ 不可以：拿去卖、收费部署、做成付费产品或服务、塞进商业项目里赚钱。想商用的，先找作者拿书面许可。
- 这个许可不是 OSI 认定的「开源许可」，准确说法是「源码公开、非商用」。

许可不授予任何 QQ、Tencent 及相关名称、商标、标识、角色形象、界面外观的权利。

## Grok 侧栏识别图标

`mods/hualun-agents/icons/grok.png` 是维护者提供的 Grok 品牌识别图。原始来源和授权范围未注明；仅用于标识 Grok 对话，不属于本项目原创或本项目许可证授权内容。商标及图形权利归各自权利人。

## 汉化界面插件：仍按 Apache-2.0

`mods/` 下的 `zh-changes`、`zh-files`、`zh-machine-add`、`zh-new-menu`、`zh-pane`、`zh-tabs`、`zh-workspace-chrome`、`zh-workspace-status` 和 `toast-edited`，是在 Herdr（herdr.dev）0.1.18 自带的同名插件（去掉 `zh-` / `-edited`）基础上修改的：界面文字翻成中文，`zh-pane` 加了 QQ 皮肤的标题栏，`toast-edited` 屏蔽了英文的自动通知。

- 这 9 个插件是 Herdr 代码的衍生作品，**不适用**上面的 PolyForm 非商用许可，**仍按 Apache License 2.0** 授权，原文见 [licenses/Herdr-Apache-2.0.txt](licenses/Herdr-Apache-2.0.txt)。每个插件的 `main.js` 开头注明了原插件和改了什么。
- 插件里的 `.svg` 图标是从 Herdr 自带插件原样复制的；Herdr 注明这些图标来自 Lucide（ISC 许可，部分源自 Feather，MIT），许可原文见 [licenses/Lucide-ISC.txt](licenses/Lucide-ISC.txt)，逐个登记在 `docs/assets.tsv`。
- Herdr 的名称和商标归其所有者，本项目与 Herdr 无隶属关系。

## 进度条插件 plan-progress：仍按 MIT

`claude-plugins/plan-progress/` 是 Claude Code 的第三方插件 plan-progress（作者 Kirill Serditov，来源 GitHub 上的 zycck/claude-mods 仓库，`plugin.json` 里记着）的中文本地版：界面文字改成中文，另有几处小改动，都在 `hooks/register.tsx` 里用「本地版」注释标出来了。安装脚本经你同意后把它装进 Claude Code。

- 它**不适用**上面的 PolyForm 非商用许可，**仍按 MIT 许可**，原文见插件目录里的 `LICENSE`，另存一份在 [licenses/plan-progress-MIT.txt](licenses/plan-progress-MIT.txt)。
- 插件带的提示音 `sounds/*.wav` 是随插件原样带的，同样按 MIT，登记在 `docs/assets.tsv`。

## 参谋视角 Skill mrbeast-perspective、munger-perspective：仍按 MIT

`skills/mrbeast-perspective/` 和 `skills/munger-perspective/` 是第三方 Skill，作者花叔（Huashu，GitHub：alchaincyf），来源分别是 GitHub 上的 alchaincyf/mrbeast-skill 和 alchaincyf/munger-skill 仓库（`SKILL.md` 开头记着）。本项目做了小改动（中文描述、触发条件、去掉对本机其他工具的引用），安装时装进 Claude Code，给「天机·ミ参谋智囊团灬」分组里的两个 Bot 用。

- 它们**不适用**上面的 PolyForm 非商用许可，**仍按 MIT 许可**（Copyright (c) 2026 Huashu (花叔)），原文在各自目录的 `LICENSE`，另存在 [licenses/mrbeast-perspective-MIT.txt](licenses/mrbeast-perspective-MIT.txt) 和 [licenses/munger-perspective-MIT.txt](licenses/munger-perspective-MIT.txt)。
- 同组的 `skills/hualun-run-perspective/` 是作者原创，按本项目许可。
- 两个 Skill 都是按公开言行提炼的思考视角，不代表 MrBeast、查理·芒格本人，与他们无隶属关系。

## Flow 出图出视频程序 hualun-hajimi-flow：仍按 MIT

`skills/hualun-flow/` 给 Gemini（agy）用，调用的 Flow 程序不在本仓库里：安装脚本只在你选了 Gemini（或本机已有 agy）时，从 GitHub 上的 JasonHualun/hualun-hajimi-flow 仓库（https://github.com/JasonHualun/hualun-hajimi-flow）下载固定提交 `b84d24843f41d18c4808125d8fc7cea5be83c47d`，原样放进数据文件夹的 `flow-app/`。

- 该程序**不适用**上面的 PolyForm 非商用许可，**按 MIT 许可**（Copyright (c) 2026 AI训练师花伦），原文另存在 [licenses/hualun-hajimi-flow-MIT.txt](licenses/hualun-hajimi-flow-MIT.txt)。作者虽是本项目维护者，也按外部仓库登记。
- `skills/hualun-flow/` 里的 Skill 说明按本项目许可。
- 它是非官方工具，与 Google 无隶属关系；在网页上模拟操作可能违反 Google 服务条款，生成会消耗你 Flow 账号的点数，风险和费用由使用者自己承担。它要用的 Ego 浏览器（https://lite.ego.app/）是第三方应用，本项目不分发、不帮装。

## 「大肥鱼」头像

`mods/hualun-agents/avatars/dafeiyu.png`（自带好友「暖阳·☆开心の大肥鱼灬」的头像）截自 YunYueSama 的项目 codex-deepseek-pet（https://github.com/YunYueSama/codex-deepseek-pet）里的角色立绘，头部居中裁剪、缩放到 128×128。作者：YunYueSama；经过修改（头部裁剪、缩放）。按该项目的「大肥鱼项目署名许可 1.0」使用，许可全文见 [licenses/dafeiyu-LICENSE.txt](licenses/dafeiyu-LICENSE.txt)；**不适用**本项目许可，登记在 `docs/assets.tsv`。原项目说明其角色立绘依据社区参考由 AI 生成，不授予底层角色设计及 DeepSeek 标志等第三方内容的权利。

## QQ 时代怀旧素材

默认的企鹅形象、桌面宠物动画、聊天表情、好友头像和提示音，是维护者早年在网上收集的 QQ 时代怀旧素材。之所以带上，是因为本项目有意还原 2007 年前后桌面 QQ 的视觉和声音氛围。

- 它们**不是**本项目原创，**不是**公有领域素材，也**没有**获得腾讯官方授权。
- 版权归腾讯或各自权利人所有，**不在本项目许可范围内**，作者没有、也无法把它们授权给任何人。
- 仅供个人怀旧与学习使用，**请勿商用**。再分发或商用这些素材的人，需要自行取得相应许可。
- 每个素材文件的来源与指纹登记在 `docs/assets.tsv`。
- 所有默认素材都可以在本地换成你自己的（见 `docs/INSTALL.md` 的「自定义素材」一节）。

如果你是相关权利人，认为某个素材不应出现在这里，请开 Issue 联系，我们会尽快移除。

## 免责

- 本项目按「现状」提供，不保证没有错误，作者不对使用它造成的任何损失负责。
- 任何人违反上面的许可，拿本项目或其中素材商用，或者二改后自己分发引起的版权、商标或其他纠纷，**一律由行为人自己承担，与作者无关**。
- 使用各家 AI 服务（Claude、Gemini、Codex、DeepSeek、各类 API 网关等）产生的费用和账号责任，由使用者自己承担。

---

Author: 花伦. Source-available, free for noncommercial use only.

This is an unofficial, non-commercial nostalgia project. It is not affiliated with, endorsed by, or sponsored by Tencent, QQ, Herdr, or any AI vendor. The source code, scripts and documentation are licensed under the PolyForm Noncommercial License 1.0.0: you may use, modify and share them for noncommercial purposes; commercial use requires separate written permission. The bundled QQ-era penguin, pet animation, emoticons, avatars and sounds are third-party historical materials collected by the maintainer; they are not project-original, not officially licensed, and not covered by this license. Rights remain with Tencent or their respective owners. Anyone who uses this project or its materials commercially in breach of the license, or redistributes modified versions, bears sole responsibility for any resulting copyright, trademark or other dispute. Rights holders may open an issue and the material will be removed.
