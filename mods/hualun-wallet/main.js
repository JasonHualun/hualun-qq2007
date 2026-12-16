// 花伦：QQ 2007「💰 额度账本」弹窗——多账号切号重置倒计时（Claude/Gemini）、DeepSeek 实时余额、CodeBuddy/豆包积分登记。
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, home, props, openOverlay, closeOverlay, shared, setShared, notify } from "herdr";

const DEFAULT_PAL = {
  label: "QQ 冰蓝", barTop: "#6fb6f5", barBot: "#2f84d4", barBorder: "#17579d",
  btnTop: "#fbfdff", btnBot: "#d4e8fa", btnBorder: "#4b8bc5", btnText: "#14365a",
  msgBg: "#ffffff", chatBg: "#eff7fe", text: "#112233", headSub: "#5b7898",
  border: "#79a7d4", borderSoft: "#b8d4ee", secTop: "#eef5fc", secBot: "#cde2f5",
  primary: "#2475c9", primaryDark: "#175599", navBg: "#e6f2ff", navText: "#174370",
  dark: false,
};

const gloss = (el, top, bottom, h) => el.relative().bg(bottom).child(div().absolute().top(0).left(0).right(0).h(h / 2).bg(top));

const TOKEN_COLORS = {
  claude: "#e07a1f",
  gemini: "#2475c9",
  codex: "#1f9d55",
  pi: "#7c3aed",
  codebuddy: "#0891b2",
  grok: "#111111",
};

const fmtTokens = (n) => {
  const v = Number(n || 0);
  if (v <= 0) return "0";
  if (v >= 1e8) return `${(v / 1e8).toFixed(v >= 1e9 ? 1 : 2)} 亿`;
  if (v >= 1e4) return `${(v / 1e4).toFixed(v >= 1e6 ? 0 : 1)} 万`;
  return String(Math.round(v));
};

const fmtTokensShort = (n) => {
  const v = Number(n || 0);
  if (v <= 0) return "—";
  if (v >= 1e8) return `${(v / 1e8).toFixed(1)}亿`;
  if (v >= 1e4) return `${Math.round(v / 1e4)}万`;
  return String(Math.round(v));
};

// Codex 回报的是整个周期已用的比例，包含休息时间。只外推至本次重置。
function quotaDuration(seconds) {
  const minutes = Math.ceil(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (minutes <= 0) return "0 分钟";
  return [days && days+" 天", hours%24 && hours%24+" 小时", minutes%60 && minutes%60+" 分钟"].filter(Boolean).join(" ");
}

function weeklyForecast(sample, now) {
  if (!sample) return {title:"暂无周额度数据"};
  const {used, at, reset} = sample;
  const elapsed = at - (reset - 604800);
  if (![used,at,reset].every(Number.isFinite) || used<0 || used>100 || at>now || elapsed<0 || elapsed>=604800)
    return {title:"暂无周额度数据"};
  if (now >= reset) return {title:"已到重置时间，等待新额度"};
  const left = reset-now;
  const info = {remaining:Math.round((100-used)*10)/10, reset:quotaDuration(left),
    age:now-at>=3600 ? quotaDuration(now-at)+"前更新" : ""};
  if (used===100) return {...info,title:"本周额度已用完",tone:"warn"};
  if (used===0 || elapsed<3600) return {...info,title:"用量积累中，暂不预测"};
  const daily = used * 86400 / elapsed;
  const until = at + (100-used)*elapsed/used - now;
  const rate = "日均用掉 "+Number(daily.toFixed(2))+"%";
  if (until<=0) return {...info,title:"已过预计耗尽时间，等待新用量",rate};
  if (until>=left) return {...info,title:"预计能撑到重置",rate,tone:"ok"};
  return {...info,title:"预计还能用 "+quotaDuration(until),rate,
    warning:"提前 "+quotaDuration(left-until)+" 用完",tone:"warn"};
}

export default class HualunWallet extends View {
  init(_p, cx) {
    this.overlayId = props()?.overlay;
    if (this.overlayId) setShared("hualun.hubOverlayId", this.overlayId);
    this.loading = true;
    this.error = "";
    this.data = { updatedAt: "", accounts: [], apiBalances: [], credits: [], todayUsd: 0, tokenLedger: null, summary: {} };
    this.editAccId = null;
    this.editExpAccId = null;
    this.confirmDelAcc = null;
    this.confirmSwitch = null; // "claude" | "gemini"
    this.confirmRestart = false;
    this.restarting = false;
    this.tokenRange = "7d"; // "today" | "7d" | "30d" | "90d" | "all"
    this.grokWeek = null;
    this.grokWeekStatus = "unavailable";
    this.renameIn = InputState.new({ placeholder: "输入账号昵称，如 Gemini 主号" });
    this.expIn = InputState.new({ placeholder: "到期日 YYYY-MM-DD（如 2027-03-09）" });
    this.refresh(cx, false);
    cx.timer.every(60000, (cx) => { this.readCodexWeek(cx); this.readGrokWeek(cx); });
    this.readGrokWeek(cx);
  }

  readCodexWeek(cx) {
    if (this.weekBusy) return;
    this.weekBusy = true;
    cx.spawn(async (cx) => {
      try {
        const res = await exec(this.walletBin(), ["codex-week"], { timeout: 5000 });
        this.week = JSON.parse(typeof res === "string" ? res : res.stdout);
      } catch { this.week = null; }
      finally { this.weekBusy = false; cx.notify(); }
    });
  }

  readGrokWeek(cx) {
    if (shared("hualun.grokInstalled") !== true || this.grokWeekBusy) return;
    this.grokWeekBusy = true;
    cx.spawn(async (cx) => {
      try {
        const res = await exec(this.walletBin(), ["grok-week"], { timeout: 25000 });
        const data = JSON.parse(typeof res === "string" ? res : res.stdout);
        this.grokWeek = Number.isFinite(data?.used) && Number.isFinite(data?.reset) ? data : null;
        this.grokWeekStatus = this.grokWeek ? "ok" : data?.status || "unavailable";
        if (this.grokWeek && cx.timer?.after) {
          const resetAt = this.grokWeek.reset * 1000;
          cx.timer.after(Math.max(0, resetAt - Date.now()) + 50, (cx) => {
            if (this.grokWeek?.reset * 1000 !== resetAt || resetAt > Date.now()) return;
            this.grokWeek = null; this.grokWeekStatus = "expired"; cx.notify(); this.readGrokWeek(cx);
          });
        }
      } catch { this.grokWeek = null; this.grokWeekStatus = "unavailable"; }
      finally { this.grokWeekBusy = false; cx.notify(); }
    });
  }

  walletBin() {
    return `${home()}/.local/bin/herdr-wallet`;
  }

  switchTab(mod, w = 840, h = 0.84) {
    const cur = this.overlayId ?? props()?.overlay;
    if (cur) closeOverlay(cur);
    const id = openOverlay({ mod, kind: "dialog", key: "hualun-hub", width: w, height: h });
    setShared("hualun.hubOverlayId", id);
  }

  async _doRefresh(cx, force = false) {
    this.loading = true;
    this.error = "";
    cx.notify();
    try {
      const args = force ? ["scan", "--force"] : ["scan"];
      const out = await exec(this.walletBin(), args, { timeout: 25000 });
      const text = typeof out === "string" ? out : (out?.stdout ?? "");
      const parsed = JSON.parse(text || "{}");
      if (parsed && Array.isArray(parsed.accounts)) {
        this.data = parsed;
      } else {
        this.error = parsed?.error || "扫描返回格式异常";
      }
    } catch (e) {
      this.error = `刷新失败：${String(e?.message ?? e).slice(0, 120)}`;
    } finally {
      this.loading = false;
      cx.notify();
    }
  }

  refresh(cx, force = false) {
    this.readCodexWeek(cx);
    cx.spawn(async (cx) => {
      await this._doRefresh(cx, force);
    });
  }

  saveRename(cx) {
    const id = this.editAccId;
    const label = (this.renameIn.value() || "").trim();
    if (!id || !label) return;
    this.editAccId = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const out = await exec(this.walletBin(), ["rename-account", "--id", id, "--label", label], { timeout: 10000 });
        const res = JSON.parse((typeof out === "string" ? out : out?.stdout) || "{}");
        if (res.ok === false) throw new Error(res.error || "改名失败");
        notify({ title: "额度账本", body: res.message || "已更新昵称" });
        await this._doRefresh(cx, false);
      } catch (e) {
        notify({ title: "改名失败", body: String(e?.message ?? e).slice(0, 120), level: "warning" });
      }
    });
  }

  saveExpiry(cx, clear = false) {
    const id = this.editExpAccId;
    const val = clear ? "" : (this.expIn.value() || "").trim();
    if (!id) return;
    this.editExpAccId = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const out = await exec(this.walletBin(), ["set-expiry", "--id", id, "--date", val], { timeout: 10000 });
        const res = JSON.parse((typeof out === "string" ? out : out?.stdout) || "{}");
        if (res.ok === false) throw new Error(res.error || "设置到期日失败");
        notify({ title: "额度账本", body: res.message || "已更新会员到期日" });
        await this._doRefresh(cx, false);
      } catch (e) {
        notify({ title: "设置到期日失败", body: String(e?.message ?? e).slice(0, 120), level: "warning" });
      }
    });
  }

  deleteAcc(cx, id) {
    this.confirmDelAcc = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const out = await exec(this.walletBin(), ["delete-account", "--id", id], { timeout: 10000 });
        const res = JSON.parse((typeof out === "string" ? out : out?.stdout) || "{}");
        if (res.ok === false) throw new Error(res.error || "删除失败");
        notify({ title: "额度账本", body: res.message || "已移除账号记录" });
        await this._doRefresh(cx, false);
      } catch (e) {
        notify({ title: "删除失败", body: String(e?.message ?? e).slice(0, 120), level: "warning" });
      }
    });
  }

  runSwitch(cx, provider) {
    this.confirmSwitch = null;
    cx.notify();
    cx.spawn(async () => {
      try {
        const out = await exec(this.walletBin(), ["switch", "--provider", provider], { timeout: 10000 });
        const res = JSON.parse((typeof out === "string" ? out : out?.stdout) || "{}");
        if (res.ok === false) throw new Error(res.error || "启动登录失败");
        notify({ title: "官方账号切换", body: res.message || "已拉起官方登录流程" });
      } catch (e) {
        notify({ title: "启动登录失败", body: String(e?.message ?? e).slice(0, 120), level: "warning" });
      }
    });
  }

  runRestart(cx) {
    this.confirmRestart = false;
    this.restarting = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const out = await exec(this.walletBin(), ["restart-sessions", "--provider", "gemini"], { timeout: 30000 });
        const res = JSON.parse((typeof out === "string" ? out : out?.stdout) || "{}");
        if (res.ok === false) throw new Error(res.error || "重连会话失败");
        notify({ title: "会话已重连新号", body: res.message || "已完成重连" });
      } catch (e) {
        notify({ title: "重连失败", body: String(e?.message ?? e).slice(0, 120), level: "warning" });
      } finally {
        this.restarting = false;
        cx.notify();
      }
    });
  }

  renderBtn(pal, id, label, tone, onClick) {
    const isDanger = tone === "danger";
    const isGreen = tone === "green";
    const bd = isDanger ? "#e58c86" : (isGreen ? "#5cb85c" : pal.btnBorder);
    const bg = isDanger ? (pal.dark ? "#3b1d1d" : "#fff5f5") : (isGreen ? (pal.dark ? "#1b3a24" : "#f0fff4") : pal.btnTop);
    const fg = isDanger ? "#c9382e" : (isGreen ? "#1f7a34" : pal.btnText);
    return div().id(id).px(7).h(21).flex().items_center().rounded(3).cursor_pointer()
      .text_size(11).border_1().border_color(bd).bg(bg).text_color(fg)
      .hover((s) => s.opacity(0.85)).on_click(onClick).child(label);
  }

  renderMeter(pal, label, pct, countdown, ready) {
    const n = pct == null ? 0 : Math.max(0, Math.min(100, Number(pct)));
    const barCol = ready ? "#2fb344" : (n >= 85 ? "#cf1322" : (n >= 65 ? "#d48806" : "#2475c9"));
    return h_flex().gap(8).items_center().w_full()
      .child(div().w(44).flex_none().text_size(11).text_color(pal.headSub).child(label))
      .child(div().w(120).h(7).flex_none().rounded(4).bg(pal.secTop).overflow_hidden()
        .child(div().h_full().w(Math.round((n / 100) * 120)).bg(barCol)))
      .child(div().w(40).flex_none().text_size(11.5).font_semibold().text_color(barCol).child(pct == null ? "—" : `${Math.round(n)}%`))
      .child(div().flex_1().text_size(11).text_color(ready ? "#1f7a34" : pal.headSub).child(countdown || ""));
  }

  renderCodexWeek(pal) {
    const f = weeklyForecast(this.week, Date.now()/1000);
    const color = f.tone==="warn" ? (pal.dark?"#ff958c":"#ba372b") :
      f.tone==="ok" ? (pal.dark?"#69db95":"#187443") : pal.headSub;
    return v_flex().id("wal-codex-week").w_full().p(10).gap(6).rounded(5)
      .bg(pal.msgBg).border_1().border_color(f.reset ? pal.primary : pal.borderSoft)
      .tooltip("按本轮周额度自重置后的平均消耗估算，包含休息时间。额度页打开期间每分钟更新。")
      .child(h_flex().gap(6).items_center().flex_wrap()
        .child(div().px(5).py(1).rounded(3).bg(f.reset ? "#e6f9ec" : pal.secTop).border_1()
          .border_color(f.reset ? "#8fd19e" : pal.borderSoft)
          .text_size(10.5).font_semibold().text_color(f.reset ? "#1f7a34" : pal.headSub)
          .child(f.reset ? "当前在用" : "待更新"))
        .child(div().px(5).py(1).rounded(3).bg(pal.navBg).text_size(10.5).font_semibold().text_color(pal.navText).child("Codex"))
        .child(div().text_size(11.5).font_bold().text_color(pal.text).child("周额度"))
        .child(div().text_size(11.5).font_semibold().text_color(color).child(f.title))
        .child(div().flex_1())
        .when(!!f.age, row=>row.child(div().text_size(11).text_color(pal.headSub).child(f.age))))
      .when(!!f.reset, card=>card
        .child(this.renderMeter(pal, "本 周", this.week.used, f.reset+"后重置", false))
        .child(h_flex().gap(8).items_center().flex_wrap()
          .child(div().w(44).text_size(11).text_color(pal.headSub).child("剩 余"))
          .child(div().text_size(11.5).font_semibold().text_color(pal.text).child(f.remaining+"%"))
          .when(!!f.rate, row=>row.child(div().text_size(11).text_color(pal.headSub).child(f.rate)))
          .when(!!f.warning, row=>row.child(div().text_size(11.5).font_semibold().text_color(color).child(f.warning)))));
  }

  renderGrokWeek(pal) {
    const f = weeklyForecast(this.grokWeek, Date.now()/1000);
    const color = f.tone==="warn" ? (pal.dark?"#ff958c":"#ba372b") : f.tone==="ok" ? (pal.dark?"#69db95":"#187443") : pal.headSub;
    return v_flex().id("wal-grok-week").w_full().p(10).gap(6).rounded(5).bg(pal.msgBg).border_1().border_color(f.reset ? pal.primary : pal.borderSoft)
      .tooltip("Grok 官方命令行返回的套餐周额度和重置时间。")
      .child(h_flex().gap(6).items_center().flex_wrap()
        .child(div().px(5).py(1).rounded(3).bg(f.reset ? "#e6f9ec" : pal.secTop).border_1().border_color(f.reset ? "#8fd19e" : pal.borderSoft).text_size(10.5).font_semibold().text_color(f.reset ? "#1f7a34" : pal.headSub).child(f.reset ? "当前在用" : "待更新"))
        .child(div().px(5).py(1).rounded(3).bg(pal.navBg).text_size(10.5).font_semibold().text_color(pal.navText).child("Grok"))
        .when(!!this.grokWeek?.plan, row=>row.child(div().text_size(10.5).text_color(pal.headSub).child(this.grokWeek.plan)))
        .child(div().text_size(11.5).font_bold().text_color(pal.text).child("周额度"))
        .child(div().text_size(11.5).font_semibold().text_color(color).child(!this.grokWeek && this.grokWeekStatus === "not-installed" ? "未安装 Grok" : this.grokWeekStatus === "expired" || (this.grokWeek?.reset && this.grokWeek.reset <= Date.now()/1000) ? "额度已重置，等待更新" : f.title)))
      .when(!!f.reset, card=>card.child(this.renderMeter(pal, "本 周", this.grokWeek.used, f.reset+"后重置", false))
        .child(div().text_size(11).text_color(pal.headSub).child(`剩余 ${f.remaining}%`)));
  }

  render() {
    const pal = shared("hualun.qqPalette") ?? DEFAULT_PAL;
    const accounts = this.data.accounts || [];
    const apiBalances = this.data.apiBalances || [];
    const unread = shared("hualun.memoryUnread") || 0;
    const tl = this.data.tokenLedger || null;
    const tlToday = tl?.today || { date: "", total: 0, in: 0, out: 0, cache: 0, turns: 0, providers: [], yesterdayTotal: 0 };
    const tlRanges = tl?.ranges || {};
    const curRangeKey = this.tokenRange || "7d";
    const curRange = tlRanges[curRangeKey] || tlRanges["7d"] || { label: "近 7 天", total: 0, turns: 0, avgPerDay: 0, activeDays: 0, providers: [], chartTitle: "近 7 天每日走势", bars: [] };
    const curBars = curRange.bars || [];
    const curMaxBar = Math.max(1, ...curBars.map((b) => Number(b.total || 0)));
    const tlYest = Number(tlToday.yesterdayTotal || 0);
    const tlDiffPct = tlYest > 0 ? Math.round(((tlToday.total - tlYest) / tlYest) * 100) : null;
    const RANGE_TABS = [
      { id: "today", label: "今日" },
      { id: "7d", label: "7天" },
      { id: "30d", label: "1个月" },
      { id: "90d", label: "3个月" },
      { id: "all", label: "全部" },
    ];

    return v_flex().size_full().bg(pal.chatBg).border_1().border_color(pal.barBorder).rounded(6).overflow_hidden()
      // Title bar (unified 4-tab Steward Hub)
      .child(gloss(h_flex().w_full().h(36).px(10).gap(6).items_center(), pal.barTop, pal.barBot, 36)
        .border_b(1).border_color(pal.barBorder)
        .child(div().relative().text_size(12.5).font_bold().text_color("#ffffff").mr(4).child("🧰 管家"))
        .child(div().id("hub-t-bg").relative().px(6).h(24).flex().items_center().rounded(4).cursor_pointer()
          .bg(pal.primaryDark).text_size(11.5).text_color("#e6f2ff").hover((s) => s.opacity(0.88))
          .on_click(() => this.switchTab("hualun-bg", 840, 0.84)).child("⏰ 后台"))
        .children([["projects","📁 项目"],["history","💬 上下文"],["recycle","🗑 回收站"]].map(([mode,label]) =>
          div().id("center-"+mode).relative().px(7).h(24).flex().items_center().rounded(4).cursor_pointer()
            .bg(this.center===mode?"#ffffff":pal.primaryDark).text_size(11.5)
            .text_color(this.center===mode?pal.primaryDark:"#e6f2ff").hover(s=>s.opacity(0.88))
            .on_click((_e,cx)=>{
              const cur=this.overlayId ?? props()?.overlay;
              if(cur) closeOverlay(cur);
              const id=openOverlay({mod:"hualun-bg",kind:"dialog",key:"hualun-hub",
                width:840,height:0.84,props:{center:mode}});
              setShared("hualun.hubOverlayId",id);
            }).child(label)))
        .child(div().id("hub-t-arm").relative().px(6).h(24).flex().items_center().rounded(4).cursor_pointer()
          .bg(pal.primaryDark).text_size(11.5).text_color("#e6f2ff").hover((s) => s.opacity(0.88))
          .on_click(() => this.switchTab("hualun-armory", 840, 0.84)).child("⚔️ 武器库"))
        .child(div().id("hub-t-mem").relative().px(6).h(24).flex().items_center().rounded(4).cursor_pointer()
          .bg(pal.primaryDark).text_size(11.5).text_color("#e6f2ff").hover((s) => s.opacity(0.88))
          .on_click(() => this.switchTab("hualun-memory", 880, 0.85))
          .child(unread > 0 ? `📒 记忆本 ★${unread}` : "📒 记忆本"))
        .child(div().id("hub-t-wal").relative().px(6).h(24).flex().items_center().rounded(4)
          .bg("#ffffff").text_size(11.5).font_bold().text_color(pal.primaryDark).child("💰 额度"))
        .child(div().id("hub-models").relative().px(6).h(24).flex().items_center().rounded(4).cursor_pointer()
          .bg(pal.primaryDark).text_size(11.5).text_color("#e6f2ff").hover((s) => s.opacity(0.88))
          .on_click(() => openOverlay({ mod: "hualun-bg", kind: "dialog", key: "hualun-model-panel",
            width: 640, height: 0.78, props: { modelsOnly: true } }))
          .child("🔄 Agent 管理"))
        .child(div().flex_1())
        .child(div().id("wal-refresh").relative().px(8).h(22).flex().items_center().rounded(3).cursor_pointer()
          .bg(pal.btnTop).border_1().border_color(pal.btnBorder).text_size(11.5).text_color(pal.btnText)
          .hover((s) => s.opacity(0.85))
          .on_click((_e, cx) => this.refresh(cx, true))
          .child(this.loading ? "刷新中…" : "🔄 强刷"))
        .child(div().id("wal-close").relative().px(8).h(22).flex().items_center().rounded(3).cursor_pointer()
          .bg(pal.btnTop).border_1().border_color(pal.btnBorder).text_size(11.5).text_color(pal.btnText)
          .hover((s) => s.opacity(0.85))
          .on_click(() => closeOverlay(this.overlayId ?? props()?.overlay))
          .child("✕")))
      // Confirmation banner for switching account via official CLI login
      .when(Boolean(this.confirmSwitch), (el) => el.child(h_flex().w_full().px(12).py(7).gap(8).items_center()
        .bg(pal.dark ? "#3b2f10" : "#fff8d6").border_b(1).border_color("#d4a017")
        .child(div().flex_1().text_size(12).font_semibold().text_color(pal.dark ? "#fde68a" : "#7a4d00")
          .child(this.confirmSwitch === "claude"
            ? "确认拉起官方 Claude 切号登录？会自动退出旧登录并弹浏览器授权新号"
            : "确认拉起官方 Gemini (agy) 切号登录？会自动退出旧登录态并弹浏览器授权新号"))
        .child(this.renderBtn(pal, "wal-sw-yes", "立即打开官方登录", "green", (_e, cx) => this.runSwitch(cx, this.confirmSwitch)))
        .child(this.renderBtn(pal, "wal-sw-no", "取消", "normal", (_e, cx) => { this.confirmSwitch = null; cx.notify(); }))))
      // Confirmation banner for reconnecting old Gemini sessions to newly logged-in account
      .when(Boolean(this.confirmRestart), (el) => el.child(h_flex().w_full().px(12).py(7).gap(8).items_center()
        .bg(pal.dark ? "#1b3a24" : "#f0fff4").border_b(1).border_color("#5cb85c")
        .child(div().flex_1().text_size(12).font_semibold().text_color(pal.dark ? "#a7f3d0" : "#1f7a34")
          .child("用当前新号原地重连所有空闲/报错的 Gemini 会话并接回上下文？（正在干活的对话会自动跳过）"))
        .child(this.renderBtn(pal, "wal-rs-yes", "立即重连", "green", (_e, cx) => this.runRestart(cx)))
        .child(this.renderBtn(pal, "wal-rs-no", "取消", "normal", (_e, cx) => { this.confirmRestart = false; cx.notify(); }))))
      // Confirmation banner for deleting an account record
      .when(Boolean(this.confirmDelAcc), (el) => el.child(h_flex().w_full().px(12).py(7).gap(8).items_center()
        .bg("#fff1f0").border_b(1).border_color("#e58c86")
        .child(div().flex_1().text_size(12).font_semibold().text_color("#cf1322")
          .child(`确认从本地额度账本移除「${this.confirmDelAcc.label}」？（不影响实际账号登录）`))
        .child(this.renderBtn(pal, "wal-del-yes", "确认移除", "danger", (_e, cx) => this.deleteAcc(cx, this.confirmDelAcc.id)))
        .child(this.renderBtn(pal, "wal-del-no", "取消", "normal", (_e, cx) => { this.confirmDelAcc = null; cx.notify(); }))))
      // Error banner
      .when(Boolean(this.error), (el) => el.child(div().w_full().px(12).py(7).bg("#fff1f0").border_b(1).border_color("#ffa39e")
        .text_size(12).text_color("#cf1322").child(this.error)))
      // Scrollable body
      .child(v_flex().id("wal-body").flex_1().min_h(0).overflow_y_scroll().p(12).gap(12)
        // Section 0: Daily Token Ledger (all Agents)
        .child(v_flex().gap(8)
          .child(h_flex().items_center().justify_between().px(2).gap(6)
            .child(div().text_size(12.5).font_bold().text_color(pal.navText).child("📊 Token 总账"))
            .child(h_flex().gap(4).items_center()
              .children(RANGE_TABS.map((rt) => {
                const active = curRangeKey === rt.id;
                return div().id(`wal-rng-${rt.id}`).px(8).h(22).flex().items_center().rounded(4).cursor_pointer()
                  .text_size(11).font_semibold()
                  .bg(active ? pal.primary : pal.msgBg)
                  .border_1().border_color(active ? pal.primary : pal.borderSoft)
                  .text_color(active ? "#ffffff" : pal.text)
                  .hover((s) => s.opacity(0.88))
                  .on_click((_e, cx) => { this.tokenRange = rt.id; cx.notify(); })
                  .child(rt.label);
              }))))
          .when(!tl, (el) => el.child(div().p(12).rounded(6).bg(pal.msgBg).border_1().border_color(pal.borderSoft)
            .text_size(11.5).text_color(pal.headSub).child(this.loading ? "正在汇总各 Agent 用量…" : "暂无 Token 记录")))
          .when(Boolean(tl), (el) => el
            // Row 1: 3 KPI summary cards
            .child(h_flex().w_full().gap(8)
              .child(v_flex().flex_1().p(10).gap(3).rounded(6)
                .bg(curRangeKey === "today" ? (pal.dark ? "#18283a" : "#edf6ff") : pal.msgBg)
                .border_1().border_color(curRangeKey === "today" ? pal.primary : pal.borderSoft)
                .child(div().text_size(11).font_semibold().text_color(pal.headSub).child("今日已用"))
                .child(div().text_size(20).font_bold().text_color(pal.primary).child(fmtTokens(tlToday.total)))
                .child(div().text_size(10.5).text_color(pal.headSub).child(
                  tlDiffPct === null
                    ? `${tlToday.turns || 0} 次对话`
                    : `${tlToday.turns || 0} 次 · 较昨日 ${tlDiffPct >= 0 ? "+" : ""}${tlDiffPct}%`)))
              .child(v_flex().flex_1().p(10).gap(3).rounded(6)
                .bg(curRangeKey !== "today" && curRangeKey !== "all" ? (pal.dark ? "#18283a" : "#edf6ff") : pal.msgBg)
                .border_1().border_color(curRangeKey !== "today" && curRangeKey !== "all" ? pal.primary : pal.borderSoft)
                .child(div().text_size(11).font_semibold().text_color(pal.headSub).child(curRangeKey === "today" ? "近 7 天合计" : `${curRange.label}合计`))
                .child(div().text_size(20).font_bold().text_color(pal.text).child(fmtTokens(curRangeKey === "today" ? tl.weekTotal : curRange.total)))
                .child(div().text_size(10.5).text_color(pal.headSub).child(
                  curRangeKey === "today"
                    ? `日均 ${fmtTokens(tlRanges["7d"]?.avgPerDay || 0)}`
                    : `日均 ${fmtTokens(curRange.avgPerDay || 0)} · ${curRange.turns || 0} 次`)))
              .child(v_flex().flex_1().p(10).gap(3).rounded(6)
                .bg(curRangeKey === "all" ? (pal.dark ? "#18283a" : "#edf6ff") : pal.msgBg)
                .border_1().border_color(curRangeKey === "all" ? pal.primary : pal.borderSoft)
                .child(div().text_size(11).font_semibold().text_color(pal.headSub).child("历史总账"))
                .child(div().text_size(20).font_bold().text_color(pal.text).child(fmtTokens(tl.allTimeTotal)))
                .child(div().text_size(10.5).text_color(pal.headSub).child(`已记录 ${tl.trackedDays || 0} 天`))))
            // Row 2: Per-model breakdown + trend chart
            .child(v_flex().w_full().p(12).gap(10).rounded(6).bg(pal.msgBg).border_1().border_color(pal.borderSoft)
              // Per-Agent breakdown for selected range
              .child(v_flex().gap(6)
                .child(h_flex().items_center().justify_between()
                  .child(div().text_size(11.5).font_bold().text_color(pal.text).child(`${curRange.label} · 各大模型分开统计`))
                  .child(div().text_size(10.5).text_color(pal.headSub).child(`共 ${(curRange.providers || []).length} 家有消耗`)))
                .when((curRange.providers || []).length === 0, (b) => b.child(div().text_size(11).text_color(pal.headSub).child("该时间段暂无消耗")))
                .children((curRange.providers || []).map((p, pi) => {
                  const col = TOKEN_COLORS[p.id] || pal.primary;
                  const barW = Math.max(6, Math.round((Math.min(100, Number(p.pct || 0)) / 100) * 180));
                  return h_flex().id(`wal-tp-${curRangeKey}-${pi}`).w_full().gap(8).items_center().py(2)
                    .child(h_flex().w(96).flex_none().gap(6).items_center()
                      .child(div().w(8).h(8).rounded(4).bg(col).flex_none())
                      .child(div().text_size(11.5).font_bold().text_color(pal.text).child(p.label)))
                    .child(div().w(180).h(8).flex_none().rounded(4).bg(pal.secTop).overflow_hidden()
                      .child(div().h_full().w(barW).rounded(4).bg(col)))
                    .child(div().w(68).flex_none().text_size(12).font_bold().text_color(col).child(fmtTokens(p.total)))
                    .child(div().w(44).flex_none().text_size(11).font_semibold().text_color(pal.text).child(`${Math.round(p.pct || 0)}%`))
                    .child(div().flex_1().text_size(10.5).text_color(pal.headSub).child(`${p.turns || 0} 次对话`));
                })))
              .child(div().w_full().h(1).bg(pal.borderSoft))
              // Trend vertical bar chart
              .child(v_flex().gap(6)
                .child(div().text_size(11.5).font_bold().text_color(pal.text).child(curRange.chartTitle || "走势"))
                .child(h_flex().w_full().gap(6).items_end().pt(4)
                  .children(curBars.map((b, bi) => {
                    const isHi = Boolean(b.highlight);
                    const barH = b.total > 0 ? Math.max(6, Math.round((Number(b.total) / curMaxBar) * 64)) : 2;
                    const barCol = isHi ? pal.primary : (b.total > 0 ? (pal.dark ? "#4b8bc5" : "#8ec5f5") : pal.borderSoft);
                    return v_flex().id(`wal-td-${curRangeKey}-${bi}`).flex_1().items_center().gap(4)
                      .child(div().text_size(10.5).font_semibold().text_color(isHi ? pal.primary : pal.headSub).child(fmtTokensShort(b.total)))
                      .child(v_flex().w_full().h(68).items_center().justify_end()
                        .child(div().w(30).h(barH).rounded_t(4).bg(barCol)))
                      .child(div().text_size(10.5).font_semibold().text_color(isHi ? pal.primary : pal.text).child(b.label))
                      .child(div().text_size(10).text_color(pal.headSub).child(b.topProvider || " "));
                  })))))))
        // Section 1: Subscription multi-account tracker (Claude & Gemini)
        .child(v_flex().gap(6)
          .child(h_flex().items_center().justify_between().px(2).gap(6)
            .child(div().text_size(12.5).font_bold().text_color(pal.navText).child(`🔄 订阅多账号切号监控 (${accounts.length + (this.week ? 1 : 0) + (this.grokWeek ? 1 : 0)})`))
            .child(h_flex().gap(6).items_center()
              .child(this.renderBtn(pal, "wal-sw-claude", "🔑 换 Claude 号", "normal", (_e, cx) => { this.confirmRestart = false; this.confirmSwitch = "claude"; cx.notify(); }))
              .child(this.renderBtn(pal, "wal-sw-gemini", "🔑 换 Gemini 号", "normal", (_e, cx) => { this.confirmRestart = false; this.confirmSwitch = "gemini"; cx.notify(); }))
              .child(this.renderBtn(pal, "wal-rs-gemini", this.restarting ? "重连中…" : "♻️ 重连旧会话", "green", (_e, cx) => { if (!this.restarting) { this.confirmSwitch = null; this.confirmRestart = true; cx.notify(); } }))))
          .when(accounts.length === 0 && !this.week && !this.grokWeek, (b) => b.child(div().p(12).rounded(4).bg(pal.msgBg).border_1().border_color(pal.borderSoft)
            .text_size(11.5).text_color(pal.headSub).child(this.loading ? "正在读取订阅额度…" : "暂无账号记录，聊一句后点右上角刷新即可自动入账")))
          .children(accounts.map((a, i) => {
            const isEditing = this.editAccId === a.id;
            const isEditingExp = this.editExpAccId === a.id;
            const provTag = a.provider === "claude" ? "Claude" : (a.provider === "gemini" ? "Gemini" : a.provider);
            const expRed = a.expiryStatus === "expired" || a.expiryStatus === "urgent";
            const expWarn = a.expiryStatus === "soon";
            const cardBorder = expRed ? "#e5534b" : (a.canSwitchBack ? "#5cb85c" : ((a.switchBackLevel === "partial" || expWarn) ? "#e6a23c" : (a.active ? pal.primary : pal.borderSoft)));
            return v_flex().id(`wal-acc-${i}`).w_full().p(10).gap(6).rounded(5)
              .bg(pal.msgBg).border_1().border_color(cardBorder)
              .child(h_flex().gap(6).items_center()
                .child(div().px(5).py(1).rounded(3).bg(a.active ? "#e6f9ec" : pal.secTop).border_1()
                  .border_color(a.active ? "#8fd19e" : pal.borderSoft)
                  .text_size(10.5).font_semibold().text_color(a.active ? "#1f7a34" : pal.headSub)
                  .child(a.active ? "当前在用" : "已切走"))
                .child(div().px(5).py(1).rounded(3).bg(pal.navBg).text_size(10.5).font_semibold().text_color(pal.navText).child(provTag))
                .when(!isEditing, (t) => t.child(div().text_size(13).font_bold().text_color(pal.text).child(a.label)))
                .when(isEditing, (t) => t.child(h_flex().gap(5).items_center()
                  .child(div().w(160).h(22).px(6).flex().items_center().rounded(3).bg(pal.msgBg).border_1().border_color(pal.primary)
                    .child(Input.new(this.renameIn).w_full().text_size(11.5).text_color(pal.text)))
                  .child(this.renderBtn(pal, `wal-rn-ok-${i}`, "保存", "green", (_e, cx) => this.saveRename(cx)))
                  .child(this.renderBtn(pal, `wal-rn-no-${i}`, "取消", "normal", (_e, cx) => { this.editAccId = null; cx.notify(); }))))
                .when(a.canSwitchBack, (t) => t.child(div().px(6).py(1).rounded(3).bg("#e6f9ec").border_1().border_color("#5cb85c")
                  .text_size(10.5).font_bold().text_color("#1f7a34").child(a.switchBackLabel || "✅ 已满血重置，可切回")))
                .when(!a.canSwitchBack && a.switchBackLevel === "partial" && Boolean(a.switchBackLabel), (t) => t.child(div().px(6).py(1).rounded(3).bg("#fff8e6").border_1().border_color("#e6a23c")
                  .text_size(10.5).font_bold().text_color("#a85d00").child(a.switchBackLabel)))
                .when(Boolean(a.expiryBadge), (t) => t.child(div().px(6).py(1).rounded(3)
                  .bg(expRed ? "#fff1f0" : "#fff8e6").border_1().border_color(expRed ? "#e5534b" : "#e6a23c")
                  .text_size(10.5).font_bold().text_color(expRed ? "#cf1322" : "#a85d00").child(a.expiryBadge)))
                .child(div().flex_1())
                .when(Boolean(a.updatedStr), (t) => t.child(div().text_size(10.5).text_color(pal.headSub).child(`同步 ${a.updatedStr}`)))
                .when(!isEditingExp, (t) => t.child(this.renderBtn(pal, `wal-exp-${i}`, "📅 到期日", "normal", (_e, cx) => {
                  this.editAccId = null;
                  this.editExpAccId = a.id;
                  this.expIn.set_value(a.expiresAt || "");
                  cx.notify();
                })))
                .when(!isEditing, (t) => t.child(this.renderBtn(pal, `wal-rn-${i}`, "✎ 改名", "normal", (_e, cx) => {
                  this.editExpAccId = null;
                  this.editAccId = a.id;
                  this.renameIn.set_value(a.label);
                  cx.notify();
                })))
                .child(this.renderBtn(pal, `wal-rm-${i}`, "🗑", "danger", (_e, cx) => {
                  this.confirmDelAcc = a;
                  cx.notify();
                })))
              .child(this.renderMeter(pal, "5 小时", a.fiveHourPct, a.fiveHourCountdown, a.fiveHourReady))
              .child(this.renderMeter(pal, "本 周", a.weeklyPct, a.weeklyCountdown, a.weeklyReady))
              .when(isEditingExp, (el) => el.child(h_flex().gap(6).items_center().pt(2)
                .child(div().w(44).text_size(11).text_color(pal.headSub).child("会 员"))
                .child(div().w(180).h(22).px(6).flex().items_center().rounded(3).bg(pal.msgBg).border_1().border_color(pal.primary)
                  .child(Input.new(this.expIn).w_full().text_size(11.5).text_color(pal.text)))
                .child(this.renderBtn(pal, `wal-exp-ok-${i}`, "保存", "green", (_e, cx) => this.saveExpiry(cx, false)))
                .when(Boolean(a.expiresAt), (c) => c.child(this.renderBtn(pal, `wal-exp-clr-${i}`, "清空", "danger", (_e, cx) => this.saveExpiry(cx, true))))
                .child(this.renderBtn(pal, `wal-exp-no-${i}`, "取消", "normal", (_e, cx) => { this.editExpAccId = null; cx.notify(); }))))
              .when(!isEditingExp && Boolean(a.expiresAt), (el) => el.child(h_flex().gap(8).items_center()
                .child(div().w(44).text_size(11).text_color(pal.headSub).child("会 员"))
                .child(div().text_size(11).font_semibold().text_color(expRed ? "#cf1322" : (expWarn ? "#a85d00" : pal.text)).child(a.expiryText || a.expiresAt))));
          }))
          .when(!!this.week, b=>b.child(this.renderCodexWeek(pal)))
          .when(shared("hualun.grokInstalled") === true, b=>b.child(this.renderGrokWeek(pal))))
        // Section 2: API Wallets (DeepSeek live balance)
        .child(v_flex().gap(6)
          .child(h_flex().items_center().justify_between().px(2)
            .child(div().text_size(12.5).font_bold().text_color(pal.navText).child("💵 API 钱包余额（官方实时直连）")))
          .children(apiBalances.map((w, i) => h_flex().id(`wal-api-${i}`).w_full().p(10).gap(10).items_center().rounded(5)
            .bg(pal.msgBg).border_1().border_color(w.available ? pal.borderSoft : "#e58c86")
            .child(v_flex().flex_1().gap(3)
              .child(h_flex().gap(6).items_center()
                .child(div().text_size(13).font_bold().text_color(pal.text).child(w.name))
                .child(div().px(5).py(1).rounded(3).bg(w.available ? "#e6f9ec" : "#fff1f0")
                  .text_size(10.5).font_semibold().text_color(w.available ? "#1f7a34" : "#cf1322").child(w.status)))
              .when((w.balances || []).length > 0, (el) => el.child(h_flex().gap(14).items_center()
                .children(w.balances.map((b, bi) => h_flex().id(`wal-ab-${i}-${bi}`).gap(6).items_baseline()
                  .child(div().text_size(18).font_bold().text_color(b.low ? "#cf1322" : "#1f7a34").child(`${b.symbol}${b.total.toFixed(2)}`))
                  .child(div().text_size(11).text_color(pal.headSub).child(`充值 ${b.symbol}${b.toppedUp.toFixed(2)} · 赠送 ${b.symbol}${b.granted.toFixed(2)}`))
                  .when(b.low, (warn) => warn.child(div().px(5).py(1).rounded(3).bg("#fff1f0").text_size(10.5).font_bold().text_color("#cf1322").child("⚠ 余额偏低，记得补钱"))))))))
            .when(Boolean(w.url), (el) => el.child(this.renderBtn(pal, `wal-aopen-${i}`, "🌐 官网充值/明细", "normal", () => exec("open", [w.url]).catch(() => {}))))))));
  }
}
