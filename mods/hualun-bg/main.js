// 花伦：QQ 2007「⏰ 后台管家」v2——全中文展示本地定时任务与常驻脚本，标明归属好友、驱动大模型/引擎、运行时长与内存，支持启停开关与安全删除（移入废纸篓）。
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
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

const fmtMem = (mb) => {
  const n = Number(mb) || 0;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} GB`;
  return `${Math.round(n)} MB`;
};

const SOURCE_LABEL = {
  launchd: "系统定时",
  crontab: "crontab",
  project: "项目提醒",
  hermes: "Hermes",
};

const ACT_TEXT = {
  start: "启动",
  restart: "重启",
  stop: "停止",
  enable: "启用",
  pause: "暂停",
  delete: "删除（移入废纸篓）",
};

export default class HualunBg extends View {
  init(_p, cx) {
    const initProps = props() || {};
    this.overlayId = initProps.overlay;
    this.modelsOnly = !!initProps.modelsOnly;
    if (this.modelsOnly) {
      this.switchModel(["status"], cx);
      return;
    }
    if (this.overlayId) setShared("hualun.hubOverlayId", this.overlayId);
    this.filterOwner = initProps.ownerId || "all";
    this.initOwnerName = initProps.ownerName || "";
    this.tab = "all"; // all | daemons | schedules
    this.showPaused = true; // 默认展开暂停/已停止，方便一眼看到全部与已过期项
    this.loading = true;
    this.error = "";
    this.data = { updatedAt: "", friends: [], schedules: [], daemons: [], summary: {} };
    this.confirmAct = null; // { action, item }
    this.busyId = null;
    this.refresh(cx);
  }

  bgBin() {
    return `${home()}/.local/bin/herdr-bg`;
  }

  async _doRefresh(cx) {
    this.loading = true;
    this.error = "";
    cx.notify();
    try {
      const out = await exec(this.bgBin(), ["scan"], { timeout: 15000 });
      const text = typeof out === "string" ? out : (out?.stdout ?? "");
      const parsed = JSON.parse(text || "{}");
      if (parsed && Array.isArray(parsed.schedules) && Array.isArray(parsed.daemons)) {
        this.data = parsed;
      } else {
        this.error = parsed?.error || "扫描返回格式异常";
      }
    } catch (e) {
      this.error = `扫描失败：${String(e?.message ?? e).slice(0, 120)}`;
    } finally {
      this.loading = false;
      cx.notify();
    }
  }

  refresh(cx) {
    cx.spawn(async (cx) => {
      await this._doRefresh(cx);
    });
  }

  runControl(cx, action, item) {
    const ctrl = item?.control;
    if (!ctrl) return;
    this.busyId = item.id;
    this.confirmAct = null;
    cx.notify();

    let args = [];
    if (ctrl.kind === "hermes") {
      if (action === "delete") args = ["delete", "--kind", "hermes", "--id", String(ctrl.id)];
      else args = ["toggle", "--kind", "hermes", "--id", String(ctrl.id), "--enable", action === "enable" ? "true" : "false"];
    } else if (ctrl.kind === "project") {
      if (action === "delete") args = ["delete", "--kind", "project", "--file", String(ctrl.file), "--id", String(ctrl.id)];
      else args = ["toggle", "--kind", "project", "--file", String(ctrl.file), "--id", String(ctrl.id), "--enable", action === "enable" ? "true" : "false"];
    } else if (ctrl.kind === "launchd") {
      const cliAct = action === "enable" ? "start" : (action === "pause" ? "stop" : action);
      args = [cliAct, "--kind", "launchd", "--label", String(ctrl.label)];
    } else if (ctrl.kind === "pid") {
      args = ["stop", "--kind", "pid", "--pid", String(ctrl.pid)];
    }

    cx.spawn(async (cx) => {
      try {
        const out = await exec(this.bgBin(), args, { timeout: 15000 });
        const text = typeof out === "string" ? out : (out?.stdout ?? "");
        let msg = `已${ACT_TEXT[action] || action}「${item.name}」`;
        try {
          const res = JSON.parse(text || "{}");
          if (res.message) msg = res.message;
          if (res.ok === false && res.error) throw new Error(res.error);
        } catch (pe) {
          if (pe instanceof Error && pe.message && !pe.message.includes("JSON")) throw pe;
        }
        notify({ title: "后台管家", body: msg });
        await this._doRefresh(cx);
      } catch (e) {
        notify({ title: "后台管家操作失败", body: String(e?.message ?? e).slice(0, 140), level: "warning" });
      } finally {
        this.busyId = null;
        cx.notify();
      }
    });
  }

  matchFilter(item) {
    if (this.filterOwner === "all") return true;
    if (this.filterOwner === "__unowned__") return !item.ownerId && !(item.ownerIds && item.ownerIds.length);
    if (item.ownerId === this.filterOwner) return true;
    return Array.isArray(item.ownerIds) && item.ownerIds.includes(this.filterOwner);
  }

  switchModel(args, cx) {
    if (this.switchBusy) return;
    this.switchBusy = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec(home() + "/.local/bin/herdr-model-switch", args);
        const state = JSON.parse(r.stdout || "{}");
        if (state.error || !state.routes) throw Error(state.error || "模型列表读取失败");
        this.switchState = state;
        this.replaceSource = "";
        setShared("hualun.routes", state.routes);
        if (args[0] !== "status") notify({title:"模型切换", body: args[0] === "resume"
          ? "新任务恢复原首选，正在做的任务不打断"
          : "已接入的新任务已切换。普通单聊空闲后休眠，点开交接。群聊和受限任务请单独处理。"});
      } catch (e) {
        if (!this.switchState) this.modelError="模型列表读取失败，请关闭后重试";
        notify({title:"模型设置未确认", body:String(e.message || e), level:"warning"});
      } finally { this.switchBusy = false; cx.notify(); }
    });
  }

  modelBar(pal) {
    const data = this.switchState;
    const src = this.replaceSource;
    const label = id => data.providers[id] || id;
    let panel = v_flex().w_full().px(14).py(6).bg(pal.secTop).text_color(pal.text).text_size(14);
    if (!data) return panel.child("正在读取模型…");
    if (src) {
      const choices = data.available.filter(id => id !== src && !data.routes[id]);
      panel = panel.child(h_flex().w_full().h(46).items_center().justify_between()
        .child(div().font_bold().child(choices.length ? "谁接替 " + label(src) + "？" : "没有可接替的模型"))
        .child(this.renderChip(pal,"switch-back","取消",false,(_e,cx)=>{
          if (!this.switchBusy) { this.replaceSource=""; cx.notify(); }
        })));
      for (const id of choices) {
        panel = panel.child(div().h(54).w_full().py(5).child(
          h_flex().id("take-"+id).size_full().items_center().justify_between().px(14).rounded(5)
            .border_1().border_color(pal.borderSoft).bg(pal.msgBg).text_color(pal.navText)
            .cursor_pointer().hover(s=>s.bg(pal.navBg))
            .on_click((_e,cx)=>this.switchModel(["pause",src,id],cx))
            .child(label(id)).child(div().flex_1()).child(id === "pi" ? "按量计费" : "").child(div().text_size(17).child("›"))));
      }
      return panel;
    }
    const ids = [...new Set([...Object.keys(data.providers), ...Object.keys(data.routes)])];
    for (const id of ids) {
      const dst = data.routes[id];
      const on = !dst;
      const pos = this.knob?.id === id ? this.knob.x : on ? 24 : 0;
      const toggle = div().id("switch-"+id).relative().flex_none().w(50).h(26).rounded(13)
        .bg(pos >= 12 ? pal.primary : (pal.dark ? "#586679" : "#8798ac"))
        .cursor_pointer().hover(s=>s.opacity(0.9))
        .on_mouse_down("left",(e,cx)=>{
          if (this.switchBusy) return;
          this.knob={id,start:e.position.x,x:on?24:0};
          cx.stop_propagation();
        })
        .on_window_mouse_move((e,cx)=>{
          if (this.knob?.id !== id) return;
          this.knob.x=Math.max(0,Math.min(24,(on?24:0)+e.position.x-this.knob.start));
          cx.notify();
        })
        .on_window_mouse_up("left",(e,cx)=>{
          if (this.knob?.id !== id) return;
          const delta=e.position.x-this.knob.start;
          this.knob=null;
          if (Math.abs(delta)<4 || (on ? delta<=-10 : delta>=10)) {
            if (on) this.replaceSource=id;
            else this.switchModel(["resume",id],cx);
          }
          cx.notify();
        })
        .child(div().absolute().top(3).left(3+pos).w(20).h(20).rounded(10).bg("#ffffff"));
      let row=h_flex().w_full().h(55).px(6).items_center().gap(12);
      if (id!==ids[ids.length-1]) row=row.border_b(1).border_color(pal.borderSoft);
      row=row.child(div().font_bold().text_size(15).child(label(id))).child(div().flex_1());
      if (dst) row=row.child(div().id("replace-"+id).cursor_pointer().text_size(12.5).text_color(pal.navText)
        .on_click((_e,cx)=>{ if (!this.switchBusy) { this.replaceSource=id; cx.notify(); } })
        .child(label(dst)+" 接替"));
      panel=panel.child(row.child(toggle));
    }
    return panel;
  }

  renderChip(pal, id, label, active, onClick) {
    return div().id(id).px(8).h(22).flex().items_center().rounded(3).cursor_pointer().text_size(11.5)
      .border_1().border_color(active ? pal.primaryDark : pal.borderSoft)
      .bg(active ? pal.primary : pal.msgBg)
      .text_color(active ? "#ffffff" : pal.btnText)
      .hover((s) => s.opacity(0.88))
      .on_click(onClick)
      .child(label);
  }

  renderBadge(text, bg, fg, bd) {
    return div().flex_none().px(5).py(1).rounded(3).bg(bg).text_size(10.5).font_semibold().text_color(fg)
      .when(Boolean(bd), (el) => el.border_1().border_color(bd))
      .child(text);
  }

  renderActionBtn(pal, id, label, tone, disabled, onClick) {
    const isDanger = tone === "danger";
    const isGreen = tone === "green";
    const bd = isDanger ? "#e58c86" : (isGreen ? "#5cb85c" : pal.btnBorder);
    const bg = isDanger ? (pal.dark ? "#3b1d1d" : "#fff5f5") : (isGreen ? (pal.dark ? "#1b3a24" : "#f0fff4") : pal.btnTop);
    const fg = isDanger ? "#c9382e" : (isGreen ? "#1f7a34" : pal.btnText);
    return div().id(id).px(7).h(21).flex().items_center().rounded(3)
      .cursor_pointer().text_size(11).border_1().border_color(bd).bg(bg).text_color(fg)
      .when(disabled, (el) => el.opacity(0.45))
      .hover((s) => s.opacity(0.85))
      .on_click((_e, cx) => { if (!disabled) onClick(cx); })
      .child(label);
  }

  render() {
    const pal = shared("hualun.qqPalette") ?? DEFAULT_PAL;
    if (this.modelsOnly) {
      return v_flex().size_full().rounded(6).overflow_hidden().bg(pal.secTop).border_1().border_color(pal.barBorder)
        .child(gloss(h_flex().w_full().h(36).px(10).items_center().justify_between(), pal.barTop, pal.barBot, 36)
          .border_b(1).border_color(pal.barBorder)
          .child(div().relative().text_size(12.5).font_bold().text_color("#ffffff").child("🔄 模型切换"))
          .child(div().id("model-close").relative().px(8).h(22).flex().items_center().rounded(3).cursor_pointer()
            .bg(pal.btnTop).border_1().border_color(pal.btnBorder).text_size(11.5).text_color(pal.btnText)
            .hover(s=>s.opacity(0.85)).on_click(()=>closeOverlay(this.overlayId ?? props()?.overlay)).child("✕")))
        .child(this.modelError ? div().px(14).py(10).text_size(12.5).text_color(pal.navText).child(this.modelError)
          : this.modelBar(pal));
    }
    const schedulesAll = this.data.schedules || [];
    const daemonsAll = this.data.daemons || [];
    const sum = this.data.summary || {};

    const ownerMap = new Map();
    const friendsById = new Map((this.data.friends || []).map((f) => [f.id, f]));
    for (const item of [...daemonsAll, ...schedulesAll]) {
      const ids = (item.ownerIds && item.ownerIds.length) ? item.ownerIds : (item.ownerId ? [item.ownerId] : []);
      for (const oid of ids) {
        if (!ownerMap.has(oid)) {
          const f = friendsById.get(oid);
          ownerMap.set(oid, f ? f.name : item.ownerName);
        }
      }
    }
    if (this.filterOwner !== "all" && this.filterOwner !== "__unowned__" && !ownerMap.has(this.filterOwner)) {
      const f = friendsById.get(this.filterOwner);
      ownerMap.set(this.filterOwner, f ? f.name : (this.initOwnerName || this.filterOwner));
    }

    const daemons = daemonsAll.filter((x) => this.matchFilter(x));
    const schedulesRaw = schedulesAll.filter((x) => this.matchFilter(x));
    const schedules = this.showPaused ? schedulesRaw : schedulesRaw.filter((x) => x.enabled);
    const pausedCount = schedulesRaw.length - schedulesRaw.filter((x) => x.enabled).length;

    const showDaemons = this.tab === "all" || this.tab === "daemons";
    const showSchedules = this.tab === "all" || this.tab === "schedules";
    const isDeleteConfirm = this.confirmAct?.action === "delete";

    return v_flex().size_full().bg(pal.chatBg).border_1().border_color(pal.barBorder).rounded(6).overflow_hidden()
      // Title bar (unified Steward Hub tabs)
      .child(gloss(h_flex().w_full().h(36).px(10).gap(6).items_center(), pal.barTop, pal.barBot, 36)
        .border_b(1).border_color(pal.barBorder)
        .child(div().relative().text_size(12.5).font_bold().text_color("#ffffff").mr(4).child("🧰 管家"))
        .child(div().id("hub-t-bg").relative().px(9).h(24).flex().items_center().rounded(4)
          .bg("#ffffff").text_size(11.5).font_bold().text_color(pal.primaryDark).child("⏰ 后台"))
        .child(div().id("hub-t-arm").relative().px(9).h(24).flex().items_center().rounded(4).cursor_pointer()
          .bg(pal.primaryDark).text_size(11.5).text_color("#e6f2ff").hover((s) => s.opacity(0.88))
          .on_click(() => {
            const cur = this.overlayId ?? props()?.overlay;
            if (cur) closeOverlay(cur);
            const id = openOverlay({ mod: "hualun-armory", kind: "dialog", key: "hualun-hub", width: 840, height: 0.84 });
            setShared("hualun.hubOverlayId", id);
          })
          .child("⚔️ 武器库"))
        .child(div().id("hub-t-mem").relative().px(9).h(24).flex().items_center().rounded(4).cursor_pointer()
          .bg(pal.primaryDark).text_size(11.5).text_color("#e6f2ff").hover((s) => s.opacity(0.88))
          .on_click(() => {
            const cur = this.overlayId ?? props()?.overlay;
            if (cur) closeOverlay(cur);
            const id = openOverlay({ mod: "hualun-memory", kind: "dialog", key: "hualun-hub", width: 880, height: 0.85 });
            setShared("hualun.hubOverlayId", id);
          })
          .child((shared("hualun.memoryUnread") || 0) > 0 ? `📒 记忆本 ★${shared("hualun.memoryUnread")}` : "📒 记忆本"))
        .child(div().id("hub-t-wal").relative().px(9).h(24).flex().items_center().rounded(4).cursor_pointer()
          .bg(pal.primaryDark).text_size(11.5).text_color("#e6f2ff").hover((s) => s.opacity(0.88))
          .on_click(() => {
            const cur = this.overlayId ?? props()?.overlay;
            if (cur) closeOverlay(cur);
            const id = openOverlay({ mod: "hualun-wallet", kind: "dialog", key: "hualun-hub", width: 840, height: 0.84 });
            setShared("hualun.hubOverlayId", id);
          })
          .child("💰 额度"))
        .child(div().id("hub-models").relative().px(9).h(24).flex().items_center().rounded(4).cursor_pointer()
          .bg(pal.primaryDark).text_size(11.5).text_color("#e6f2ff").hover((s) => s.opacity(0.88))
          .on_click(() => openOverlay({ mod: "hualun-bg", kind: "dialog", key: "hualun-model-panel",
            width: 388, height: 436, props: { modelsOnly: true } }))
          .child("🔄 模型切换"))
        .child(div().flex_1())
        .child(div().relative().text_size(11).text_color("#e6f2ff").mr(4).child(
          `${sum.daemonRunning ?? 0} 运行 · ${fmtMem(sum.daemonMemoryMb ?? 0)}`
        ))
        .child(div().id("bg-refresh").relative().px(8).h(22).flex().items_center().rounded(3).cursor_pointer()
          .bg(pal.btnTop).border_1().border_color(pal.btnBorder).text_size(11.5).text_color(pal.btnText)
          .hover((s) => s.opacity(0.85))
          .on_click((_e, cx) => this.refresh(cx))
          .child(this.loading ? "…" : "🔄"))
        .child(div().id("bg-close").relative().px(8).h(22).flex().items_center().rounded(3).cursor_pointer()
          .bg(pal.btnTop).border_1().border_color(pal.btnBorder).text_size(11.5).text_color(pal.btnText)
          .hover((s) => s.opacity(0.85))
          .on_click(() => closeOverlay(this.overlayId ?? props()?.overlay))
          .child("✕")))
      // Owner filter bar
      .child(h_flex().w_full().px(10).py(6).gap(6).flex_wrap().items_center().bg(pal.secTop).border_b(1).border_color(pal.borderSoft)
        .child(this.renderChip(pal, "bg-f-all", "全部", this.filterOwner === "all", (_e, cx) => { this.filterOwner = "all"; cx.notify(); }))
        .children(Array.from(ownerMap.entries()).map(([oid, oname]) =>
          this.renderChip(pal, `bg-f-${oid}`, oname, this.filterOwner === oid, (_e, cx) => { this.filterOwner = oid; cx.notify(); })
        ))
        .child(this.renderChip(pal, "bg-f-unowned", "本地服务 / 未归属", this.filterOwner === "__unowned__", (_e, cx) => { this.filterOwner = "__unowned__"; cx.notify(); })))
      // Sub-tab bar
      .child(h_flex().w_full().px(10).py(5).gap(6).items_center().bg(pal.msgBg).border_b(1).border_color(pal.borderSoft)
        .child(this.renderChip(pal, "bg-t-all", `全部 (${daemons.length + schedules.length})`, this.tab === "all", (_e, cx) => { this.tab = "all"; cx.notify(); }))
        .child(this.renderChip(pal, "bg-t-daemons", `常驻与脚本 (${daemons.length})`, this.tab === "daemons", (_e, cx) => { this.tab = "daemons"; cx.notify(); }))
        .child(this.renderChip(pal, "bg-t-sched", `定时任务 (${schedules.length})`, this.tab === "schedules", (_e, cx) => { this.tab = "schedules"; cx.notify(); }))
        .child(div().flex_1())
        .when(pausedCount > 0, (el) => el.child(div().id("bg-toggle-paused").px(7).h(20).flex().items_center().rounded(3).cursor_pointer()
          .text_size(11).text_color(pal.headSub).border_1().border_color(pal.borderSoft)
          .on_click((_e, cx) => { this.showPaused = !this.showPaused; cx.notify(); })
          .child(this.showPaused ? `隐藏已暂停 (${pausedCount})` : `显示已暂停 (${pausedCount})`)))
        .when(Boolean(this.data.updatedAt), (el) => el.child(div().text_size(10.5).text_color(pal.headSub).child(`更新 ${this.data.updatedAt.slice(11)}`))))
      // Inline confirmation banner
      .when(Boolean(this.confirmAct), (el) => el.child(h_flex().w_full().px(12).py(8).gap(8).items_center()
        .bg(isDeleteConfirm ? (pal.dark ? "#4a1b1b" : "#fff1f0") : (pal.dark ? "#3b2f10" : "#fff8d6"))
        .border_b(1).border_color(isDeleteConfirm ? "#e58c86" : "#d4a017")
        .child(div().flex_1().text_size(12).font_semibold().text_color(isDeleteConfirm ? "#cf1322" : (pal.dark ? "#fde68a" : "#7a4d00"))
          .child(isDeleteConfirm
            ? `确认删除「${this.confirmAct.item.name}」？会先停止并把后台配置移进废纸篓`
            : `确认${ACT_TEXT[this.confirmAct.action] || this.confirmAct.action}「${this.confirmAct.item.name}」？`))
        .child(this.renderActionBtn(pal, "bg-cfm-yes", "确认执行", (isDeleteConfirm || this.confirmAct.action === "stop" || this.confirmAct.action === "pause") ? "danger" : "green", false, (cx) => this.runControl(cx, this.confirmAct.action, this.confirmAct.item)))
        .child(this.renderActionBtn(pal, "bg-cfm-no", "取消", "normal", false, (cx) => { this.confirmAct = null; cx.notify(); }))))
      // Error banner
      .when(Boolean(this.error), (el) => el.child(div().w_full().px(12).py(8).bg("#fff1f0").border_b(1).border_color("#ffa39e")
        .text_size(12).text_color("#cf1322").child(this.error)))
      // Scrollable body
      .child(v_flex().id("bg-body").flex_1().min_h(0).overflow_y_scroll().p(10).gap(10)
        // Daemons section
        .when(showDaemons, (el) => el.child(v_flex().gap(5)
          .child(h_flex().items_center().justify_between().px(2)
            .child(div().text_size(12).font_bold().text_color(pal.navText).child(`⚙ 常驻服务与运行脚本 (${daemons.length})`))
            .child(div().text_size(11).text_color(pal.headSub).child(`运行中内存小计 ${fmtMem(daemons.reduce((s, x) => s + (x.running ? (x.memoryMb || 0) : 0), 0))}`)))
          .when(daemons.length === 0, (b) => b.child(div().p(10).rounded(4).bg(pal.msgBg).border_1().border_color(pal.borderSoft)
            .text_size(11.5).text_color(pal.headSub).child(this.loading ? "正在扫描…" : "当前筛选下没有常驻脚本")))
          .children(daemons.map((d, i) => {
            const highMem = (d.memoryMb || 0) >= 1024;
            const busy = this.busyId === d.id;
            const isLaunchd = d.control?.kind === "launchd";
            return h_flex().id(`bg-d-${i}`).w_full().px(9).py(7).gap(8).items_center().rounded(4)
              .bg(pal.msgBg).border_1().border_color(pal.borderSoft)
              .when(!d.running, (row) => row.opacity(0.75))
              .child(this.renderBadge(
                d.running ? "运行中" : "已停止",
                d.running ? (pal.dark ? "#1b3a24" : "#e6f9ec") : pal.secTop,
                d.running ? "#1f7a34" : pal.headSub,
                d.running ? "#8fd19e" : pal.borderSoft
              ))
              .child(v_flex().flex_1().min_w(0).gap(3)
                .child(h_flex().gap(5).items_center().flex_wrap()
                  .child(div().text_size(12).font_semibold().text_color(pal.text).child(d.name))
                  .when(Boolean(d.engine), (t) => t.child(this.renderBadge(d.engine, pal.dark ? "#2c2440" : "#f3edff", pal.dark ? "#d3bfff" : "#5b2c83", pal.dark ? "#54427a" : "#d9c6f7")))
                  .child(this.renderBadge(d.ownerName, pal.navBg, pal.navText, null)))
                .child(h_flex().gap(8).items_center()
                  .when(Boolean(d.desc), (t) => t.child(div().text_size(11).text_color(pal.headSub).truncate().child(d.desc)))
                  .when(Boolean(d.timeInfo), (t) => t.child(div().flex_none().text_size(10.5).text_color(pal.headSub).child(`· ${d.timeInfo}`)))))
              .child(div().flex_none().px(6).py(2).rounded(3)
                .bg(highMem ? (pal.dark ? "#4a1d1d" : "#fff1f0") : pal.secTop)
                .text_size(11.5).font_semibold()
                .text_color(highMem ? "#cf1322" : (d.running ? pal.text : pal.headSub))
                .child(d.running ? fmtMem(d.memoryMb) : "0 MB"))
              .when(Boolean(isLaunchd && !d.running), (t) => t.child(
                this.renderActionBtn(pal, `bg-dgo-${i}`, busy ? "…" : "启动", "green", busy, (cx) => { this.confirmAct = { action: "start", item: d }; cx.notify(); })
              ))
              .when(Boolean(isLaunchd && d.running), (t) => t.child(
                this.renderActionBtn(pal, `bg-dr-${i}`, busy ? "…" : "重启", "normal", busy, (cx) => { this.confirmAct = { action: "restart", item: d }; cx.notify(); })
              ))
              .when(Boolean(d.control && d.running), (t) => t.child(
                this.renderActionBtn(pal, `bg-ds-${i}`, busy ? "…" : "停止", "danger", busy, (cx) => { this.confirmAct = { action: "stop", item: d }; cx.notify(); })
              ))
              .when(Boolean(isLaunchd), (t) => t.child(
                this.renderActionBtn(pal, `bg-dd-${i}`, "🗑", "danger", busy, (cx) => { this.confirmAct = { action: "delete", item: d }; cx.notify(); })
                  .tooltip("停止并把该后台配置移入废纸篓")
              ));
          }))))
        // Schedules section
        .when(showSchedules, (el) => el.child(v_flex().gap(5)
          .child(h_flex().items_center().justify_between().px(2)
            .child(div().text_size(12).font_bold().text_color(pal.navText).child(`📅 定时任务 (${schedules.length})`)))
          .when(schedules.length === 0, (b) => b.child(div().p(10).rounded(4).bg(pal.msgBg).border_1().border_color(pal.borderSoft)
            .text_size(11.5).text_color(pal.headSub).child(this.loading ? "正在扫描…" : "当前筛选下没有定时任务")))
          .children(schedules.map((s, i) => {
            const busy = this.busyId === s.id;
            const canToggle = s.control?.kind === "launchd" || s.control?.kind === "hermes" || s.control?.kind === "project";
            return h_flex().id(`bg-s-${i}`).w_full().px(9).py(7).gap(8).items_center().rounded(4)
              .bg(pal.msgBg).border_1().border_color(s.expired ? "#f5b5b0" : pal.borderSoft)
              .when(!s.enabled && !s.expired, (row) => row.opacity(0.72))
              .child(this.renderBadge(
                s.expired ? "已过期" : (s.enabled ? "已启用" : "已暂停"),
                s.expired ? "#fff1f0" : (s.enabled ? (pal.dark ? "#1b3a24" : "#e6f9ec") : pal.secTop),
                s.expired ? "#cf1322" : (s.enabled ? "#1f7a34" : pal.headSub),
                s.expired ? "#f5b5b0" : (s.enabled ? "#8fd19e" : pal.borderSoft)
              ))
              .child(v_flex().flex_1().min_w(0).gap(3)
                .child(h_flex().gap(5).items_center().flex_wrap()
                  .child(div().text_size(12).font_semibold().text_color(pal.text).truncate().child(s.name))
                  .when(Boolean(s.engine), (t) => t.child(this.renderBadge(s.engine, pal.dark ? "#2c2440" : "#f3edff", pal.dark ? "#d3bfff" : "#5b2c83", pal.dark ? "#54427a" : "#d9c6f7")))
                  .child(this.renderBadge(s.ownerName, pal.navBg, pal.navText, null))
                  .child(this.renderBadge(SOURCE_LABEL[s.source] || s.source, pal.secTop, pal.headSub, null)))
                .child(h_flex().gap(8).items_center()
                  .child(div().text_size(11).text_color(pal.headSub).child(s.schedule))
                  .when(Boolean(s.timeInfo), (t) => t.child(div().text_size(10.5).text_color(pal.headSub).child(`· ${s.timeInfo}`)))))
              .when(Boolean(canToggle && !s.enabled), (t) => t.child(
                this.renderActionBtn(pal, `bg-son-${i}`, busy ? "…" : "启用", "green", busy, (cx) => { this.confirmAct = { action: "enable", item: s }; cx.notify(); })
              ))
              .when(Boolean(canToggle && s.enabled), (t) => t.child(
                this.renderActionBtn(pal, `bg-soff-${i}`, busy ? "…" : "暂停", "danger", busy, (cx) => { this.confirmAct = { action: "pause", item: s }; cx.notify(); })
              ))
              .when(Boolean(canToggle), (t) => t.child(
                this.renderActionBtn(pal, `bg-sdel-${i}`, "🗑", "danger", busy, (cx) => { this.confirmAct = { action: "delete", item: s }; cx.notify(); })
                  .tooltip("停止并彻底删除此定时任务（移入废纸篓或备份后移除）")
              ));
          })))));
  }
}
