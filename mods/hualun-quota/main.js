// 底部额度栏：按当前打开/聚焦的大模型显示对应额度（Claude 显示 Claude，Antigravity/Gemini 显示 Gemini 真实 5小时/本周进度条与重置倒计时）。
// 只显示本机装了的：看 <数据文件夹>/models.json 里有哪些 provider（安装脚本按本机找到的 Agent 生成）。
// Claude 订阅额度：读 <数据文件夹>/quota.json（Claude Code 状态栏命令 herdr-statusline 写入，安装脚本经你同意后接上）。
// Gemini 订阅额度：通过官方 `agy -p "/usage"` 获取并缓存到 <数据文件夹>/gemini-quota.json（本 mod 自带的 agy_usage.py）。
// 今日花费：hualun-agents 的 scan.py 汇总进 hualun-desk.json 的 today（按 API 价折算，订阅用户只是参考）。
import { View, div, svg } from "gpui-kit";
import { providerOf } from "./provider-identity.js";
import { h_flex } from "gpui-base";
import { exec, home, readTextFile, watchFolder, theme, notify, run, layout, focused, panes, agents, terminals, shared, setShared } from "herdr";
// 数据文件夹：先看指针 ~/.config/herdr-app/hualun-qq2007.json 里的 dataDir，没有就用旧位置 ~/.claude/herdr-quota。
// DATA 先给旧位置，指针读到后改掉；一启动就要读数据的地方先 await DATA_READY。
let DATA = `${home()}/.claude/herdr-quota`;
const DATA_READY = readTextFile(`${home()}/.config/herdr-app/hualun-qq2007.json`).then((x) => {
  try { let d = JSON.parse(x || "{}").dataDir; if (typeof d === "string" && d.startsWith("~/")) d = home() + d.slice(1); if (typeof d === "string" && (d.startsWith("/") || /^[A-Za-z]:[\\/]/.test(d))) DATA = d.replace(/[\/]+$/, "") || d; } catch {}
  return DATA;
}).catch(() => DATA);
const dread = (rel) => DATA_READY.then((d) => readTextFile(`${d}/${rel}`));

const findNode = (n, id) => n?.id === id ? n : (n?.children ?? []).reduce((f, c) => f ?? findNode(c, id), null);

const WINDOWS = [["five_hour", "5小时"], ["seven_day", "本周"]];

function resetMs(v) {
  if (v == null) return null;
  if (typeof v === "number") return v < 1e12 ? v * 1000 : v;
  const ms = Date.parse(v);
  return Number.isNaN(ms) ? null : ms;
}

function span(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `${m}分`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}时${m % 60 ? `${m % 60}分` : ""}`;
  const d = Math.floor(h / 24);
  return `${d}天${h % 24 ? `${h % 24}时` : ""}`;
}

export default class Quota extends View {
  init(_props, cx) {
    Object.defineProperty(this, "dir", { get: () => `${DATA}` });
    this.data = null;
    this.gemini = null;
    this.grok = null;
    this.grokStatus = "unavailable";
    this.expiring = [];
    this.gemBusy = false;
    this.lastAddr = null;
    this.installed = null;   // null = 还没读到 models.json，先当全装了
    this.gemWorking = new Set();
    this.lastGemRefreshAt = 0;
    this.load(cx);
    this.refreshGemini(cx, false);
    // Wait for the configured provider list before querying Grok.
    // 每分钟刷新本地文件与倒计时，每 2 分钟后台刷新一次 Gemini 实时额度；并在任意 Gemini 对话刚聊完一轮（working -> idle）时自动强刷。
    cx.timer.every(60000, (cx) => this.load(cx));
    cx.timer.every(2 * 60000, (cx) => this.refreshGemini(cx, false));
    cx.timer.every(3000, (cx) => this.watchGeminiTurns(cx));
    cx.timer.every(60000, (cx) => this.refreshGrok(cx));
    cx.spawn(async (cx) => {
      await DATA_READY;
      await exec("mkdir", ["-p", this.dir]);
      for (;;) {
        try { await watchFolder(this.dir); } catch { return; }
        this.load(cx);
      }
    });
  }

  activeProvider() {
    const f = focused();
    if (f?.terminal) this.lastAddr = f.terminal;
    else if (!this.lastAddr) this.lastAddr = panes().find((p) => p.terminal && p.focused)?.terminal ?? panes().find((p) => p.terminal)?.terminal ?? null;
    const addr = shared("hualun.group")?.parent || shared("hualun.chatTarget")?.addr || this.lastAddr;
    if (!addr) return "both";
    const a = agents().find((x) => x.address === addr) ?? panes().find((p) => p.terminal === addr);
    const k = terminals().find((x) => x.address === addr);
    const kind = providerOf({ ...(a || {}), ...(k || {}), program: a?.program || k?.program });
    return kind === "agy" ? "gemini" : ["codex", "grok", "claude"].includes(kind) ? kind : "both";
  }

  load(cx) {
    cx.spawn(async (cx) => {
      const text = await dread(`quota.json`).catch(() => "");
      try { this.data = text ? JSON.parse(text) : null; } catch {}
      const mtext = await dread(`models.json`).catch(() => "");
      try {
        const ids = (JSON.parse(mtext)?.providers ?? []).map((x) => x?.id);
        const firstGrok = !this.installed?.grok && ids.includes("grok");
        this.installed = { claude: ids.includes("claude") || ids.includes("deepseek"), gemini: ids.includes("gemini"), grok: ids.includes("grok") };
        setShared("hualun.grokInstalled", this.installed.grok);
        if (firstGrok) this.refreshGrok(cx);
      } catch {}
      const desk = await dread(`hualun-desk.json`).catch(() => "");
      try { this.today = desk ? JSON.parse(desk).today : null; } catch {}
      const gtext = await dread(`gemini-quota.json`).catch(() => "");
      try {
        const g = gtext ? JSON.parse(gtext) : null;
        if (g?.windows?.length) this.gemini = g;
      } catch {}
      const ltext = await dread(`quota-accounts.json`).catch(() => "");
      try { this.checkExpiryAlerts(ltext ? JSON.parse(ltext) : null); } catch {}
      this.warn();
      cx.notify();
    });
  }

  checkExpiryAlerts(ledger) {
    const accs = Array.isArray(ledger?.accounts) ? ledger.accounts : [];
    const nowBj = new Date(Date.now() + 8 * 3600000);
    const todayIso = nowBj.toISOString().slice(0, 10);
    const todayUtc = Date.parse(`${todayIso}T00:00:00Z`);
    const soon = [];
    for (const a of accs) {
      const s = String(a?.expiresAt || "").trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) continue;
      const expUtc = Date.parse(`${s}T00:00:00Z`);
      if (Number.isNaN(expUtc)) continue;
      const days = Math.round((expUtc - todayUtc) / 86400000);
      if (days <= 7) {
        const name = a.label || a.id || "订阅账号";
        const desc = days < 0 ? `${name} 已过期 ${-days} 天（${s}）` : (days === 0 ? `${name} 今天到期（${s}）` : `${name} 剩 ${days} 天到期（${s}）`);
        soon.push({ name, expiresAt: s, days, desc });
      }
    }
    soon.sort((a, b) => a.days - b.days);
    this.expiring = soon;
    setShared("hualun.walletExpiring", soon);
    if (soon.length > 0) {
      const key = `${todayIso}:${soon.map((x) => `${x.name}=${x.expiresAt}`).join(",")}`;
      let prev = "";
      try { prev = localStorage.getItem("wallet_exp_notified") || ""; } catch {}
      if (prev !== key) {
        try { localStorage.setItem("wallet_exp_notified", key); } catch {}
        notify({
          title: "会员到期提醒",
          body: soon.map((x) => x.desc).join("；"),
          level: "warning",
        });
      }
    }
  }

  has(p) { return this.installed ? this.installed[p] : true; }

  watchGeminiTurns(cx) {
    if (!this.has("gemini")) return;
    let finished = false;
    const nowWorking = new Set();
    for (const a of agents()) {
      const sig = `${a.app || ""} ${a.command || ""} ${a.name || ""}`.toLowerCase();
      if (!/antigravity|agy|gemini/.test(sig)) continue;
      if (a.status === "working") nowWorking.add(a.terminal);
      else if (this.gemWorking.has(a.terminal)) finished = true;
    }
    this.gemWorking = nowWorking;
    if (finished && Date.now() - this.lastGemRefreshAt >= 15000) {
      this.refreshGemini(cx, true);
    }
  }

  refreshGemini(cx, force = false) {
    if (this.gemBusy || !this.has("gemini")) return;
    this.gemBusy = true;
    this.lastGemRefreshAt = Date.now();
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const args = [`${home()}/.config/herdr-app/mods/hualun-quota/agy_usage.py`, ...(force ? ["--force"] : [])];
        const r = await exec("python3", args, { timeout: 30000 });
        if (r.code === 0 && r.stdout) {
          const g = JSON.parse(r.stdout);
          if (g?.windows?.length) this.gemini = g;
        }
      } catch {}
      this.gemBusy = false;
      this.warn();
      cx.notify();
    });
  }

  refreshGrok(cx) {
    if (!this.installed?.grok || this.grokBusy) return;
    this.grokBusy = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec(`${home()}/.local/bin/herdr-wallet`, ["grok-week"], { timeout: 25000 });
        const data = JSON.parse(r.stdout || "null");
        this.grok = data && Number.isFinite(data.used) && Number.isFinite(data.reset) ? data : null;
        this.grokStatus = this.grok ? "ok" : data?.status || "unavailable";
        if (this.grok && cx.timer?.after) {
          const resetAt = resetMs(this.grok.reset);
          cx.timer.after(Math.max(0, resetAt - Date.now()) + 50, (cx) => {
            if (resetMs(this.grok?.reset) !== resetAt || resetAt > Date.now()) return;
            this.grok = null; this.grokStatus = "expired"; cx.notify(); this.refreshGrok(cx);
          });
        }
      } catch { this.grok = null; this.grokStatus = "unavailable"; }
      this.grokBusy = false;
      cx.notify();
    });
  }

  // 快见底提醒：任何一格到 90% 提醒一次（同一个重置周期只提醒一次）。
  warn() {
    this.warned ??= new Set();
    const rl = this.data?.rate_limits ?? {};
    const all = [
      ...WINDOWS.filter(([k]) => rl[k]).map(([k, label]) => [`Claude ${label}`, rl[k]]),
      ...(this.gemini?.windows ?? []).map(([label, w]) => [`Gemini ${label}`, w]),
    ];
    for (const [name, w] of all) {
      const key = `${name}@${w.resets_at}`;
      if ((w.used_percentage ?? 0) >= 90 && !this.warned.has(key)) {
        this.warned.add(key);
        notify({ title: `${name}额度快用完了`, body: `已用 ${Math.round(w.used_percentage)}%`, level: "warning" });
      }
    }
  }

  color(t, pct) {
    if (pct >= 90) return t.blocked;
    if (pct >= 70) return t.working;
    return t.accent;
  }

  item(t, label, w, now, key = label) {
    const pct = Math.round(w.used_percentage ?? 0);
    const rem = Math.max(0, 100 - pct);
    const reset = resetMs(w.resets_at);
    const resetTip = reset != null && reset > now ? ` · ${span(reset - now)}后重置` : "";
    return h_flex().id(`q-${key}`).gap(6).items_center().tooltip(`${label}：已用 ${pct}%，剩余 ${rem}%${resetTip}`)
      .child(div().text_color(t.dim).child(label))
      .child(div().w(44).h(5).rounded(3).bg(t.border)
        .child(div().h_full().w(Math.min(44, (44 * pct) / 100)).rounded(3).bg(this.color(t, pct))))
      .child(div().text_color(pct >= 70 ? this.color(t, pct) : t.foreground).child(`${pct}%`))
      .when(reset != null && reset > now, (el) => el.child(div().id(`reset-${key}`).text_color(t.dim).child(`↻${span(reset - now)}`)));
  }

  // 聊天窗正在看的那个对话用了多少上下文（hualun-chat 算好放在 shared 里）
  ctxItem(t) {
    const pct = shared("hualun.ctxPct");
    const col = pct >= 80 ? t.blocked ?? "#e5534b" : pct >= 50 ? "#d69d2c" : "#3fa34d";
    return h_flex().id("q-ctx").gap(6).items_center()
      .tooltip(`正在看的这个对话已用 ${pct}% 上下文。到 80% 以上快自动压缩了，聊完一段时可以发 /compact 主动压缩。`)
      .child(div().text_color(t.dim).child("上下文"))
      .child(div().text_color(pct >= 50 ? col : t.foreground).child(`${pct}%`));
  }

  render() {
    const t = theme();
    const now = Date.now();
    const provider = this.activeProvider();
    // Codex 只显示当前会话提供的窗口，不能回退到其他订阅。
    const showClaude = provider !== "codex" && provider !== "grok" && this.has("claude") && (provider === "claude" || provider === "both" || !this.has("gemini"));
    const showGemini = provider !== "codex" && provider !== "grok" && this.has("gemini") && (provider === "gemini" || provider === "both" || !this.has("claude"));
    const rl = this.data?.rate_limits;
    const shown = WINDOWS.filter(([k]) => rl?.[k]);
    const age = this.data?.updated ? now - this.data.updated * 1000 : 0;
    const hasGem = Boolean(this.gemini?.windows?.length);
    const gAge = hasGem && this.gemini.at ? now - this.gemini.at : 0;

    let bar = h_flex().size_full().px(14).gap(14).items_center().bg(t.chrome).border_t(1).border_color(t.border)
      .text_size(11.8).text_color(t.muted);

    if (provider === "codex") {
      const usage = shared("hualun.codexUsage");
      const addr = shared("hualun.group")?.parent || shared("hualun.chatTarget")?.addr || this.lastAddr;
      const windows = (usage?.addr === addr ? usage?.windows ?? [] : []).filter(([, w]) => {
        const reset = resetMs(w.resets_at);
        return reset == null || reset > now;
      });
      bar = bar.child(div().text_color(t.foreground).child("Codex"));
      bar = windows.length
        ? bar.children(windows.map(([label, w], i) => this.item(t, label, w, now, `codex-${i}`)))
        : bar.child(div().text_color(t.dim).child("暂未获取"));
    }
    if (provider === "grok") {
      const reset = resetMs(this.grok?.reset);
      const used = this.grok?.used;
      bar = bar.child(div().text_color(t.foreground).child("Grok"));
      bar = used == null || reset == null || reset <= now
        ? bar.child(div().text_color(t.dim).tooltip("从 Grok CLI 的 grok usage 读取周额度").child(this.grokBusy ? "正在查询额度…" : this.grokStatus === "not-installed" ? "未安装 Grok" : this.grokStatus === "expired" || (reset != null && reset <= now) ? "额度已重置，等待更新" : "额度暂不可用"))
        : bar.child(div().tooltip(`Grok 周额度已用 ${Math.round(used)}%，${reset > now ? `约 ${span(reset-now)} 后重置` : "等待下次额度更新"}`).text_color(used >= 85 ? (t.blocked ?? "#e5534b") : t.foreground).child(`本周 ${Math.round(used)}% · ↻${reset > now ? span(reset-now) : "更新中"}`));
    }
    if (showClaude) {
      bar = bar.child(div().text_color(t.foreground).child("Claude"));
      if (!shown.length) {
        bar = bar.child(div().id("q-none").text_color(t.dim)
          .tooltip("订阅额度来自 Claude Code 的状态栏命令 herdr-statusline（安装脚本会问要不要接上）。用 API Key / DeepSeek 的没有订阅额度，这里一直空着是正常的。")
          .child("发一条消息后显示"));
      } else {
        bar = bar
          .children(shown.map(([k, label]) => this.item(t, label, rl[k], now)))
          .when(this.today > 0, (el) => el.child(h_flex().id("today").gap(6).tooltip("今天按 API 价折算的花费")
            .child(div().text_color(t.dim).child("今日"))
            .child(div().text_color(t.foreground).child(`$${this.today.toFixed(2)}`))))
          .when(age > 10 * 60000, (el) => el.child(div().text_color(t.dim).child(`${span(age)}前`)));
      }
    }

    if (showClaude && showGemini) {
      bar = bar.child(div().w(1).h(12).bg(t.border));
    }

    if (showGemini) {
      bar = bar.child(div().text_color(t.foreground).child("Gemini"));
      if (hasGem) {
        bar = bar
          .children(this.gemini.windows.map(([label, w]) => this.item(t, label, w, now, `g-${label}`)))
          .when(gAge > 10 * 60000, (el) => el.child(div().id("g-age").text_color(t.dim).child(`${span(gAge)}前`)));
      } else {
        bar = bar.child(div().text_color(t.dim).child(this.gemBusy ? "正在查询 Gemini 额度…" : "点右侧 ↻ 刷新 Gemini 额度"));
      }
      bar = bar.child(div().id("g-refresh").px(5).h(18).flex().items_center().rounded(4).cursor_pointer()
        .text_size(11).text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("立即刷新 Gemini 实时额度")
        .on_click((_e, cx) => this.refreshGemini(cx, true))
        .child(this.gemBusy ? "…" : "↻"));
    }

    return bar
      // 聊天窗正在看的那个对话的上下文占比（Claude、Gemini 都有）
      .when(shared("hualun.ctxPct") != null, (el) => el.child(div().w(1).h(12).bg(t.border)).child(this.ctxItem(t)))
      .child(div().flex_1());
  }
}
