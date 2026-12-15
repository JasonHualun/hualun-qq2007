# Hualun QQ2007

[中文](README.md) | English

> By 花伦 (Hualun) · Source-available · **Free to modify, no commercial use** ([PolyForm Noncommercial 1.0.0](LICENSE))
>
> An unofficial nostalgia project. Not affiliated with, endorsed by, or sponsored by Tencent, QQ or Herdr. See [NOTICE.md](NOTICE.md).
>
> **Maintenance note**: development now focuses on the Mac version. The Windows version stays at an early release: I have neither the time nor a Windows machine to maintain it. Windows users who hit bugs are welcome to open an [Issue](../../issues) or send a PR; the same goes for Mac. I'm not a trained programmer, but I'll do my best to help.

Turn [Herdr](https://herdr.dev) into a 2007-era QQ, the instant messenger hundreds of millions of people in China grew up with. Every AI agent becomes a buddy with an avatar, a persona and a status message. You can chat one-on-one, put several agents in a group chat, let one agent spin off sub-chats, hand work to each other, and even shake the window to hurry them up.

The interface, the bundled agent personas and the docs are in Chinese.

![Buddy list and chat window](docs/screenshots/overview.png)

| QQ group: several bots in one chat | Decision card: one click to answer |
| --- | --- |
| ![QQ group](docs/screenshots/group.png) | ![Decision card](docs/screenshots/decide.png) |

## Features

- **Buddy list**: each bot is a buddy with a persona, a group, an avatar, a status message and online / away status
- **My profile card**: click ✎ Edit on your own card to change your nickname, avatar, status message and tags, with an optional 2007-style "Martian script" makeover or a one-click random profile
- **Chat window**: a QQ 2007-style chat window. Paste or drop images and videos, send emoticons, ⚡ shake the window. When a chat runs long, click 🗜 Compact: the agent condenses the earlier conversation into a summary and carries on, keeping the key points and the chat history
- **Waking a chat** shows elapsed seconds in the chat window and sidebar. Messages queue up and send in order when the agent is ready. After 30 seconds, click the notice to inspect the terminal.
- **Folder trust** prompts from Codex and supported Claude screens show the folder path in chat. If you approve, queued messages send once the prompt is ready. If you decline, they stay unsent with an explanation.
- **Task panel**: a collapsible progress bar below the chat title for multi-step tasks in chats, sub-chats and groups. It reads native plans and plan-progress, or an agent message with a standalone 任务面板 heading followed by Markdown checkboxes. Completed plans and 任务面板已取消 hide the panel. No separate task files.
- **QQ groups**: put 2–5 bots in a group. The first one becomes the host who splits the work and sums up. Includes an on-demand group task panel and @everyone; in a free-discussion group, whatever you say goes to every member; groups can be 📌 pinned
- **Drag to reorder**: drag chats, buddies and groups to rearrange them; drop a buddy into another group to move it there
- **Decision cards**: when an agent needs your confirmation, buttons pop up under the chat. Click one, or press ⌘1 / ⌘2 / ⌘3. If none fits, choose "改口 / 自己说" and type your own answer right in the card
- **Sub-chats and clones**: an agent can open sub-chats that hang under it, do a piece of work and report back. You can also open a second copy of the same bot
- **Memory notebook**: each bot keeps its own `MEMORY.md`, so it remembers your preferences across conversations
- **Quick buttons**: put commands you run often (a preview server, a weather check, QQ Music playing a 90s nostalgia playlist) under "▶ 快捷" in the chat window. They run directly, with no AI involved and no tokens spent, and the pet penguin pops up a bubble with the result
- **Steward Hub (⏰ Background / ⚔️ Armory / 📒 Memory / 💰 Quota)**: one "🧰 管家" button in the title bar opens a unified 4-tab hub (with direct shortcuts from chat toolbars, buddy cards, and the bottom quota bar):
  - **Projects and conversations (macOS)** switch between projects, history and the recycle bin in the Steward toolbar. The Projects tab automatically groups projects into four mutually exclusive filters—Recent Activity, Temporarily Idle, Needs Review and Suggested Cleanup—with short reasons; expand a project to see Git status, add or clear manual Long-Term / Temporary tags locally without moving files (tag filters appear separately only when tags exist), or promote 30+ day non-long-term projects to long-term; cleanup suggestions list empty directories and 60+ day idle candidates read-only without deleting or moving files (excluding projects with recent file changes, dirty or unknown Git state, unknown chat dates, active/sleeping chats, or terminal/process usage, and omitting the promote hint for candidates). Projects without linked chats are checked using file, directory and commit dates. After 60 days with no detected usage or dependencies, they are flagged for review. Hidden-only or inconclusive folders stay unconfirmed. Each project also offers a read-only "Check & Clean" plan showing the project and exclusive artifacts to move to the Steward recycle bin, shared items kept (including a standalone Codex project trust entry without modifying config), blockers and check scope; complex cases trigger automatic backend analysis with polling updates, leaving or returning to the list preserves progress so reopening the Projects tab pins active cleanups at the top to resume viewing, blocked plans can run a fresh re-check, confirmation is enabled only when ready, and only explicit cancellation invalidates the plan. History opens from a local cache, updates its file index incrementally, and reads local Gemini summary metadata read-only to link records that uniquely match a known project. Filter by working, awaiting input, idle, open, sleeping, archived or historical. Unmatched ordinary records are historical. Recycling rechecks files and activity. Group by project, agent or cleanup priority; switching views resets recyclable and protected filters, unmatched records are labeled as unmatched project, and only eligible empty records are suggested for cleanup. Filter history by source or a custom number of days, protect important chats from bulk cleanup and resume archived Herdr chats. Bulk archive includes sleeping chats, preserves pinned chats and waits for busy sessions. The paginated archive holds up to 60 entries. On first load and when new entries arrive, Herdr removes the oldest eligible entries without a backup. Original session files stay in place. Manually protected entries, chats linked to pins, chats being resumed and records needed to switch back to the original model always stay, even if they alone exceed 60.
  - **Archive cleanup (macOS)** Choose 一键智能清理 in Steward → Conversations to analyze all archives by project. Ordinary history stays out of scope. Redacted excerpts go to paid Jev and difficult cases to Codex. Unchanged decisions are reused. After every eligible archive has been analyzed and rechecked, cleanup items move automatically to the Steward recycle bin without a second prompt. Stopping, closing the panel during analysis or an analysis error prevents the move. Pinned, protected and ineligible records stay. Restore moved records from the recycle bin.
  - **Recycle bin (macOS)** shows days remaining and disk usage per item and per tab for sessions and projects. Verified Claude, Pi, Codex, Gemini and CodeBuddy sessions can be restored to their original paths. Pinned, sleeping, in-use, manually protected and less-than-a-day-old sessions are excluded. Enable a daily `herdr-center expire` job to move entries in both tabs to system Trash on the first check after 30 full days in the bin. Projects move as complete groups. Interrupted, changed or unverifiable groups are skipped. The job never empties system Trash.
  - **Project recovery (macOS)** The review uses workspace and archive metadata without reading chat bodies. It lists independently movable project chats, reversible archive entries, verified external files linked by the project and dedicated service logs. Shared or protected data and records that cannot be separated safely stay in place. Uncertain ownership goes to the dispatcher automatically. A move requires an explicit confirmation and a fresh check. Restore returns the group to its original paths without overwriting files and restores archive visibility. Checks cannot discover every dynamic reference or unregistered location.
  - **Batch controls (macOS)** preview, pause and restore eligible schedules. Running, read-only and changed entries are skipped. Crontab is read-only. Sleep idle chats, inspect memory pressure and preview eligible idle local preview servers and models before release. Loopback static previews require an explicitly listed port in `releasablePreviewPorts` (for example `[8123]`). Ollama models require an exact name in the `releasableModels` array in the data directory’s `bg-config.json`.
  - **Background**: inspect local scheduled tasks (macOS LaunchAgents, crontab, project reminders) and long-running scripts/daemons grouped by buddy, with live memory/uptime and confirmation-gated start/stop/restart/Trash controls
  - **Local models (macOS)** With a configured DeepSeek Harness headless profile, Ollama uses the local Harness with file editing in the project and temporary directories, shell commands, persistent sessions and chat history. Searches send queries to Bing. Harness handles page retrieval. Read-only group members and sessions started in the home or root directory stay read-only without web tools. Otherwise it opens directly.
  - **Agent management (macOS)** Open Agent 管理 in Steward Hub to see local entry points, shared rule markers, linked projects and history alongside model switching. Registry checks are read-only. Doubao App collection and the Doubao CLI appear separately. Detected entry points do not imply running processes. Pause Claude, Codex, Gemini, Pi, CodeBuddy, Doubao or Ollama and choose a substitute. Resume restores the original preference for new work. After a pause, that provider's chats (including those with subchats, errored ones, group members and the one you are viewing) switch to the substitute once idle; busy chats finish their current turn first. Subchats and group members switch in place and keep their reply address and permissions; subchats launched directly without a shell cannot switch in place and wait for the original provider. Read-only roles only go to Codex or the local model, which can enforce read-only mode. Pausing also inventories the provider's chats, bots, schedules and hard-coded Skill references into a handover file and opens a "接班·<provider>" chat in 项目总控 to handle tasks the program cannot cover. On resume, 项目总控 opens a new "还原·<provider>" chat using the restored model to undo only changes recorded in the handover file. Changes to schedules, Skills and other persistent settings require your approval, including reversals. The previous substitute chat stays open until you close it. The next pause starts a new substitute chat. You can click any sleeping chat to request a handoff, including private roles and chats without a bot ID. Handoffs save the user's messages and the model's answers in an owner-only file under `model-switch-handover/context/`, excluding tool calls and outputs. Above 50,000 characters, the file keeps the opening turns and the latest text and reports how many characters were omitted. The substitute reads the file, writes a summary, reports progress and waits for you. Herdr deletes the file after confirmed delivery and a read receipt, a return to the original model or abandonment of a failed handoff. While running, it also periodically removes files older than seven days. Each provider's handover log keeps the last three pauses plus older entries with unresolved changes. Skill scans skip caches, indexes and JSON files larger than 1 MiB. Credential markers, attachments, requests for original media and local chat without file access block the transfer. Pending deliveries continue after reload. Click 重试 in the sidebar if delivery is unconfirmed. Click 退回原模型 under the chat to resume the original session in place. A longer substitute conversation requires confirmation. If exit is still unconfirmed after two minutes, clicking checks the original process and opens a new tab only if it has exited. Roles requiring original audio or video still need separate handling. Scheduled scripts must use Herdr launchers or run `herdr-model-switch resolve claude` (or `codex`, `gemini`) before invoking a model.
  - **Armory**: manage local Skills (shared across all agents, partially shared, agent-exclusive, and candidate Skills), MCP servers, and local tools with linked Skills; drag or click to promote Skills to shared, toggle per-agent access, or insert any Skill/tool directly into the current chat input
    - For MCP, click an agent to confirm linking or unlinking. The trash button confirms removal of the named configuration across all listed agents. A check means enabled in configuration, not a live connection. Cache-only entries are omitted. Supports Claude, Gemini, Codex, Hermes, WorkBuddy and Herdr-managed dsh headless entries. Configure credentials separately for each agent.
  - **Memory & Rules**: 4-layer view (global shared rules, per-agent rules, per-bot `MEMORY.md`, and per-project memories) with inline editing (auto-backup), project-to-project memory migration, gold-star **★** highlights for newly added lines, and one-click mark-as-read
  - **Quota & Wallet**: The Codex weekly forecast shows remaining quota, estimated time to depletion and the reset countdown. It uses average consumption since the last reset, including idle time, and updates every minute while the wallet is open. built-in **Token Ledger** (automatically aggregates local usage across Claude, Gemini, Codex, DeepSeek/Pi, and CodeBuddy with Today / 7d / 30d / 90d / All-Time views, per-model breakdown, bar-chart trends, and persistent daily caching); track multiple Claude/Gemini accounts with live 5-hour & weekly reset countdowns (lights up green when a switched-away account resets), set per-account subscription expiry dates with automatic 7-day renewal reminders, fetch live DeepSeek API wallet balance, and log credits for CodeBuddy/Doubao
- **Project dispatcher buddy**: a built-in "project lead" bot that breaks a job into tasks, assigns them to other bots, and checks the results. Other bots offer to hand big jobs to it. **Give it the strongest model you have** (the installer defaults it to your main agent's top model: Opus for Claude, V4 Pro for DeepSeek). On first use it surveys which agents and models you have and what each is good at, and shows you the notes before saving them
- **Codex groups** display host plans or Markdown checkboxes under the heading “群任务清单”, plus native child status when recorded. New Codex group members default to a read-only local command sandbox. The host collects replies. Free discussion is unavailable for these members. External tools are outside this guarantee.
- **Codex chat** uses the local Codex catalog for model-specific reasoning levels in new chats and buddy settings, falling back to the configured list. The bottom bar shows reported subscription usage and reset times for the current session. Expand progress or copy the final reply separately. In a one-on-one Codex chat, you can steer an active task with a new message. If the main thread cannot be verified, the message waits for another check when Codex is idle. Stopping a one-on-one chat pauses the queue. Resume it from the first paused message. On macOS, decision cards show Codex multiple-choice questions one at a time and submit the answers together after the last selection. Write your own answer, go back or ask for clarification while keeping drafts across questions. On macOS, text side questions use Codex’s native side chat. Replies appear separately and the verified side chat is archived after completion. If the side pane stays open, click 关闭旁问 (Close side chat) to archive it and resume the message queue.
- **Usage bar**: the bottom bar shows how much of your Claude / Gemini subscription is left, what you spent today, and how full the current context is
- **Worktree watcher**: when several chats work on one git repo in separate worktrees, the ones Herdr created are cleaned up once they are merged and idle. Worktrees you created yourself are never deleted, only flagged
- **Bring your own agent**: Claude Code, Gemini (agy), Codex, Pi, CodeBuddy (Tencent), Doubao (ByteDance), or Ollama. It uses whichever you have installed. No subscription? Run Claude Code on the DeepSeek API, or on another Anthropic-compatible gateway
- **❓ Help**: the "❓ 帮助" button in the title bar opens a one-page guide to every feature
- **Resume after a restart**: after your Mac or Herdr restarts, the Claude, Gemini, Codex, Pi, CodeBuddy and Doubao chats that were open pick up again in their own terminals (not the ones you `/exit`ed, put to sleep or archived)
- **Open permissions**: one question at install (Enter = yes) and the agents stop asking before every step; when a chat opens, only the folder it works in is marked trusted. Uninstall reverts it
- Plus a desktop pet penguin that reminds you to drink water and stretch, four QQ color skins, the original sound effects, and sleep / resume for idle chats

## Requirements

- **A Mac with Apple silicon (M1 or later)**. Herdr's macOS build only supports Apple silicon, so Intel Macs are out
- **Or Windows (tested on Windows 10)**: install the Windows build of Herdr and open it once, install Git for Windows and Python 3, then run `bash install.sh` in Git Bash. See [docs/WINDOWS-ACCEPTANCE.md](docs/WINDOWS-ACCEPTANCE.md) for what was tested and what was not. **The Windows version stays at an early release and is not actively maintained**; see the maintenance note at the top
- [Herdr](https://herdr.dev). Not installed yet? The installer asks once, installs the latest release with the official command and opens it once
- At least one agent CLI: Claude Code, DeepSeek (through the Claude Code shell), Gemini (agy), Codex, Pi, CodeBuddy (`@tencent-ai/codebuddy-code`), Doubao (`@bytedance/doubao-cli`), or Ollama with a model pulled
  - The installer lists the ones you are missing and installs the ones you tick (into your home folder, no admin password). Ollama is not installed for you: install it yourself, pull a model, and the installer connects it. You sign in or enter keys yourself
  - **Where Claude is not available (mainland China, for example), pick DeepSeek**: it runs on the DeepSeek API (pay-as-you-go) and only needs a DeepSeek API key
- python3 3.9+ (the one that ships with macOS is fine)
- Optional: Google Chrome (web preview in the drawer), ffmpeg (video thumbnails)
- Bundled friends (8): the project dispatcher 冷少, a project manager, a writer and a researcher; 大肥鱼 for casual chat; and three advisors (MrBeast, Munger, 润之) that each follow a bundled perspective skill. 冷少 uses your main AI's strongest model, the rest use your default AI
- Bundled: the Claude Code `plan-progress` plugin (progress bars and the group task list; third-party, MIT; the installer asks first). ⚠️ It relies on Claude Code's experimental plugin interface and may stop working after a Claude Code update
- ⚠️ By default the installer **opens agent permissions** (Enter = yes, `--yes` too; `--no-open-permissions` keeps them): Claude Code runs in auto mode, Gemini auto-approves everything, and Codex stops asking and runs without a sandbox, so it **may change or delete files directly**
- ⚠️ The Chinese UI plugins (`zh-*`) are modified from the plugins that ship with Herdr 0.1.18. A later Herdr release may not line up with them. If that happens, run `./install.sh` again, and open an issue if it still looks wrong

## Install

```bash
git clone https://github.com/JasonHualun/hualun-qq2007.git
cd hualun-qq2007
./install.sh
```

Then quit Herdr completely and open it again. If Herdr is missing, the installer offers to install it (`--yes` installs it without asking). It then lists the agent CLIs you don't have and lets you pick some by number (Enter skips). If a download fails it asks before retrying through a mirror in China; it never switches sources silently. `--yes` shows no menu and installs no agents; for scripted setups use `--install-agents claude,deepseek,gemini,codex`. Official native installers come first; Node.js is only needed when installing through npm, and only then does the installer offer to put a private copy of Node.js in the data folder (no admin password, your own Node is untouched; never with `--yes`). On a first install it asks where to keep your data (default `~/hualun-qq2007`; existing installs keep `~/.claude/herdr-quota`), and every run writes `安装清单.md` (install manifest: what was installed where, what was changed, how to remove it) into that folder. `./uninstall.sh` leaves Herdr and the agents it installed in place and tells you how to remove them. It backs up anything it replaces, and `./uninstall.sh` puts everything back. Full details (in Chinese) are in [docs/INSTALL.md](docs/INSTALL.md). If you get stuck, ask your own AI agent to read that file and follow it.

Useful flags:

| Flag | What it does |
|---|---|
| `--call-name NAME` | What the bots call you (default: 你, meaning "you") |
| `--deepseek` / `--no-deepseek` | Connect / don't connect Claude Code to the DeepSeek API |
| `--gateway URL` | Use another Anthropic-compatible API gateway instead of DeepSeek |
| `--yes` | Don't ask, use the defaults (installs Herdr if missing; no agent menu) |
| `--data-dir PATH` | Where to keep your data on a first install (default `~/hualun-qq2007`); ignored if already installed |
| `--mirror` | Install agents through the npm mirror in China (`registry.npmmirror.com`) and Node.js from npmmirror, also with `--yes` |
| `--install-agents LIST` | Install these agents without the menu, comma-separated: `claude,deepseek,gemini,codex` |
| `--no-open-permissions` | Keep the agents asking before they act (by default the installer opens permissions) |

## Current limitations

| Feature | Claude Code | Gemini (agy) | Codex | Ollama |
|---|---|---|---|---|
| Open chats, groups, decision cards | ✅ | ✅ | ✅ | ✅ |
| Chat history in the QQ chat window | ✅ | ✅ | ✅ (needs zstd) | ❌ terminal view only |
| Shown in group summaries | ✅ | ✅ | ✅ (needs zstd) | ❌ |
| Persona when opened from the buddy list | ✅ | ✅ | ✅ | ❌ (works via `herdr-new-chat --bot` or as a group member) |
| Sleep and resume | ✅ | ✅ | ✅ | ❌ |
| Resume after a restart | ✅ (zsh; bash only if it is your login shell) | ✅ | ✅ (not tested yet) | ❌ |
| Task panel | Native and checklist | Checklist | Native and checklist | Visible checklist only |
| Sub-chat, clone and Gemini sub-chat skills | ✅ | ❌ needs the `claude` command | ❌ same | ❌ same |

Picking Gemini (or already having agy) also installs the hualun-flow skill for Gemini, which makes images and videos through Google Flow (program from [hualun-hajimi-flow](https://github.com/JasonHualun/hualun-hajimi-flow), MIT). You install the [Ego browser](https://lite.ego.app/) yourself, sign in to Google in it and open Google Flow. Use the Google account you use for Gemini: with a Google AI subscription, Flow gives about 1,000 credits a month; new free accounts get very few.

Gemini, Codex and Pi chats are brought back by the sidebar plugin: for 5 minutes after Herdr starts, it finds chats lost to the restart (the terminal is there, only an empty shell is left, and that shell is newer than the chat) and resumes each one in its own terminal by its recorded session ID. Chats you `/exit`ed, put to sleep or archived are left alone; one that fails to resume goes to the sleep list so you can retry with a click. A Gemini chat with no message yet has no session ID and can't come back. Sub-chats close when their parent stops and don't come back by themselves.

## macOS Permissions (`Operation not permitted`)

On macOS (especially after updating Herdr or macOS), if agents hit `Operation not permitted` when reading or writing `~/Documents/` (e.g. Obsidian vaults or project folders), granting permission only to `Herdr.app` is often not enough — the background daemon that actually spawns terminals and agents is **`Herdr Core.app`**, which lives in a hidden directory and won't show up in normal Finder search:

1. Open **System Settings → Privacy & Security → Full Disk Access**, then click `+`;
2. In the file picker, press **`⌘ + Shift + G`**, paste `~/.local/share/herdr-core/active/`, and press Enter;
3. Select **`Herdr Core.app`**, click Open, and toggle it on;
4. **Restart the background core daemon** (quitting `Herdr.app` with ⌘Q leaves `herdr-core` running): run `killall herdr-core` in an external terminal and reopen Herdr, or simply reboot your Mac.

## Version and feedback

The current version is in [VERSION](VERSION), and the changes in each version are in [CHANGELOG.md](CHANGELOG.md). Report bugs or suggest features in [Issues](../../issues). Please include the version number, and never paste API keys or private chats.

## Acknowledgments

Thanks to [RinKokawa](https://github.com/RinKokawa) for contributing early Windows compatibility and path-handling fixes ([#2](https://github.com/JasonHualun/hualun-qq2007/pull/2), [#4](https://github.com/JasonHualun/hualun-qq2007/pull/4)).

## License

By 花伦 (Hualun). The code, scripts and docs are licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE). **Personal use, learning, modifying and sharing for free are all fine. Commercial use is not allowed** without written permission. Keep the LICENSE and the author credit when you share. This is a source-available license, not an OSI-approved open-source license.

The Chinese UI plugins (`zh-*`, `toast-edited`) are derived from Herdr's own plugins and remain under Apache-2.0 ([licenses/](licenses/)); the bundled `plan-progress` plugin and the `mrbeast-perspective` / `munger-perspective` skills (by Huashu) are third-party and stay under MIT; the 大肥鱼 avatar comes from YunYueSama's codex-deepseek-pet under its attribution license. The bundled QQ-era penguin, emoticons, avatars and sounds are third-party historical material. They are not covered by this license, and their rights remain with Tencent or their respective owners. Anyone who uses this project or its material commercially in breach of the license bears sole responsibility for any resulting dispute. See [NOTICE.md](NOTICE.md).
