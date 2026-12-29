// 花伦：QQ 2007 皮肤的「对话」视图——把正在看的 Claude / Antigravity(Gemini) 对话画成 QQ 聊天记录，下面能直接打字发送。
// 和终端是同一个对话：对话框右上角「对话 | 终端」切换（layout 里 main-stack 栈的 chat / main）。
// 同时支持 Claude（~/.claude/projects/*/<会话号>.jsonl）与 Antigravity（~/.gemini/antigravity-cli/brain/<会话号>/.../transcript.jsonl）。
import * as win from "./windows.js";
import { providerOf, argvProvider } from "./provider-identity.js";
import { trustAgent, folderScreen } from "./trust-screen.js";
const { isWin, readWindowsTranscript, claudeSessionForPid } = win;
import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea, InputState, Input, ScrollHandle, TextView } from "gpui-base";
import { exec, home, focused, panes, spaces, terminals, run, notify, shared, setShared, readTextFile, openOverlay, closeOverlay } from "herdr";
// 正在拖桌宠企鹅：聊天记录暂时不让选字（见 hualun-pet；超过 1 分钟当作松手漏记，恢复）
const petDragging = () => { const t = Number(shared("hualun.petDrag") || 0); return t > 0 && Date.now() - t < 60000; };
// 数据文件夹：先看指针 ~/.config/herdr-app/hualun-qq2007.json 里的 dataDir，没有就用旧位置 ~/.claude/herdr-quota。
// DATA 先给旧位置，指针读到后改掉；一启动就要读数据的地方先 await DATA_READY。
let DATA = `${home()}/.claude/herdr-quota`;
const DATA_READY = readTextFile(`${home()}/.config/herdr-app/hualun-qq2007.json`).then((x) => {
  try { let d = JSON.parse(x || "{}").dataDir; if (typeof d === "string" && d.startsWith("~/")) d = home() + d.slice(1); if (typeof d === "string" && (d.startsWith("/") || /^[A-Za-z]:[\\/]/.test(d))) DATA = d.replace(/[\/]+$/, "") || d; } catch {}
  return DATA;
}).catch(() => DATA);
const dread = (rel) => DATA_READY.then((d) => readTextFile(`${d}/${rel}`));


const readTranscript = (script, ...args) => isWin() ? readWindowsTranscript(script, args) : exec("python3", [script, ...args]);

// 建目录（macOS 是 mkdir -p）
const mkDir = (dir) => isWin()
  ? win.mkDir(dir)
  : exec("mkdir", ["-p", dir]);
// 缩略图：转成最长边 160 的 PNG（macOS 是 sips，Windows 用 .NET 的 System.Drawing）
const makeThumb = (src, dst) => isWin()
  ? win.makeThumb(src, dst)
  : exec("sips", ["-s", "format", "png", "-Z", "160", src, "--out", dst]);
// 视频第一帧当缩略图（macOS 先试 qlmanage 再退回 ffmpeg；Windows 只有 ffmpeg）
const videoThumb = async (src, dst) => {
  if (isWin()) return win.videoThumb(src, dst);
  {
    const tmp = `${dst}.ql`;
    await exec("mkdir", ["-p", tmp]).catch(() => {});
    await exec("qlmanage", ["-t", "-s", "160", "-o", tmp, src]).catch(() => {});
    await exec("/bin/sh", ["-c", 'f=$(ls "$1"/*.png 2>/dev/null | head -1); [ -n "$f" ] && mv "$f" "$2"; rm -rf "$1"', "sh", tmp, dst]).catch(() => {});
  }
  await exec("/bin/sh", ["-c", '[ -s "$1" ] || PATH="/opt/homebrew/bin:/usr/local/bin:$PATH" ffmpeg -v error -y -i "$2" -frames:v 1 -vf scale=160:-2 "$1"', "sh", dst, src]).catch(() => {});
};

// 用户称呼：读 <数据文件夹>/profile.json 的 callName，没填默认「你」。CALL 给界面用，PCALL 给发给 AI 的提示词用（默认「用户」，避免「跟你说话」指错人）。
let CALL = "你";
let PCALL = "用户";
try {
  dread(`profile.json`).then((x) => {
    const v = String(JSON.parse(x).callName || "").trim();
    if (v) { CALL = v; PCALL = v; }
  }).catch(() => {});
} catch {}

// 换皮肤：下面代码里写的是冰蓝配色，显示时按当前皮肤换成对应颜色（皮肤表在 hualun-agents 的 SKINS）
const SKIN_KEY = {"#ffffff": "msgBg", "#2475c9": "primary", "#2f84d4": "barBot", "#17579d": "barBorder", "#175599": "primaryDark", "#15569c": "primaryDark", "#14365a": "btnText", "#5b7898": "headSub", "#6f8aa4": "headSub", "#79a7d4": "border", "#7aaed8": "border", "#8abae8": "border", "#4b8bc5": "btnBorder", "#e6f2ff": "navBg", "#e8f3ff": "navBg", "#e4f2fd": "navBg", "#9cc3e6": "borderSoft", "#b8d4ee": "borderSoft", "#a9cbea": "borderSoft", "#b5d4f0": "borderSoft", "#a6c9e8": "secBorder", "#0b2c52": "headText", "#f3f9ff": "headTop", "#f7fbff": "headTop", "#f6fbff": "toolTop", "#dbeeff": "btnBot", "#d4e8fa": "btnBot", "#f5faff": "btnTop", "#fbfdff": "btnTop", "#f3f8fd": "btnTop", "#174370": "navText", "#eff7fe": "chatBg", "#eef7ff": "codeBg", "#eef5fc": "secTop", "#e1f0fc": "secTop", "#cde2f5": "secBot", "#cce4f8": "secBot", "#e2f0fc": "toolBot", "#dceefc": "codeHead", "#d7ebfb": "headBot", "#0b5cb8": "aiColor"};
// AI 消息里出现的文档路径（.md/.txt），在气泡下面显示成「📝 文件名 · 批注」小卡片，点了在右侧面板「批注」页打开（hualun-drawer 看 shared("hualun.openDoc")）。
const showChatDoc = (path) => {
  setShared("hualun.openDoc", { path, t: Date.now() });
  run("layout.select", { stack: "panel-body", child: "drawer" });
  run("layout.show", { id: "panel" });
};
const DOC_RE = /(?:~|\/Users|\/Volumes|\/private|\/tmp)\/[^\n`*<>"|\[\]]*?\.(?:md|markdown|txt)(?=$|[\s`*，。、；）)：:!！?？)#])/gm;
const docPaths = (t) => {
  const out = [];
  for (const x of String(t || "").matchAll(DOC_RE)) {
    let p = x[0];
    if (/%[0-9a-fA-F]{2}/.test(p)) { try { p = decodeURIComponent(p); } catch {} }
    if (p.startsWith("~")) p = home() + p.slice(1);
    if (!out.includes(p)) out.push(p);
  }
  return out.slice(0, 4);
};
// 本对话出现过的交付文件（传给右侧面板「协作与交付 → 本对话交付」，按对话隔离不串台）
const DELIVER_RE = /(?:~|\/Users|\/Volumes|\/private|\/tmp)\/[^\n`*<>"|\[\]]*?\.(?:md|markdown|txt|html?|pdf|png|jpe?g|webp|gif|mp4|mov|mp3|wav|m4a|aac|ogg|flac|srt|csv|xlsx?|pptx?|docx?|json|js|mjs|ts|tsx|jsx|py|sh|css|ya?ml|toml)(?=$|[\s`*，。、；）)：:!！?？)#])/gi;
const chatDeliverables = (msgs) => {
  const out = [];
  const arr = Array.isArray(msgs) ? msgs : [];
  for (let i = arr.length - 1; i >= 0; i--) {
    const m = arr[i];
    const found = [];
    for (const x of String(m?.text || "").matchAll(DELIVER_RE)) {
      let p = x[0];
      if (/%[0-9a-fA-F]{2}/.test(p)) { try { p = decodeURIComponent(p); } catch {} }
      if (p.startsWith("~")) p = home() + p.slice(1);
      if (/\/hualun-chat\/paste\/|\/\.system_generated\//.test(p)) continue;
      found.push(p);
    }
    for (const med of m?.media || []) {
      const p = med?.file;
      if (p && !/\/hualun-chat\/paste\//.test(p)) found.push(p);
    }
    for (let j = found.length - 1; j >= 0; j--) {
      if (!out.includes(found[j])) out.push(found[j]);
      if (out.length >= 30) return out;
    }
  }
  return out;
};
const skc = (hex) => (shared("hualun.qqPalette") ?? {})[SKIN_KEY[hex]] ?? hex;

const DEFAULT_PAL = {
  dark: false, chatBg: "#eff7fe", msgBg: "#ffffff", border: "#79a7d4", borderSoft: "#a9cbea",
  headTop: "#f3f9ff", headBot: "#d7ebfb", headText: "#0b2c52", headSub: "#5b7898",
  toolTop: "#f6fbff", toolBot: "#e2f0fc", btnBorder: "#4b8bc5", btnText: "#14365a",
  primary: "#2475c9", primaryDark: "#175599", text: "#112233", meColor: "#008a2e", aiColor: "#0b5cb8",
  codeBg: "#eef7ff", codeHead: "#dceefc", codeBorder: "#9cc3e6",
};
const qqPal = () => shared("hualun.qqPalette") ?? DEFAULT_PAL;
const gloss = (el, top, bottom, h) => el.relative().bg(bottom).child(div().absolute().top(0).left(0).right(0).h(h / 2).bg(top));
const tbtn = (id, label, click, icon) => {
  const pal = qqPal();
  const kid = icon
    ? h_flex().gap(4).items_center().child(image(icon).w(16).h(16).flex_none()).child(label)
    : label;
  return div().id(id).px(6).h(22).flex().items_center().rounded(3).cursor_pointer()
    .text_size(11.5).text_color(pal.btnText).hover((s) => s.bg(pal.dark ? "#2b3547" : skc("#dbeeff"))).on_click((_e, cx) => click(cx)).child(kid);
};
// 工具条图标按钮：只显示 PNG 图标（QQ 2007 原版样式），功能名放进 tooltip；悬停底色和 tbtn 一致。
const tico = (id, icon, tip, click) => {
  const pal = qqPal();
  return div().id(id).px(5).h(22).flex().items_center().rounded(3).cursor_pointer()
    .hover((s) => s.bg(pal.dark ? "#2b3547" : skc("#dbeeff"))).on_click((_e, cx) => click(cx))
    .tooltip(tip).child(image(`mods/hualun-chat/icons/${icon}.png`).w(16).h(16).flex_none());
};
const nowHM = () => {
  try {
    return new Date().toLocaleTimeString("zh-CN", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hour12: false });
  } catch {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
};
// 这一轮已经停下、只是后台还挂着命令（计时器、渲染等）时，Herdr 也报 working；这种情况不算忙，消息可以直接发。
const bgOnly = (g) => /shells? still running/i.test(String(g?.status?.msg ?? ""));
const busyOf = (g) => String(g?.status?.state ?? g?.status ?? "").toLowerCase() === "working" && !bgOnly(g);
const bgCount = (g) => Number(/(\d+)\s+shells? still running/i.exec(String(g?.status?.msg ?? ""))?.[1] ?? 1);
const stateOf = (g) => String(g?.status?.state ?? g?.status ?? "").toLowerCase();
// 对方前台退回成裸 shell（休眠 /exit 了、或 AI 退出了）：这时再 hc send 会把字打进 zsh 当命令执行。
const shellOf = (g) => ["zsh", "bash", "fish", "sh"].includes(String(g?.foreground?.name ?? "").toLowerCase());
const asleepOf = (g) => shellOf(g) && g?.status == null;
// 报错后停回输入框、发消息就等于重试的两种情况，统一放行并带 --force：
// 1. Claude 报订阅/扣费错：Herdr 标 blocked（kind=auth），但它没弹卡片；不带 --force 会被 hc 拦下。
// 2. 任何 CLI 自报 error（Gemini 撞配额「Individual quota reached」、执行出错等）：前台还是它自己、停在输入框（2026-12 实测 agy 1.5.21）。
// 真拍板卡片（blocked 且不是 auth）、睡回裸 shell、已关闭的对话，照旧拦。
const authBlocked = (g) => stateOf(g) === "blocked" && String(g?.status?.kind ?? "") === "auth";
const erroredOf = (g) => stateOf(g) === "error" && !["zsh", "bash", "fish", "sh"].includes(String(g?.foreground?.name ?? "").toLowerCase());
const retryable = (g) => authBlocked(g) || erroredOf(g);
const isAgyOf = (g) => providerOf(g) === "agy";
function currentChatTerm(g) {
  const current = providerOf(g);
  const initial = argvProvider(g.argv);
  return initial && current && initial !== current ? {...g, argv:[]} : g;
}
// Gemini (agy) 写完 Artifact 后屏幕角落留着「1 artifact · /artifact to review」，
// herdr-core 会误报 blocked (Approve plan)，其实底部已经是空闲的「>」输入框 +「? for shortcuts」，直接放行并带 --force。
// Antigravity(agy) 这一轮已结束、停在空输入框，但后台还挂着定时器/任务（2 task(s) · /tasks）或状态未刷新时，
// Herdr 仍报 state=working（且 status.msg 为空）。轻扫屏幕尾部区分「真在干活（esc to cancel）」和「已停下（? for shortcuts）」。
async function agyBgOrIdle(addr, g) {
  if (!addr || !busyOf(g) || !isAgyOf(g)) return null;
  try {
    const rd = await exec("hc", ["read", addr]);
    if (rd.code !== 0) return null;
    const lines = String(rd.stdout || "").split("\n").map((s) => s.trimEnd()).filter((s) => s.trim() && !s.startsWith("[hc]"));
    const tail = lines.slice(-10).join("\n");
    const hasPrompt = /(?:^|\n)\s*>(?:\s|$)/.test(tail);
    const hasAgyFooter = /\?\s*for shortcuts/i.test(tail)
      || /(?:auto|plan|accept[- ]edits)\s*·\s*Gemini/i.test(tail)
      || /Interrupted\s*·\s*What should Antigravity CLI do instead/i.test(tail);
    const hasActiveBar = /esc to cancel|esc to interrupt/i.test(tail);
    if (!hasPrompt || !hasAgyFooter || hasActiveBar) return null;
    const m = /(\d+)\s+task\(s\)\s*·\s*\/tasks/i.exec(tail);
    return { idle: true, bgCount: m ? Number(m[1]) : 0 };
  } catch { return null; }
}
async function isFalseAgyBlocked(addr, g) {
  if (!addr || stateOf(g) !== "blocked" || retryable(g) || !isAgyOf(g)) return false;
  try {
    const rd = await exec("hc", ["read", addr]);
    if (rd.code !== 0) return false;
    const lines = String(rd.stdout || "").split("\n").map((s) => s.trimEnd()).filter((s) => s.trim() && !s.startsWith("[hc]"));
    const tail = lines.slice(-10).join("\n");
    const hasPrompt = /(?:^|\n)\s*>(?:\s|$)/.test(tail);
    const hasAgyFooter = /\?\s*for shortcuts/i.test(tail)
      || /(?:auto|plan|accept[- ]edits)\s*·\s*Gemini/i.test(tail)
      || /Interrupted\s*·\s*What should Antigravity CLI do instead/i.test(tail);
    const hasRealDialog = /enter to select|esc to cancel|to navigate|allow once|yes,\s*allow|deny|question\s+\d+\/\d+/i.test(tail);
    return hasPrompt && hasAgyFooter && !hasRealDialog;
  } catch { return false; }
}
const forceIfRetry = async (addr) => {
  try {
    const g = JSON.parse((await exec("hc", ["get", addr, "--json"])).stdout);
    return (retryable(g) || await isFalseAgyBlocked(addr, g)) ? ["--force"] : [];
  } catch { return []; }
};
const ASLEEP = "它睡着了，点一下侧栏「休眠」里的它唤醒再发";
// hc 报错翻成人话（原文是英文 JSON，不糊屏幕）。
const hcErr = (raw) => {
  const s = String(raw ?? "");
  if (/blocked|answer its dialog|refused/i.test(s)) return "它正等你在卡片里拍板，先把卡片点完（想自己说就点「改口 / 自己说」），再发";
  if (/not_found|no terminal|exited|finished|not live|lost/i.test(s)) return "这个对话已经关了";
  return "没发出去，去终端看看";
};
const isPiOf = (_app, g) => providerOf(g) === "pi";
const isCodebuddyOf = (_app, g) => providerOf(g) === "codebuddy";
const isDoubaoOf = (_app, g) => providerOf(g) === "doubao";
const isOllamaOf = (_app, g) => providerOf(g) === "ollama";
// CodeBuddy / 豆包不发 OSC 7501，由 hualun-agents 每 3 秒轻扫屏幕写入 hualun.noOscStatus
const noOscState = (addr) => String(shared("hualun.noOscStatus")?.[addr] ?? "");
// 先 hc get 确认在干活再按 Esc；等拍板 / 空闲 / 睡着的一律不按。返回是否按了。
async function escIfWorking(addr) {
  try {
    const g = JSON.parse((await exec("hc", ["get", addr, "--json"])).stdout);
    if (!busyOf(g) && noOscState(addr) !== "working") return false;
    await exec("hc", ["keys", addr, "esc"]);
    return true;
  } catch { return false; }
}
// 「停止」用：Claude Code 被打断后会马上接着处理已经插进去的消息，看着就像没停。
// 每隔 1.2 秒复查，还在干活就再按，最多 4 次。返回 "idle"（本来就没干活）/ "stopped" / "running"（没停下来）。
async function stopUntilIdle(cx, addr) {
  if (!await escIfWorking(addr)) return "idle";
  for (let k = 0; k < 4; k++) {
    await new Promise((res) => cx.timer.after(1200, () => res()));
    let busy = true;
    try { busy = busyOf(JSON.parse((await exec("hc", ["get", addr, "--json"])).stdout)); } catch {}
    if (!busy) return "stopped";
    if (k < 3) await escIfWorking(addr);
  }
  return "running";
}
// 发之前看一眼对方：睡着了 / 关了 / 正等拍板，直接给人话，不往终端里打字。返回 null 表示可以发。
async function whyCantSend(addr) {
  let g;
  try {
    const r = await exec("hc", ["get", addr, "--json"]);
    if (r.code !== 0) return hcErr(r.stderr || r.stdout);
    g = JSON.parse(r.stdout);
  } catch { return "这个对话已经关了"; }
  if (g.state && g.state !== "live") return "这个对话已经关了";
  if (asleepOf(g)) return ASLEEP;
  if (stateOf(g) === "blocked" && !retryable(g) && !(await isFalseAgyBlocked(addr, g))) return hcErr("blocked");
  return null;
}
// 划重点：==文字== 去掉等号涂黄色荧光笔；<u>文字</u> 显示真下划线。
// 为了让 <u> 生效要开 raw_html，所以先把其他尖括号转义，免得消息里的标签被当网页吞掉（行内代码不动）。
// **加粗** 紧挨中文引号（如 叫**「顺便问」**）时 Markdown 认不出，统一换成 <b> 标签
const keepOnlyU = (src) => src.split(/(`+[\s\S]*?`+)/).map((seg, k) => k % 2 ? seg
  : seg.replace(/<(?!\/?u>)/g, "&lt;").replace(/\*\*(?=\S)([^\n]*?\S)\*\*/g, "<b>$1</b>")).join("");
const markU = (src) => {
  const s0 = keepOnlyU(src);
  const ranges = [];
  let out = "";
  let last = 0;
  const re = /==(?=\S)([^\n=]*?\S)==/g;
  let m;
  while ((m = re.exec(s0))) {
    out += s0.slice(last, m.index);
    ranges.push([out.length, out.length + m[1].length]);
    out += m[1];
    last = m.index + m[0].length;
  }
  return { text: out + s0.slice(last), ranges };
};
const withMarks = (tv, ranges) => ranges.reduce((el, [a, b]) => el.highlight_range(a, b, "#ffe866"), tv);
// 聊天内查找：在原文里找关键词（不分大小写），返回要涂色的位置
const findRanges = (src, q) => {
  const out = [];
  if (!q || !src) return out;
  const s = String(src).toLowerCase();
  for (let i = s.indexOf(q); i !== -1; i = s.indexOf(q, i + q.length)) out.push([i, i + q.length]);
  return out;
};
const withFind = (tv, src, q, color) => findRanges(src, q).reduce((el, [a, b]) => el.highlight_range(a, b, color), tv);
// /btw（顺便问一句）的回答不进聊天记录，只在终端底部小框里，这里从屏幕上抓回来。
// 小框长这样：一行「/btw 问题」，下面缩进 4 格是回答，最后一行带「Esc to close」。
const dispW = (s) => [...s].reduce((n, ch) => n + (ch.codePointAt(0) > 0x2e7f ? 2 : 1), 0);
const parseBtw = (screen, q) => {
  const lines = String(screen || "").split("\n");
  let f = -1;
  for (let k = lines.length - 1; k >= 0 && k >= lines.length - 80; k--) if (/Esc to close/.test(lines[k])) { f = k; break; }
  if (f < 0) return null;
  let st = -1;
  for (let k = f - 1; k >= 0; k--) if (/^\s*\/btw\s/.test(lines[k])) { st = k; break; }
  if (st < 0) return null;
  const head = (q || "").replace(/\s+/g, "").slice(0, 8);
  if (head && !lines[st].replace(/\s+/g, "").includes(head)) return null;
  const body = lines.slice(st + 1, f);
  if (body.some((l) => /Answering/.test(l))) return { done: false };
  const rule = lines.find((l) => /^▔{20,}/.test(l.trim()));
  const cols = rule ? dispW(rule.trim()) : 200;
  let out = "";
  let prev = null;
  for (const raw of body) {
    if (!/^ {4}/.test(raw) && raw.trim()) continue;
    const t = raw.replace(/^ {4}/, "").replace(/\s+$/, "");
    if (prev == null) out = t;
    else if (dispW(prev) + 4 >= cols - 6 && t) out += (/[A-Za-z0-9,.]$/.test(prev) && /^[A-Za-z0-9]/.test(t) ? " " : "") + t;
    else out += "\n" + t;
    prev = raw.replace(/\s+$/, "");
  }
  return { done: true, text: out.trim() };
};
// Gemini（agy 1.5.22）自带 /btw，小框每行前面一道「┃」：第一行「┃ /btw 问题」，空一行「┃」，
// 回答行是「┃   回答」，最后一行「┃ Tab to expand · … · Enter/Esc to dismiss」；还在答时是「┃ ⣻  Generating...」。
// 回答长了会折起来，底行写「Tab to expand」，要先按 Tab 展开再抓（返回 expand: true）。
const parseBtwAgy = (screen, q) => {
  const lines = String(screen || "").split("\n");
  let f = -1;
  for (let k = lines.length - 1; k >= 0 && k >= lines.length - 80; k--) if (/^\s*┃.*(to dismiss|Generating)/.test(lines[k])) { f = k; break; }
  if (f < 0) return null;
  let st = -1;
  for (let k = f; k >= 0; k--) if (/^\s*┃\s*\/btw\s/.test(lines[k])) { st = k; break; }
  if (st < 0) return null;
  const head = (q || "").replace(/\s+/g, "").slice(0, 8);
  if (head && !lines.slice(st, st + 3).join("").replace(/[┃\s]+/g, "").includes(head)) return null;
  if (/Generating/.test(lines[f]) || !/to dismiss/.test(lines[f])) return { done: false };
  if (/Tab to expand/.test(lines[f])) return { done: false, expand: true };
  const body = lines.slice(st + 1, f).map((l) => l.replace(/^\s*┃ ?/, ""));
  const gap = body.findIndex((l) => !l.trim());   // 问题本身折了几行，到第一行空行为止都算问题
  const ans = body.slice(gap < 0 ? 0 : gap + 1);
  // 屏宽按最长那条分隔线算（聊天记录里还有短的分隔线，不能拿来量）
  const cols = Math.max(0, ...lines.filter((l) => /^─{20,}/.test(l.trim())).map((l) => dispW(l.trim()))) || 200;
  let out = "";
  let prev = null;
  for (const raw of ans) {
    const t = raw.replace(/^ {2}/, "").replace(/\s+$/, "");
    if (prev == null) out = t;
    else if (dispW(prev) + 6 >= cols - 6 && t) out += (/[A-Za-z0-9,.]$/.test(prev) && /^[A-Za-z0-9]/.test(t) ? " " : "") + t;
    else out += "\n" + t;
    prev = raw.replace(/\s+$/, "");
  }
  return { done: true, text: out.trim() };
};
const normMsg = (s) => String(s || "").replace(/\r\n/g, "\n").trim();
// 只在单聊问自身型号时，随发送前的目标核验读取同一会话的型号。
function asksCodexModel(text) {
  const q = String(text || "").trim();
  if (!q || q.startsWith("/")) return false;
  const compact = q.replace(/[\s，,？?。！!]/g, "");
  const parts = compact.split(/(?:你|当前|现在|本轮|这个会话)(?:的|现在|当前|到底|究竟|实际|正在|背后|底层|运行|调用|使用|用|跑|接入|基于|是|叫|在|着|所|具体|真实|完整|大)*/).slice(1);
  return parts.some(part =>
    /^(?:什么|哪[个一款种]?|啥|多少)(?:个|款|一款|种|大|底层|语言|AI|GPT|版本的)*(?:模型|型号|版本|GPT)/i.test(part) ||
    /^(?:模型|版本|型号|GPT)(?:名称|名|号|ID|类型|版本|具体|到底|是|为|的)*(?:什么|哪|啥|多少|几|吗|$)/i.test(part) ||
    /^(?:GPT[0-9.-]+|[0-9.-]*(?:Astra|Luna|Sol))(?:Astra|Luna|Sol)?(?:吗|还是|$)/i.test(part))
    || /^(?:什么模型|模型名称|模型版本|模型型号|模型ID|你是gpt[0-9.-]*)$/i.test(compact)
    || /(?:what|which) (?:ai |underlying )?(?:model|version of gpt) (?:are you|is this)|your (?:exact )?model (?:id|name|version)/i.test(q);
}
function codexModelMessage(text, info, terminal) {
  let id = info.model, source = "session";
  if (!id && terminal.turn === 0 && !terminal.labels?.["qq.session"]) {
    const args = terminal.foreground?.argv || [];
    const at = args.findIndex(v => v === "--model" || v === "-m");
    if (!args.includes("resume")) id = at >= 0 ? args[at+1] : args.find(v => v.startsWith("--model="))?.slice(8);
    source = "launch";
  }
  if (!/^[A-Za-z0-9_./:-]{1,100}$/.test(id || "")) { id = ""; source = "unknown"; }
  const note = source === "session" ? "发送前核实的当前会话型号。请按用户问题直接回答完整型号，保留版本号和后缀，并原样给出 ID。如本轮明确切换，以本轮为准。"
    : source === "launch" ? "首轮仅确认启动参数。请报完整启动型号和原始 ID，说明尚无本轮用量记录。"
    : "未核实具体型号，请查本轮会话记录，查不到就明确说明，不要猜测。";
  return text + `\n\n<herdr_model source="${source}" id="${id}">${note}</herdr_model>`;
}
const codexItem = (item) => Boolean(item.codexPid || item.isCodexTarget);
const sessionArgv = g => JSON.stringify([g.foreground?.argv ?? [], g.argv ?? []]);
const codexSessionOf = g => g.labels?.["qq.agent"] === "codex" && g.foreground?.pid &&
  String(g.labels["qq.pid"]) === String(g.foreground.pid) ? g.labels["qq.session"] : null;
const wakeOf = addr => shared("hualun.waking")?.[addr];
// 侧栏从屏幕取到的 Claude 选择题（本轮正文 + 题目 + 选项说明）；只有该终端还卡着时才有。
const claudeAskOf = (addr) => {
  const v = addr ? shared("hualun.claudeAsk")?.[addr] : null;
  return v && typeof v.md === "string" && v.md.trim() ? v : null;
};
// 底部拍板卡已在显示这条信任提示时，顶部黄条不再重复；卡片出不来时黄条兜底。
const trustCardShown = (addr, wake) => Boolean(wake?.trust) && !trustAnswerOf(addr, wake)?.allow &&
  shared("hualun.choice")?.kind === "trust" && shared("hualun.choice")?.addr === addr;
const trustAnswerOf = (addr, wake) => {
  const r = shared("hualun.trustResult")?.[addr], t = wake?.trust;
  return r && t && String(r.pid) === String(t.pid) && r.folder === t.folder &&
    (!wake.created || r.created === wake.created) && r.at >= (wake.at || 0) ? r : null;
};
const meSig = (m) => `${m?.t || ""}\u0000${normMsg(m?.text)}`;
const findNewStart = (realMe, baseMeCount, baseTail) => {
  if (!baseTail || !baseTail.length) return 0;
  const sigs = realMe.map(meSig);
  // 优先：未滑窗时直接检查 baseMeCount 处是否正好衔接 baseTail
  if (sigs.length >= baseMeCount && baseMeCount >= baseTail.length) {
    let aligned = true;
    for (let j = 0; j < baseTail.length; j++) {
      if (sigs[baseMeCount - baseTail.length + j] !== baseTail[j]) { aligned = false; break; }
    }
    if (aligned) return baseMeCount;
  }
  // 滑窗（如 30 轮满窗挤出旧消息）时，由长到短、由后往前对齐尾部指纹，精确定位新增起点
  for (let len = baseTail.length; len >= 1; len--) {
    const sub = baseTail.slice(baseTail.length - len);
    for (let end = sigs.length; end >= len; end--) {
      let ok = true;
      for (let j = 0; j < len; j++) {
        if (sigs[end - len + j] !== sub[j]) { ok = false; break; }
      }
      if (ok) return end;
    }
  }
  return 0;
};

// 48 个 2007 经典 QQ 黄脸表情（[id, 中文名, 插入文本]）
const QQ_FACES = [
  [14,"微笑","🙂"],[1,"撇嘴","😒"],[2,"色","😍"],[3,"发呆","😳"],[4,"得意","😎"],[5,"流泪","😢"],[6,"害羞","😊"],[7,"闭嘴","🤐"],
  [8,"睡","😴"],[9,"大哭","😭"],[10,"尴尬","😅"],[11,"发怒","😡"],[12,"调皮","😜"],[13,"呲牙","😁"],[0,"惊讶","😮"],[15,"难过","😞"],
  [16,"酷","😎"],[18,"抓狂","😫"],[19,"吐","🤮"],[20,"偷笑","🤭"],[21,"可爱","🥰"],[22,"白眼","🙄"],[23,"傲慢","😤"],[25,"困","🥱"],
  [26,"惊恐","😱"],[27,"流汗","😓"],[28,"憨笑","😄"],[30,"奋斗","💪"],[32,"疑问","🤔"],[33,"嘘","🤫"],[34,"晕","😵"],[36,"衰","😣"],
  [38,"敲打","🔨"],[39,"再见","👋"],[97,"擦汗","😅"],[98,"抠鼻","😏"],[99,"鼓掌","👏"],[101,"坏笑","😈"],[106,"委屈","🥺"],[108,"阴险","😏"],
  [109,"亲亲","😘"],[111,"可怜","🥹"],[76,"赞","👍"],[78,"握手","🤝"],[79,"胜利","✌️"],[124,"OK","👌"],[66,"爱心","❤️"],[63,"玫瑰","🌹"],
];

// 只从本轮提取意图，不把回复里的命令、链接或授权原文带进输入框。
function nextPrompt(question, answer) {
  const q = String(question || "").slice(-600);
  const a = String(answer || "").slice(-1200).trim();
  if (!a) return "";
  const subject = q.match(/记忆本|输入框|快捷键|保存按钮|共享规则|全局规则|模型切换|额度|登录|安装|同步|备份|字幕|封面|脚本|配乐|剪辑|视频|图片|文案|标题|表格|文档|代码|项目|任务/);
  const topic = subject?.[0] || "这次修改";
  if (/请确认|需要你确认|是否同意|要不要|是否继续|可以开始吗/.test(a.slice(-200)))
    return "先说说这一步会影响什么，有没有更稳妥的做法？";
  if (/还没找到|还没修复|还没解决|尚未定位|还在排查/.test(a))
    return "继续排查，先用实际记录确认问题出在哪一步";
  if (/未实测|还没验证|尚未验证|未验证|未做实机|未实机|待验证|还没实测|未测试|未经验证/.test(a))
    return "列出还没验证的部分，给我最短的验收步骤";
  if (/失败|报错|卡住|无法完成|未解决|受阻/.test(a.slice(-300)) && !/已修复|已解决|恢复正常/.test(a))
    return "根据现有报错，先定位原因并给出最小修复方案";
  if (/对比|比较|哪个|选择|区别|推荐/.test(q) || /方案一[\s\S]*方案二/.test(a))
    return "按我的需求选一个最合适的，说明取舍";
  if (/口播|文案|稿子|文章|写作/.test(q)) return "把开头改得更抓人，保留原来的事实和语气";
  if (/封面|配图|图片|海报|设计/.test(q)) return "再给我一个构图不同的版本，保留主体和风格";
  if (/搜索|搜一下|查一下|新闻|最新|消息|来源/.test(q)) return "核对原始出处和日期，区分已确认的消息和推测";
  if (/修复|改好|已改|修好|已完成|已更新|测试通过/.test(a) || /修改|修复|开发|加个|实现/.test(q))
    return "对照原需求检查" + topic + "，看看还有没有遗漏或副作用";
  if (/为什么|怎么|原理|解释/.test(q)) return "用一个具体例子讲清楚" + (subject ? subject[0] + "的用法" : "实际怎么做");
  if (/计划|方案|安排|清单|步骤/.test(q + a)) return "把方案拆成可执行的步骤，标出第一步和验收标准";
  return subject ? "结合刚才的结论，给我一个关于" + subject[0] + "的实际例子" : "根据刚才的结论，给我一个具体的下一步建议";
}

// Claude Code 自带的下一步建议只画在终端输入框里：取最后两条横线之间「❯」后面的字，不另外请求模型。
function claudeSuggestion(screen) {
  const lines = String(screen || "").split("\n").map(l => l.replace(/\u00a0/g, " ").trimEnd());
  const rules = lines.flatMap((l, i) => /^─{10,}/.test(l) ? [i] : []);
  const [top, bottom] = rules.slice(-2);
  if (bottom === undefined || !/^❯ /.test(lines[top + 1]) || /esc to interrupt/i.test(lines.slice(bottom).join("\n"))) return "";
  const text = lines.slice(top + 1, bottom).map((l, i) => i ? l.trim() : l.slice(2).trim())
    .reduce((a, b) => a + (/[\x21-\x7e]$/.test(a) && /^[\x21-\x7e]/.test(b) ? " " : "") + b, "");
  return !text || text.length > 500 || /^[\/@!#]|^Try "|^Press up to edit|\[(?:Image|Pasted text) #/.test(text) ? "" : text;
}

export default class Chat extends View {
  init(_p, cx) {
    this.addr = null;
    this.msgs = [];
    this.note = "读取中…";
    this.size = Number(localStorage.getItem("chat.size") ?? 13) || 13;
    this.color = localStorage.getItem("chat.color") || "#112233";
    this.bold = localStorage.getItem("chat.bold") === "1";
    this.fontBar = false;
    this.emoji = false;
    this.quickOpen = false;
    this.quickList = [];
    this.quickLive = new Map();
    this.working = false;
    this.activity = "";
    this.dots = 0;
    this.previewPic = null;
    this.playingAudio = null;
    this.audioSeq = 0;
    this.audioPidFile = "/tmp/herdr-hualun-chat-audio.pid";
    this.panel = null;
    this.planOpen = false;
    this.cache = new Map(); // addr -> { stamp, title, agentLabel, msgs, activity } 切对话 0 延迟秒显
    this.pendingByAddr = new Map(); // addr -> [{ id, addr, t, text, displayText, pics, baseMeCount, status, error, isAgyTarget }]
    this.pendingSeq = 0;
    // 仅在本次 Herdr 运行期间保留。插件重载时，发送结果不明的消息不能自动再发。
    let outbox = [];
    try { outbox = JSON.parse(sessionStorage.getItem("chat.codexOutbox") || "[]"); } catch {}
    for (const row of outbox) {
      const item = { ...row };
      if (item.status !== "waiting" && item.status !== "failed") {
        item.status = "failed";
        item.error = "重新加载后未确认送达，请先核对聊天记录";
      }
      const key = item.queueKey || item.addr;
      const list = this.pendingByAddr.get(key) ?? [];
      list.push(item);
      this.pendingByAddr.set(key, list);
      this.pendingSeq = Math.max(this.pendingSeq, item.id);
    }
    this.codexSide = new Set();
    this.sideRunning = new Set();
    this.btwByAddr = new Map(); // addr -> { q, a, t, status }：/btw 顺便问一句，只临时显示，不进记录
    this.compactingByAddr = new Map(); // addr -> { at }：一键压缩上下文进行中（防连点）
    this.recalledKeys = new Set();
    this.reqId = 0;
    cx.timer.every(500, (cx) => {
      const ins = shared("hualun.chatInsert");
      if (ins && ins.ts && ins.ts !== this.lastChatInsertTs) {
        this.lastChatInsertTs = ins.ts;
        setShared("hualun.chatInsert", null);
        const cur = this.input.value() || "";
        const next = cur ? `${cur}${cur.endsWith(" ") ? "" : " "}${ins.text}` : ins.text;
        this.input.set_value(next);
        this.saveDraft();
        cx.notify();
      }
      if (this.working) { this.dots = (this.dots + 1) % 3; cx.notify(); }
    });
    this.scroll = ScrollHandle.new();
    // 聊天内查找：⌘F 或工具栏「🔍 查找」打开，回车/↑ 往前（更早）找，↓ 往后找，Esc 关
    this.findOpen = false;
    this.findCur = -1;
    this.findIn = InputState.new({ placeholder: "查找聊天内容，回车或 ↑ 找上一条，↓ 找下一条" });
    this.findIn.on("change", (_e, cx) => this.findGo(cx, 0));
    this.findIn.on("submit", (_e, cx) => this.findGo(cx, -1));
    this.input = TextareaState.new({ placeholder: "" });
    this.input.set_soft_wrap(true);
    this.input.set_auto_grow(2, 6);
    this.pics = [];
    this.draftAddr = null;
    this.predictions = new Map();
    this.predictionStartedAt = Date.now();
    this.composerFocus = cx.focus_handle();
    cx.bind_keys([{ keystroke: "tab", action: "acceptChatPrompt", context: "HualunChatPrompt" }]);
    this.input.on("change", (_e, ctx) => { this.saveDraft(); ctx.notify(); });
    this.input.on("submit", (_e, cx) => this.send(cx));
    this.input.on("paste_other", (_e, cx) => this.pastePic(cx));
    // 贴过的图和缩略图超过 7 天的移进废纸篓（开着时每 6 小时查一次）。
    const clean = () => DATA_READY.then(() => isWin()
      ? win.cleanAttachments(DATA)
      : exec("/bin/sh", ["-c", 'for d in "$1/paste" "$HOME/.config/herdr-app/mods/hualun-chat/paste" "$HOME/.config/herdr-app/mods/hualun-chat/thumbs"; do [ -d "$d" ] && find "$d" -type f -mtime +7 -exec sh -c \'if [ -x /usr/bin/trash ]; then /usr/bin/trash "$@"; else mkdir -p "$HOME/.Trash" && mv -f "$@" "$HOME/.Trash/"; fi\' _ {} +; done; true', "sh", DATA])).catch(() => {});
    clean();
    cx.timer.every(6 * 3600e3, () => clean());
    this.load(cx, true);
    cx.timer.every(1000, (cx) => this.pollWakes(cx));
    cx.timer.every(3000, (cx) => { this.load(cx); this.flushWaitingBg(cx); });
  }

  // 对话视图里键盘焦点在这个面板上，focused().terminal 是空的：优先看选中的子对话，否则记住上一个看过的终端并校验仍存活。
  target() {
    const sub = shared("hualun.chatTarget");
    if (sub?.addr) {
      if (terminals().some((t) => t.address === sub.addr)) {
        this.addr = sub.addr;
        return this.addr;
      }
      setShared("hualun.chatTarget", null);
    }
    const f = focused();
    const ps = panes();
    if (f?.terminal) this.addr = f.terminal;
    else if (!this.addr || !ps.some((p) => p.terminal === this.addr)) {
      this.addr = ps.find((p) => p.terminal && p.focused)?.terminal ?? ps.find((p) => p.terminal)?.terminal ?? null;
    }
    // 告诉 hualun-agents「聊天窗正在看谁」：聊天视图里 focused() 认不出来，休眠和 ⌘1/2/3 拍板都靠这个
    if (shared("hualun.chatViewAddr") !== this.addr) setShared("hualun.chatViewAddr", this.addr);
    return this.addr;
  }

  // 终端可以反复启动不同的 CLI。以当前前台进程的出生时间核对秒级状态栏记录。
  async contextStart(pid) {
    if (!Number.isSafeInteger(pid) || pid <= 0) return null;
    if (isWin()) {
      const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command",
        "([DateTimeOffset](Get-Process -Id " + pid + " -ErrorAction Stop).StartTime).ToUnixTimeSeconds()"], {timeout:3000});
      const seconds = Number(r.stdout);
      return r.code === 0 && seconds > 0 ? seconds : null;
    }
    const r = await exec("/usr/bin/env", ["LC_ALL=C", "TZ=UTC", "/bin/ps", "-o", "lstart=", "-p", String(pid)], {timeout:3000});
    if (r.code !== 0) return null;
    const parts = r.stdout.trim().split(/\s+/);
    const month = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ").indexOf(parts[1]);
    if (parts.length !== 5 || month < 0 || !/^\d\d:\d\d:\d\d$/.test(parts[3])) return null;
    const ms = Date.UTC(Number(parts[4]), month, Number(parts[2]), ...parts[3].split(":").map(Number));
    return Number.isFinite(ms) ? ms / 1000 : null;
  }

  async statusContext(src) {
    const {pid, created, provider, sid} = src;
    const started = await this.contextStart(pid);
    if (!started) return null;
    const since = Math.max(started, Math.floor((created || 0) / 1000));
    const fresh = at => Number.isFinite(at) && at >= since && at <= Date.now() / 1000;
    const percent = n => Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n) : null;
    if (provider === "agy" || provider === "ds") {
      try {
        const row = JSON.parse(await dread(`ctx/pid-${pid}.json`));
        const pct = fresh(row.at) ? percent(row.pct) : null;
        if (pct != null || provider === "agy") return pct;
      } catch { if (provider === "agy") return null; }
    }
    if (!sid || !/^[A-Za-z0-9-]+$/.test(sid)) return null;
    const row = JSON.parse(await dread(`sessions/${sid}.json`));
    if (row.session_id !== sid || !fresh(row.updated)) return null;
    return percent(row.context_window?.used_percentage);
  }

  ctxOf(addr, cx) {
    const k = addr && terminals().find(t => t.address === addr);
    const src = this.ctxSource;
    if (!k || !src || src.addr !== addr ||
        (k.created_ms && src.created && k.created_ms !== src.created) ||
        (k.foreground?.pid && src.pid && Number(k.foreground.pid) !== src.pid)) return null;
    if (src.direct) return Number.isFinite(src.pct) ? src.pct : null;
    const {pid, created, sid, provider} = src;
    if (!["claude","agy","ds"].includes(provider)) return null;
    const key = JSON.stringify([addr, provider, created, pid, sid]);
    const cache = (this.ctxCache ??= new Map());
    const c = cache.get(key);
    if (!c || Date.now() - c.at > 10000) {
      const entry = {at:Date.now(), pct:c?.pct ?? null};
      cache.set(key, entry);
      this.statusContext(src).catch(() => null).then(pct => {
        if (cache.get(key) !== entry || pct === entry.pct) return;
        entry.pct = pct;
        cx.notify();
      });
    }
    return c?.pct ?? null;
  }

  async readClaudeHint(addr, st, myReq) {
    const stamp = this.stamp;
    let text = "";
    if (["idle", "done"].includes(st) && this.canSuggest(addr)) {
      const rd = await exec("hc", ["read", addr], {timeout:3000}).catch(() => null);
      if (rd?.code === 0) text = claudeSuggestion(rd.stdout);
    }
    if (myReq === this.reqId) this.claudeHint = {key:addr, stamp, text};
  }

  requestPrediction(cx, source) {
    if (!source || this.predictionSource?.id !== source.id || !this.canSuggest(source.key) ||
        this.predictions.has(source.id)) return;
    this.predictions.set(source.id, {text:""});
    cx.notify();
    cx.spawn(async cx => {
      let result = {};
      try {
        const script = home() + "/.config/herdr-app/mods/hualun-chat/bin/codex_predict.py";
        const r = await exec("python3", ["-B", script, source.pid, source.sid, source.turn, source.tag, source.trigger], {timeout:55000});
        result = JSON.parse(r.stdout || "{}");
      } catch {}
      const text = typeof result?.text === "string" ? result.text : "";
      this.predictions.set(source.id, {text});
      if (this.predictions.size > 32) this.predictions.delete(this.predictions.keys().next().value);
      if (this.predictionSource?.id === source.id) cx.notify();
    });
  }

  canSuggest(key) {
    const last = this.msgs[this.msgs.length - 1];
    if (!key || key !== this.shown || key !== this.draftAddr || last?.who !== "ai" || last.preview ||
        this.working || this.input.value() || this.pics.length || this.pendingByAddr.get(key)?.length ||
        this.findOpen || this.btwByAddr.get(key)?.status === "asking") return false;
    if (!key.startsWith("grp:") && (this.asleep || wakeOf(key) || claudeAskOf(key) ||
        shared("hualun.choice")?.addr === key || shared("hualun.codexQuestions")?.[key])) return false;
    return true;
  }

  promptFor(key, lastMeIdx) {
    if (!this.canSuggest(key)) return "";
    if (this.isCodex && !key.startsWith("grp:")) {
      const source = this.predictionSource;
      return source?.key === key ? this.predictions.get(source.id)?.text || "" : "";
    }
    if (this.isClaude && !key.startsWith("grp:")) {
      return this.claudeHint?.key === key && this.claudeHint.stamp === this.stamp ? this.claudeHint.text : "";
    }
    const last = this.msgs[this.msgs.length - 1];
    return nextPrompt(this.msgs[lastMeIdx]?.text, last.text);
  }

  acceptPrompt(e, cx, key, lastMeIdx, hint) {
    if (e.keystroke !== "tab" || e.is_held || !hint || hint !== this.promptFor(key, lastMeIdx)) return;
    cx.stop_propagation();
    if (this.isCodex && this.predictionSource?.key === key) {
      this.predictions.set(this.predictionSource.id, {text:""});
    }
    this.input.set_value(hint);
    this.input.set_selected_range({ start: hint.length, end: hint.length });
    this.saveDraft();
    cx.notify();
  }

  saveDraft(addr = this.draftAddr || this.addr) {
    if (!addr) return;
    try {
      const val = this.input.value();
      if (val) localStorage.setItem(`chat.draft.${addr}`, val);
      else localStorage.removeItem(`chat.draft.${addr}`);
      if (this.pics.length) localStorage.setItem(`chat.pics.${addr}`, JSON.stringify(this.pics));
      else localStorage.removeItem(`chat.pics.${addr}`);
    } catch {}
  }

  switchDraft(nextAddr) {
    if (!nextAddr || nextAddr === this.draftAddr) return;
    if (this.draftAddr) this.saveDraft(this.draftAddr);
    this.draftAddr = nextAddr;
    this.previewPic = null;
    try {
      this.input.set_value(localStorage.getItem(`chat.draft.${nextAddr}`) || "");
      const savedPics = JSON.parse(localStorage.getItem(`chat.pics.${nextAddr}`) ?? "[]");
      this.pics = Array.isArray(savedPics) ? savedPics : [];
    } catch {
      this.input.set_value("");
      this.pics = [];
    }
  }

  publishFiles(key, msgs) {
    if (!key) return;
    const files = chatDeliverables(msgs);
    const sig = `${key}\0${files.join("\0")}`;
    if (sig === this.chatFilesSig) return;
    this.chatFilesSig = sig;
    setShared("hualun.chatFiles", { key, files });
  }

  // AI 发来新的方案/文案/确认单等文档路径时，自动打开右侧面板并加载到「批注」页（不用等用户手动点卡片）。
  // 过滤掉系统/规则/记忆等内部文件；历史老消息只登记不乱弹；切进刚出炉（2 分钟内）的新文档也会自动弹一次。
  autoOpenDoc(key, msgs, switched) {
    if (!key || !Array.isArray(msgs) || !msgs.length) return;
    const SKIP = /(?:^|\/)(?:SKILL|MEMORY|AGENTS|CLAUDE|GEMINI|README|index|记忆规矩)\.md$|\/(?:\.claude|\.gemini|\.config|\.system_generated|hualun-chat\/paste)\//i;
    const map = (this.seenDocByAddr ??= new Map());
    const firstVisit = !map.has(key);
    let seen = map.get(key);
    if (!seen) { seen = new Set(); map.set(key, seen); }
    const lastIdx = msgs.length - 1;
    for (let i = 0; i < lastIdx; i++) {
      const m = msgs[i];
      if (m?.who === "ai") for (const p of docPaths(m.text)) seen.add(p);
    }
    const last = msgs[lastIdx];
    if (last?.who !== "ai") return;
    const docs = docPaths(last.text);
    const fresh = docs.filter((p) => !seen.has(p) && !SKIP.test(p));
    for (const p of docs) seen.add(p);
    if (!fresh.length) return;
    if (firstVisit || switched) {
      const ts = Number(last.ts || 0);
      if (!ts || Date.now() / 1000 - ts > 120) return;
    }
    showChatDoc(fresh[0]);
  }

  setTaskPanel(key, plan, blocked = false) {
    const valid = plan?.total >= 2 && plan.done >= 0 && plan.done < plan.total &&
      !["cancelled", "canceled", "done", "completed", "aborted"].includes(plan.state);
    if (!valid || this.panel?.key !== key) this.planOpen = false;
    this.panel = valid ? { key, plan, blocked } : null;
  }

  load(cx, force) {
    const grp = shared("hualun.group");
    if (grp?.parent) return this.loadGroup(cx, grp, force);
    const addr = this.target();
    if (!addr) return;
    const switched = addr !== this.shown;
    if (addr !== this.draftAddr) this.switchDraft(addr);
    if (!switched && this.busy && !force) return;
    // 切换对话时优先 0ms 秒出内存缓存，再后台静默拉最新增量，绝不白屏卡顿。
    if (switched) {
      // Terminal addresses can be reused for a different session; wait for
      // foreground identity before selecting any cached transcript.
      const hit = null;
      this.shown = addr;
      this.setTaskPanel(addr, null);
      this.isCodex = Boolean(hit?.isCodex);
      this.codexTarget = null;
      this.codexUsage = null;
      this.ctxSource = null;
      this.predictionSource = null;
      this.claudeHint = null;
      this.openProgress = new Set();
      if (hit) {
        this.stamp = hit.stamp;
        this.title = hit.title;
        this.agentLabel = hit.agentLabel;
        this.isAgy = hit.isAgy;
        this.msgs = hit.msgs;
        this.activity = hit.activity;
        this.note = hit.note ?? (hit.msgs.length ? "" : "还没有聊天记录。");
        this.publishFiles(addr, hit.msgs);
        const pendingLen = (this.pendingByAddr.get(addr) || []).length;
        if (hit.msgs.length || pendingLen) this.pinBottom(cx);
      } else {
        this.msgs = [];
        this.stamp = "";
        this.note = "读取中…";
        this.publishFiles(addr, []);
      }
    }
    const myReq = ++this.reqId;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const g = currentChatTerm(JSON.parse((await exec("hc", ["get", addr, "--json"])).stdout));
        if (myReq !== this.reqId) return;
        this.docFolder = { addr, cwd: g.foreground?.cwd || g.cwd };
        if (g.foreground?.pid && !shellOf(g) && !providerOf(g)) {
          this.msgs = []; this.stamp = "";
          this.note = "无法核验当前对话身份。";
          return;
        }
        const app = String(g.status?.app ?? g.foreground?.name ?? "").toLowerCase();
        const st = String(g.status?.state ?? g.status ?? "").toLowerCase() || noOscState(addr);
        const agyIdle = await agyBgOrIdle(addr, g);
        if (myReq !== this.reqId) return;
        const isBg = bgOnly(g) || Boolean(agyIdle?.bgCount);
        const bgN = bgOnly(g) ? bgCount(g) : (agyIdle?.bgCount || 0);
        this.working = (busyOf(g) && !agyIdle?.idle) || noOscState(addr) === "working";
        this.asleep = asleepOf(g);
        this.bgNote = isBg ? `这一轮已经停下等你了，后台还挂着 ${bgN} 个任务（计时、渲染之类），消息可以直接发；想看它在跑什么，点右下「终端」。` : "";
        let contextSession = "";
        const isAgy = providerOf(g) === "agy";
        const isCodex = providerOf(g) === "codex";
        const isPi = isPiOf(app, g);
        const isCodebuddy = isCodebuddyOf(app, g);
        const isDoubao = isDoubaoOf(app, g);
        const sub = shared("hualun.chatTarget");
        // DeepSeek 借 Claude Code 外壳跑，按启动命令里的 deepseek-code 认出来，别标成 Claude Code
        const isDS = providerOf(g) === "ds";
        // 接了 API 网关（侧栏插件按 Claude Code 设置认出来的），标网关的名字
        // 发言人和标题先算在局部变量里，等 talk.py 拿回对话标题再一次性换上：
        // 以前先把标题写成兜底的「Gemini (Antigravity)」、0.2 秒后才改回中文，每 3 秒刷新一次就来回跳
        const isHarness = providerOf(g) === "ollama";
        let nextLabel = isHarness ? "本地模型 · DeepSeek Harness" : isAgy ? "Gemini (Antigravity)" : isCodex ? "Codex" : isPi ? "Pi" : isCodebuddy ? "CodeBuddy" : isDoubao ? "豆包" : isDS ? "DeepSeek" : shared("hualun.gateway")?.name || "Claude Code";
        this.isAgy = isAgy;
        this.isCodex = isCodex;
        this.isClaude = providerOf(g) === "claude";
        this.codexTarget = isCodex ? { addr, pid: g.foreground?.pid, session: codexSessionOf(g) } : null;
        this.isHarness = isHarness;
        this.isPi = isPi;
        this.isCodebuddy = isCodebuddy;
        this.isDoubao = isDoubao;
        // 终端自己没给标题时（Gemini 就是这样），沿用这个对话上次显示的标题，没有才用兜底
        const prevTitle = (!switched || this.cache.has(addr) ? this.title : "") || (shared("hualun.chatTitles") ?? {})[addr] || "";
        const nextTitle = g.labels?.["qq.nick"] || (sub?.addr === addr && sub?.name) || (String(g.title ?? "").replace(/^[^\p{L}\p{N}]+/u, "")) || g.name || prevTitle || nextLabel;
        // 好友 Bot：发言人显示 Bot 名字，不显示 Claude Code / Gemini（按昵称、标签页名去 friends.json 对）
        const bot = await this.botNameOf(g);
        if (bot) nextLabel = bot;
        if (myReq !== this.reqId) return;
        const script = `${home()}/.config/herdr-app/mods/hualun-chat/bin/talk.py`;
        // 复活出来的对话：会话号写在启动命令里，或侧栏（hualun-agents）贴在终端标签 qq.session 上；交给 talk.py 认准是哪份记录
        const sessArgs = (kind) => [sessionArgv(g),
          kind === "codex" ? (codexSessionOf(g) || "") :
          kind === "agy" && (!g.foreground?.pid || String(g.labels?.["qq.pid"]) !== String(g.foreground.pid)) ? "" :
          g.labels?.["qq.agent"] === kind ? String(g.labels?.["qq.session"] ?? "") : ""];
        let r;
        if (isHarness) {
          const sid = g.labels?.["qq.agent"] === "ollama" ? g.labels["qq.session"] : "";
          r = await readTranscript(script,"ollama",sid || "");
        } else if (isAgy) {
          const pid = String(g.foreground?.pid ?? g.pid ?? "");
          const cwd = String(g.foreground?.cwd ?? g.cwd ?? "");
          const cms = String(g.created_ms ?? 0);
          r = await readTranscript(script, "agy", pid, cwd, cms, ...sessArgs("agy"));
        } else if (isCodex) {
          const pid = String(g.foreground?.pid ?? g.pid ?? "");
          const cwd = String(g.foreground?.cwd ?? g.cwd ?? "");
          const cms = String(g.created_ms ?? 0);
          r = await readTranscript(script, "codex", pid, cwd, cms, ...sessArgs("codex"));
        } else if (isPi) {
          const pid = String(g.foreground?.pid ?? g.pid ?? "");
          const cwd = String(g.foreground?.cwd ?? g.cwd ?? "");
          const cms = String(g.created_ms ?? 0);
          r = await readTranscript(script, "pi", pid, cwd, cms, ...sessArgs("pi"));
        } else if (isCodebuddy) {
          const pid = String(g.foreground?.pid ?? g.pid ?? "");
          const cwd = String(g.foreground?.cwd ?? g.cwd ?? "");
          const cms = String(g.created_ms ?? 0);
          r = await readTranscript(script, "codebuddy", pid, cwd, cms, ...sessArgs("codebuddy"));
        } else if (isDoubao) {
          const pid = String(g.foreground?.pid ?? g.pid ?? "");
          const cwd = String(g.foreground?.cwd ?? g.cwd ?? "");
          const cms = String(g.created_ms ?? 0);
          r = await readTranscript(script, "doubao", pid, cwd, cms, ...sessArgs("doubao"));
        } else {
          const label = g.labels?.["revive.session"];
          // 复用终端时旧标签可能仍指向有效文件，优先使用当前进程的登记。
          const sid = await claudeSessionForPid(g) || label;
          contextSession = sid;
          if (myReq !== this.reqId) return;
          if (!sid && providerOf(g) === "claude") {
            await this.detectTrust(cx, addr, g, myReq);
            if (myReq !== this.reqId) return;
          }
          if (!sid && !isWin() && (isOllamaOf(app, g) || (g.status?.app && !asleepOf(g)))) {
            const fallback = await readTranscript(script, "terminal-panel", addr);
            if (myReq !== this.reqId) return;
            const plan = JSON.parse(fallback.stdout || "{}").plan;
            const key = addr + "/" + String(g.foreground?.pid ?? g.pid);
            if (plan || this.terminalPanelKey !== key) this.setTaskPanel(addr, plan, st === "blocked");
            this.terminalPanelKey = key;
            this.shown = addr; this.msgs = []; this.agentLabel = g.status?.app || app; this.title = nextTitle;
            this.note = "聊天记录请在终端查看。";
            return;
          }
          if (!sid) { this.setTaskPanel(addr, null); this.agentLabel = nextLabel; this.title = nextTitle; this.shown = addr; this.stamp = ""; this.msgs = []; this.note = "还没有可读取的会话记录。点「终端」看看 Claude 是否在等你登录或确认信任目录。"; this.publishFiles(addr, []); return; }
          const readClaude = (id) => readTranscript(script, "claude", id);
          r = await readClaude(sid);
          // 复制老记录开的对话（--resume 老会话 --fork-session）：发第一句之前新记录文件还没写出来，先显示老的那份
          const argv = g.argv ?? [];
          const ri = argv.indexOf("--resume");
          const from = ri >= 0 && argv.includes("--fork-session") ? argv[ri + 1] : "";
          if (from && from !== sid) {
            try { if (!(JSON.parse(r.stdout).msgs ?? []).length) r = await readClaude(from); } catch {}
          }
        }
        if (myReq !== this.reqId) return;
        const data = JSON.parse(r.stdout);
        let { stamp, msgs } = data;
        if (isCodex || providerOf(g) === "claude") {
          const wake = wakeOf(addr);
          if (!stamp && !data.noread && !msgs.length) {
            await this.detectTrust(cx, addr, g, myReq);
            if (myReq !== this.reqId) return;
          } else if (this.viewTrustOnly(addr, wake)) {
            // 直接启动的首轮可能已经在运行，不必等到空闲才撤下提示。
            this.finishWake(cx, addr, wake.at);
          }
        }
        if ("plan" in data || data.stamp) this.setTaskPanel(addr, data.plan, st === "blocked");
        this.codexUsage = isCodex ? { addr, windows: data.windows ?? [], model: data.model } : null;
        const [predSid, predTurn] = data.predictionSource || [];
        const predPid = String(g.foreground?.pid || "");
        const turnKey = [predSid, predTurn].join("/");
        if (isCodex && data.predictingTurn) this.livePredictionTurn = data.predictingTurn.join("/");
        const fresh = this.livePredictionTurn === turnKey || data.predictionFinishedAt >= this.predictionStartedAt;
        this.predictionSource = isCodex && !isWin() && fresh && predSid && predTurn && predPid &&
          !data.sideOpen && !this.working && st !== "blocked" ? {
            key:addr, id:turnKey, sid:predSid, turn:predTurn, trigger:"live", pid:predPid, tag:String(g.labels?.["qq.pid"] || "")
          } : null;
        if (isCodex && !this.sideRunning.has(addr) && !data.noread) {
          this.sideTarget = data.sideId ? {addr, pid:g.foreground?.pid, id:data.sideId} : null;
          if (data.sideOpen) this.codexSide.add(addr);
          else if (data.sideOpen === false) this.codexSide.delete(addr);
        }
        if (isCodex && g.foreground?.pid && !data.noread) {
          this.syncCodexQuestion(addr, g.foreground.pid, nextTitle, data);
        }
        this.ctxSource = {addr, provider:providerOf(g), created:g.created_ms, pid:Number(g.foreground?.pid || g.pid),
          sid:contextSession, direct:isCodex || isPi || isCodebuddy, pct:data.ctx};
        this.activity = data.activity || "思考回复";
        // Pi 不写上下文文件，但底部状态栏自己显示「2.1%/1.0M」：读屏幕最后几行取这个数
        if (isPi) {
          try {
            const tail = String((await exec("hc", ["read", addr])).stdout || "").split("\n").slice(-6).join("\n");
            const mm = /(\d+(?:\.\d+)?)%\/\d+(?:\.\d+)?[kKmM]\b/.exec(tail);
            if (myReq !== this.reqId) return;
            if (mm) this.ctxSource.pct = Math.round(Number(mm[1]));
          } catch {}
        }
        this.agentLabel = nextLabel;
        this.title = data.title || nextTitle;
        if (data.title) {
          const prev = shared("hualun.chatTitles") || {};
          if (prev[addr] !== data.title) setShared("hualun.chatTitles", { ...prev, [addr]: data.title });
        }
        const reconciled = this.reconcilePending(addr, msgs);
        const unchanged = !force && !switched && !reconciled && stamp === this.stamp && addr === this.shown;
        if (!unchanged) {
          // 最近 30 轮滑动、或末条回复原地续写/从过程更新为正文时，消息条数不变但内容已增长。
          const tail = msgs[msgs.length - 1];
          const prevTail = this.msgs[this.msgs.length - 1];
          const grew = msgs.length !== this.msgs.length || switched || reconciled ||
            Boolean(tail && (tail.text !== prevTail?.text || tail.progress !== prevTail?.progress ||
              tail.tools !== prevTail?.tools || tail.ts !== prevTail?.ts || tail.who !== prevTail?.who));
          const stick = switched || this.isNearBottom();
          this.stamp = stamp; this.shown = addr; this.msgs = msgs;
          this.note = data.noread
            ? ("读不了 Codex 的聊天记录（会话是 zstd 压缩的）：在终端运行 brew install zstd，然后重开 Herdr。")
            : isCodex && !stamp ? "暂未找到对应的 Codex 记录。"
            : (msgs.length ? "" : "还没有聊天记录。");
          this.publishFiles(addr, msgs);
          this.autoOpenDoc(addr, msgs, switched);
          this.cache.set(addr, { stamp, note: this.note, title: this.title, agentLabel: this.agentLabel, isAgy: this.isAgy, isCodex, msgs, activity: this.activity });
          if (stick && (grew || force) && (msgs.length || (this.pendingByAddr.get(addr) || []).length)) {
            this.pinBottom(cx);
          }
        }
        // 排队消息自动发：必须放在 this.msgs = msgs 更新之后，并用最新 msgs 拍快照，避免快照滞后导致排队消息被误消。
        if (this.expireStaleQueued(addr, g)) cx.notify();
        const afterSide = isCodex && data.sideOpen === false && data.question?.id && st === "working";
        if ((!this.working || afterSide) && !this.asleep && (st !== "blocked" || retryable(g) || await isFalseAgyBlocked(addr, g)))
          this.flushWaiting(cx, addr, msgs, this.working);
        if (this.isClaude) await this.readClaudeHint(addr, st, myReq);
        // 只在聊天记录与发送队列都已更新后采样。轮次 ID 去重，渲染和 Tab 均不发请求。
        if (myReq === this.reqId && this.predictionSource && !shared("hualun.group")?.parent && this.target() === addr) {
          this.requestPrediction(cx, this.predictionSource);
        }
      } catch {
        if (myReq === this.reqId && !this.msgs.length) this.note = "读不到这个对话的记录。";
      } finally {
        if (myReq === this.reqId) this.busy = false;
        cx.notify();
      }
    });
  }

  loadGroup(cx, grp, force) {
    const key = `grp:${grp.parent}`;
    this.curFriend = null;
    const switched = key !== this.shown;
    if (key !== this.draftAddr) this.switchDraft(key);
    if (!switched && this.busy && !force) return;
    if (switched) {
      const hit = this.cache.get(key);
      this.shown = key;
      this.codexUsage = null;
      this.ctxSource = null;
      this.setTaskPanel(key, null);
      this.title = grp.name || "QQ 群聊";
      this.agentLabel = `${grp.members?.length ?? 0} 人群聊`;
      if (hit) {
        this.stamp = hit.stamp;
        this.msgs = hit.msgs;
        this.note = hit.msgs.length ? "" : "群里还没人发言，发一句开场吧~";
        this.publishFiles(key, hit.msgs);
      } else {
        this.msgs = [];
        this.stamp = "";
        this.note = "正在汇聚全群消息…";
        this.publishFiles(key, []);
      }
    }
    const myReq = ++this.reqId;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const liveTerms = terminals().filter((t) => t.state === "live");
        const kids = liveTerms.filter((t) => t.parent === grp.parent);
        const membersMeta = [
          { addr: grp.parent, name: grp.parentName || "群主", isParent: true },
          ...kids.map((k) => ({ addr: k.address, name: k.name || k.program?.name || k.address, isParent: false })),
        ];
        const enriched = [];
        const failedMembers = [];
        const typing = [];
        let detectedMode = grp.mode || "";
        for (const m of membersMeta) {
          try {
            const gr = await exec("hc", ["get", m.addr, "--json"]);
            const g = currentChatTerm(JSON.parse(gr.stdout));
            const app = String(g.status?.app ?? g.foreground?.name ?? "").toLowerCase();
            const st = String(g.status?.state ?? g.status ?? "").toLowerCase();
            const isAgy = providerOf(g) === "agy";
            const isCodex = providerOf(g) === "codex";
            const isPi = isPiOf(app, g);
            const isCodebuddy = isCodebuddyOf(app, g);
            const isDoubao = isDoubaoOf(app, g);
            const isHarness = providerOf(g) === "ollama";
            const displayName = (!m.isParent && g.labels?.["qq.nick"]) ? g.labels["qq.nick"] : m.name;
            if (!detectedMode && g.labels?.["qq.mode"]) detectedMode = g.labels["qq.mode"];
            if (busyOf(g)) typing.push(displayName);
            enriched.push({
              addr: m.addr,
              name: displayName,
              isParent: m.isParent,
              blocked: st === "blocked",
              isAgy,
              isCodex,
              codexHint: isCodex ? (codexSessionOf(g) || "") : "",
              isPi,
              isCodebuddy,
              isDoubao, isHarness,
              doubaoHint: isDoubao && g.labels?.["qq.agent"] === "doubao" ? g.labels["qq.session"] : "",
              harnessHint: isHarness && g.labels?.["qq.agent"] === "ollama" ? g.labels["qq.session"] : "",
              sid: await claudeSessionForPid(g) || g.labels?.["revive.session"] || "",
              // 不传整条人设命令（可能很长）；只把 Pi / CodeBuddy 的会话定位参数交给读取器。
              piArgs: isPi ? [g.foreground?.argv, g.argv].map((argv) => {
                const a = argv || [];
                const i = a.findIndex(x => x === "--session-id" || x === "--session");
                return i >= 0 ? ["pi", ...a.slice(i, i + 2)] : [];
              }) : [],
              piHint: isPi && g.labels?.["qq.agent"] === "pi" ? g.labels["qq.session"] : "",
              cbArgs: isCodebuddy ? [g.foreground?.argv, g.argv].map((argv) => {
                const a = argv || [];
                const i = a.findIndex(x => x === "--session-id" || x === "--resume" || x === "-r");
                return i >= 0 ? ["codebuddy", ...a.slice(i, i + 2)] : [];
              }) : [],
              cbHint: isCodebuddy && g.labels?.["qq.agent"] === "codebuddy" ? g.labels["qq.session"] : "",
              pid: String(g.foreground?.pid ?? g.pid ?? ""),
              cwd: String(g.foreground?.cwd ?? g.cwd ?? ""),
              created_ms: g.created_ms ?? 0, provider:providerOf(g),
            });
          } catch { failedMembers.push(m.name || m.addr); }
        }
        if (myReq !== this.reqId) return;
        this.groupMode = detectedMode;
        // 群聊只采用群主的计划，成员自己的进度留在各自的聊天窗。
        this.groupMembers = enriched;
        this.groupMembersFor = grp.parent;   // 记下这份成员表是哪个群的，切群后旧表不能拿来发消息
        this.working = typing.length > 0;
        this.activity = typing.length ? `${typing.join("、")} 正在发言` : "";
        this.title = grp.name || "QQ 群聊";
        this.agentLabel = `${enriched.length} 人在线`;
        const script = `${home()}/.config/herdr-app/mods/hualun-chat/bin/talk.py`;
        const r = await readTranscript(script, "group", JSON.stringify(enriched));
        if (r.code !== 0) throw new Error("群聊记录读取器未正常退出");
        if (myReq !== this.reqId) return;
        const data = JSON.parse(r.stdout);
        data.unavailable = [...new Set([...(data.unavailable || []), ...failedMembers])];
        const { stamp } = data;
        const msgs = Array.isArray(data.msgs) ? data.msgs : [];
        const incomplete = Boolean(data.unavailable?.length);
        const memberOrder = new Map(enriched.map((m,i) => [m.addr,i]));
        msgs.sort((a,b) => {
          const at=a.groupTimeUnknown ? 0 : Number(a.ts || 0), bt=b.groupTimeUnknown ? 0 : Number(b.ts || 0);
          if (at && bt) return at-bt;
          if (at || bt) return at ? -1 : 1;
          return (memberOrder.get(a.memberAddr) ?? 1e6) - (memberOrder.get(b.memberAddr) ?? 1e6);
        });
        this.setTaskPanel(key, data.hostPlan, enriched.some((m) => m.isParent && m.blocked));
        const parent = enriched.find(m => m.isParent);
        this.ctxSource = parent ? {addr:grp.parent, provider:parent.provider, created:parent.created_ms,
          pid:Number(parent.pid), sid:parent.sid, direct:parent.isCodex, pct:data.hostCodex?.ctx} : null;
        const host = parent?.isCodex ? parent : null;
        if (host) {
          const usage = data.hostCodex;
          this.codexUsage = { addr: grp.parent, windows: usage?.windows ?? [], model: usage?.model };
          if (usage && Number(host.pid)) this.syncCodexQuestion(grp.parent, Number(host.pid), host.name, usage);
        }
        const reconciled = incomplete ? false : this.reconcilePending(key, msgs);
        if (data.unavailable?.length) this.note = `部分成员记录暂不可用：${data.unavailable.join("、")}`;
        if (!force && !switched && !reconciled && stamp === this.stamp && key === this.shown) return;
        const tail = msgs[msgs.length - 1];
        const prevTail = this.msgs[this.msgs.length - 1];
        const grew = msgs.length !== this.msgs.length || switched || reconciled ||
          Boolean(tail && (tail.text !== prevTail?.text || tail.progress !== prevTail?.progress ||
            tail.tools !== prevTail?.tools || tail.ts !== prevTail?.ts || tail.who !== prevTail?.who));
        const stick = switched || this.isNearBottom();
        this.stamp = stamp; this.shown = key; this.msgs = msgs; this.note = data.unavailable?.length ? `部分成员记录暂不可用：${data.unavailable.join("、")}` : msgs.length ? "" : "群里还没人发言，发一句开场吧~";
        this.publishFiles(key, msgs);
        this.autoOpenDoc(key, msgs, switched);
        this.cache.set(key, { stamp, title: this.title, agentLabel: this.agentLabel, msgs, activity: this.activity });
        if (stick && (grew || force) && msgs.length) {
          this.pinBottom(cx);
        }
      } catch {
        if (myReq === this.reqId && !this.msgs.length) this.note = "暂时读不到群聊记录。";
      } finally {
        if (myReq === this.reqId) this.busy = false;
        cx.notify();
      }
    });
  }

  // 快捷命令：<数据文件夹>/quick-commands.json 里的 [{ id, name, cmd, cwd, once }]，点一下用 hc 后台开终端跑，不经过 AI；回执统一交给 Q 宠气泡展示，点「收到」关闭。
  quickName(q, i) { return `quick-${String(q.id || `q${i}`).toLowerCase().replace(/[^a-z0-9_-]+/g, "-")}`.slice(0, 32); }
  petQuick({ title, body = "", level = "info" }) {
    const wasOpen = Boolean(shared("hualun.petId"));
    const prev = Array.isArray(shared("hualun.petQuickQueue")) ? shared("hualun.petQuickQueue") : [];
    const item = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: String(title || ""),
      body: String(body || ""),
      level,
      autoClose: !wasOpen,
      t: Date.now(),
    };
    setShared("hualun.petQuickQueue", [...prev.slice(-9), item]);
    if (!wasOpen) openOverlay({ mod: "hualun-pet", kind: "window", frame: "none", key: "desk-pet", keep: false });
  }
  toggleQuick(cx) {
    this.quickOpen = !this.quickOpen;
    if (this.quickOpen) { this.fontBar = false; this.emoji = false; }
    cx.notify();
    if (this.quickOpen) cx.spawn(async (cx) => { await this.loadQuick(); cx.notify(); });
  }
  async loadQuick() {
    try {
      const raw = await dread(`quick-commands.json`).catch(() => null);
      const list = raw ? JSON.parse(raw) : [];
      this.quickList = Array.isArray(list) ? list.filter((q) => q && q.name && q.cmd) : [];
    } catch { this.quickList = []; this.petQuick({ title: "快捷命令清单格式不对", level: "warning" }); }
    try {
      const ls = JSON.parse((await exec("hc", ["ls", "--json"])).stdout);
      const ts = Array.isArray(ls) ? ls : (ls.terminals ?? []);
      this.quickLive = new Map(ts.filter((t) => t.name?.startsWith("quick-") && t.state === "live").map((t) => [t.name, t.address]));
    } catch { this.quickLive = new Map(); }
  }
  runQuick(q, i, cx) {
    this.quickOpen = false;
    cx.notify();
    // 一次性的（"once": true，比如打开网站、查天气）：直接跑完，把输出交给 Q 宠冒泡
    if (q.once) {
      cx.spawn(async () => {
        const cwd = String(q.cwd || "~").replace(/^~(?=\/|$)/, home());
        const r = await (isWin()
          ? win.runQuick(q, cwd)
          : exec("/bin/zsh", ["-lc", q.cmd], { cwd, timeout: 30000 })).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
        // 失败时把报错也交给 Q 宠，不然只看到「没成功」不知道为什么
        const out = String((r.code ? (r.stderr || r.stdout) : r.stdout) ?? "").trim().slice(0, 400);
        if (r.code) this.petQuick({ title: `「${q.name}」没成功`, body: out, level: "warning" });
        else if (out) this.petQuick({ title: q.name, body: out, level: "info" });
      });
      return;
    }
    const name = this.quickName(q, i);
    const live = this.quickLive?.get(name);
    if (live) return run("terminal.peek", { terminal: live });
    cx.spawn(async () => {
      const cwd = String(q.cwd || "~").replace(/^~(?=\/|$)/, home());
      const r = await exec("hc", ["run", "--bg", "--no-parent", "--json", "--name", name, "--cwd", cwd, "/bin/zsh", "-lc", q.cmd]).catch(() => ({ code: 1 }));
      this.petQuick(r.code ? { title: `「${q.name}」没启动起来`, level: "warning" } : { title: `「${q.name}」已启动`, level: "info" });
    });
  }
  stopQuick(q, i, cx) {
    const addr = this.quickLive?.get(this.quickName(q, i));
    if (!addr) return;
    cx.spawn(async (cx) => {
      await exec("hc", ["kill", addr]).catch(() => {});
      await this.loadQuick();
      this.petQuick({ title: `「${q.name}」已停止`, level: "info" });
      cx.notify();
    });
  }

  captureScreen(cx) {
    if (this.capturing || isWin()) return;
    const addr = this.draftAddr || this.addr;
    if (!addr) return notify({ title: "请先打开一个聊天", level: "warning" });
    this.capturing = true;
    cx.notify();
    return cx.spawn(async (ctx) => {
      try {
        const dir = `${home()}/.config/herdr-app/mods/hualun-chat/paste`;
        const name = `shot-${Date.now()}-${Math.random().toString(36).slice(2)}.png`;
        const file = `${dir}/${name}`;
        if ((await mkDir(dir)).code !== 0) throw new Error("mkdir");
        const result = await exec("/usr/sbin/screencapture", ["-i", "-x", "-t", "png", file], { timeout: 180000 });
        if (result.code !== 0 && result.stderr?.trim()) throw new Error("capture");
        // Esc 取消或按住 Control 改为复制时，系统不会写入图片。
        if (result.code !== 0 || (await exec("/bin/test", ["-s", file])).code !== 0) return;
        const pic = { file, thumb: `mods/hualun-chat/paste/${name}` };
        if ((this.draftAddr || this.addr) === addr) {
          this.pics.push(pic);
          this.saveDraft(addr);
          this.input.focus();
        } else {
          // 框选过程中切换了对话，截图只进发起截图的聊天草稿。
          const key = `chat.pics.${addr}`;
          const pics = JSON.parse(localStorage.getItem(key) || "[]");
          pics.push(pic);
          localStorage.setItem(key, JSON.stringify(pics));
          notify({ title: "截图已放回原聊天的待发送栏" });
        }
      } catch {
        notify({ title: "截图未能加入聊天", body: "请检查 Herdr 的屏幕录制权限和本机存储空间。", level: "warning" });
      } finally {
        this.capturing = false;
        ctx.notify();
      }
    });
  }

  pickPic(cx) {
    cx.spawn(async (cx) => {
      const r = isWin() ? await win.pickPic() : await exec("osascript", ["-e", 'POSIX path of (choose file of type {"public.image"} with prompt "选择要发给 AI 的图片")']);
      const src = (r.stdout ?? "").trim();
      if (r.code !== 0 || !src) return;
      const dir = `${home()}/.config/herdr-app/mods/hualun-chat/paste`;
      const name = `${Date.now()}.png`;
      const dst = `${dir}/${name}`;
      await mkDir(dir);
      // 转成小尺寸 PNG 存进 mod 目录，确保 GPUI 相对路径 image() 能稳定显示缩略图；发送仍附原始路径。
      await makeThumb(src, dst).catch(() => {});
      this.pics.push({ file: src, thumb: `mods/hualun-chat/paste/${name}` });
      this.saveDraft();
      cx.notify();
    });
  }

  // 拖进聊天窗的文件：图片、视频跟粘贴的图一样排进待发栏（视频取第一帧当缩略图），发出去附原路径
  dropFiles(cx, paths) {
    const all = (paths ?? []).map((x) => String(x || "").trim()).filter(Boolean);
    if (!all.length) return;
    const IMG = /\.(png|jpe?g|gif|webp|heic|heif|bmp|tiff?)$/i, VID = /\.(mp4|mov|m4v|avi|mkv|webm)$/i;
    const media = all.filter((x) => IMG.test(x) || VID.test(x));
    const others = all.filter((x) => !IMG.test(x) && !VID.test(x));
    if (others.length) {
      const cur = this.input.value() || "";
      const sep = !cur || /[\s\n]$/.test(cur) ? "" : " ";
      const joined = others.length === 1 ? `${others[0]} ` : `${others.join("\n")}\n`;
      this.input.set_value(cur + sep + joined);
      this.saveDraft();
      this.input.focus();
      cx.notify();
    }
    if (!media.length) return;
    const dir = `${home()}/.config/herdr-app/mods/hualun-chat/paste`;
    cx.spawn(async (cx) => {
      await mkDir(dir);
      for (const src of media) {
        const name = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`;
        const isVid = VID.test(src);
        if (isVid) await videoThumb(src, `${dir}/${name}`);
        else await makeThumb(src, `${dir}/${name}`).catch(() => {});
        this.pics.push({ file: src, thumb: `mods/hualun-chat/paste/${name}`, kind: isVid ? "视频" : "图片" });
      }
      this.saveDraft();
      cx.notify();
    });
  }

  // 抖动：让 Herdr 整个窗口左右晃几下（走系统「辅助功能」挪窗口，Herdr 自己没给挪窗口的接口）
  shakeWindow() {
    const as = 'tell application "System Events" to tell (first process whose name is "Herdr") to tell window 1\n'
      + 'set {x, y} to position\n'
      + 'repeat with d in {12, -12, 10, -10, 7, -7, 4, -4}\n'
      + 'set position to {x + d, y}\n'
      + 'delay 0.03\n'
      + 'end repeat\n'
      // 最后一下归位系统偶尔吞掉，窗口会越抖越偏，所以停一下再归位两次
      + 'delay 0.05\nset position to {x, y}\ndelay 0.05\nset position to {x, y}\n'
      + 'end tell';
    const shake = isWin() ? win.shake() : exec("osascript", ["-e", as]);
    shake.then((r) => {
      if (r?.code) notify({ title: "窗口抖不动：" + String(r.stderr || r.stdout || r.code).slice(0, 120), level: "warning" });
    }).catch((e) => notify({ title: "窗口抖不动：" + String(e?.message ?? e).slice(0, 120), level: "warning" }));
  }

  pastePic(cx) {
    const dir = `${home()}/.config/herdr-app/mods/hualun-chat/paste`;
    const name = `${Date.now()}.png`;
    const file = `${dir}/${name}`;
    cx.spawn(async (cx) => {
      await mkDir(dir);
      const r = isWin() ? await win.pastePic(file) : await exec("osascript", ["-e", `set f to POSIX file "${file}"`, "-e", "set d to the clipboard as «class PNGf»",
        "-e", "set h to open for access f with write permission", "-e", "write d to h", "-e", "close access h"]);
      if (r.code !== 0) {
        // 兜底：若剪贴板里实际是文本（比如刚复制的代码块），直接读出文本插入输入框，不误报「不是图片」。
        const tr = await (isWin()
          ? win.pasteText()
          : exec("/bin/sh", ["-c", "LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 pbpaste"])).catch(() => ({ code: 1, stdout: "" }));
        if (tr.code === 0 && tr.stdout) {
          this.input.replace(tr.stdout);
          this.saveDraft();
          cx.notify();
          return;
        }
        return notify({ title: "剪贴板里不是图片或文字", level: "warning" });
      }
      this.pics.push({ file, thumb: `mods/hualun-chat/paste/${name}` });
      this.saveDraft();
      cx.notify();
    });
  }

  copyText(text, label = "已复制到剪贴板") {
    if (!text) return;
    // Herdr 子进程默认无 UTF-8 locale，必须显式设置 LANG/LC_ALL，否则 pbcopy 遇到中文会写坏剪贴板！
    exec("/bin/sh", ["-c", 'printf "%s" "$1" | LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 pbcopy', "sh", text])
      .then((r) => {
        if (r.code !== 0) throw new Error(r.stderr || "pbcopy 失败");
        notify({ title: label });
      })
      .catch(() => notify({ title: "复制失败", level: "warning" }));
  }

  stopAudio(cx) {
    this.audioSeq++;
    this.playingAudio = null;
    exec("/bin/sh", ["-c", 'p=$(cat "$1" 2>/dev/null); [ -n "$p" ] && kill "$p" 2>/dev/null; rm -f "$1"', "sh", this.audioPidFile]).catch(() => {});
    if (cx) cx.notify();
  }

  toggleAudio(cx, file) {
    if (!file) return;
    if (this.playingAudio === file) return this.stopAudio(cx);
    const seq = ++this.audioSeq;
    this.playingAudio = file;
    cx.notify();
    exec("/bin/sh", [
      "-c",
      'p=$(cat "$2" 2>/dev/null); [ -n "$p" ] && kill "$p" 2>/dev/null; rm -f "$2"; afplay "$1" </dev/null >/dev/null 2>&1 & p=$!; printf "%s" "$p" > "$2"; wait "$p"; rc=$?; rm -f "$2"; exit "$rc"',
      "sh",
      file,
      this.audioPidFile,
    ], { timeout: 600000 })
      .then((r) => {
        if (this.audioSeq !== seq) return;
        this.playingAudio = null;
        cx.notify();
        if (r.code !== 0) exec("open", [file]).catch(() => {});
      })
      .catch(() => {
        if (this.audioSeq !== seq) return;
        this.playingAudio = null;
        cx.notify();
        exec("open", [file]).catch(() => {});
      });
  }

  openLink(cx, url) {
    const raw = String(url || "").trim();
    if (!raw) return;
    // 相对文档链接属于消息所在会话，不能交给系统按 Herdr 进程目录解析。
    const localFile = /^file:\/\/(?:localhost)?\//i;
    if (localFile.test(raw) || !/^(?:[a-z][\w+.-]*:|\/\/)/i.test(raw)) {
      let doc = raw.replace(localFile, "/").split(/[?#]/, 1)[0];
      try { doc = decodeURIComponent(doc); } catch {}
      if (/\.(?:md|markdown|txt)$/i.test(doc)) {
        if (doc.startsWith("~/")) doc = home() + doc.slice(1);
        if (!doc.startsWith("/")) {
          const cwd = this.docFolder?.addr === this.shown && this.docFolder?.cwd;
          if (!cwd || !cwd.startsWith("/")) return notify({ title: "找不到这条消息的工作目录，请使用完整文档路径", level: "warning" });
          doc = cwd.replace(/\/+$/, "") + "/" + doc.replace(/^\.\//, "");
        }
        return showChatDoc(doc);
      }
    }
    if (/^file:\/\//i.test(raw)) {
      let p = raw.replace(/^file:\/\/localhost/i, "").replace(/^file:\/\//i, "").replace(/#[^#]*$/, "");
      try { p = decodeURIComponent(p); } catch {}
      if (p.startsWith("~/")) p = home() + p.slice(1);
      if (/\.(wav|mp3|m4a|aac|ogg|flac)$/i.test(p)) return this.toggleAudio(cx, p);
      exec("open", [p]).catch(() => {});
      return;
    }
    exec("open", [raw]).catch(() => {});
  }

  // 聊天里下方已经渲染了图片/视频/音频预览卡片时，把正文里对应的长路径自动藏掉，保持气泡干净。
  stripMediaPaths(raw, media, isMe = false) {
    let s = String(raw || "");
    if (!s) return "";
    const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const h = home();
    for (const med of (media ?? [])) {
      const f = med?.file;
      if (!f) continue;
      const variants = [f];
      if (h && f.startsWith(h + "/")) variants.push("~" + f.slice(h.length));
      const enc = encodeURI(f);
      if (enc !== f) variants.push(enc);
      const spEnc = f.replace(/ /g, "%20");
      if (spEnc !== f && spEnc !== enc) variants.push(spEnc);
      for (const v of variants) {
        const re = esc(v);
        s = s.replace(new RegExp(`!?\\[[^\\]]*\\]\\((?:file://)?${re}\\)`, "g"), "");
        s = s.replace(new RegExp(`[ \\t]*\\[(?:图片|视频|音频)\\][ \\t]*\`?${re}\`?`, "g"), "");
        s = s.replace(new RegExp(`\`(?:file://)?${re}\``, "g"), "");
        s = s.replace(new RegExp(`(?:file://)?${re}`, "g"), "");
      }
    }
    if (isMe) s = s.replace(/[ \t]*\[(?:图片|视频|音频)\][ \t]*\/[^\s\n\r]+/g, "");
    return s
      .replace(/[（(]\s*[）)]/g, "")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  // 将长普通文本按空行/换行拆成多个短块，避免单个直接子元素或 TextView 高度超过 ~1000px 触发 GPUI scroll_to_item 漏算偏移
  splitMdChunks(text, maxLen = 380) {
    if (!text) return [];
    const s = String(text).trim();
    if (s.length <= maxLen) return [s];
    const rawParas = s.split(/\n{2,}/);
    const pieces = [];
    for (const para of rawParas) {
      if (para.length <= maxLen) { pieces.push(para); continue; }
      const lines = para.split("\n");
      let cur = "";
      for (const ln of lines) {
        if (ln.length > maxLen) {
          if (cur) { pieces.push(cur); cur = ""; }
          // 单行不从中间硬切，避免把 [标题](file:///...) 等长 Markdown 链接截断成乱码
          pieces.push(ln);
        } else if (cur && cur.length + 1 + ln.length > maxLen) {
          pieces.push(cur);
          cur = ln;
        } else {
          cur = cur ? `${cur}\n${ln}` : ln;
        }
      }
      if (cur) pieces.push(cur);
    }
    const out = [];
    let buf = "";
    for (const p of pieces) {
      if (buf && buf.length + 2 + p.length > maxLen) {
        out.push(buf);
        buf = p;
      } else {
        buf = buf ? `${buf}\n\n${p}` : p;
      }
    }
    if (buf) out.push(buf);
    return out;
  }

  // 把 AI 消息拆成普通文本段和代码块段，让每个代码块自带右上角「📋 复制」按钮；长文本按段拆短块防止滚动偏移漏算
  splitParts(text) {
    if (!text) return [];
    const parts = [];
    const re = /```([^\n`]*)\n([\s\S]*?)```/g;
    let last = 0, m;
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) {
        const pre = text.slice(last, m.index).trim();
        for (const chunk of this.splitMdChunks(pre)) parts.push({ type: "md", text: chunk });
      }
      parts.push({ type: "code", lang: (m[1] || "text").trim(), code: m[2].replace(/\n$/, "") });
      last = re.lastIndex;
    }
    if (last < text.length) {
      const tail = text.slice(last).trim();
      for (const chunk of this.splitMdChunks(tail)) parts.push({ type: "md", text: chunk });
    }
    return parts;
  }

  // 判断当前滚动条是否停在底部附近（往上滑看历史时返回 false，避免后台刷消息强行拽回底部）。
  isNearBottom() {
    try {
      const ch = this.scroll.content_size()?.height ?? 0;
      const vh = this.scroll.viewport_size()?.height ?? 0;
      const oy = this.scroll.offset()?.y ?? 0;
      if (ch <= 0 || vh <= 0 || ch <= vh) return true;
      return oy + vh >= ch - 48;
    } catch {
      return true;
    }
  }

  pinBottom(cx) {
    const scrollNow = (onlyIfAway) => {
      if (onlyIfAway && this.isNearBottom()) return;
      const idx = this.lastSentinelIdx ?? -1;
      if (idx > 0) {
        this.scroll.scroll_to_item(idx);
        cx.notify();
      }
    };
    cx.timer.after(30, () => scrollNow(false));
    cx.timer.after(120, () => scrollNow(true));
    cx.timer.after(260, () => scrollNow(true));
  }

  // 严格按会话隔离去重：结合尾部指纹对齐（兼容 30 轮满窗滑动），仅在真实历史新增用户消息中一对一消退乐观条目。
  // 空快照、临时状态变化和其他对话都不能撤掉仍未回答的问题。
  syncCodexQuestion(addr, pid, title, data) {
    const cards = shared("hualun.codexQuestions") ?? {};
    const previous = cards[addr];
    const question = data.question;
    if (question && shared("hualun.dismissedQuestions")?.[addr] === question.id) return;
    if (!question && (!previous || previous.id !== data.resolvedQuestion)) return;
    const card = question ? { ...question, addr, pid, name: title || "Codex" } : null;
    if (JSON.stringify(previous) === JSON.stringify(card)) return;
    const next = { ...cards };
    if (card) next[addr] = card;
    else delete next[addr];
    setShared("hualun.codexQuestions", next);
  }

  saveCodexOutbox() {
    const rows = [];
    for (const list of this.pendingByAddr.values()) {
      for (const item of list) {
        const { errRaw, ...row } = item;
        rows.push(row);
      }
    }
    try {
      if (rows.length) sessionStorage.setItem("chat.codexOutbox", JSON.stringify(rows));
      else sessionStorage.removeItem("chat.codexOutbox");
    } catch { notify({ title: "排队消息仅保留在当前聊天视图，重载前请先撤回", level: "warning" }); }
  }

  reconcilePending(addr, realMsgs) {
    const queue = this.pendingByAddr.get(addr);
    if (!queue || !queue.length) return false;
    const realMe = (realMsgs || []).filter((m) => m.who === "me" && !m.preview);
    const used = new Set();
    const kept = [];
    let changed = false;
    for (const item of queue) {
      if (item.status === "waiting" || item.trustDenied) {
        kept.push(item);
        continue;
      }
      const want = normMsg(item.text);
      const start = findNewStart(realMe, item.baseMeCount, item.baseTail);
      let matched = -1;
      for (let k = start; k < realMe.length; k++) {
        if (used.has(k) || realMe[k].reused || (realMe[k].deferredFor && !realMe[k].deferredFor.includes(JSON.stringify([item.id, item.attempt || 0])))) continue;
        if (codexItem(item) && realMe[k].relay) continue;
        const got = normMsg(realMe[k].text);
        const minLen = Math.min(want.length, got.length);
        const textMatch = want.length > 0 && got.length > 0 && (got === want || (!codexItem(item) && minLen >= 12 && (got.includes(want) || want.includes(got))));
        const picMatch = !codexItem(item) && item.pics.length > 0 && item.pics.every((pic) => got.includes(pic.file));
        if (textMatch || picMatch) {
          matched = k;
          break;
        }
      }
      if (matched !== -1) {
        used.add(matched);
        changed = true;
      } else {
        kept.push(item);
      }
    }
    if (kept.length) this.pendingByAddr.set(addr, kept);
    else this.pendingByAddr.delete(addr);
    if (changed) this.saveCodexOutbox();
    return changed;
  }

  dropPending(cx, addr, id) {
    const queue = this.pendingByAddr.get(addr);
    if (!queue) return;
    const next = queue.filter((p) => p.id !== id);
    if (next.length) this.pendingByAddr.set(addr, next);
    else this.pendingByAddr.delete(addr);
    this.saveCodexOutbox();
    cx.notify();
  }

  // 把撤回的消息文字（及贴图）放回底部输入框，像微信「撤回并重新编辑」。
  restoreToInput(cx, rawText, explicitPics = null) {
    let text = String(rawText ?? "");
    const restoredPics = Array.isArray(explicitPics) ? explicitPics.map((p) => ({ file: p.file, thumb: p.thumb, kind: p.kind })) : [];
    if (!explicitPics) {
      const pastePrefix = `${home()}/.config/herdr-app/mods/hualun-chat/paste/`;
      const keptLines = [];
      for (const line of text.split("\n")) {
        const m = /^\[图片\]\s+(.+)$/.exec(line.trim());
        if (m && m[1].startsWith(pastePrefix)) {
          const name = m[1].slice(pastePrefix.length);
          if (name && !name.includes("/")) {
            restoredPics.push({ file: m[1], thumb: `mods/hualun-chat/paste/${name}` });
            continue;
          }
        }
        keptLines.push(line);
      }
      text = keptLines.join("\n").trim();
    }
    const existing = this.input.value().trim();
    const merged = existing ? (text ? `${text}\n${existing}` : existing) : text;
    this.input.set_value(merged);
    if (restoredPics.length) {
      const seen = new Set(this.pics.map((p) => p.file));
      for (const pic of restoredPics) {
        if (!seen.has(pic.file)) { this.pics.push(pic); seen.add(pic.file); }
      }
    }
    this.saveDraft();
    cx.notify();
  }

  // 当前这个群的成员表；成员表还是别的群的（刚切群）或没加载完就返回 null。
  membersOf(grp) {
    return grp?.parent && this.groupMembersFor === grp.parent ? (this.groupMembers ?? []) : null;
  }

  pauseCodexQueue(cx, addr, paused) {
    const list = (this.pendingByAddr.get(addr) || []).filter((p) => codexItem(p) && p.status === "waiting");
    if (!list.length) return;
    for (const p of list) p.paused = paused;
    this.saveCodexOutbox();
    cx.notify();
    if (!paused) this.load(cx, true);
  }

  // 立刻打断当前正在干活的 AI（向终端发 Esc）。
  stopWorking(cx) {
    const grp = shared("hualun.group");
    const members = grp?.parent ? this.membersOf(grp) : null;
    const addrs = grp?.parent
      ? (members ?? [{ addr: grp.parent }]).map((m) => m.addr)
      : [this.shown || this.addr].filter(Boolean);
    if (!addrs.length) return;
    if (!grp?.parent && this.codexSide.has(addrs[0])) return notify({ title: "旁问尚未关闭，请在终端确认要停止的对话" });
    if (!grp?.parent) this.pauseCodexQueue(cx, addrs[0], true);
    cx.spawn(async (cx) => {
      // 只给正在干活的发 Esc：对等拍板的按 Esc 等于点了「拒绝」，对空闲的按也没意义
      const res = await Promise.all(addrs.map((a) => stopUntilIdle(cx, a)));
      const stuck = res.includes("running");
      notify({ title: stuck ? "按了停止，但它还在干活，请去终端看看" : res.includes("stopped") ? "已停止" : "没有正在干活的，不用打断",
        ...(stuck ? { level: "warning" } : {}) });
      cx.timer.after(500, (cx) => this.load(cx, true));
      cx.timer.after(1500, (cx) => this.load(cx, true));
    });
  }

  // 撤回尚在排队中/发送中的乐观消息：
  // - 本地排队（waiting）：直接移出队列放回输入框，完全不碰终端、绝不打断正在跑的上一个任务；
  // - 已发出（queued）：发 Esc 打断并放回输入框。
  recallPending(cx, queueKey, pm) {
    const wasWaiting = pm.status === "waiting";
    const wasSent = pm.status === "queued";
    pm.attempt = (pm.attempt || 0) + 1;
    this.dropPending(cx, queueKey, pm.id);
    if (wasSent && pm.addr) {
      escIfWorking(pm.addr);
      cx.timer.after(500, (cx) => this.load(cx, true));
      cx.timer.after(1500, (cx) => this.load(cx, true));
    }
    this.restoreToInput(cx, pm.displayText || pm.text, pm.pics);
    notify({ title: wasWaiting ? "已从排队撤回，上一个任务不受影响" : (wasSent ? "已打断并撤回，放回输入框了" : "已撤回，放回输入框了") });
  }

  // 兜底防死锁：若某条「已发送，等待处理」超过 15 秒仍未进真实记录，且对方已经空闲（idle/done），
  // 说明在任务切换瞬间被终端吞掉了；转为可一键「重试」，避免永久堵死后面排队的 waiting 消息。
  expireStaleQueued(addr, g) {
    const q = this.pendingByAddr.get(addr);
    if (!q || !q.length) return false;
    const effSt = stateOf(g) || noOscState(addr);
    if (busyOf(g) || effSt === "working" || asleepOf(g)) return false;
    if (effSt !== "idle" && effSt !== "done") return false;
    const now = Date.now();
    let changed = false;
    for (const p of q) {
      if (p.status === "queued" && p.queuedAt && now - p.queuedAt > 15000) {
        p.status = "failed";
        p.error = "未确认送达，请核对聊天记录后再重试";
        changed = true;
      }
    }
    if (changed) this.saveCodexOutbox();
    return changed;
  }

  // 只看记录时跟随当前聊天刷新；有消息排队后交回原有唤醒核验。
  viewTrustOnly(addr, wake) {
    return wake?.fromView && !this.pendingByAddr.get(addr)?.some(m => m.status === "waiting");
  }

  // 信任确认是启动等待的一种，直接复用唤醒的按地址计时、轮询和排队。
  async detectTrust(cx, addr, g, viewReq) {
    const wake = wakeOf(addr);
    if (viewReq != null ? wake && !this.viewTrustOnly(addr, wake) : wake?.trust) return true;
    if (g.address !== addr || !trustAgent(g)) return false;
    const card = await folderScreen(g).catch(() => null);
    if (viewReq != null && (viewReq !== this.reqId || this.shown !== addr)) return false;
    if (!card?.folder) {
      if (card && this.viewTrustOnly(addr, wake)) this.finishWake(cx, addr, wake.at);
      return false;
    }
    if (wakeOf(addr)?.at !== wake?.at || wakeOf(addr)?.trust) return Boolean(wakeOf(addr));
    const next = wake || {fromView:viewReq != null, at:Date.now(), created:g.created_ms, agent:card.agent, title:(g.title) || g.name};
    setShared("hualun.waking", {...shared("hualun.waking"), [addr]:{...next, trust:card}});
    cx.notify();
    return true;
  }

  finishWake(cx, addr, started, error, pid) {
    const current = { ...shared("hualun.waking") };
    const wake = current[addr];
    if (wake?.at !== started) return false;
    delete current[addr];
    setShared("hualun.waking", Object.keys(current).length ? current : null);
    for (const item of this.pendingByAddr.get(addr) || []) {
      if (item.status !== "waiting") continue;
      if (error) {
        item.status = "failed";
        item.trustDenied = Boolean(wake.trust);
        item.error = error;
      } else if (wake.agent === "codex" && !item.codexPid) item.codexPid = pid;
    }
    this.saveCodexOutbox();
    cx.notify();
    return true;
  }

  // 只有唤醒中的终端才额外轮询。切去其它聊天也继续；慢查询不重叠。
  pollWakes(cx) {
    const wakes = shared("hualun.waking");
    if (!wakes) return;
    if (wakes[this.shown]) cx.notify();
    const live = terminals();
    this.wakeChecks ??= new Set();
    for (const [addr, wake] of Object.entries(wakes)) {
      if (this.wakeChecks.has(addr)) continue;
      if (this.viewTrustOnly(addr, wake) && live.some(t => t.address === addr && t.state === "live")) continue;
      const started = wake.at;
      this.wakeChecks.add(addr);
      cx.spawn(async cx => {
        try {
          const exists = live.some(t => t.address === addr && t.state === "live" &&
            (!wake.created || t.created_ms === wake.created));
          let g;
          if (exists) {
            const r = await exec("hc", ["get", addr, "--json"], { timeout: 3000 });
            if (r.code !== 0) return;
            g = JSON.parse(r.stdout);
            if (wake.trust) {
              const card = wake.trust;
              if (!g.foreground?.pid) return;
              if (g.foreground.pid !== card.pid || trustAgent(g) !== card.agent ||
                  (g.foreground?.cwd || g.cwd) !== card.folder) {
                this.finishWake(cx, addr, started, "信任确认的进程或目录已变化，消息未发送");
                return;
              }
              // 拍板卡（hualun-agents）按键后只写结果；只认同一终端、进程、目录且晚于本次等待的那条。
              if (trustAnswerOf(addr, wake)?.allow === false) {
                this.finishWake(cx, addr, started, "已选择不信任这个文件夹，消息未发送");
                return;
              }
              // 卡片点了信任，或你在终端里自己点了信任：菜单消失、同一进程回到正常输入框才算。
              // 屏幕仍是菜单或加载中时，哪怕 status 空闲也不能发。
              const screen = await folderScreen(g);
              if (!screen?.input) return;
            } else if (await this.detectTrust(cx, addr, g)) return;
            if (!await this.wakeReady(addr, wake, g)) return;
          }
          // 异步核验期间可能又唤醒了其他终端，或同一地址已换了一次。
          if (Boolean(wakeOf(addr)?.trust) !== Boolean(wake.trust)) return;
          if (!this.finishWake(cx, addr, started, exists ? "" : "唤醒的终端已关闭，未发送", g?.foreground?.pid)) return;
          if (!exists) return;
          if (addr === this.shown) {
            this.asleep = this.working = false;
            this.codexTarget = wake.agent === "codex" ? { addr, pid: g.foreground.pid, session: codexSessionOf(g) } : null;
            this.isCodex = Boolean(this.codexTarget);
          }
          // 当前对话先刷新已恢复的历史，避免把以前发过的同一句误认为本次已送达。
          const hasHistory = wake.session && (!["claude", "ds"].includes(wake.agent) || g.labels?.["revive.session"]);
          if (addr === this.shown && hasHistory) this.load(cx, true);
          else this.flushWaiting(cx, addr);
        } catch { /* 短暂读不到状态，保留计时和队列。 */ }
        finally { this.wakeChecks.delete(addr); }
      });
    }
  }

  async wakeReady(addr, wake, g) {
    if (g.address !== addr || g.state !== "live" || (wake.created && g.created_ms !== wake.created) ||
        !g.foreground?.pid || shellOf(g) || busyOf(g)) return false;
    const st = stateOf(g) || noOscState(addr);
    if (wake.agent === "codex") {
      if (g.status?.app !== "codex" || !["idle", "done"].includes(st)) return false;
      if (wake.session && g.labels?.["qq.session"] && g.labels["qq.session"] !== wake.session) return false;
      return this.checkCodexTarget(addr, g.foreground.pid, !wake.session && g.turn === 0, g);
    }
    if (g.status?.app === "codex") return false;
    if (["idle", "done"].includes(st) || bgOnly(g) || retryable(g)) return true;
    if (st === "blocked") return isFalseAgyBlocked(addr, g);
    return !st && wake.agent === "ollama" && isOllamaOf(g.foreground.name, g);
  }

  // 把指定对话本地排队区（waiting）的第一条消息发出去（仅在当前无在途消息时触发）。
  flushWaiting(cx, addr, freshMsgs = null, onlySide = false) {
    if (wakeOf(addr) || this.codexSide.has(addr) || this.sideRunning.has(addr)) return;
    const q = this.pendingByAddr.get(addr);
    if (!q || !q.length) return;
    if (q.some((p) => p.status === "sending" || p.status === "queued")) return;
    const next = q.find((p) => p.status === "waiting");
    if (!next || next.paused || (onlySide && !next.waitedForSide)) return;
    if (codexItem(next) && q.slice(0, q.indexOf(next)).some((p) => p.status === "failed")) return;
    const snap = this.snapshotBase(addr, freshMsgs);
    next.baseMeCount = snap.baseMeCount;
    next.baseTail = snap.baseTail;
    next.t = nowHM();
    this.dispatchPending(cx, next, false);
  }

  // 切换到其他对话时，也替后台有本地排队消息的对话检查状态，一旦对方干完活就自动发出下一条。
  flushWaitingBg(cx) {
    const now = Date.now();
    for (const [key, q] of this.pendingByAddr.entries()) {
      if (key === this.shown || key.startsWith("grp:") || this.sideRunning.has(key) || wakeOf(key)) continue;
      if (!q.some((p) => p.status === "waiting" && !p.paused)) continue;
      if (q.some((p) => p.status === "sending" || (p.status === "queued" && (!p.queuedAt || now - p.queuedAt <= 15000)))) continue;
      cx.spawn(async (cx) => {
        try {
          const gr = await exec("hc", ["get", key, "--json"]);
          const g = JSON.parse(gr.stdout);
          if (q.some(codexItem)) {
            const waitingSide = q.find(p => p.status === "waiting")?.waitedForSide;
            if (this.sideRunning.has(key) || g.status?.app !== "codex" || !g.foreground?.pid ||
                !(["idle", "done"].includes(stateOf(g)) || (waitingSide && stateOf(g) === "working"))) return;
            if (stateOf(g) === "working" && !this.codexSide.has(key)) return;
            if (!await this.checkCodexTarget(key, g.foreground.pid, false, g)) return;
            if (stateOf(g) === "working") return this.flushWaiting(cx, key, null, true);
            if (q.some((p) => p.status === "queued" || p.status === "failed")) {
              const script = `${home()}/.config/herdr-app/mods/hualun-chat/bin/talk.py`;
              const result = await readTranscript(script, "codex", String(g.foreground.pid), g.cwd || "", String(g.created_ms || 0));
              if (result.code !== 0) return;
              const data = JSON.parse(result.stdout);
              if (data.sideOpen !== false) return;
              this.reconcilePending(key, data.msgs);
            }
          }
          if (this.expireStaleQueued(key, g)) cx.notify();
          // 睡着了 / 正等拍板时不自动发，继续排着
          const bgSt = stateOf(g) || noOscState(key);
          const bgBusy = (busyOf(g) && !(await agyBgOrIdle(key, g))?.idle) || bgSt === "working" && !bgOnly(g) && !isAgyOf(g);
          if (!bgBusy && !asleepOf(g) && (bgSt !== "blocked" || retryable(g) || await isFalseAgyBlocked(key, g))) this.flushWaiting(cx, key);
        } catch {}
      });
    }
  }

  // 撤回刚发出的最后一条消息：发 Esc 打断 AI，并把原文放回输入框以便修改重发。
  recallSent(cx, addr, m) {
    if (!addr || !m) return;
    const wasWorking = this.working;
    this.recalledKeys.add(`${addr}\u0000${meSig(m)}`);
    if (wasWorking) escIfWorking(addr);
    this.restoreToInput(cx, m.text, null);
    notify({ title: wasWorking ? "已打断并撤回，放回输入框了" : "已放回输入框，改完可直接重发" });
    cx.timer.after(500, (cx) => this.load(cx, true));
    cx.timer.after(1500, (cx) => this.load(cx, true));
  }

  snapshotBase(addr, freshMsgs = null) {
    const targetMsgs = freshMsgs || (addr === this.shown ? this.msgs : (this.cache.get(addr)?.msgs || []));
    const realMe = targetMsgs.filter((m) => m.who === "me");
    return { baseMeCount: realMe.length, baseTail: realMe.slice(-5).map(meSig) };
  }

  dispatchPending(cx, item, isRetry = false) {
    // 新消息和手动「插队发」允许在工作中补充。自动出队时若又忙起来，继续等空闲。
    const autoFlush = item.status === "waiting" && !isRetry;
    if ((item.queueKey === item.addr && wakeOf(item.addr)) || this.codexSide.has(item.addr) || this.sideRunning.has(item.addr)) {
      item.status = "waiting";
      this.saveCodexOutbox();
      cx.notify();
      return;
    }
    if (isRetry && item.status === "sending") return;
    if (codexItem(item) && (this.pendingByAddr.get(item.queueKey) || []).some((p) =>
      p !== item && (p.status === "sending" || p.status === "queued" || (p.id < item.id && p.status === "failed")))) {
      return notify({ title: "请先核对前一条消息的发送结果" });
    }
    if (isRetry) {
      const snap = this.snapshotBase(item.queueKey || item.addr);
      item.baseMeCount = snap.baseMeCount;
      item.baseTail = snap.baseTail;
      item.t = nowHM();
    }
    const attempt = (item.attempt = (item.attempt || 0) + 1);
    item.status = !codexItem(item) && this.working && item.addr === this.addr ? "queued" : "sending";
    item.error = "";
    item.paused = false;
    item.cardWait = false;
    item.targetWait = false;
    item.trustDenied = false;
    this.saveCodexOutbox();
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        // 若目标终端刚重启恢复、尚未就绪（status 为 null），先最多等 4 秒等其完成初始化再贴入，避免输入被吞。
        let baseTurn = null;
        let baseStatusMs = null;
        let lastG = null;
        for (let w = 0; w < 8; w++) {
          if (item.attempt !== attempt) return;
          try {
            const gr = await exec("hc", ["get", item.addr, "--json"]);
            if (gr.code !== 0) throw new Error(gr.stderr || gr.stdout || "not_found");
            const g = JSON.parse(gr.stdout);
            lastG = g;
            // 用户可能比第一次界面轮询更快按下发送。先读菜单，不能把正文贴入权限选择。
            if (item.queueKey === item.addr && (wakeOf(item.addr) ||
                ((w === 0 || g.status != null || w === 7) && await this.detectTrust(cx, item.addr, g)))) {
              if (item.attempt !== attempt) return;
              item.status = "waiting";
              item.isCodexTarget = wakeOf(item.addr)?.agent === "codex";
              this.saveCodexOutbox();
              cx.notify();
              return;
            }
            if (typeof g.turn === "number") baseTurn = g.turn;
            if (typeof g.status_ms === "number") baseStatusMs = g.status_ms;
            if (g.status != null) break;
            if (isCodebuddyOf("", g) || isDoubaoOf("", g)) {
              // CodeBuddy / 豆包 不报 status：看屏幕是否已出现输入框，就绪即发，刚启动最多等 15 秒避免首句被吞。
              const readyRe = isDoubaoOf("", g) ? /❯\s|Ask Doubao/i : /(?:^|\n)>\s|for shortcuts/i;
              const rd = await exec("hc", ["read", item.addr]).catch(() => null);
              if (rd?.code === 0 && readyRe.test(rd.stdout || "")) break;
              if (w === 7) {
                for (let cw = 0; cw < 22; cw++) {
                  if (item.attempt !== attempt) return;
                  await new Promise((res) => cx.timer.after(500, () => res()));
                  const rd2 = await exec("hc", ["read", item.addr]).catch(() => null);
                  if (rd2?.code === 0 && readyRe.test(rd2.stdout || "")) break;
                }
              }
            }
          } catch (e) { if (/not_found|no terminal/i.test(String(e?.message ?? e))) throw e; break; }
          await new Promise((res) => cx.timer.after(500, () => res()));
        }
        if (item.attempt !== attempt) return;
        // 等了 4 秒前台还是裸 shell：它已经睡了（/exit 了），绝不能把字打进 zsh 当命令执行
        if (lastG && asleepOf(lastG)) throw new Error("__asleep__");
        // 它正弹着拍板卡等你选：这时打字会被拦下。不算失败、不让点「重试」，转成排队，拍完板自动发（flushWaiting 会在不再 blocked 时发出）
        const falseBlocked = Boolean(lastG && await isFalseAgyBlocked(item.addr, lastG));
        let effSt = (lastG ? stateOf(lastG) : "") || noOscState(item.addr);
        if (lastG && effSt === "blocked" && !retryable(lastG) && !falseBlocked) throw new Error("__card__");
        if (item.attempt !== attempt) return;
        const codex = codexItem(item) || (item.queueKey === item.addr && lastG?.status?.app === "codex");
        const identity = codex && item.queueKey === item.addr && asksCodexModel(item.displayText || item.text) ? {} : null;
        if (codex) {
          const checked = lastG;
          const app = checked?.status?.app;
          const pid = app === "codex" && checked.foreground?.pid;
          const session = checked && codexSessionOf(checked);
          if ((app && app !== "codex") || (checked?.state && checked.state !== "live") ||
              (item.codexPid && pid && item.codexPid !== pid) ||
              (item.codexSession && session && item.codexSession !== session))
            throw new Error("Codex 会话已变化，请核对目标");
          if (pid) item.codexPid = pid;
          if (session) item.codexSession = session;
          const ready = Boolean(pid && (!item.codexSession || session)) &&
            await this.checkCodexTarget(item.addr, pid, checked.turn === 0, checked, identity);
          if (item.attempt !== attempt) return;
          // 主线等拍板时仍显示 working。只恢复被旁问拦住的普通消息，先重新核实主线确实有待答问题。
          let waitingForAnswer = false;
          if (ready && autoFlush && item.waitedForSide && effSt === "working") {
            const check = await exec("python3", [`${home()}/.config/herdr-app/mods/hualun-chat/bin/talk.py`, "codex-question", String(pid)], {timeout:6000});
            if (item.attempt !== attempt) return;
            const q = check.code === 0 && JSON.parse(check.stdout || "null");
            waitingForAnswer = Boolean(q?.id && !q.sideOpen);
          }
          if (ready) {
            const latest = await exec("hc", ["get", item.addr, "--json"]);
            if (latest.code !== 0) throw new Error("Codex 会话已变化，请核对目标");
            lastG = JSON.parse(latest.stdout);
            if (item.attempt !== attempt) return;
            if (lastG.foreground?.pid !== item.codexPid || lastG.status?.app !== "codex" ||
                lastG.address !== checked.address || lastG.state !== checked.state ||
                ["qq.agent","qq.pid","qq.session"].some(k=>lastG.labels?.[k]!==checked.labels?.[k]))
              throw new Error("Codex 会话已变化，请核对目标");
            effSt = stateOf(lastG);
          }
          if (!ready || this.codexSide.has(item.addr) || this.sideRunning.has(item.addr) || (effSt === "working" && autoFlush && !waitingForAnswer)) {
            item.status = "waiting";
            item.targetWait = !ready && !this.codexSide.has(item.addr) && !this.sideRunning.has(item.addr);
            this.saveCodexOutbox();
            cx.notify();
            return;
          }
          if (!["idle", "done", "working"].includes(effSt)) throw new Error("Codex 尚未就绪");
          this.saveCodexOutbox();
        }
        const wasError = Boolean(lastG && erroredOf(lastG));
        const r = await exec("hc", ["send", ...(lastG && (retryable(lastG) || falseBlocked) ? ["--force"] : []), item.addr, identity ? codexModelMessage(item.text, identity, lastG) : item.text]);
        if (r.code !== 0) throw new Error(r.stderr || "发送失败");
        if (item.attempt !== attempt) return;
        if (item.status === "sending" || item.codexPid) {
          item.status = "queued";
          item.queuedAt = Date.now();
          this.saveCodexOutbox();
        }
        if (String(item.queueKey || "").startsWith("grp:") && item.queueKey !== `grp:${item.addr}`) {
          this.dropPending(cx, item.queueKey, item.id);
          return;
        }
        cx.notify();
        // Antigravity(agy) TUI 偶尔会吞掉 bracketed paste 紧跟的回车（尤其在配额重置/error 状态下）：
        // 350ms（以及若仍在 error/idle 则 1200ms）后检查：
        // - 若为 idle 直接补敲一次 Enter；
        // - 若停在 error 且 status_ms 没推进，先确认终端底部输入框确实留着刚发的字，再补敲 Enter 激活（输入框已空则不乱敲）。
        if (item.isAgyTarget) {
          const headKey = String(item.text ?? "").replace(/\s+/g, "").slice(0, 12);
          let nudged = false;
          const tryNudgeEnter = async () => {
            if (nudged || item.attempt !== attempt) return;
            try {
              const gr = await exec("hc", ["get", item.addr, "--json"]);
              const g = JSON.parse(gr.stdout);
              const st = stateOf(g);
              if (st === "working") { nudged = true; return; }
              const progressed = (typeof baseTurn === "number" && typeof g.turn === "number" && g.turn > baseTurn)
                || (typeof baseStatusMs === "number" && typeof g.status_ms === "number" && g.status_ms > baseStatusMs);
              if (progressed) { nudged = true; return; }
              if (st === "idle") {
                nudged = true;
                await exec("hc", ["keys", item.addr, "enter"]);
                return;
              }
              if (wasError && st === "error" && headKey) {
                const rd = await exec("hc", ["read", item.addr]).catch(() => null);
                const tail = String(rd?.stdout || "").split("\n").slice(-6).join("").replace(/\s+/g, "");
                if (tail.includes(headKey)) {
                  nudged = true;
                  await exec("hc", ["keys", item.addr, "enter"]);
                }
              }
            } catch {}
          };
          cx.timer.after(350, (cx) => cx.spawn(tryNudgeEnter));
          if (wasError) cx.timer.after(1200, (cx) => cx.spawn(tryNudgeEnter));
        }
        cx.timer.after(700, (cx) => this.load(cx, true));
        cx.timer.after(1800, (cx) => this.load(cx, true));
        // 12 秒看门狗：若消息仍未写入真实记录，且对方既没在忙（working）也没进入新一轮（turn 未增加），说明被终端吞掉了，转为可一键「重试」。
        cx.timer.after(12000, (cx) => {
          // 群聊里的气泡存在 grp:群主 这个 key 下，要按 queueKey 找
          const q = this.pendingByAddr.get(item.queueKey || item.addr) || [];
          const still = q.find((p) => p.id === item.id);
          if (!still || still.attempt !== attempt || still.status === "failed") return;
          cx.spawn(async (cx) => {
            try {
              const gr = await exec("hc", ["get", item.addr, "--json"]);
              const g = JSON.parse(gr.stdout);
              const st = String(g.status?.state ?? g.status ?? "").toLowerCase();
              if (st === "working") return;
              const turnAdvanced = typeof baseTurn === "number" && typeof g.turn === "number" && g.turn > baseTurn;
              const statusAdvanced = typeof baseStatusMs === "number" && typeof g.status_ms === "number" && g.status_ms > baseStatusMs;
              if (turnAdvanced || statusAdvanced) {
                if (item.addr === this.shown) this.load(cx, true);
                return;
              }
              // 发之前它就停在报错上、现在还是报错：多半是收到了、马上又报错（Gemini 额度没恢复时就这样，轮次和状态时间都不动）。
              // 看一眼屏幕底部有没有这句话：有就说清是「它又报错了」，别误报成「没收到」
              if (wasError && st === "error") {
                const head = String(item.text ?? "").replace(/\s+/g, "").slice(0, 12);
                let seen = false;
                try { seen = Boolean(head) && String((await exec("hc", ["read", item.addr])).stdout || "").split("\n").slice(-40).join("").replace(/\s+/g, "").includes(head); } catch {}
                if (seen) {
                  const q3 = this.pendingByAddr.get(item.queueKey || item.addr) || [];
                  const s3 = q3.find((p) => p.id === item.id);
                  if (!s3 || s3.attempt !== attempt || s3.status === "failed") return;
                  s3.status = "failed";
                  s3.error = "它收到了，但又报错了（多半额度还没恢复），等它恢复了点「重试」";
                  s3.errRaw = String(g.status?.msg ?? "").slice(0, 300);
                  cx.notify();
                  return;
                }
              }
            } catch {}
            const q2 = this.pendingByAddr.get(item.queueKey || item.addr) || [];
            const still2 = q2.find((p) => p.id === item.id);
            if (!still2 || still2.attempt !== attempt || still2.status === "failed") return;
            still2.status = "failed";
            still2.error = "未确认送达，请核对聊天记录后再重试";
            this.saveCodexOutbox();
            cx.notify();
          });
        });
      } catch (e) {
        const raw = String(e?.message ?? e);
        if (item.attempt === attempt && (raw === "__card__" || /blocked|answer its dialog|refused/i.test(raw))) {
          item.status = "waiting";
          item.cardWait = true;
          this.saveCodexOutbox();
          cx.notify();
          return;
        }
        item.status = "failed";
        // 报错一律给人话，原文只放进悬停提示，不糊屏幕上
        item.error = raw === "__asleep__" ? ASLEEP : raw === "Codex 会话已变化，请核对目标" ? raw : hcErr(raw);
        item.errRaw = raw === "__asleep__" ? "" : raw.slice(0, 300);
        this.saveCodexOutbox();
        notify({ title: "没发出去", body: item.error, level: "warning" });
        cx.notify();
      }
    });
  }

  // /btw：不排队、不打断，直接贴进终端；每秒读一次屏幕，等小框答完把回答抓回来，再按 Esc 关掉小框。
  // kind：claude（含 DeepSeek）和 agy（Gemini）用 CLI 自带的 /btw 小框；pi 没有 /btw，交给 talk.py 分叉会话后台问。
  async checkCodexTarget(addr, pid, firstTurn = false, terminal = null, identity = null) {
    if (this.sideRunning.has(addr) || !pid) return false;
    if (isWin()) return !this.codexSide.has(addr);
    if (terminal && (terminal.address !== addr || terminal.state !== "live" ||
        terminal.status?.app !== "codex" || terminal.foreground?.pid !== pid)) return false;
    try {
      const script = `${home()}/.config/herdr-app/mods/hualun-chat/bin/talk.py`;
      const labels = terminal?.labels || {};
      const tagged = !!(labels["qq.session"] || labels["qq.pid"]);
      const status = stateOf(terminal);
      const hint = [];
      if (["idle","done","working"].includes(status) && !this.codexSide.has(addr)) {
        if (tagged && labels["qq.agent"] === "codex")
          hint.push(String(labels["qq.session"] || ""), String(labels["qq.pid"] || ""));
        else if (!tagged && !labels["qq.agent"] && terminal.foreground.argv?.length)
          hint.push("", "", String(terminal.foreground.cwd ?? terminal.cwd ?? ""), String(terminal.created_ms ?? 0), sessionArgv(terminal));
      }
      const r = await exec("python3", [script, identity ? "codex-target-model" : "codex-target", String(pid), ...hint], { timeout: 6000 });
      const result = JSON.parse(r.stdout);
      if (r.code !== 0 || this.sideRunning.has(addr)) return false;
      if (identity && result.ready) identity.model = result.model;
      if (result.sideOpen) this.codexSide.add(addr);
      else if (result.ready && !result.fromLabel) this.codexSide.delete(addr);
      if (this.codexSide.has(addr) || (result.fromLabel && !hint.length)) return false;
      if (result.fromLabel) {
        // 后台服务的文件列表无法说明键盘焦点；只允许向可见的主输入框插话。
        const rd = await exec("hc", ["read", addr, "--lines", "0"], {timeout:3000});
        const tail = (rd.stdout || "").trimEnd().split("\n").slice(-10);
        if (rd.code !== 0 || (status === "working" && !tail.some(l => /^\s*›(?:\s|$)/.test(l))) ||
            tail.some(l => /Ask a follow-up question|Side from main thread|⌃c to archive|│.*(?:›|\? for shortcuts)/i.test(l))) return false;
      }
      return result.ready === true || (firstTurn && status !== "working" && !tagged && result.empty === true);
    } catch { return false; }
  }

  closeCodexSide(cx, target) {
    const {addr, pid, id} = target;
    if (addr !== this.shown || !pid || !id || this.sideTarget?.id !== id || this.sideTarget.pid !== pid ||
        !this.codexSide.has(addr) || this.sideRunning.has(addr)) return;
    this.sideRunning.add(addr);
    cx.notify();
    cx.spawn(async cx => {
      try {
        const script = `${home()}/.config/herdr-app/mods/hualun-chat/bin/talk.py`;
        const r = await exec("python3", [script, "close-codex-side", addr, String(pid), id], {timeout:30000});
        const result = JSON.parse(r.stdout);
        if (r.code !== 0 || !result.ok) return notify({title:result.error || "未确认旁问已关闭",level:"warning"});
        this.codexSide.delete(addr);
        if (this.sideTarget?.id === id) this.sideTarget = null;
      } catch {
        notify({title:"未确认旁问已关闭，请查看终端",level:"warning"});
      } finally {
        this.sideRunning.delete(addr);
        // 先重读主线和最新消息，再由原队列重新核对目标、按序发送。
        if (this.shown === addr) this.load(cx, true);
        else this.flushWaitingBg(cx);
        cx.notify();
      }
    });
  }

  askBtw(cx, addr, q, kind = "claude") {
    let submitted = false, sidePid = null;
    const lite = kind === "lite-codex";
    const model = this.codexUsage?.addr === addr ? this.codexUsage.model || "" : "";
    const item = { q, a: "", t: nowHM(), status: "asking" };
    this.btwByAddr.set(addr, item);
    if (kind === "codex") {
      this.codexSide.add(addr);
      this.sideRunning.add(addr);
    }
    this.pinBottom(cx);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        if (lite) {
          const script = `${home()}/.config/herdr-app/mods/hualun-chat/bin/talk.py`;
          const r = await exec("python3", [script, "lite-codex", model, q], { timeout: 125000 });
          const result = JSON.parse(r.stdout || "{}");
          if (!result.ok) throw new Error(result.error || "顺便问失败，未转发到主对话");
          item.a = result.text;
          item.status = "done";
          if (this.shown === addr && this.btwByAddr.get(addr) === item) this.pinBottom(cx);
          cx.notify();
          return;
        }
        // Bot 正弹着选择题卡片等用户点时，打字会被当成回答卡片，hc 会拦下；先查一下，给句人话
        const waitingCard = "它正弹着选择题卡片等你拍板，先把卡片点完再顺便问";
        let g = null;
        try {
          g = JSON.parse((await exec("hc", ["get", addr, "--json"])).stdout);
          if (kind !== "pi" && String(g.status?.state ?? "") === "blocked" && !retryable(g) && !(await isFalseAgyBlocked(addr, g))) throw new Error(waitingCard);
          if (kind !== "pi" && asleepOf(g)) throw new Error(ASLEEP);
        } catch (e) { if ([waitingCard, ASLEEP].includes(String(e?.message))) throw e; }
        if (kind === "codex") {
          if (!g?.foreground?.pid || g.status?.app !== "codex") throw new Error("请先打开 Codex 主对话");
          const script = `${home()}/.config/herdr-app/mods/hualun-chat/bin/talk.py`;
          sidePid = g.foreground.pid;
          submitted = true;
          const r = await exec("python3", [script, "btw-codex", addr, String(g.foreground.pid), q], { timeout: 125000 });
          const result = JSON.parse(r.stdout || "{}");
          if (result.submitted === false) submitted = false;
          if (!result.ok) throw new Error(result.error || "未确认旁问结果，请查看终端");
          item.a = result.text;
          item.status = "done";
          if (result.warning) notify({ title: result.warning, level: "warning" });
          else this.codexSide.delete(addr);
          if (this.shown === addr) this.pinBottom(cx);
          return;
        }
        if (kind === "pi") {
          // 不往终端里打字：分叉一份会话到临时目录问完就删，主线照常干活
          const script = `${home()}/.config/herdr-app/mods/hualun-chat/bin/talk.py`;
          const r = await exec("python3", [script, "btw-pi", String(g?.foreground?.pid ?? g?.pid ?? ""), String(g?.foreground?.cwd ?? g?.cwd ?? ""),
            String(g?.created_ms ?? 0), JSON.stringify([g?.foreground?.argv ?? [], g?.argv ?? []]),
            g?.labels?.["qq.agent"] === "pi" ? String(g?.labels?.["qq.session"] ?? "") : "", q]);
          if (this.btwByAddr.get(addr) !== item) return;
          let res = null;
          try { res = JSON.parse(r.stdout); } catch {}
          if (!res?.ok) throw new Error(res?.error || "没答出来，去终端里看看");
          item.a = res.text;
          item.status = "done";
          this.pinBottom(cx);
          cx.notify();
          return;
        }
        const agy = kind === "agy";
        const r = await exec("hc", ["send", ...(await forceIfRetry(addr)), addr, `/btw ${q}`]);
        if (r.code !== 0) throw new Error(/blocked|dialog/.test(`${r.stderr}${r.stdout}`) ? waitingCard : "没发出去，去终端里看看");
        let expanded = false;
        for (let k = 0; k < 120; k++) {
          await new Promise((res) => cx.timer.after(1000, () => res()));
          if (this.btwByAddr.get(addr) !== item) return;
          const rd = await exec("hc", ["read", addr]);
          const got = agy ? parseBtwAgy(rd.stdout, q) : parseBtw(rd.stdout, q);
          // Gemini 回答长了会折起来：按一次 Tab 展开，下一秒再抓
          if (got?.expand && !expanded) { expanded = true; await exec("hc", ["keys", addr, "tab"]); continue; }
          if (got?.done) {
            item.a = got.text || "（没抓到回答内容，去终端里看看）";
            item.status = "done";
            this.pinBottom(cx);
            cx.notify();
            // 小框还开着才按 Esc，免得误按到正在干活的 Bot 身上把它打断
            const rd2 = await exec("hc", ["read", addr]);
            if ((agy ? /┃.*to dismiss/ : /Esc to close/).test(String(rd2.stdout || "").split("\n").slice(-30).join("\n"))) await exec("hc", ["keys", addr, "esc"]);
            return;
          }
        }
        item.status = "failed";
        item.a = "等了两分钟没等到回答，去终端里看看";
        cx.notify();
      } catch (e) {
        item.status = "failed";
        item.a = String(e?.message ?? e).slice(0, 120);
        cx.notify();
      } finally {
        if (kind === "codex") {
          this.sideRunning.delete(addr);
          if (!submitted) this.codexSide.delete(addr);
          else if (this.codexSide.has(addr)) await this.checkCodexTarget(addr, sidePid);
          if (this.shown === addr) this.load(cx, true);
          cx.notify();
        }
      }
    });
  }

  // 一键压缩上下文（/compact）：覆盖 Claude / DeepSeek / Gemini(agy) / Codex / Pi；Ollama 无此命令则友好拦截。
  compact(cx, focus = "") {
    const grp = shared("hualun.group");
    let targetAddr = "";
    let targetLabel = "";
    if (grp?.parent) {
      const members = this.membersOf(grp);
      if (!members || !members.length) return notify({ title: "群成员还在加载，等一两秒再试", level: "warning" });
      const host = members.find((m) => m.isParent) || members[0];
      targetAddr = host?.addr || grp.parent;
      targetLabel = host?.name || this.title || "群主";
      const atM = /^@([^\s]+)/.exec(this.input.value().trim());
      if (atM) {
        const hit = members.find((m) => m.name.toLowerCase() === atM[1].toLowerCase() || m.addr.toLowerCase() === atM[1].toLowerCase());
        if (hit) {
          targetAddr = hit.addr;
          targetLabel = hit.name;
        }
      }
    } else {
      targetAddr = this.addr || this.target() || "";
      targetLabel = this.title || "";
    }
    if (!targetAddr) return notify({ title: "先选中一个对话再压缩上下文", level: "warning" });
    if (this.codexSide.has(targetAddr)) return notify({ title: "请等旁问结束再压缩" });
    if (this.compactingByAddr.has(targetAddr)) return notify({ title: "正在压缩上下文，请稍候" });
    this.compactingByAddr.set(targetAddr, { at: Date.now() });
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        let g;
        try {
          const gr = await exec("hc", ["get", targetAddr, "--json"]);
          if (gr.code !== 0) throw new Error(hcErr(gr.stderr || gr.stdout));
          g = currentChatTerm(JSON.parse(gr.stdout));
        } catch (e) {
          throw new Error(String(e?.message ?? "这个对话已经关了"));
        }
        if (g.state && g.state !== "live") throw new Error("这个对话已经关了");
        if (asleepOf(g)) throw new Error(ASLEEP);
        const falseBlocked = await isFalseAgyBlocked(targetAddr, g);
        if (stateOf(g) === "blocked" && !retryable(g) && !falseBlocked) throw new Error("它正等你在卡片里拍板，先把卡片点完再压缩");
        if (busyOf(g) && !(await agyBgOrIdle(targetAddr, g))?.idle) throw new Error("它还在干活，等这轮停下来再压缩");
        const app = String(g.status?.app ?? g.foreground?.name ?? "").toLowerCase();
        if (isOllamaOf(app, g)) {
          notify({ title: "本地模型不支持压缩上下文", body: "本地对话可用 /clear 新开一轮，不支持 /compact", level: "warning" });
          return;
        }
        const isAgy = providerOf(g) === "agy";
        const codex = app === "codex";
        const markers = (text) => String(text || "").split("\n").slice(-20).map((line) => line.trim())
          .filter((line) => /context (?:was |has been )?compacted|compacted (?:the )?(?:conversation|context)|上下文已压缩|已压缩上下文|nothing to compact|too short to compact|no messages to compact|compact(?:ion|ing)?[^\n]{0,45}(?:failed|error|cancelled|canceled)|(?:error|failed)[^\n]{0,45}compact|压缩失败/i.test(line));
        let previous = null;
        if (codex) {
          const rd = await exec("hc", ["read", targetAddr]);
          if (rd.code === 0) previous = markers(rd.stdout);
        }
        const beforeTurn = typeof g.turn === "number" ? g.turn : null;
        const beforeStatusMs = typeof g.status_ms === "number" ? g.status_ms : null;
        const beforeCtx = this.ctxOf(targetAddr, cx);
        const extra = String(focus || "").trim();
        const cmd = extra ? `/compact ${extra}` : "/compact";
        const r = await exec("hc", ["send", ...((retryable(g) || falseBlocked) ? ["--force"] : []), targetAddr, cmd]);
        if (r.code !== 0) throw new Error(hcErr(r.stderr || r.stdout));
        notify({ title: "正在压缩上下文…", body: targetLabel });

        await new Promise((res) => cx.timer.after(400, () => res()));
        try {
          const gr400 = await exec("hc", ["get", targetAddr, "--json"]);
          const g400 = JSON.parse(gr400.stdout);
          const sameState = (beforeTurn == null || g400.turn === beforeTurn) && (beforeStatusMs == null || g400.status_ms === beforeStatusMs);
          if (!codex && stateOf(g400) === "idle" && sameState) {
            if (isAgy) {
              await exec("hc", ["keys", targetAddr, "enter"]);
            } else {
              const rd0 = await exec("hc", ["read", targetAddr]);
              const tail0 = String(rd0.stdout || "").split("\n").slice(-15).join("\n");
              if (/\/compact/i.test(tail0) && !/(Compacting|Compacted|Nothing to compact)/i.test(tail0)) {
                await exec("hc", ["keys", targetAddr, "enter"]);
              }
            }
          }
        } catch {}

        let sawWorking = false;
        for (let i = 0; i < 60; i++) {
          await new Promise((res) => cx.timer.after(1500, () => res()));
          let g2;
          try {
            const gr2 = await exec("hc", ["get", targetAddr, "--json"]);
            if (gr2.code !== 0) break;
            g2 = JSON.parse(gr2.stdout);
          } catch { break; }
          if (busyOf(g2)) {
            sawWorking = true;
            continue;
          }
          let tail = "";
          try {
            const rd = await exec("hc", ["read", targetAddr]);
            tail = String(rd.stdout || "").split("\n").slice(-20).join("\n");
          } catch {}
          if (/(Compacting|Summarizing conversation)/i.test(tail) && !/(Compacted|summarized|cancelled|canceled|failed|error)/i.test(tail)) {
            sawWorking = true;
            continue;
          }
          if (codex) {
            // 状态变化也可能是取消、报错或其他任务。仅认本次新增的压缩结果。
            const prior = [...(previous ?? [])];
            const fresh = markers(tail).filter((line) => {
              const idx = prior.indexOf(line);
              if (idx < 0) return true;
              prior.splice(idx, 1);
              return false;
            });
            tail = previous ? fresh.at(-1) || "" : "";
            if (stateOf(g2) === "error" || /failed|error|cancelled|canceled|压缩失败/i.test(tail)) {
              notify({ title: "压缩失败或已取消", body: "可在终端查看原因", level: "warning" });
              return;
            }
            if (!tail) {
              if (i < 9) continue;
              this.load(cx, true);
              notify({ title: "未确认压缩结果", body: "请在终端核对，未重复发送" });
              return;
            }
          }
          const doneText = codex || /(Context compacted|\bCompacted\b|compacted conversation|summarized \d+|已压缩|Nothing to compact|too short to compact|No messages to compact)/i.test(tail);
          const changed = (beforeTurn != null && typeof g2.turn === "number" && g2.turn > beforeTurn)
            || (beforeStatusMs != null && typeof g2.status_ms === "number" && g2.status_ms > beforeStatusMs);
          if (sawWorking || doneText || (i >= 2 && changed)) {
            await new Promise((res) => cx.timer.after(500, () => res()));
            this.ctxCache?.clear();
            this.load(cx, true);
            await new Promise((res) => cx.timer.after(700, () => res()));
            const afterCtx = this.ctxOf(targetAddr, cx);
            if (stateOf(g2) === "error") {
              notify({ title: "压缩上下文失败", body: "去终端里看看具体报错", level: "warning" });
            } else if (/(Nothing to compact|too short to compact|No messages to compact)/i.test(tail)) {
              notify({ title: "当前对话还很短，不用压缩", body: targetLabel });
            } else {
              const pctNote = (beforeCtx != null && afterCtx != null && beforeCtx !== afterCtx)
                ? `（${beforeCtx}% → ${afterCtx}%）`
                : (afterCtx != null ? `（当前 ${afterCtx}%）` : "");
              notify({ title: `上下文已压缩${pctNote}`, body: targetLabel });
            }
            return;
          }
          if (i >= 9 && !sawWorking) {
            this.ctxCache?.clear();
            this.load(cx, true);
            notify({ title: "已发送 /compact", body: "可点右下「终端」看结果" });
            return;
          }
        }
        notify({ title: "压缩耗时较长，仍在后台运行", body: "可点右下「终端」查看进度", level: "warning" });
      } catch (e) {
        notify({ title: "没能压缩上下文", body: String(e?.message ?? e).slice(0, 120), level: "warning" });
      } finally {
        this.compactingByAddr.delete(targetAddr);
        cx.notify();
      }
    });
  }

  // 读好友名单（一分钟内用缓存），按昵称 / 标签页名 / 标题找这个对话是哪个 Bot
  async botNameOf(g) {
    if (!this.friendsAt || Date.now() - this.friendsAt > 60000) {
      try { this.friendList = JSON.parse(await dread(`friends.json`)).friends ?? []; } catch { this.friendList = this.friendList ?? []; }
      this.friendsAt = Date.now();
    }
    const tab = spaces().flatMap((x) => x.tabs).find((tb) => tb.id === g.labels?.["herdr.tab"]);
    const cands = [g.labels?.["qq.nick"], tab?.named ? tab.name : "", g.title, g.name].map((x) => String(x || "").trim()).filter(Boolean);
    // 好友改过名（换了前缀）时整名对不上，就比「·」后面的核心名，去掉 ★ 丶 灬 这类装饰符号
    const core = (x) => String(x).split("·").pop().replace(/[^\p{L}\p{N}]/gu, "").replace(/[丶灬ゞヤ]/g, "");
    const list = this.friendList ?? [];
    const hit = list.find((f) => f?.name && cands.some((c) => c === f.name || c.includes(f.name)))
      || list.find((f) => f?.name && core(f.name).length >= 3 && cands.some((c) => core(c) === core(f.name)));
    this.curFriend = hit || null;
    if (!hit) return "";
    // 同一个 Bot 开了好几个时标签名是「2号·Bot本名」，保留编号好区分；本名部分用好友名单里的现名
    const num = /^\s*(\d+\s*号)\s*·/.exec(tab?.named ? tab.name : "")?.[1];
    return num ? `${num.replace(/\s+/g, "")}·${hit.name}` : hit.name;
  }

  send(cx, raw) {
    const grp = shared("hualun.group");
    let text = (raw ?? this.input.value()).trim();
    const usePics = raw == null && this.pics.length > 0;
    if ((!text && !usePics) || (!grp?.parent && !this.addr)) return;
    if (!grp?.parent && /^(\/btw(\s|$)|顺便问[：:\s])/.test(text)) {
      if (this.isHarness) return notify({title:"本地 Harness 暂不支持顺便问",level:"warning"});
      const q = text.replace(/^(\/btw|顺便问)[：:\s]*/, "").trim();
      if (!q) return notify({ title: "在「顺便问：」后面写上要问的话", level: "warning" });
      const lite = this.isCodex && !text.startsWith("/btw");
      if (this.isCodex && this.btwByAddr.get(this.addr)?.status === "asking") return notify({title:"请等上一问结束",level:"warning"});
      if (this.isCodebuddy || this.isDoubao) return notify({ title: "当前模型暂不支持顺便问", level: "warning" });
      if (this.isCodex && (isWin() || usePics || this.codexSide.has(this.addr) || this.compactingByAddr.has(this.addr))) {
        return notify({ title: isWin() ? "当前系统暂不支持 Codex 旁问" : usePics ? "顺便问只支持文字" : "请等压缩或上一个旁问结束", level: "warning" });
      }
      if (raw == null) { this.input.set_value(""); this.saveDraft(); }
      this.askBtw(cx, this.addr, q, lite ? "lite-codex" : this.isCodex ? "codex" : this.isAgy ? "agy" : this.isPi ? "pi" : "claude");
      return;
    }
    if (/^\/compact(\s|$)/i.test(text)) {
      const focus = text.replace(/^\/compact\s*/i, "").trim();
      if (raw == null) { this.input.set_value(""); this.saveDraft(); }
      this.compact(cx, focus);
      return;
    }
    let to = grp?.parent || this.addr;
    let isAgyTarget = Boolean(this.isAgy);
    let targetLabel = "";
    if (grp?.parent) {
      // 成员表必须是「当前这个群」的；切群后、刚打开群还没加载完时不发，输入框也不清空，免得发错群或丢消息
      const members = this.membersOf(grp);
      if (!members || !members.length) return notify({ title: "群成员还在加载，等一两秒再发", level: "warning" });
      // 自由探讨群：不点 @ 直接说话也发给全体（大哥 2026-12-03 定）；主持人群照旧只发群主
      if (this.groupMode === "free" && !text.startsWith("@")) text = `@全体成员 ${text}`;
      // 支持 @全体成员：一键广播给群里全部 Agent！
      if (/^@全体成员\b/.test(text)) {
        const body = text.replace(/^@全体成员\s*/, "").trim();
        if (!body && !usePics) return notify({ title: "请在 @全体成员 后面写要说的话", level: "warning" });
        const finalMsg = usePics ? [body, ...this.pics.map((p) => `[${p.kind || "图片"}] ${p.file}`)].filter(Boolean).join("\n") : body;
        if (usePics) { this.pics = []; this.previewPic = null; this.saveDraft(); }
        if (raw == null) { this.input.set_value(""); this.saveDraft(); }
        cx.spawn(async (cx) => {
          let ok = 0;
          const fails = [];   // [名字：原因]
          for (const m of members) {
            try {
              const why = await whyCantSend(m.addr);
              if (why) { fails.push(`${m.name}：${why}`); continue; }
              const r = await exec("hc", ["send", ...(await forceIfRetry(m.addr)), m.addr, finalMsg]);
              if (r.code === 0) {
                ok++;
                if (m.isAgy) {
                  const headKey = String(finalMsg ?? "").replace(/\s+/g, "").slice(0, 12);
                  cx.timer.after(350, (cx) => cx.spawn(async () => {
                    try {
                      const gr = await exec("hc", ["get", m.addr, "--json"]);
                      const st = stateOf(JSON.parse(gr.stdout));
                      if (st === "idle") {
                        await exec("hc", ["keys", m.addr, "enter"]);
                      } else if (st === "error" && headKey) {
                        const rd = await exec("hc", ["read", m.addr]).catch(() => null);
                        const tail = String(rd?.stdout || "").split("\n").slice(-6).join("").replace(/\s+/g, "");
                        if (tail.includes(headKey)) await exec("hc", ["keys", m.addr, "enter"]);
                      }
                    } catch {}
                  }));
                }
              } else fails.push(`${m.name}：${hcErr(r.stderr || r.stdout)}`);
            } catch (e) { fails.push(`${m.name}：${hcErr(e?.message ?? e)}`); }
          }
          if (fails.length) notify({ title: `广播：${ok}/${members.length} 位收到`, body: fails.join("\n"), level: "warning" });
          else notify({ title: `已向全体成员（${ok}/${members.length}）广播` });
          cx.timer.after(800, (cx) => this.load(cx, true));
        });
        cx.notify();
        return;
      }
      const atM = /^@([^\s]+)\s*([\s\S]*)$/.exec(text);
      if (atM) {
        const hit = members.find((m) => m.name.toLowerCase() === atM[1].toLowerCase() || m.addr.toLowerCase() === atM[1].toLowerCase());
        if (hit) {
          to = hit.addr;
          isAgyTarget = Boolean(hit.isAgy);
          targetLabel = hit.name;
          text = atM[2].trim();
          if (!text && !usePics) return notify({ title: `请在 @${hit.name} 后面写要说的话`, level: "warning" });
        }
      } else {
        const host = members.find((m) => m.isParent);
        if (host) isAgyTarget = Boolean(host.isAgy);
      }
    } else if (/^@gemini\b/i.test(text)) {
      const g = terminals().find((k) => k.parent === this.addr && k.state === "live" && /gemini/i.test(k.name ?? ""));
      if (!g) return notify({ title: "这个对话下面没有 Gemini 子对话", level: "warning" });
      to = g.address;
      isAgyTarget = true;
      targetLabel = "Gemini 子对话";
      text = text.replace(/^@gemini\s*/i, "").trim();
      if (!text && !usePics) return notify({ title: "请在 @gemini 后面写要发的内容", level: "warning" });
    }
    // 单聊对象已经睡着（/exit 退回 zsh）：不发，免得字被打进 zsh 当命令；输入框原样保留
    const wake = !grp?.parent && to === this.addr && wakeOf(to);
    if (!wake && !grp?.parent && to === this.addr && this.asleep && this.shown === this.addr) return notify({ title: ASLEEP, level: "warning" });
    const displayText = text;
    const sentPics = usePics ? this.pics.map((p) => ({ file: p.file, thumb: p.thumb, kind: p.kind })) : [];
    if (usePics) {
      text = [text, ...sentPics.map((p) => `[${p.kind || "图片"}] ${p.file}`)].filter(Boolean).join("\n");
      this.pics = [];
      this.previewPic = null;
      this.saveDraft();
    }
    const queueKey = grp?.parent ? `grp:${grp.parent}` : to;
    const queue = this.pendingByAddr.get(queueKey) || [];
    const hasBusyPending = queue.some((p) => p.status !== "failed" || codexItem(p));
    // 唤醒前的缓存可能还是旧进程，不能把新消息绑定到旧 PID 或 shell。
    const codexPid = !wake && !grp?.parent && to === this.codexTarget?.addr ? this.codexTarget.pid : null;
    const isCodexTarget = wake ? wake.agent === "codex" : Boolean(codexPid || (!grp?.parent && to === this.addr && (this.isCodex || queue.some(codexItem))));
    const shouldWait = !grp?.parent && to === this.addr &&
      (wake || (this.working && !codexPid) || this.codexSide.has(to) || this.sideRunning.has(to) || hasBusyPending);
    const { baseMeCount, baseTail } = this.snapshotBase(queueKey);
    const item = {
      id: ++this.pendingSeq,
      addr: to,
      queueKey,
      who: "me",
      t: nowHM(),
      text,
      displayText,
      pics: sentPics,
      baseMeCount,
      baseTail,
      codexPid,
      waitedForSide: Boolean(codexPid && (this.codexSide.has(to) || this.sideRunning.has(to))),
      codexSession: codexPid ? this.codexTarget.session : null,
      isCodexTarget,
      paused: Boolean(isCodexTarget && queue.some((p) => p.status === "waiting" && p.paused)),
      status: shouldWait ? "waiting" : "sending",
      error: "",
      isAgyTarget: wake ? wake.agent === "agy" : isAgyTarget,
    };
    queue.push(item);
    this.pendingByAddr.set(queueKey, queue);
    this.saveCodexOutbox();
    if (raw == null) { this.input.set_value(""); this.saveDraft(); }
    if (queueKey === (this.shown || this.addr)) this.pinBottom(cx);
    else if (targetLabel) notify({ title: `已发给 ${targetLabel}` });
    if (shouldWait) cx.notify();
    else this.dispatchPending(cx, item);
  }

  findQ() { return this.findOpen ? this.findIn.value().trim().toLowerCase() : ""; }
  findHits() {
    const q = this.findQ();
    if (!q) return [];
    const out = [];
    this.msgs.forEach((m, i) => {
      if (this.stripMediaPaths(m.text, m.media, m.who === "me").toLowerCase().includes(q) || m.progress?.toLowerCase().includes(q)) out.push(i);
    });
    return out;
  }
  // dir：0 跳到最新一条命中（或保持当前），-1 往更早，1 往更新
  findGo(cx, dir) {
    const hits = this.findHits();
    if (!hits.length) { this.findCur = -1; cx.notify(); return; }
    let k = hits.indexOf(this.findCur);
    if (k < 0) k = hits.length - 1;
    else if (dir) k = (k + dir + hits.length) % hits.length;
    this.findCur = hits[k];
    this.scroll.scroll_to_item(this.msgChildIdx?.[this.findCur] ?? this.findCur);
    cx.notify();
  }
  toggleFind(cx, open = !this.findOpen) {
    this.findOpen = open;
    if (open) { this.findCur = -1; this.findIn.focus(); this.findGo(cx, 0); }
    else { this.findCur = -1; this.input.focus(); }
    cx.notify();
  }

  renderTaskPanel({ plan, blocked }, addr, pal) {
    const waiting = blocked || shared("hualun.choice")?.addr === addr || Boolean(shared("hualun.codexQuestions")?.[addr]);
    const label = waiting ? "等拍板" : this.working ? "" : "未完成";
    const ink = label ? (pal.dark ? "#ffd276" : "#925300") : pal.btnText;
    const accent = label ? "#d99b23" : pal.primary;
    const title = plan.title || "当前任务";
    return v_flex().mx(8).mt(4).px(9).py(4).gap(4).flex_none()
      .bg(label && !pal.dark ? "#fff7df" : pal.toolTop).rounded(4)
      .child(h_flex().id("task-panel-toggle").h(20).gap(8).items_center().cursor_pointer()
        .tooltip(title)
        .on_click((_e, cx) => { this.planOpen = !this.planOpen; cx.notify(); })
        .child(div().flex_none().text_size(11.5).font_semibold().text_color(ink).child("任务面板"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(pal.text).child(title))
        .when(Boolean(label), (el) => el.child(div().flex_none().text_size(11).text_color(ink).child(label)))
        .child(div().w(76).h(5).flex_none().rounded(3).bg(pal.borderSoft).overflow_hidden()
          .child(div().h_full().w(76 * plan.done / plan.total).rounded(3).bg(accent)))
        .child(div().flex_none().text_size(11.5).font_semibold().text_color(ink).child(`${plan.done}/${plan.total}`))
        .child(div().text_size(11).text_color(ink).child(this.planOpen ? "▲" : "▼")))
      .when(this.planOpen, (el) => el.child(v_flex().id("task-panel-steps").max_h(168).overflow_y_scrollbar()
        .pt(4).gap(4).border_t(1).border_color(pal.borderSoft)
        .children((plan.items ?? []).map((step, idx) => {
          const done = step.status === "completed";
          const current = !done && (step.status === "in_progress" ||
            (!plan.items.some((x) => x.status === "in_progress") && idx === plan.items.findIndex((x) => x.status !== "completed")));
          return h_flex().gap(6).items_center().flex_none()
            .child(div().w(14).text_size(12).text_color(done ? "#26985b" : current ? accent : pal.headSub).child(done ? "✓" : current ? "→" : "○"))
            .child(div().flex_1().min_w(0).text_size(11.5).text_color(done ? pal.headSub : pal.text).child(step.title));
        }))));
  }

  // 信任按钮统一在下方拍板卡（hualun-decide）上点，这里只提示并保留查看终端的入口。
  trustCard(addr, wake) {
    const card = wake.trust;
    const name = card.agent === "codex" ? "Codex" : "Claude";
    return v_flex().mx(8).mt(4).px(10).py(7).gap(5).flex_none().rounded(5)
      .bg("#fff3c4").text_color("#7a3d00").text_size(13)
      .child(div().font_semibold().child(name + " 要你确认是否信任这个文件夹：" + card.folder))
      .child(h_flex().gap(8).items_center()
        .child(div().child("在下方拍板卡里选"))
        .child(div().id("trust-view").px(10).py(4).rounded(4).bg("#ffffff").border_1().border_color("#d69d2c")
          .cursor_pointer().hover(s => s.bg("#ffebaa"))
          .on_click(() => run("terminal.peek", {terminal:addr})).child("查看终端")));
  }

  wakeBanner(addr, wake) {
    if (wake.trust && !trustAnswerOf(addr, wake)?.allow) return this.trustCard(addr, wake);
    const seconds = Math.max(0, Math.floor((Date.now() - wake.at) / 1000));
    const stalled = seconds >= 30;
    return div().id("chat-wake").mx(8).mt(4).px(10).py(5).rounded(4).flex_none()
      .bg("#fff3c4").text_color("#7a3d00").text_size(13).font_semibold()
      .when(stalled, el => el.cursor_pointer().on_click(() => run("terminal.peek", { terminal: addr })))
      .child(stalled ? "⚠ 唤醒好像卡住了，点这里查看终端" : `⏳ 正在唤醒… 已等 ${seconds} 秒`);
  }

  render(cx) {
    const grp = shared("hualun.group");
    const wantKey = grp?.parent ? `grp:${grp.parent}` : this.target();
    if (wantKey && wantKey !== this.shown) this.load(cx, true);
    const pal = qqPal();
    const txtColor = pal.dark ? pal.text : this.color;
    // 字色/加粗变了就换个 id，让文字控件按新样式重建（不换 id 它会沿用旧颜色）
    const sk = `${txtColor}${this.bold ? "b" : ""}`;
    // 默认字体没有粗体，**加粗** 不显示；指定苹方后粗体才出来
    const hist = v_flex().id("chat-hist").font_family("PingFang SC").flex_1().min_h(0).mx(8).mt(6).px(16).py(12)
      .bg(pal.msgBg).border_1().border_color(pal.border).overflow_y_scrollbar().track_scroll(this.scroll);
    const dotStr = ".".repeat(this.dots + 1);
    const lastIdx = this.msgs.length - 1;
    let lastMeIdx = -1;
    for (let k = lastIdx; k >= 0; k--) {
      if (this.msgs[k]?.who === "me") { lastMeIdx = k; break; }
    }
    const curAddr = this.shown || this.addr;
    const hint = this.promptFor(wantKey, lastMeIdx);
    const wake = !grp?.parent && wakeOf(curAddr);
    const fq = this.findQ();
    const fHits = fq ? this.findHits() : [];
    const pending = this.pendingByAddr.get(curAddr) || [];
    const firstPaused = pending.find((p) => codexItem(p) && p.status === "waiting" && p.paused);
    const btw = !grp?.parent ? this.btwByAddr.get(curAddr) : null;
    const hasAny = this.msgs.length > 0 || pending.length > 0 || Boolean(btw) || Boolean(!grp?.parent && claudeAskOf(curAddr));
    this.msgChildIdx = [];
    let body;
    if (hasAny) {
      const histItems = [];
      const renderAiPart = (pt, i, j, fc, ts = 0) => pt.type === "code"
        ? v_flex().rounded(5).border_1().border_color(pal.codeBorder).bg(pal.codeBg).overflow_hidden()
            .child(h_flex().px(10).h(26).items_center().justify_between().bg(pal.codeHead).border_b(1).border_color(pal.codeBorder)
              .child(div().text_size(11).text_color(pal.headSub).child(pt.lang || "code"))
              .child(div().id(`cp-${i}-${j}`).px(8).h(19).flex().items_center().rounded(3).cursor_pointer()
                .border_1().border_color(pal.btnBorder).bg(pal.msgBg).text_size(11).font_semibold().text_color(pal.btnText)
                .hover((s) => s.bg(pal.primary).text_color("#ffffff"))
                .on_click(() => this.copyText(pt.code, "已复制到剪贴板"))
                .child("📋 复制")))
            .child(div().px(10).py(8).text_size(Math.max(11.5, this.size - 0.5)).text_color(pal.text)
              .child(withFind(TextView.markdown(`cc-${sk}-${this.shown || "c"}-${i}-${j}-${ts}-${pt.code.length}`, pt.code).text_color(pal.text).selectable(!petDragging()).raw_html(false).on_link_click((url, cx) => this.openLink(cx, url)), pt.code, fq, fc)))
        : ((mk) => withFind(withMarks(TextView.markdown(`cm-${sk}-${this.shown || "c"}-${i}-${j}-${ts}-${mk.text.length}`, mk.text).text_color(txtColor).when(this.bold, (b) => b.font_weight(700)).selectable(!petDragging()).raw_html(true).on_link_click((url, cx) => this.openLink(cx, url)), mk.ranges), mk.text, fq, fc))(markU(pt.text));

      this.msgs.forEach((m, i) => {
        const isLiveAi = !grp?.parent && this.working && i === lastIdx && m.who === "ai";
        const aiDisplay = m.who === "ai" && m.text ? this.stripMediaPaths(m.text, m.media, false) : "";
        const parts = m.who === "ai" && aiDisplay ? this.splitParts(aiDisplay) : [];
        const at = m.t ? " " + m.t : "";
        const senderTitle = m.sender
          ? `${m.sender}${at}`
          : (m.who === "me" ? `${CALL}${at}` : ((this.agentLabel && this.agentLabel === this.title) ? `${this.agentLabel || "AI"}${at}` : `${this.agentLabel || "AI"}（${this.title}）${at}`));
        const senderColor = m.color || (m.who === "me" ? pal.meColor : pal.aiColor);
        const isGroupView = Boolean(grp?.parent);
        const isRecalled = !isGroupView && m.who === "me" && this.recalledKeys.has(`${curAddr}\u0000${meSig(m)}`);
        const canRecall = !isGroupView && m.who === "me" && !m.relay && i === lastMeIdx && pending.length === 0;
        const meDisplay = m.who === "me" ? this.stripMediaPaths(m.text, m.media, true) : "";
        const meChunks = m.who === "me" && meDisplay ? this.splitMdChunks(meDisplay) : [];
        const fc = i === this.findCur ? "#ff9e3d" : "#ffd9a8";
        const isFindHit = Boolean(fq) && i === this.findCur;

        this.msgChildIdx[i] = histItems.length;
        // 消息首块（标题 + 首段正文），后续分段拍平成独立直接子元素，保证任意单项高度远小于 1000px
        let headEl = v_flex().gap(3)
          .when(i > 0, (el) => el.mt(12))
          .when(isFindHit, (el) => el.bg("#ffcf6630").rounded(4))
          .when(isGroupView && i > 0, (el) => el.pt(8).border_t(1).border_color(pal.dark ? pal.border : "#e6f0fa"))
          .child(h_flex().gap(6).items_center()
            .when(isGroupView && Boolean(m.badge), (el) => el.child(div().px(5).h(16).flex().items_center().rounded(3)
              .bg(m.who === "me" ? "#e6f7ec" : skc("#eef5fc")).border_1().border_color(senderColor + "55")
              .text_size(10).font_semibold().text_color(senderColor).child(m.badge)))
            .child(div().text_size(12.5).font_semibold().text_color(senderColor).child(senderTitle))
            .when(isRecalled, (el) => el.child(div().text_size(10.5).text_color("#8aa0b5").child("已打断")))
            .when(canRecall, (el) => el.child(div().id(`rc-msg-${i}`).px(5).h(17).flex().items_center().rounded(3).cursor_pointer()
              .text_size(10.5).text_color(skc("#6f8aa4")).hover((s) => s.bg(skc("#eef5fc")).text_color(skc("#175599")))
              .tooltip("打断并把这条放回输入框重编")
              .on_click((_e, cx) => this.recallSent(cx, curAddr, m)).child("撤回"))))
          .when(isLiveAi, (el) => el.child(h_flex().gap(6).items_center().text_size(11.5)
            .child(div().font_semibold().text_color(skc("#2475c9")).child(`正在输入中${dotStr}`))
            .child(div().text_color(skc("#6f8aa4")).child(`（正在${this.activity || "思考回复"}${m.tools > 0 ? ` · 已用 ${m.tools} 次工具` : ""}）`))))
          .when(!isLiveAi && m.who === "ai" && m.tools > 0, (el) => el.child(div().text_size(11).text_color("#7d93a8").child(`用了 ${m.tools} 次工具`)));

        if (m.codexAgents?.length) {
          headEl = headEl.child(div().pl(14).text_size(11).text_color(pal.headSub)
            .child(m.codexAgents.map((a) => a.name + " · " + a.state).join("　")));
        }
        if (m.progress) {
          const key = JSON.stringify([curAddr, m.sender, m.ts]);
          const open = this.openProgress?.has(key);
          headEl = headEl.child(h_flex().gap(12).pl(14).text_size(11.5).text_color(skc("#527291"))
            .child(div().id(`progress-${i}`).cursor_pointer().on_click((_e, cx) => {
              const expanded = this.openProgress ??= new Set();
              if (expanded.has(key)) expanded.delete(key); else expanded.add(key);
              cx.notify();
            }).child(open ? "▾ 收起过程" : "▸ 查看过程"))
            .child(div().id(`answer-${i}`).cursor_pointer().on_click(() => this.copyText(m.text, "已复制回复")).child("复制回复")));
          if (open || (fq && m.progress.toLowerCase().includes(fq.toLowerCase()))) {
            histItems.push(headEl);
            this.splitParts(m.progress).forEach((part, j) => histItems.push(
              div().pl(14).text_size(this.size - 1).text_color(skc("#527291")).child(renderAiPart(part, i, `progress-${j}`, fc, m.ts || 0))));
            headEl = v_flex().gap(3);
          }
        }
        if (m.who === "me" && meChunks.length > 0) {
          headEl = headEl.child(div().pl(14).text_size(this.size).text_color(txtColor).when(this.bold, (b) => b.font_bold())
            .child(withFind(TextView.markdown(`me-${sk}-${this.shown || "c"}-${i}-0-${m.ts || 0}-${meChunks[0].length}`, meChunks[0]).text_color(txtColor).when(this.bold, (b) => b.font_weight(700)).selectable(!petDragging()).raw_html(false).on_link_click((url, cx) => this.openLink(cx, url)), meChunks[0], fq, fc)));
        } else if (m.who === "ai" && parts.length > 0) {
          headEl = headEl.child(div().pl(14).text_size(this.size).text_color(txtColor).when(this.bold, (b) => b.font_bold())
            .child(renderAiPart(parts[0], i, 0, fc, m.ts || 0)));
        }
        histItems.push(headEl);

        if (m.who === "me" && meChunks.length > 1) {
          for (let j = 1; j < meChunks.length; j++) {
            histItems.push(div().mt(6).pl(14).text_size(this.size).text_color(txtColor).when(this.bold, (b) => b.font_bold())
              .when(isFindHit, (el) => el.bg("#ffcf6630").rounded(4))
              .child(withFind(TextView.markdown(`me-${sk}-${this.shown || "c"}-${i}-${j}-${m.ts || 0}-${meChunks[j].length}`, meChunks[j]).text_color(txtColor).when(this.bold, (b) => b.font_weight(700)).selectable(!petDragging()).raw_html(false).on_link_click((url, cx) => this.openLink(cx, url)), meChunks[j], fq, fc)));
          }
        }
        if (m.who === "ai" && parts.length > 1) {
          for (let j = 1; j < parts.length; j++) {
            histItems.push(div().mt(6).pl(14).text_size(this.size).text_color(txtColor).when(this.bold, (b) => b.font_bold())
              .when(isFindHit, (el) => el.bg("#ffcf6630").rounded(4))
              .child(renderAiPart(parts[j], i, j, fc, m.ts || 0)));
          }
        }
        if (m.who === "ai" && docPaths(m.text).length > 0) {
          histItems.push(h_flex().pl(14).pt(6).gap(6).flex_wrap()
            .children(docPaths(m.text).map((p, j) => div().id(`doc-${this.shown || "c"}-${i}-${j}`).px(8).h(24).flex().items_center().rounded(4).cursor_pointer()
              .border_1().border_color(skc("#7aaed8")).bg(skc("#e6f2ff")).text_size(11.5).font_semibold().text_color(skc("#175599"))
              .hover((s) => s.bg(skc("#dbeeff"))).tooltip(`在右侧面板「批注」里打开：${p}`)
              .on_click(() => showChatDoc(p))
              .child(`📝 ${p.split("/").pop()} · 批注`))));
        }
        if ((m.media?.length ?? 0) > 0) {
          histItems.push(h_flex().pl(14).pt(6).gap(8).flex_wrap()
            .children(m.media.map((med, j) => med.kind === "video"
              ? v_flex().id(`med-${this.shown || "c"}-${i}-${j}`).w(184).rounded(6).overflow_hidden()
                  .border_1().border_color(skc("#7aaed8")).bg("#0f172a").cursor_pointer()
                  .hover((s) => s.border_color(skc("#2475c9")).opacity(0.92))
                  .tooltip(`点击播放视频：${med.name}`)
                  .on_click(() => exec("open", [med.file]).catch(() => {}))
                  .child(div().relative().w_full().h(104).flex().items_center().justify_center().bg("#111827")
                    .when(Boolean(med.thumb), (b) => b.child(image(med.thumb).w_full().h(104)))
                    .child(div().absolute().size(34).rounded(17).bg("#00000088").border_1().border_color("#ffffffcc")
                      .flex().items_center().justify_center().text_size(14).text_color("#ffffff").child("▶")))
                  .child(h_flex().px(7).h(22).items_center().gap(4).bg(pal.dark ? pal.codeHead : "#eef6ff").border_t(1).border_color(skc("#b5d4f0"))
                    .child(div().text_size(10.5).text_color(skc("#14365a")).truncate().child(med.name)))
              : med.kind === "audio"
                ? (() => {
                    const playing = this.playingAudio === med.file;
                    return h_flex().id(`med-${this.shown || "c"}-${i}-${j}`).max_w(320).h(40).pl(8).pr(6).gap(8).items_center().rounded(6)
                      .border_1().border_color(playing ? pal.primary : skc("#7aaed8"))
                      .bg(playing ? (pal.dark ? pal.codeHead : skc("#e6f2ff")) : (pal.dark ? pal.codeBg : skc("#f3f8fd")))
                      .cursor_pointer().hover((s) => s.border_color(pal.primary))
                      .tooltip(playing ? `点击停止播放：${med.name}` : `点击播放音频：${med.name}`)
                      .on_click((_e, cx) => this.toggleAudio(cx, med.file))
                      .child(div().size(24).flex_none().rounded(12).bg(playing ? pal.primary : skc("#2475c9"))
                        .flex().items_center().justify_center().text_size(11).text_color("#ffffff").child(playing ? "⏸" : "▶"))
                      .child(v_flex().flex_1().min_w(0).gap(1)
                        .child(div().text_size(11.5).font_semibold().text_color(pal.dark ? pal.text : skc("#14365a")).truncate().child(med.name))
                        .when(playing, (b) => b.child(div().text_size(10).text_color(pal.primary).child("播放中…"))))
                      .child(div().id(`med-open-${this.shown || "c"}-${i}-${j}`).px(5).h(22).flex_none().flex().items_center().rounded(3).cursor_pointer()
                        .text_size(11).text_color(pal.headSub).hover((s) => s.bg(pal.dark ? "#2b3547" : skc("#dbeeff")).text_color(pal.primary))
                        .tooltip("用系统默认程序打开")
                        .on_click((_e, cx) => { cx.stop_propagation(); exec("open", [med.file]).catch(() => {}); })
                        .child("↗"));
                  })()
                : div().id(`med-${this.shown || "c"}-${i}-${j}`).rounded(6).overflow_hidden()
                    .border_1().border_color(skc("#9cc3e6")).bg(skc("#f3f8fd")).cursor_pointer()
                    .hover((s) => s.border_color(skc("#2475c9")).opacity(0.92))
                    .tooltip(`点击查看原图：${med.name}`)
                    .on_click(() => exec("open", [med.file]).catch(() => {}))
                    .when(Boolean(med.thumb), (b) => b.child(image(med.thumb).h(128)))
                    .when(!med.thumb, (b) => b.child(div().px(8).py(6).text_size(11.5).text_color(skc("#14365a")).child(`🖼 ${med.name}`))))));
        }
      });

      // Claude 卡在选择题：这一轮还没写进记录，先用屏幕上取到的正文和题目临时显示，答完后换成正式记录。
      const askNow = !grp?.parent ? claudeAskOf(curAddr) : null;
      if (askNow) {
        histItems.push(v_flex().id("claude-ask-tmp").mt(12).gap(4)
          .child(h_flex().gap(8).items_center()
            .child(div().text_size(12.5).font_semibold().text_color(pal.aiColor).child(`${this.agentLabel || "AI"}（${this.title}）`))
            .child(div().px(6).h(17).flex().items_center().rounded(3).bg("#fff3c4").border_1().border_color("#e2bf6a")
              .text_size(10.5).font_semibold().text_color("#8a5a00").child("⚡ 等你拍板中，答完后换成正式记录")))
          .child(div().pl(2).text_size(this.size).text_color(txtColor)
            .child(TextView.markdown(`claude-ask-${sk}-${curAddr}-${askNow.md.length}`, askNow.md).text_color(txtColor).selectable(!petDragging()).raw_html(false))));
      }
      // 群聊模式有成员正在发言时，或单聊刚发完消息 AI 还没产生条目时，显示实时动态提示
      if (grp?.parent && this.working && this.activity) {
        histItems.push(h_flex().mt(12).pt(2).gap(6).items_center().text_size(11.5)
          .child(div().font_semibold().text_color(skc("#2475c9")).child(`${this.activity}${dotStr}`)));
      } else if (!grp?.parent && this.working && !pending.length && this.msgs[lastIdx]?.who === "me") {
        histItems.push(v_flex().mt(12).gap(3)
          .child(div().text_size(12.5).font_semibold().text_color(skc("#0b5cb8")).child(`${this.agentLabel || "AI"}（${this.title}）`))
          .child(h_flex().gap(6).items_center().text_size(11.5)
            .child(div().font_semibold().text_color(skc("#2475c9")).child(`正在输入中${dotStr}`))
            .child(div().text_color(skc("#6f8aa4")).child(`（正在${this.activity || "思考回复"}）`))));
      }
      if (!grp?.parent && this.bgNote) {
        histItems.push(div().mt(12).pt(2).text_size(11.5).text_color("#8a5a00").child(`⏳ ${this.bgNote}`));
      }
      // 乐观上屏的待确认消息（按会话隔离：AI 干活中显示「排队中…」，失败标红并可重试/移除）
      for (const pm of pending) {
        const isFailed = pm.status === "failed";
        const isWaiting = pm.status === "waiting";
        const cardWait = isWaiting && pm.cardWait;
        const statusLabel = isFailed
          ? "发送失败"
          : isWaiting && pm.paused ? "已暂停"
          : isWaiting && codexItem(pm) && pending.some((p) => p.id < pm.id && p.status === "failed") ? "请先核对前一条"
          : isWaiting && wake?.trust && !trustAnswerOf(pm.addr, wake)?.allow ? "等你确认信任后自动发"
          : isWaiting && wake ? "等它醒来后自动发"
          : isWaiting && this.codexSide.has(pm.addr) ? "排队中（等旁问关闭）"
          : isWaiting && pm.targetWait ? "排队中（空闲后核对主对话再发）"
          : cardWait
            ? "⚡ 先完成上面的拍板卡，拍完自动发"
            : isWaiting
            ? "排队中（等当前任务完自动发）"
            : pm.status === "sending"
              ? "发送中…"
              : "已发送，等待处理…";
        histItems.push(v_flex().mt(12).gap(4).opacity(isFailed ? 1 : 0.88)
          .child(h_flex().gap(8).items_center()
            .child(div().text_size(12.5).font_semibold().text_color(isFailed ? "#c9382e" : pal.meColor).child(`${CALL} ${pm.t}`))
            .child(div().text_size(11).text_color(isFailed ? "#c9382e" : cardWait ? "#b45309" : "#7d93a8").when(cardWait, (e) => e.font_semibold()).child(statusLabel))
            .when(pm === firstPaused, (el) => el.child(tbtn("codex-resume-queue", "继续排队", (cx) => this.pauseCodexQueue(cx, curAddr, false))))
            .when(isWaiting && !wake && !cardWait && !this.codexSide.has(pm.addr), (el) => el.child(div().id(`pm-rush-${pm.id}`).px(6).h(17).flex().items_center().rounded(3).cursor_pointer()
              .border_1().border_color(skc("#4b8bc5")).bg(skc("#f3f9ff")).text_size(10.5).text_color(skc("#175599"))
              .hover((s) => s.bg(skc("#2475c9")).text_color("#ffffff"))
              .tooltip("不等当前任务完成，立刻发给 AI 插话")
              .on_click((_e, cx) => this.dispatchPending(cx, pm, true)).child("插队发")))
            .when(!isFailed, (el) => el.child(div().id(`pm-recall-${pm.id}`).px(5).h(17).flex().items_center().rounded(3).cursor_pointer()
              .text_size(10.5).text_color(skc("#6f8aa4")).hover((s) => s.bg(skc("#eef5fc")).text_color(skc("#175599")))
              .tooltip(isWaiting ? "从排队撤回并放回输入框（不打断当前任务）" : "打断并撤回放回输入框")
              .on_click((_e, cx) => this.recallPending(cx, curAddr, pm)).child("撤回")))
            .when(isFailed, (el) => el
              .child(div().id(`pm-retry-${pm.id}`).px(6).h(18).flex().items_center().rounded(3).cursor_pointer()
                .border_1().border_color("#c9382e").bg("#fff5f5").text_size(10.5).text_color("#c9382e")
                .hover((s) => s.bg("#c9382e").text_color("#ffffff"))
                .on_click((_e, cx) => this.dispatchPending(cx, pm, true)).child("重试"))
              .child(div().id(`pm-drop-${pm.id}`).px(5).h(18).flex().items_center().rounded(3).cursor_pointer()
                .text_size(10.5).text_color("#7d93a8").hover((s) => s.bg("#f0f4f8").text_color(skc("#14365a")))
                .on_click((_e, cx) => this.dropPending(cx, pm.queueKey || pm.addr, pm.id)).child("移除"))))
          .when(pm.pics.length > 0, (el) => el.child(h_flex().pl(14).gap(6).flex_wrap()
            .children(pm.pics.map((pic, j) => div().id(`pm-pic-${pm.id}-${j}`).size(64).rounded(4).overflow_hidden()
              .border_1().border_color(skc("#9cc3e6")).bg(skc("#f3f8fd")).cursor_pointer().tooltip("点击打开原图")
              .on_click(() => exec("open", [pic.file]).catch(() => {}))
              .child(image(pic.thumb).size(64))))))
          .when(Boolean(pm.displayText), (el) => el.child(div().pl(14).text_size(this.size).text_color(txtColor).when(this.bold, (b) => b.font_bold())
            .child(TextView.markdown(`pm-${sk}-${pm.id}`, pm.displayText).text_color(txtColor).when(this.bold, (b) => b.font_weight(700)).selectable(!petDragging()).raw_html(false).on_link_click((url, cx) => this.openLink(cx, url)))))
          .when(isFailed && Boolean(pm.error), (el) => el.child(div().id(`pm-err-${pm.id}`).pl(14).text_size(11).text_color("#c9382e")
            .when(Boolean(pm.errRaw), (d) => d.tooltip(`原始报错：${pm.errRaw}`)).child(pm.error))));
      }
      if (btw) {
        histItems.push(v_flex().mt(12).gap(4).p(8).rounded(6).bg(pal.dark ? pal.codeBg : "#f4f6f8").border_1().border_color(pal.dark ? pal.codeBorder : "#d5dde6")
          .child(h_flex().gap(6).items_center().text_size(11.5)
            .child(div().font_semibold().text_color(skc("#6f8aa4")).child(`顺便问一句 ${btw.t}`))
            .child(div().flex_1())
            .child(div().id("btw-x").px(5).h(17).flex().items_center().rounded(3).cursor_pointer().text_size(10.5).text_color(skc("#6f8aa4"))
              .hover((st) => st.bg("#e6eef6").text_color(skc("#175599")))
              .on_click((_e, cx) => { this.btwByAddr.delete(curAddr); cx.notify(); }).child("关掉")))
          .child(div().text_size(Math.max(11.5, this.size - 1)).text_color(skc("#5b7898")).child(btw.q))
          .child(btw.status === "asking"
            ? div().text_size(11.5).text_color(skc("#2475c9")).child(`正在回答${dotStr}`)
            : div().text_size(this.size).text_color(btw.status === "failed" ? "#c9382e" : txtColor)
              .child(TextView.markdown(`btw-${sk}-${btw.t}-${btw.status}`, btw.a).text_color(btw.status === "failed" ? "#c9382e" : txtColor).when(this.bold, (b) => b.font_weight(700)).selectable(!petDragging()).raw_html(false).on_link_click((url, cx) => this.openLink(cx, url)))));
      }
      histItems.push(div().h(1).flex_none());
      this.lastSentinelIdx = histItems.length - 1;
      body = hist.children(histItems);
    } else {
      this.lastSentinelIdx = -1;
      body = hist.child(div().text_size(12.5).text_color(skc("#6f8aa4")).child(wake?.trust ? "" : this.note));
    }
    const sub = !grp?.parent ? shared("hualun.chatTarget") : null;
    const p = panes().find((x) => x.terminal === (grp?.parent || sub?.parent || this.addr));
    const sp = p && spaces().find((x) => x.tabs.some((tb) => tb.id === p.tab));
    // 上下文占比交给底栏（hualun-quota）显示
    const viewAddr = grp?.parent || sub?.addr || this.addr;
    const usage = this.codexUsage?.addr === viewAddr ? this.codexUsage : null;
    if (JSON.stringify(shared("hualun.codexUsage") ?? null) !== JSON.stringify(usage)) setShared("hualun.codexUsage", usage);
    const modelLabel = usage?.model && (shared("hualun.codexPicker")?.models?.find(m => m.id === usage.model)?.label || usage.model);
    const ctx = this.ctxOf(viewAddr, cx);
    if (shared("hualun.ctxPct") !== ctx) setShared("hualun.ctxPct", ctx);
    const head = gloss(h_flex().h(30).flex_none().px(10).gap(8).items_center().border_b(1).border_color(pal.border), pal.headTop, pal.headBot, 30)
      .text_size(12)
      .child(div().id("chh-sidebar").relative().flex_none().h(22).px(6).flex().items_center().rounded(3).cursor_pointer()
        .bg(pal.msgBg).border_1().border_color(pal.btnBorder).text_color(pal.btnText).hover((s) => s.opacity(0.85))
        .tooltip("显示 / 隐藏左侧会话栏（⌘B）")
        .on_click(() => run("layout.toggle", { id: "sidebar" }))
        .child(svg("mods/workspace-chrome/sidebar.svg").size(13)))
      .when(Boolean(grp?.parent), (el) => el.child(div().relative().flex_none().px(5).h(17).flex().items_center().rounded(2)
        .bg(pal.primary).text_size(10.5).font_bold().text_color("#ffffff").child("👥 QQ群")))
      .when(Boolean(grp?.parent && this.groupMode), (el) => el.child(div().relative().flex_none().px(5).h(17).flex().items_center().rounded(2)
        .bg(this.groupMode === "free" ? "#f3e8ff" : skc("#e6f2ff")).border_1().border_color(this.groupMode === "free" ? "#c084fc" : pal.border)
        .text_size(10).font_semibold().text_color(this.groupMode === "free" ? "#6b21a8" : pal.primary)
        .child(this.groupMode === "free" ? "自由探讨" : "主持人")))
      .when(Boolean(sub?.addr), (el) => el.child(div().relative().flex_none().px(5).h(17).flex().items_center().rounded(2)
        .bg(pal.msgBg).border_1().border_color(pal.border).text_size(10.5).font_semibold().text_color(pal.primary).child("↳ 子对话")))
      .when(!grp?.parent && !sub?.addr && Boolean(sp), (el) => el.child(div().relative().flex_none().px(5).h(17).flex().items_center().rounded(2)
        .bg(pal.msgBg).border_1().border_color(pal.border).text_size(10.5).text_color(pal.headText).child(sp.name)))
      .child(div().relative().flex_none().truncate().max_w(360).font_bold().text_color(pal.headText).child(this.title ?? ""))
      .child(div().relative().flex_1().truncate().text_color(pal.headSub).child(modelLabel ? [this.agentLabel || "Codex", grp?.parent ? "群主 " + modelLabel : modelLabel].join(" · ") : this.agentLabel || "AI"))
      .when(Boolean(grp?.parent), (el) => el.child(div().id("chh-exitgrp").relative().flex_none().h(22).px(8).flex().items_center().rounded(3).cursor_pointer()
        .bg("#fff3b8").border_1().border_color("#c98a12").text_size(11.5).text_color("#7a3d00").hover((s) => s.opacity(0.85))
        .on_click((_e, cx) => { setShared("hualun.group", null); cx.notify(); }).child("返回单聊")))
      .when(Boolean(sub?.addr), (el) => el.child(div().id("chh-exitsub").relative().flex_none().h(22).px(8).flex().items_center().rounded(3).cursor_pointer()
        .bg("#fff3b8").border_1().border_color("#c98a12").text_size(11.5).text_color("#7a3d00").hover((s) => s.opacity(0.85))
        .on_click((_e, cx) => { setShared("hualun.chatTarget", null); cx.notify(); }).child("返回主对话")))
      .child(div().id("chh-panel").relative().flex_none().h(22).px(8).flex().items_center().rounded(3).cursor_pointer()
        .bg(pal.msgBg).border_1().border_color(pal.btnBorder).text_size(11.5).text_color(pal.btnText).hover((s) => s.opacity(0.85))
        .on_click(() => run("hualun-agents.drawer")).child("右侧面板"));
    const curMembers = grp?.parent ? (this.membersOf(grp) ?? []) : [];
    const groupBar = grp?.parent && curMembers.length > 0
      ? h_flex().mx(8).mt(4).px(8).py(4).gap(5).flex_wrap().items_center().bg(skc("#f3f9ff")).border_1().border_color(skc("#b5d4f0")).rounded(3)
          .child(div().id("gm-all").px(7).h(19).flex().items_center().rounded(3).cursor_pointer()
            .border_1().border_color("#d69d2c").bg("#fff3b8").text_size(11).font_semibold().text_color("#7a3d00")
            .hover((s) => s.bg("#ffe680"))
            .tooltip(this.groupMode === "free" ? "发给群里全部成员（自由探讨群不点也是发给全部成员）" : "发给群里全部成员（平时不点则只发给群主省 Token）")
            .on_click((_e, cx) => {
              if (!this.input.value().startsWith("@全体成员")) { this.input.set_value("@全体成员 " + this.input.value()); this.saveDraft(); }
              cx.notify();
            })
            .child("📢 @全体成员"))
          .children(curMembers.map((m, idx) => div().id(`gm-${idx}`).px(6).h(19).flex().items_center().rounded(3).cursor_pointer()
            .border_1().border_color(skc("#9cc3e6")).bg(skc("#ffffff")).text_size(11).text_color(skc("#14365a"))
            .hover((s) => s.bg(skc("#dbeeff")).border_color(skc("#2475c9")))
            .tooltip(m.isParent ? "群主（默认直接发言即发给群主）" : `点击 @${m.name} 单独点名`)
            .on_click((_e, cx) => {
              const tag = m.isParent ? "" : `@${m.name} `;
              if (tag && !this.input.value().startsWith(tag)) { this.input.set_value(tag + this.input.value()); this.saveDraft(); }
              cx.notify();
            })
            .child(m.isParent ? `👑 ${m.name}` : `@${m.name}`)))
      : null;
    const taskAddr = grp?.parent || this.addr;
    const task = this.panel?.key === wantKey ? this.panel : null;
    const planBar = task ? this.renderTaskPanel(task, taskAddr, pal) : null;
    const side = this.sideTarget;
    const choice = shared("hualun.choice");
    const showSide = !grp?.parent && side?.addr === curAddr && this.codexSide.has(curAddr) &&
      !this.sideRunning.has(curAddr) && !(choice?.addr === curAddr && choice?.busy);
    const compactAddr = grp?.parent || this.addr;
    const compacting = Boolean(compactAddr && this.compactingByAddr?.has(compactAddr));
    return v_flex().size_full().bg(pal.chatBg).rounded(10).border_1().border_color(pal.border).overflow_hidden()
      .on_drop((e, cx) => this.dropFiles(cx, e.paths))
      .on_key_down((e, cx) => { if (e.keystroke === "cmd-f") { cx.stop_propagation(); this.toggleFind(cx, true); } })
      .child(head)
      .when(Boolean(showSide), el => el.child(h_flex().mx(8).mt(4).px(9).py(4).gap(8).items_center()
        .bg("#fff3c4").text_color("#7a3d00").text_size(12).rounded(4)
        .child(div().flex_1().child("临时追问还开着。关闭后返回主聊天，继续处理排队消息"))
        .child(tbtn("ct-close-side", "关闭旁问", cx => this.closeCodexSide(cx, side)).bg(pal.msgBg))))
      .when(Boolean(wake) && !trustCardShown(curAddr, wake), el => el.child(this.wakeBanner(curAddr, wake)))
      .when(Boolean(planBar), (el) => el.child(planBar))
      .when(Boolean(groupBar), (el) => el.child(groupBar))
      .when(this.findOpen, (el) => el.child(h_flex().id("chat-find").mx(8).mt(4).px(6).h(28).gap(4).items_center().rounded(3)
        .bg(pal.msgBg).border_1().border_color(pal.border)
        .on_key_down((e, cx) => {
          if (e.key === "escape") { cx.stop_propagation(); this.toggleFind(cx, false); }
          else if (e.keystroke === "up" || e.keystroke === "down") { cx.stop_propagation(); this.findGo(cx, e.keystroke === "up" ? -1 : 1); }
        })
        .child(div().text_size(12).child("🔍"))
        .child(div().flex_1().min_w(0).child(Input.new(this.findIn).w_full().text_size(12).text_color(pal.text)))
        .child(div().flex_none().text_size(11).text_color(fq && !fHits.length ? "#c9382e" : pal.headSub)
          .child(!fq ? "" : fHits.length ? `${fHits.indexOf(this.findCur) + 1}/${fHits.length}` : "没找到"))
        .child(tbtn("cf-up", "↑", (cx) => this.findGo(cx, -1)))
        .child(tbtn("cf-down", "↓", (cx) => this.findGo(cx, 1)))
        .child(tbtn("cf-x", "✕", (cx) => this.toggleFind(cx, false)))))
      .child(body)
      .child(gloss(h_flex().mx(8).mt(6).h(28).px(4).gap(2).items_center().border_1().border_color(pal.borderSoft), pal.toolTop, pal.toolBot, 28)
        .child(div().relative().child(tico("ct-font", "font", "字体", (cx) => { this.fontBar = !this.fontBar; if (this.fontBar) this.emoji = false; cx.notify(); })))
        .child(div().relative().child(tico("ct-emo", "emoji", "表情", (cx) => { this.emoji = !this.emoji; if (this.emoji) this.fontBar = false; cx.notify(); })))
        .child(div().relative().child(tico("ct-pic", "pic", "发图", (cx) => this.pickPic(cx))))
        .child(div().relative().child(tico("ct-shake", "shake", "抖动", (cx) => this.shakeWindow() ?? this.send(cx, `（${PCALL}抖了你一下）进度怎么样了？用一两句话说说。`))))
        .when(!isWin(), el => el.child(div().relative().child(this.capturing
          ? tbtn("ct-shot", "截图中", cx => this.captureScreen(cx))
          : tico("ct-shot", "cut", "截图：拖动框选，空格截窗口，Esc 取消。截图加入待发送栏", cx => this.captureScreen(cx)))))
        .child(div().relative().child(tico("ct-btw", "btw", "顺便问（回答不进聊天记录）", (cx) => { if (!/^(\/btw|顺便问)/.test(this.input.value())) { this.input.set_value("顺便问：" + this.input.value()); this.saveDraft(); } cx.notify(); })))
        .child(div().relative().child(compacting
          ? tbtn("ct-compact", "⏳ 压缩中", (cx) => this.compact(cx)).tooltip("正在把前面的长对话整理成精简摘要，稍等一下")
          : tbtn("ct-compact", "压缩", (cx) => this.compact(cx), "mods/hualun-chat/icons/compact.png")
            .tooltip("把前面的长对话整理成精简摘要，给 AI 腾脑容量、省额度，不丢重点（页面聊天记录还在；Claude / Gemini / DeepSeek / Codex / Pi 通用）")))
        .child(div().relative().child(tbtn("ct-quick", "快捷", (cx) => this.toggleQuick(cx), "mods/hualun-chat/icons/quick.png")))
        .child(div().relative().child((() => {
          const exp = shared("hualun.walletExpiring") || [];
          const hasExp = exp.length > 0;
          const hasUrgent = exp.some((x) => x.days <= 0);
          const tip = hasExp
            ? `会员到期提醒：${exp.map((x) => x.desc).join("；")}（点击打开「额度」）`
            : "打开「额度」：看 Claude/Gemini 多账号切号倒计时、会员到期提醒、DeepSeek 余额、CodeBuddy/豆包积分";
          let el = h_flex().id("ct-wallet").px(6).h(22).flex().items_center().gap(4).rounded(3).cursor_pointer()
            .text_size(11.5).text_color(pal.btnText)
            .hover((s) => s.bg(pal.dark ? "#2b3547" : skc("#dbeeff"))).on_click(() => {
              const prev = shared("hualun.hubOverlayId");
              if (prev) closeOverlay(prev);
              const id = openOverlay({ mod: "hualun-wallet", kind: "dialog", key: "hualun-hub", width: 840, height: 0.84 });
              setShared("hualun.hubOverlayId", id);
            }).tooltip(tip)
            .child(image("mods/hualun-chat/icons/wallet.png").w(16).h(16).flex_none())
            .child("额度");
          if (hasExp) el = el.child(div().text_size(9.5).font_bold().text_color(hasUrgent ? "#c9382e" : "#b87a00").child(`⏰${exp.length}`));
          return el;
        })()))
        .when(this.working, (el) => el.child(div().relative().child(div().id("ct-stop").px(7).h(21).flex().items_center().rounded(3).cursor_pointer()
          .border_1().border_color("#e58c86").bg("#fff5f5").text_size(11.5).font_semibold().text_color("#c9382e")
          .hover((s) => s.bg("#c9382e").text_color("#ffffff"))
          .tooltip("立刻打断当前正在进行的回复（Esc）")
          .on_click((_e, cx) => this.stopWorking(cx)).child("⏹ 停止"))))
        .child(div().relative().flex_1())
        .child(div().relative().child(tico("ct-term", "terminal", "聊天记录 / 终端", () => (sub?.addr ? run("terminal.peek", { terminal: sub.addr }) : run("layout.select", { stack: "main-stack", child: "main" })))))
        .child(div().relative().child(tico("ct-find", "find", "查找聊天内容（⌘F）", (cx) => this.toggleFind(cx)).tooltip("在这个对话的聊天记录里搜关键词（⌘F）"))))
      .when(Boolean(this.previewPic), (el) => el.child(v_flex().mx(8).p(8).gap(6).bg(skc("#ffffff")).border_1().border_color(skc("#4b8bc5"))
        .child(h_flex().items_center().justify_between().text_size(11.5)
          .child(div().text_color(skc("#14365a")).font_semibold().child("图片预览（确认无误再发送）"))
          .child(h_flex().gap(6)
            .child(div().id("pv-open").px(7).h(20).flex().items_center().rounded(3).cursor_pointer().border_1().border_color(skc("#9cc3e6")).bg(skc("#f3f9ff")).text_color(skc("#14365a"))
              .on_click(() => exec("open", [this.previewPic.file]).catch(() => {})).child("系统大图打开"))
            .child(div().id("pv-close").px(7).h(20).flex().items_center().rounded(3).cursor_pointer().border_1().border_color(skc("#9cc3e6")).bg(skc("#ffffff")).text_color(skc("#14365a"))
              .on_click((_e, cx) => { this.previewPic = null; cx.notify(); }).child("收起"))))
        .child(h_flex().justify_center().bg(pal.dark ? pal.codeBg : "#f6f9fc").p(4).rounded(4).cursor_pointer()
          .on_click((_e, cx) => { this.previewPic = null; cx.notify(); })
          .child(image(this.previewPic.thumb).h(200)))))
      .when(this.fontBar, (el) => el.child(h_flex().mx(8).px(8).py(5).gap(8).items_center().bg(skc("#ffffff")).border_1().border_color(skc("#a9cbea")).text_size(11.5)
        .child(div().text_color(skc("#5b7898")).child("字号"))
        .children([[12, "小"], [13, "中"], [14.5, "大"], [16, "特大"]].map(([sz, label]) => div().id(`fsz-${sz}`).px(7).h(20).flex().items_center().rounded(3).cursor_pointer()
          .border_1().border_color(this.size === sz ? skc("#175599") : skc("#b8d4ee"))
          .bg(this.size === sz ? skc("#2475c9") : skc("#f5faff")).text_color(this.size === sz ? "#ffffff" : skc("#14365a"))
          .on_click((_e, cx) => { this.size = sz; try { localStorage.setItem("chat.size", String(sz)); } catch {} cx.notify(); }).child(label)))
        .child(div().w(1).h(14).bg(skc("#cde2f5")))
        .child(div().text_color(skc("#5b7898")).child("字色"))
        .children([["#112233", "经典黑"], ["#0b4c8c", "QQ蓝"], ["#1b5e20", "护眼绿"], ["#5b2c83", "非主流紫"]].map(([col, label], i) => div().id(`fcol-${i}`).px(7).h(20).flex().items_center().gap(4).rounded(3).cursor_pointer()
          .border_1().border_color(this.color === col ? skc("#175599") : skc("#b8d4ee"))
          .bg(this.color === col ? skc("#e6f2ff") : "#ffffff").text_color(col)
          .on_click((_e, cx) => { this.color = col; try { localStorage.setItem("chat.color", col); } catch {} cx.notify(); })
          .child(div().size(8).rounded(4).bg(col)).child(label)))
        .child(div().w(1).h(14).bg(skc("#cde2f5")))
        .child(div().id("fbold").w(22).h(20).flex().items_center().justify_center().rounded(3).cursor_pointer().font_bold().text_size(12.5)
          .border_1().border_color(this.bold ? skc("#175599") : skc("#b8d4ee"))
          .bg(this.bold ? skc("#2475c9") : skc("#f5faff")).text_color(this.bold ? "#ffffff" : skc("#14365a"))
          .tooltip("加粗")
          .on_click((_e, cx) => { this.bold = !this.bold; try { localStorage.setItem("chat.bold", this.bold ? "1" : "0"); } catch {} cx.notify(); })
          .child("B"))))
      .when(this.emoji, (el) => el.child(h_flex().mx(8).p(6).gap(3).flex_wrap().max_h(140).overflow_y_scrollbar().bg(skc("#ffffff")).border_1().border_color(skc("#79a7d4"))
        .children(QQ_FACES.map(([fid, name, em]) => div().id(`emo-${fid}`).size(28).flex().items_center().justify_center().rounded(3).cursor_pointer()
          .border_1().border_color("#ffffff00").hover((s) => s.bg(skc("#e6f2ff")).border_color(skc("#2475c9"))).tooltip(name)
          .on_click((_e, cx) => { this.input.set_value(this.input.value() + em); this.saveDraft(); this.emoji = false; cx.notify(); })
          .child(image(`mods/hualun-chat/faces/${fid}.png`).size(22))))))
      .when(this.quickOpen, (el) => el.child(h_flex().mx(8).p(6).gap(5).flex_wrap().max_h(84).overflow_y_scrollbar().bg(skc("#ffffff")).border_1().border_color(skc("#79a7d4")).text_size(11.5)
        .when(this.quickList.length === 0, (b) => b.child(div().px(4).text_color(skc("#5b7898")).child("还没有快捷命令")))
        .children(this.quickList.map((q, i) => {
          const live = this.quickLive.has(this.quickName(q, i));
          return h_flex().id(`qk-${i}`).h(22).pl(4).pr(7).gap(5).items_center().rounded(3).cursor_pointer()
            .border_1().border_color(live ? "#4caf6a" : skc("#b8d4ee")).bg(live ? (qqPal().dark ? "#1d3326" : "#effaf2") : skc("#f5faff"))
            .hover((s) => s.border_color(skc("#2475c9")).bg(skc("#e6f2ff"))).tooltip(live ? `运行中，点开看终端：${q.cmd}` : q.cmd)
            .on_click((_e, cx) => this.runQuick(q, i, cx))
            .child(div().w(15).h(15).flex().items_center().justify_center().rounded(2).text_size(10).font_semibold()
              .bg(live ? "#22c55e" : skc("#2475c9")).text_color("#ffffff").child(String(i + 1)))
            .child(div().max_w(120).truncate().text_color(skc("#14365a")).child(q.name))
            .when(live, (r) => r.child(div().id(`qk-stop-${i}`).text_size(10.5).text_color("#c9382e").hover((s) => s.font_bold()).tooltip("停止")
              .on_click((_e, cx) => { cx.stop_propagation(); this.stopQuick(q, i, cx); }).child("■")));
        }))))
      .child(v_flex().mx(8).mb(8).min_h(92).p(8).gap(6).bg(pal.msgBg).border_1().border_color(pal.border)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .when(this.pics.length > 0, (el) => el.child(h_flex().gap(6).flex_none()
          .children(this.pics.map((p, i) => div().id(`pic-${i}`).relative().size(44).rounded(3).border_1()
            .border_color(this.previewPic?.thumb === p.thumb ? pal.primary : pal.borderSoft).overflow_hidden().bg(pal.chatBg).cursor_pointer()
            .tooltip("点击放大预览")
            .on_click((_e, cx) => { this.previewPic = this.previewPic?.thumb === p.thumb ? null : p; cx.notify(); })
            .child(image(p.thumb).size(44))
            .child(div().id(`pic-x-${i}`).absolute().top(0).right(0).px(3).bg("#00000088").text_size(10).text_color("#ffffff").cursor_pointer()
              .on_click((_e, cx) => {
                cx.stop_propagation();
                if (this.previewPic?.thumb === p.thumb) this.previewPic = null;
                this.pics.splice(i, 1);
                this.saveDraft();
                cx.notify();
              }).child("×"))))))
        .child(div().flex_1().relative().track_focus(this.composerFocus)
          .when(Boolean(hint), el => el.key_context("HualunChatPrompt")
            .on_action("acceptChatPrompt", (_e, cx) => this.acceptPrompt({keystroke:"tab"}, cx, wantKey, lastMeIdx, hint))
            .on_key_down((e, cx) => this.acceptPrompt(e, cx, wantKey, lastMeIdx, hint)))
          .when(!this.input.value(), el => el.child(div().absolute().top(0).left(1).right(1).bottom(0)
            .overflow_hidden().text_size(13).text_color(pal.dark ? "#a6aeb8" : "#969da6")
            .child(hint || "输入消息，自动换行，按 Enter 发送")))
          .child(Textarea.new(this.input).w_full().text_size(13).text_color(pal.text)))
        .child(h_flex().justify_end().items_center().gap(8)
          .child(div().id("ct-close").h(24).px(12).flex().items_center().rounded(3).border_1().border_color(pal.btnBorder).bg(pal.chatBg)
            .text_size(12).text_color(pal.btnText).cursor_pointer().hover((s) => s.opacity(0.85))
            .on_click(() => run("layout.select", { stack: "main-stack", child: "main" })).child("关闭(C)"))
          .child(div().id("ct-send").h(24).px(14).flex().items_center().rounded(3).border_1().border_color(pal.primaryDark).bg(pal.primary)
            .text_size(12).text_color("#ffffff").cursor_pointer().hover((s) => s.opacity(0.85))
            .on_click((_e, cx) => this.send(cx)).child("发送(S)"))));
  }
}
