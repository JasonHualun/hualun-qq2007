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

export default class HualunWallet extends View {
  init(_p, cx) {
    this.overlayId = props()?.overlay;
    if (this.overlayId) setShared("hualun.hubOverlayId", this.overlayId);
    this.loading = true;
    this.error = "";
    this.data = { updatedAt: "", accounts: [], apiBalances: [], credits: [], todayUsd: 0, summary: {} };
    this.editAccId = null;
    this.editCreditId = null;
    this.confirmDelAcc = null;
    this.renameIn = InputState.new({ placeholder: "输入账号昵称，如 Gemini 主号" });
    this.creditIn = InputState.new({ placeholder: "输入当前剩余积分数字" });
    this.refresh(cx, false);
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

  async refresh(cx, force = false) {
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

  async saveRename(cx) {
    const id = this.editAccId;
    const label = (this.renameIn.value() || "").trim();
    if (!id || !label) return;
    this.editAccId = null;
    cx.notify();
    try {
      const out = await exec(this.walletBin(), ["rename-account", "--id", id, "--label", label], { timeout: 10000 });
      const res = JSON.parse((typeof out === "string" ? out : out?.stdout) || "{}");
      if (res.ok === false) throw new Error(res.error || "改名失败");
      notify({ title: "额度账本", body: res.message || "已更新昵称" });
      await this.refresh(cx, false);
    } catch (e) {
      notify({ title: "改名失败", body: String(e?.message ?? e).slice(0, 120), level: "warning" });
    }
  }

  async deleteAcc(cx, id) {
    this.confirmDelAcc = null;
    cx.notify();
    try {
      const out = await exec(this.walletBin(), ["delete-account", "--id", id], { timeout: 10000 });
      const res = JSON.parse((typeof out === "string" ? out : out?.stdout) || "{}");
      if (res.ok === false) throw new Error(res.error || "删除失败");
      notify({ title: "额度账本", body: res.message || "已移除账号记录" });
      await this.refresh(cx, false);
    } catch (e) {
      notify({ title: "删除失败", body: String(e?.message ?? e).slice(0, 120), level: "warning" });
    }
  }

  async saveCredit(cx) {
    const cid = this.editCreditId;
    const val = (this.creditIn.value() || "").trim();
    if (!cid || !val) return;
    this.editCreditId = null;
    cx.notify();
    try {
      const out = await exec(this.walletBin(), ["set-credit", "--id", cid, "--remaining", val], { timeout: 10000 });
      const res = JSON.parse((typeof out === "string" ? out : out?.stdout) || "{}");
      if (res.ok === false) throw new Error(res.error || "更新失败");
      notify({ title: "额度账本", body: res.message || "已更新积分" });
      await this.refresh(cx, false);
    } catch (e) {
      notify({ title: "更新积分失败", body: String(e?.message ?? e).slice(0, 120), level: "warning" });
    }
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

  render() {
    const pal = shared("hualun.qqPalette") ?? DEFAULT_PAL;
    const accounts = this.data.accounts || [];
    const apiBalances = this.data.apiBalances || [];
    const credits = this.data.credits || [];
    const unread = shared("hualun.memoryUnread") || 0;

    return v_flex().size_full().bg(pal.chatBg).border_1().border_color(pal.barBorder).rounded(6).overflow_hidden()
      // Title bar (unified 4-tab Steward Hub)
      .child(gloss(h_flex().w_full().h(36).px(10).gap(6).items_center(), pal.barTop, pal.barBot, 36)
        .border_b(1).border_color(pal.barBorder)
        .child(div().relative().text_size(12.5).font_bold().text_color("#ffffff").mr(4).child("🧰 管家"))
        .child(div().id("hub-t-bg").relative().px(9).h(24).flex().items_center().rounded(4).cursor_pointer()
          .bg(pal.primaryDark).text_size(11.5).text_color("#e6f2ff").hover((s) => s.opacity(0.88))
          .on_click(() => this.switchTab("hualun-bg", 840, 0.84)).child("⏰ 后台"))
        .child(div().id("hub-t-arm").relative().px(9).h(24).flex().items_center().rounded(4).cursor_pointer()
          .bg(pal.primaryDark).text_size(11.5).text_color("#e6f2ff").hover((s) => s.opacity(0.88))
          .on_click(() => this.switchTab("hualun-armory", 840, 0.84)).child("⚔️ 武器库"))
        .child(div().id("hub-t-mem").relative().px(9).h(24).flex().items_center().rounded(4).cursor_pointer()
          .bg(pal.primaryDark).text_size(11.5).text_color("#e6f2ff").hover((s) => s.opacity(0.88))
          .on_click(() => this.switchTab("hualun-memory", 880, 0.85))
          .child(unread > 0 ? `📒 记忆本 ★${unread}` : "📒 记忆本"))
        .child(div().id("hub-t-wal").relative().px(9).h(24).flex().items_center().rounded(4)
          .bg("#ffffff").text_size(11.5).font_bold().text_color(pal.primaryDark).child("💰 额度"))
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
        // Section 1: Subscription multi-account tracker (Claude & Gemini)
        .child(v_flex().gap(6)
          .child(h_flex().items_center().justify_between().px(2)
            .child(div().text_size(12.5).font_bold().text_color(pal.navText).child(`🔄 订阅多账号切号监控 (${accounts.length})`))
            .child(div().text_size(11).text_color(pal.headSub).child("切新号后旧号倒计时会自动保留，重置即亮绿灯")))
          .when(accounts.length === 0, (b) => b.child(div().p(12).rounded(4).bg(pal.msgBg).border_1().border_color(pal.borderSoft)
            .text_size(11.5).text_color(pal.headSub).child(this.loading ? "正在读取订阅额度…" : "暂无账号记录，聊一句后点右上角刷新即可自动入账")))
          .children(accounts.map((a, i) => {
            const isEditing = this.editAccId === a.id;
            const provTag = a.provider === "claude" ? "Claude" : (a.provider === "gemini" ? "Gemini" : a.provider);
            return v_flex().id(`wal-acc-${i}`).w_full().p(10).gap(6).rounded(5)
              .bg(pal.msgBg).border_1().border_color(a.canSwitchBack ? "#5cb85c" : (a.active ? pal.primary : pal.borderSoft))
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
                  .text_size(10.5).font_bold().text_color("#1f7a34").child("✅ 已满血重置，可切回")))
                .child(div().flex_1())
                .when(Boolean(a.updatedStr), (t) => t.child(div().text_size(10.5).text_color(pal.headSub).child(`同步 ${a.updatedStr}`)))
                .when(!isEditing, (t) => t.child(this.renderBtn(pal, `wal-rn-${i}`, "✎ 改名", "normal", (_e, cx) => {
                  this.editAccId = a.id;
                  this.renameIn.set_value(a.label);
                  cx.notify();
                })))
                .child(this.renderBtn(pal, `wal-rm-${i}`, "🗑", "danger", (_e, cx) => {
                  this.confirmDelAcc = a;
                  cx.notify();
                })))
              .child(this.renderMeter(pal, "5 小时", a.fiveHourPct, a.fiveHourCountdown, a.fiveHourReady))
              .child(this.renderMeter(pal, "本 周", a.weeklyPct, a.weeklyCountdown, a.weeklyReady));
          })))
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
            .when(Boolean(w.url), (el) => el.child(this.renderBtn(pal, `wal-aopen-${i}`, "🌐 官网充值/明细", "normal", () => exec("open", [w.url]).catch(() => {})))))))
        // Section 3: Credit-based platforms (CodeBuddy / Doubao)
        .child(v_flex().gap(6)
          .child(h_flex().items_center().justify_between().px(2)
            .child(div().text_size(12.5).font_bold().text_color(pal.navText).child("🎫 积分制平台账本（CodeBuddy / 豆包）"))
            .child(div().text_size(11).text_color(pal.headSub).child("命令行暂无官方积分接口，点去官网看一眼即可随手登记")))
          .children(credits.map((c, i) => {
            const isEd = this.editCreditId === c.id;
            const low = c.remaining != null && c.warnBelow != null && Number(c.remaining) < Number(c.warnBelow);
            return h_flex().id(`wal-cr-${i}`).w_full().p(10).gap(10).items_center().rounded(5)
              .bg(pal.msgBg).border_1().border_color(low ? "#e58c86" : pal.borderSoft)
              .child(v_flex().flex_1().gap(3)
                .child(h_flex().gap(8).items_center()
                  .child(div().text_size(13).font_bold().text_color(pal.text).child(c.name))
                  .child(div().text_size(14).font_bold().text_color(c.remaining == null ? pal.headSub : (low ? "#cf1322" : "#1f7a34"))
                    .child(c.remaining == null ? "未登记" : `${c.remaining} ${c.unit || "积分"}`))
                  .when(low, (w) => w.child(div().px(5).py(1).rounded(3).bg("#fff1f0").text_size(10.5).font_bold().text_color("#cf1322").child("⚠ 积分偏低")))
                  .when(Boolean(c.updatedAt), (t) => t.child(div().text_size(10.5).text_color(pal.headSub).child(`更新于 ${c.updatedAt}`))))
                .child(div().text_size(11).text_color(pal.headSub).child(c.note || "")))
              .when(isEd, (t) => t.child(h_flex().gap(5).items_center()
                .child(div().w(120).h(22).px(6).flex().items_center().rounded(3).bg(pal.msgBg).border_1().border_color(pal.primary)
                  .child(Input.new(this.creditIn).w_full().text_size(11.5).text_color(pal.text)))
                .child(this.renderBtn(pal, `wal-cr-ok-${i}`, "保存", "green", (_e, cx) => this.saveCredit(cx)))
                .child(this.renderBtn(pal, `wal-cr-no-${i}`, "取消", "normal", (_e, cx) => { this.editCreditId = null; cx.notify(); }))))
              .when(!isEd, (t) => t.child(this.renderBtn(pal, `wal-cr-ed-${i}`, "✎ 更新积分", "normal", (_e, cx) => {
                this.editCreditId = c.id;
                this.creditIn.set_value(c.remaining != null ? String(c.remaining) : "");
                cx.notify();
              })))
              .when(Boolean(c.url), (t) => t.child(this.renderBtn(pal, `wal-cr-url-${i}`, "🌐 去官网查", "normal", () => exec("open", [c.url]).catch(() => {}))));
          }))));
  }
}
