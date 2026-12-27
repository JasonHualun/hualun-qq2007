// 花伦：快速拍板条，放在对话窗口正下方。选项由 hualun-agents 从屏幕读出来放进 shared("hualun.choice")，
// 支持跨上下文随时点击或按 ⌘1/2/3 直选；自动汉化常见英文权限选项，配色融入 QQ 2007 冰蓝主题。
// 跨对话拍板时自动拉取对方 AI 拍板前的完整说明，就地滚动阅读，不再逼着去终端看。
import { View, div } from "gpui-kit";
import { providerOf } from "./provider-identity.js";
import { h_flex, v_flex, InputState, Input, TextView } from "gpui-base";
import { shared, setShared, theme, run, exec, home, focused, panes, settings } from "herdr";

// 换皮肤：下面代码里写的是冰蓝配色，显示时按当前皮肤换成对应颜色（皮肤表在 hualun-agents 的 SKINS）
const SKIN_KEY = {"#ffffff": "msgBg", "#5b9ad5": "border", "#d4e9fc": "secBot", "#5aaaf5": "barTop", "#2475c9": "primary", "#2f84d4": "barBot", "#17579d": "barBorder", "#175599": "primaryDark", "#15569c": "primaryDark", "#14365a": "btnText", "#5b7898": "headSub", "#6f8aa4": "headSub", "#79a7d4": "border", "#7aaed8": "border", "#8abae8": "border", "#4b8bc5": "btnBorder", "#e6f2ff": "navBg", "#e8f3ff": "navBg", "#e4f2fd": "navBg", "#9cc3e6": "borderSoft", "#b8d4ee": "borderSoft", "#a9cbea": "borderSoft", "#b5d4f0": "borderSoft", "#a6c9e8": "secBorder", "#0b2c52": "headText", "#f3f9ff": "headTop", "#f7fbff": "headTop", "#f6fbff": "toolTop", "#dbeeff": "btnBot", "#d4e8fa": "btnBot", "#f5faff": "btnTop", "#fbfdff": "btnTop", "#f3f8fd": "btnTop", "#174370": "navText", "#eff7fe": "chatBg", "#eef7ff": "codeBg", "#eef5fc": "secTop", "#e1f0fc": "secTop", "#cde2f5": "secBot", "#cce4f8": "secBot", "#e2f0fc": "toolBot", "#dceefc": "codeHead", "#d7ebfb": "headBot", "#0b5cb8": "aiColor"};
const skc = (hex) => (shared("hualun.qqPalette") ?? {})[SKIN_KEY[hex]] ?? hex;

const gloss = (el, top, bottom, h) => el.relative().bg(bottom).child(div().absolute().top(0).left(0).right(0).h(h / 2).bg(top));

// 把 Claude Code / Antigravity 常见英文权限选项翻成简短大白话中文（悬停仍可看原文）。
function zhCore(raw) {
  const l = String(raw ?? "").trim().toLowerCase();
  if (/^yes,?\s*(and\s+)?always allow\b.*conversation/.test(l) || /allow all.*this session/.test(l)) return "本次对话始终允许";
  if (/^yes,?\s*(and\s+)?always allow\b.*command/.test(l) || /don'?t ask again/.test(l)) return "同类命令始终允许";
  if (/^yes,?\s*(and\s+)?always allow/.test(l)) return "始终允许";
  if (/^yes,?\s*run\b/.test(l)) return "允许执行";
  if (/^yes,?\s*(edit|write|create|modify)\b/.test(l)) return "允许改文件";
  if (/^yes,?\s*read\b/.test(l)) return "允许读文件";
  if (/^yes,?\s*proceed\b/.test(l)) return "信任并继续";
  if (/^yes,?\s*allow\b/.test(l) || l === "yes" || l === "allow" || l === "allow once") return "允许一次";
  if (/^no,?\s*(cancel|deny|reject|stop)/.test(l) || l === "no" || l === "cancel" || l === "deny") return "拒绝 / 取消";
  if (/trust (this|the) (folder|project|workspace)/.test(l) && /^yes|^trust/.test(l)) return "信任这个文件夹";
  if (/^no,?\s*(exit|quit)/.test(l)) return "不信任，退出";
  if (/switch to auto mode/.test(l)) return "允许，并切到自动模式";
  // Gemini（agy）的「Write-in…」= 自己填，同 Claude 的 Type something
  if (/tell claude what to do|type something|other|^write[- ]?in\b/.test(l)) return "改口 / 自己说";
  if (/^submit( answers| all| selection)?$/.test(l)) return "提交";
  if (/^chat about this/.test(l)) return "聊聊这个（先不选）";
  if (/^next( question)?$/.test(l)) return "下一题";
  if (/^back$/.test(l)) return "返回";
  return "";
}

function zhChoice(raw) {
  const s0 = String(raw ?? "").trim();
  // 多选题的勾选框换成好认的 ☐ / ☑；框后面的字照样翻成中文
  const box = /^\[([ xX✔✓☑])\]\s*/.exec(s0);
  const prefix = box ? `${box[1] === " " ? "☐" : "☑"} ` : "";
  const body = box ? s0.slice(box[0].length).trim() : s0;
  return prefix + (zhCore(body) || body);
}


// 「同一道题」：同一个对话、同一个题目、同一串选项（勾选框状态不算），不看屏幕指纹。Codex 异步题不走这里。
function sameQuestionKey(c) {
  if (!c || c.codex || !c.addr) return "";
  return JSON.stringify([c.addr, c.summary || "", (c.items || []).map((x) => String(x.label).replace(/^\[[ xX✔✓☑]\]\s*/, ""))]);
}

// 切到该对话的 QQ 聊天窗，做法同侧栏点对话：有自己窗格的按终端聚焦；
// 没有窗格的（子对话、后台开的对话）直接把聊天窗指过去，不再按窗格号聚焦（会报 no such pane）。
function openChat(addr, name = "") {
  if (!addr) return;
  setShared("hualun.group", null);
  if (panes().some((x) => x.terminal === addr)) {
    setShared("hualun.chatTarget", null);
    run("pane.focus", { terminal: addr });
  } else {
    setShared("hualun.chatTarget", { addr, name: name || addr, parent: "" });
  }
  run("layout.select", { stack: "main-stack", child: "chat" });
}

// 大哥正在看发起拍板的那个对话时（终端聚焦或聊天窗正打开它），说明就在眼前，卡片不再自动展开重复显示。
const viewingSource = (addr) => Boolean(addr) && (focused()?.terminal === addr || shared("hualun.chatTarget")?.addr === addr);

export default class Decide extends View {
  init(_p, cx) {
    this.ctxKey = "";
    this.ctxText = "";
    this.ctxOpen = false;
    this.ctxManual = false;
    this.ctxLoading = false;
    this.cardW = 0;
    this.headH = 0;
    this.btnsH = 0;
    this.layoutKey = "";
    cx.timer.every(500, (cx) => {
      this.syncContext(cx);
      cx.notify();
    });
    // 多选题「改口 / 自己说」：在卡片上直接打字，点「勾好了，下一题」时一起填进去
    this.say = InputState.new({ placeholder: "在这里写你想说的，写完按回车" });
    this.sayFocused = false;
    this.say.on("focus", () => { this.sayFocused = true; });
    this.say.on("blur", () => { this.sayFocused = false; });
    this.say.on("submit", () => {
      if (!this.sayOn) return;
      const active = shared("hualun.choice");
      if (active?.codex) this.sayOne();
      else if (this.editorCard?.multi) this.next(this.editorCard);
      else this.sayOne(this.editorCard);
    });
  }

  // 拉取拍板来源对话的最后一条 AI 说明，供拍板条内就地阅读（支持全部 6 家引擎）。
  syncContext(cx) {
    const c = shared("hualun.choice");
    if (!c) {
      this.ctxKey = "";
      this.ctxText = "";
      this.ctxOpen = false;
      this.ctxManual = false;
      this.ctxLoading = false;
      return;
    }
    const isOther = !viewingSource(c.addr);
    // 同一道题屏幕指纹变了不算换题：不重拉说明、不改展开状态，免得卡片跳动。
    const key = `${c.addr}\0${sameQuestionKey(c) || c.token || c.summary || ""}`;
    if (key === this.ctxKey) {
      // 用户没手动点过收起/展开时，切到别的对话自动展开，切回本对话自动收起
      if (!this.ctxManual && this.ctxText) this.ctxOpen = isOther;
      return;
    }
    this.ctxKey = key;
    this.ctxText = "";
    this.ctxManual = false;
    this.ctxOpen = false;
    this.ctxLoading = true;
    const addr = c.addr;
    cx.spawn(async (cx) => {
      try {
        const gr = await exec("hc", ["get", addr, "--json"]);
        if (this.ctxKey !== key || gr.code !== 0) return;
        const g = JSON.parse(gr.stdout);
        const kind = providerOf(g);
        const isAgy = kind === "agy";
        const isCodex = kind === "codex";
        const isPi = kind === "pi";
        const isCodebuddy = kind === "codebuddy";
        const isDoubao = kind === "doubao";
        const script = `${home()}/.config/herdr-app/mods/hualun-chat/bin/talk.py`;
        const pid = String(g.foreground?.pid ?? g.pid ?? "");
        const cwd = String(g.foreground?.cwd ?? g.cwd ?? "");
        const cms = String(g.created_ms ?? 0);
        const hint = String(g.labels?.["qq.session"] || "");
        const sessArgs = hint ? ["--hint", hint] : [];
        let args;
        if (isAgy) args = [script, "agy", pid, cwd, cms, ...sessArgs];
        else if (isCodex) args = [script, "codex", pid, cwd, cms, ...sessArgs];
        else if (isPi) args = [script, "pi", pid, cwd, cms, ...sessArgs];
        else if (isCodebuddy) args = [script, "codebuddy", pid, cwd, cms, ...sessArgs];
        else if (isDoubao) args = [script, "doubao", pid, cwd, cms, ...sessArgs];
        else {
          const sid = g.labels?.["revive.session"] || hint;
          args = sid ? [script, sid] : null;
        }
        if (!args) return;
        const tr = await exec("python3", args);
        if (this.ctxKey !== key || tr.code !== 0) return;
        const data = JSON.parse(tr.stdout || "{}");
        const msgs = Array.isArray(data.msgs) ? data.msgs : [];
        let txt = "";
        for (let i = msgs.length - 1; i >= 0; i--) {
          if (msgs[i]?.who === "ai" && String(msgs[i]?.text || "").trim()) {
            txt = String(msgs[i].text).trim();
            break;
          }
        }
        if (txt) {
          this.ctxText = txt.slice(0, 3500);
          if (!this.ctxManual) this.ctxOpen = !viewingSource(addr);
        }
      } catch {}
      finally {
        if (this.ctxKey === key) this.ctxLoading = false;
        cx.notify();
      }
    });
  }

  // 自填和追问使用不同草稿，切换题目时只保留同一批次的内容，不写磁盘。
  syncKey(c) {
    if (!c) return null;
    if (c.codex) return c.step;
    // 勾选框状态不是新题。换题、换选项或换终端时必须清掉旧输入。
    return JSON.stringify([c.addr, c.token, c.summary, c.items.map(x => x.label.replace(/^\[[ xX✔✓☑]\]\s*/, ""))]);
  }
  syncEditor(c, mode) {
    const batch = c?.codex ? JSON.stringify([c.addr, c.codex.pid, c.codex.id]) : "";
    const key = this.syncKey(c);
    if (batch === this.batch && key === this.editorKey && mode === undefined) return;
    // 屏幕抓取每轮会有细小变化（窗格大小、光标位置），卡片指纹跟着变。只要还是同一个对话的同一道题，
    // 而大哥已经点开了「改口 / 自己说」，就绝不清空、不收起，只把卡片换成最新的那张。
    const q = sameQuestionKey(c);
    if (mode === undefined && !batch && !this.batch && q && q === this.editorQ && this.sayOn) {
      this.editorKey = key;
      this.editorCard = c;
      return;
    }
    // InputState 比输入框本身活得久，切题、收起或撤卡时不能让隐藏输入框继续接收回车。
    if (this.sayOn) this.say.blur();
    if (this.batch && this.editorKey != null) {
      const old = this.editors.get(this.editorKey) ?? {};
      old.mode = this.mode;
      if (this.mode) old[this.mode] = this.say.value();
      this.editors.set(this.editorKey, old);
    }
    // 同步权限卡可能临时抢占。只恢复同一终端、进程和问题的输入，绝不填进权限卡。
    if (batch !== this.batch) {
      const paused = (this.pausedEditors ??= new Map());
      if (this.batch) paused.set(this.editorAddr, { batch: this.batch, editors: this.editors, seen: Date.now() });
      const pending = shared("hualun.codexQuestions") ?? {};
      for (const [addr, saved] of paused) {
        const item = pending[addr];
        if (item ? saved.batch !== JSON.stringify([addr, item.pid, item.id]) : Date.now() - saved.seen > 180000)
          paused.delete(addr);
      }
      this.batch = batch;
      this.editorAddr = c?.addr;
      const saved = paused.get(c?.addr);
      this.editors = batch && batch === saved?.batch ? saved.editors : new Map();
      if (batch) paused.delete(c.addr);
    }
    this.editorKey = key;
    this.editorQ = sameQuestionKey(c);
    const saved = this.editors.get(key);
    this.mode = mode ?? saved?.mode ?? "";
    this.sayOn = Boolean(this.mode);
    this.say.set_value(saved?.[this.mode] ?? "");
  }

  codexAction(c, kind, n) {
    const active = shared("hualun.choice");
    if (!c?.codex || active?.busy || active?.codex?.id !== c.codex.id ||
        active.addr !== c.addr || active.codex.pid !== c.codex.pid || active.step !== c.step) return;
    const text = this.say.value().trim();
    if (kind === "write" && !text) return;
    setShared("hualun.otherText", { addr: c.addr, pid: c.codex.pid, codexId: c.codex.id,
      step: c.step, kind, n, text: kind === "ask" || kind === "write" ? text : "" });
    run("hualun-agents.card_say");
  }

  pickCard(c, n) {
    setShared("hualun.cardPick", {addr:c.addr, token:c.token, n});
    run(`hualun-agents.card_${n}`);
  }

  // 单选题「改口 / 自己说」：写的话交给 hualun-agents，由它移到打字那一行、粘进去回车
  sayOne(c) {
    const active = shared("hualun.choice");
    c ||= active;
    const text = this.say.value().trim();
    if (c?.codex) {
      if (this.batch === JSON.stringify([c.addr, c.codex.pid, c.codex.id]) && this.editorKey === c.step && this.mode)
        this.codexAction(c, this.mode);
      return;
    }
    if (!c || active?.addr !== c.addr || !c.token || active.token !== c.token || !text || this.batch || this.editorKey !== this.syncKey(c)) return;
    setShared("hualun.otherText", { addr: c.addr, token:c.token, text });
    this.say.blur();
    this.sayOn = false;
    this.say.set_value("");
    run("hualun-agents.card_say");
  }
  // 翻下一题：卡片输入框里写了话就经 shared("hualun.otherText") 交给 hualun-agents，由它粘进打字框
  next(c) {
    const active = shared("hualun.choice");
    if (!c || active?.addr !== c.addr || !c.token || active.token !== c.token) return;
    if (!c?.multi || this.batch || this.editorKey !== this.syncKey(c)) return;
    setShared("hualun.otherText", { addr:c.addr, token:c.token, text:this.sayOn ? this.say.value() : "" });
    if (this.sayOn) this.say.blur();
    this.sayOn = false;
    this.say.set_value("");
    run("hualun-agents.card_next");
  }
  render(cx) {
    const t = theme();
    const c = shared("hualun.choice");
    const qq = String(shared("hualun.skin") || "QQ冰蓝").startsWith("QQ");
    const retry = c?.codex && c.retry && c.retry !== this.retry &&
      this.editorAddr === c.addr && this.editorKey === c.step && this.sayOn;
    this.retry = c?.retry;
    this.syncEditor(c);
    if (!c) {
      this.headH = 0;
      this.btnsH = 0;
      this.layoutKey = "";
      return div();
    }
    if (retry && !c.busy && this.sayOn) {
      const batch = this.batch, mode = this.mode;
      cx.timer.after(30, () => {
        const active = shared("hualun.choice");
        if (this.batch === batch && this.mode === mode && active?.codex?.id === c.codex.id &&
            active.addr === c.addr && active.codex.pid === c.codex.pid && active.step === c.step && !active.busy)
          this.say.focus();
      });
    }
    // 多选题最后一个带勾的选项就是「Type something」打字框
    // 单选题：认翻译成「改口 / 自己说」的那项（Claude 的 Type something、Gemini 的 Write-in）
    const otherN = c.codex ? 0 : c.multi ? Math.max(0, ...c.items.filter((x) => /^\[[ xX✔✓☑]\]/.test(x.label)).map((x) => x.n))
      : (c.items.find((x) => zhChoice(x.label) === "改口 / 自己说")?.n ?? 0);
    // 题目或按钮内容变化时清空旧的实测高度，首帧按真实宽度估算，渲染后由 on_size_change 精确修正。
    const layoutKey = `${c.addr}\0${c.summary || ""}\0${c.items.map((x) => x.label).join("|")}\0${c.multi ? 1 : 0}\0${this.sayOn ? 1 : 0}\0${Math.round(this.cardW || 0)}`;
    if (layoutKey !== this.layoutKey) {
      this.layoutKey = layoutKey;
      this.headH = 0;
      this.btnsH = 0;
    }
    // 按实际可用宽度估算按钮排数（不再硬编码 700px，避免窄窗口折行后底部的改口输入框被 overflow_hidden 裁掉）。
    const availW = Math.max(240, (this.cardW || 520) - 22);
    const est = c.items.map((x) => {
      const txt = c.codex ? x.label : (x.n === otherN && this.sayOn ? (c.multi ? "☑ 改口 / 自己说 ✍" : "✍ 改口 / 自己说") : zhChoice(x.label));
      return Math.min(260, 50 + [...txt].reduce((w, ch) => w + (ch.charCodeAt(0) > 255 ? 12 : 7), 0));
    });
    if (c.multi) est.push(124);
    let rows = 1, line = 0;
    for (const w of est) { if (line && line + 6 + w > availW) { rows++; line = w; } else line += (line ? 6 : 0) + w; }
    if (c.explanation && this.explanation !== c.explanation && !viewingSource(c.addr)) {
      this.ctxOpen = true;
      this.ctxManual = true;
    }
    this.explanation = c.explanation;
    const context = c.explanation || this.ctxText;
    const showCtx = Boolean(context && (this.ctxOpen || (c.explanation && !this.ctxManual && !viewingSource(c.addr))));
    const ctxH = showCtx ? Math.min(200, Math.max(88, Math.ceil(context.length / 44) * 20 + 22)) : 0;
    const headH = this.headH > 0 ? this.headH : 34;
    const btnsH = this.btnsH > 0 ? this.btnsH : (rows * 26 + Math.max(0, rows - 1) * 6);
    const px = 18 + headH + (showCtx ? ctxH + 6 : 0) + (6 + btnsH) + (c.codex ? 32 : 0) + ((c.codex || otherN) && this.sayOn ? 32 : 0) + 2;
    if (px !== this.px) { this.px = px; run("layout.resize", { id: "decide", px }); }
    // 上面是「等你拍板 + 哪个对话 + 问的什么 + 看说明开关」，中间是可滚动的 AI 说明（按需展开），下面一排按钮放不下就换行。
    const card = v_flex().id("dc-card").size_full().px(10).py(8).gap(6).rounded(qq ? 6 : 10).border_1().overflow_hidden()
      .on_size_change((size, cx) => {
        const w = Math.round(size.width / (settings()?.zoom || 1));
        if (w > 0 && Math.abs(w - (this.cardW || 0)) >= 2) {
          this.cardW = w;
          cx.notify();
        }
      });
    const box = qq
      ? gloss(card.border_color(skc("#5b9ad5")), skc("#eef7ff"), skc("#d4e9fc"), 40)
      : card.bg(t.blocked + "14").border_color(t.blocked + "55");
    const head = h_flex().id("dc-head").relative().flex_none().w_full().gap(8).items_start()
      .on_size_change((size, cx) => {
        const h = Math.ceil(size.height / (settings()?.zoom || 1));
        if (h > 0 && Math.abs(h - (this.headH || 0)) >= 2) {
          this.headH = h;
          cx.notify();
        }
      })
      .child(div().relative().flex_none().px(7).h(20).flex().items_center().rounded(4)
        .bg(qq ? "#e5534b" : t.blocked).text_size(11.5).font_bold().text_color("#ffffff")
        .child("⚡ 等你拍板"))
      .when(Boolean(c.name), (el) => el.child(div().id("dc-src").relative().flex_none().max_w(160).truncate()
        .px(6).h(20).flex().items_center().rounded(3).cursor_pointer()
        .bg(qq ? skc("#ffffff") : t.background).border_1().border_color(qq ? skc("#9cc3e6") : t.border)
        .text_size(11).text_color(qq ? skc("#14365a") : t.muted)
        .hover((s) => s.opacity(0.85))
        .tooltip("点击切到这个对话的 QQ 聊天窗")
        .on_click(() => openChat(c.addr, c.name))
        .child(c.name)))
      // Claude 选择题：这一轮正文在聊天窗里也临时显示了一份，给个直达按钮。
      .when(Boolean(c.claudeAsk), (el) => el.child(div().id("dc-chat-full").relative().flex_none().px(6).h(20).flex().items_center().rounded(3).cursor_pointer()
        .bg(qq ? skc("#ffffff") : t.background).border_1().border_color(qq ? skc("#9cc3e6") : t.border)
        .text_size(11).text_color(qq ? skc("#175599") : t.accent)
        .hover((s) => s.opacity(0.85))
        .tooltip("切到这个对话的 QQ 聊天窗，看这一轮的完整正文和题目")
        .on_click(() => openChat(c.addr, c.name))
        .child("去聊天窗看全文")))
      .when(Boolean(c.rec && c.deadline), (el) => {
        const left = Math.max(0, Math.ceil((c.deadline - Date.now()) / 1000));
        const mm = Math.floor(left / 60), ss = String(left % 60).padStart(2, "0");
        return el.child(div().id("dc-cd").relative().flex_none().px(6).h(20).flex().items_center().rounded(3)
          .bg(qq ? "#fff6dc" : t.background).border_1().border_color(qq ? "#e2bf6a" : t.border)
          .text_size(11).text_color(qq ? "#8a5a00" : t.muted)
          .tooltip("到点没点，就自动选标了「推荐」的那项")
          .child(`⏱ ${mm}:${ss} 后自动选推荐`));
      })
      .child(div().id("dc-sum").relative().flex_1().min_w(0).max_h(34).overflow_hidden().whitespace_normal()
        .cursor_pointer().text_size(11.5).text_color(qq ? skc("#14365a") : t.foreground)
        .tooltip((c.detail || c.summary || "点击切到这个对话") + "\n\n（点击切到对应 QQ 聊天窗）")
        .on_click(() => openChat(c.addr, c.name))
        // Gemini 题头带「Question 1/2: 」：只有一题就去掉，多题翻成「第 1/2 题：」
        .child(String(c.summary || "点击查看详情后再拍板").replace(/^question\s+(\d+)\s*\/\s*(\d+)\s*[:：]\s*/i, (_m, i, n) => n === "1" ? "" : `第 ${i}/${n} 题：`)))
      .when(Boolean(context), (el) => el.child(div().id("dc-ctx-btn").relative().flex_none().px(7).h(20).flex().items_center().rounded(3).cursor_pointer()
        .bg(showCtx ? (qq ? skc("#e6f2ff") : t.accent + "22") : (qq ? skc("#ffffff") : t.background))
        .border_1().border_color(qq ? skc("#7aaed8") : t.border)
        .text_size(11).font_semibold().text_color(qq ? skc("#175599") : t.accent)
        .hover((s) => s.opacity(0.85))
        .tooltip(showCtx ? "收起 AI 说明" : "展开查看 AI 拍板前说的完整说明")
        .on_click((_e, cx) => { this.ctxManual = true; this.ctxOpen = !showCtx; cx?.notify?.(); })
        .child(showCtx ? "▲ 收起说明" : "📖 看说明")))
      .child(div().id("dc-term").relative().flex_none().px(6).h(20).flex().items_center().rounded(3).cursor_pointer()
        .bg(qq ? skc("#ffffff") : t.background).border_1().border_color(qq ? skc("#9cc3e6") : t.border)
        .text_size(10.5).text_color(qq ? skc("#5b7898") : t.muted)
        .hover((s) => s.opacity(0.85))
        .tooltip("临时瞄一眼原始终端")
        .on_click(() => run("terminal.peek", { terminal: c.addr }))
        .child("终端"))
      .when(!c.busy, el => el.child(div().id("dc-dismiss").relative().flex_none().size(20)
        .flex().items_center().justify_center().rounded(4).cursor_pointer().text_color(qq ? skc("#14365a") : t.foreground)
        .hover(s=>s.bg("#ffdddd")).tooltip(c.codex ? "关闭这道拍板，不提交答案" : "暂时收起这张拍板卡（不按键，换新问题会再弹）")
        .on_click((_,cx)=>{
          const active=shared("hualun.choice");
          if (active?.busy || active?.addr!==c.addr) return;
          if (c.codex) {
            if (active?.codex?.id!==c.codex.id || active.codex.pid!==c.codex.pid) return;
            setShared("hualun.dismissedQuestions",{...shared("hualun.dismissedQuestions"),[c.addr]:c.codex.id});
            const cards={...shared("hualun.codexQuestions")};
            if(cards[c.addr]?.id===c.codex.id) delete cards[c.addr];
            setShared("hualun.codexQuestions",cards);
            setShared("hualun.choice",null);
          } else {
            if (c.token) setShared("hualun.dismissedCardTokens",{...shared("hualun.dismissedCardTokens"),[c.addr]:c.token});
            setShared("hualun.choice",null);
          }
          cx.notify();
        }).child("×")));
    const ctxBox = showCtx ? div().id("dc-ctx").relative().w_full().h(ctxH).px(10).py(7).rounded(4).border_1()
      .bg(qq ? skc("#ffffff") : t.background).border_color(qq ? skc("#a9cbea") : t.border)
      .font_family("PingFang SC").text_size(12).text_color(qq ? skc("#14365a") : t.foreground)
      .overflow_y_scrollbar()
      .child(TextView.markdown(`dc-md-${c.addr}-${c.step ?? 0}-${context.length}`, context)
        .text_color(qq ? skc("#14365a") : t.foreground).selectable(true).raw_html(false)) : null;
    const btns = h_flex().id("dc-btns").relative().flex_none().w_full().flex_wrap().gap(6)
      .on_size_change((size, cx) => {
        const h = Math.ceil(size.height / (settings()?.zoom || 1));
        if (h > 0 && Math.abs(h - (this.btnsH || 0)) >= 2) {
          this.btnsH = h;
          cx.notify();
        }
      })
      .children(c.items.map((x) => {
        // 接了 API 网关（DeepSeek、中转站等）的对话里，「切到自动模式」选了就会卡住（安全检查只认 Anthropic 官方接口），标出来
        const cn = c.codex ? x.label
          : (x.n === otherN && this.sayOn ? (c.multi ? "☑ 改口 / 自己说 ✍" : "✍ 改口 / 自己说") : zhChoice(x.label)) + (c.gw && /auto mode/i.test(x.label) ? `（${c.gw} 上用不了，别选）` : "");
        const isNo = /^(?:拒绝|取消|始终拒绝|不信任)/.test(cn);
        const primary = x.n === c.cur;
        const key = x.n <= 3 ? `⌘${x.n}` : `${x.n}`;
        const btnBase = div().id(`dc-${x.n}`).relative().h(26).px(10).flex().items_center().gap(6).rounded(qq ? 4 : 7)
          .cursor_pointer().flex_none().max_w(260).overflow_hidden().text_size(11.5).border_1()
          .tooltip(x.n <= 3 ? `${x.label}（快捷键 ⌘${x.n}）` : x.label)
          .hover((s) => s.opacity(0.88))
          .on_click((_e, cx) => {
            // 改口 / 自己说：点一下打勾、下面冒出输入框；再点一下取消
            if (c.codex) return this.codexAction(c, "pick", x.n);
            if (x.n !== otherN) {
              return this.pickCard(c, x.n);
            }
            this.sayOn = !this.sayOn;
            this.editorCard = this.sayOn ? c : null;
            if (this.sayOn) {
              this.say.focus();
              cx?.timer?.after?.(30, () => { if (this.sayOn) this.say.focus(); });
            } else this.say.blur();
            cx?.notify?.();
          });
        const label = (color, bold) => [
          div().relative().text_size(10).opacity(0.7).text_color(color).child(key),
          div().relative().min_w(0).truncate().text_color(color).when(bold, (e) => e.font_semibold()).child(cn),
        ];
        if (qq) {
          if (primary) return gloss(btnBase.border_color(skc("#15569c")), skc("#5aaaf5"), skc("#2475c9"), 26).children(label("#ffffff", true));
          return gloss(btnBase.border_color(isNo ? "#d99a96" : skc("#7aaed8")), isNo ? "#ffffff" : skc("#ffffff"), isNo ? "#fdeeee" : skc("#e1f0fc"), 26)
            .children(label(isNo ? "#a8322c" : skc("#14365a"), false));
        }
        return btnBase
          .bg(primary ? t.accent : t.background)
          .border_color(primary ? t.accent : t.border)
          .children(label(primary ? "#ffffff" : t.foreground, primary));
      }));
    // 多选题：勾完点「下一题」，不用每勾一个卡片就收起来
    const nextBtn = c.multi ? div().id("dc-next").relative().h(26).px(12).flex().items_center().rounded(qq ? 4 : 7)
      .cursor_pointer().flex_none().text_size(11.5).font_semibold().border_1()
      .bg(qq ? "#ffd34d" : t.accent).border_color(qq ? "#c98a12" : t.accent).text_color(qq ? "#7a3d00" : "#ffffff")
      .tooltip("这题勾好了，翻到下一题（最后会有一页让你确认提交）")
      .hover((s) => s.opacity(0.88))
      .on_click(() => this.next(c))
      .child("勾好了，下一题 →") : null;
    const inputMode = this.mode;
    const control = (kind, title) => div().id("dc-" + kind).relative().h(26).px(9).flex().items_center()
      .rounded(4).border_1().cursor_pointer().text_size(11.5)
      .bg(this.mode === kind ? (qq ? skc("#2475c9") : t.accent) : (qq ? "#ffffff" : t.background))
      .border_color(qq ? skc("#7aaed8") : t.border)
      .text_color(this.mode === kind ? "#ffffff" : (qq ? skc("#14365a") : t.foreground))
      .hover((s) => s.opacity(0.85)).on_click((_e, cx) => {
        const current = shared("hualun.choice");
        if (c.busy || current?.busy || current?.codex?.id !== c.codex.id || current.step !== c.step ||
            current.addr !== c.addr || current.codex.pid !== c.codex.pid) return;
        if (kind === "back") return this.codexAction(c, "back");
        this.syncEditor(c, this.mode === kind ? "" : kind);
        if (this.sayOn) this.say.focus();
        cx?.notify?.();
      }).child(title);
    const last = !c.codex?.questions || c.step + 1 === c.codex.questions.length;
    const controls = c.codex ? h_flex().relative().flex_none().w_full().h(26).gap(6).items_center()
      .when(c.step > 0, (el) => el.child(control("back", "← 上一题")))
      .child(control("write", "其他 / 自己填写"))
      .child(control("ask", "先问清楚"))
      .child(div().relative().truncate().text_size(11).text_color(qq ? skc("#5b7898") : t.muted)
        .child(c.busy ? (this.mode === "ask" ? "正在追问，暂不能提交答案…" : "正在提交…") : this.mode === "ask" ? "只追问，不提交答案" : last ? "选定后提交" : "选定后进入下一题")) : null;
    const sayRow = (c.codex || otherN) && this.sayOn ? h_flex().relative().flex_none().w_full().h(26).px(8).gap(6).items_center().rounded(4).border_1()
      .bg(qq ? skc("#ffffff") : t.background).border_color(qq ? skc("#9cc3e6") : t.border)
      .child(div().relative().flex_none().text_size(11.5).font_semibold().text_color(qq ? skc("#175599") : t.accent).child(c.codex ? (this.mode === "ask" ? "想问什么？" : "我的回答") : "✍ 改口 / 自己说："))
      .child(Input.new(this.say).flex_1().text_size(11.5).text_color(qq ? skc("#14365a") : t.foreground))
      .when(!c.multi, (el) => el.child(div().id("dc-say").relative().flex_none().h(20).px(10).flex().items_center().rounded(3)
        .cursor_pointer().text_size(11.5).font_semibold().bg(qq ? skc("#2475c9") : t.accent).text_color("#ffffff")
        .hover((s) => s.opacity(0.88)).on_click(() => {
          if (!c.codex) return this.sayOne(c);
          if (inputMode === this.mode) this.codexAction(c, inputMode);
        })
        .child(c.codex ? (this.mode === "ask" ? "只追问" : last ? "提交" : "下一题") : "发送"))) : null;
    return box
      .child(head)
      .when(Boolean(ctxBox), (el) => el.child(ctxBox))
      .child(nextBtn ? btns.child(nextBtn) : btns)
      .when(Boolean(controls), (el) => el.child(controls))
      .when(Boolean(sayRow), (el) => el.child(sayRow));
  }
}
