// 花伦：QQ 2007「⏰ 后台管家」v2——全中文展示本地定时任务与常驻脚本，标明归属好友、驱动大模型/引擎、运行时长与内存，支持启停开关与安全删除（移入废纸篓）。
import { View, div } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { run, exec, readTextFile, home, terminals, props, openOverlay, closeOverlay, shared, setShared, notify } from "herdr";

// 仅在插件内存中复用最近的分组页。会话标题和搜索词不写入持久化存储。
const historyViews = new Map();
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
    this.center = initProps.center;
    if (!initProps.modelsOnly) {
      this.findCenter = InputState.new({ placeholder: "项目、路径、编号或归档标题" });
      this.ageCenter = InputState.new({ placeholder: "天数" });
      this.ageCenter.on("submit", () => this.applyDays(cx));
      this.findCenter.on("submit", () => this.loadCenter(cx));
      this.selected = new Set();
      const filter = ["history", "projects"].includes(this.center) && typeof initProps.agentFilter === "string"
        ? initProps.agentFilter : "";
      this.agentLabel = initProps.agentLabel || filter;
      this.query = { term:"", source:"", only:false, old:false, days:0, page:0, agentFilter:filter };
      this.query.view=filter?"":this.center==="history"?"value":"project";
    }
    this.modelsOnly = !!initProps.modelsOnly;
    if (this.modelsOnly) {
      this.refreshAgents(cx);
      return;
    }
    if (this.overlayId && !initProps.agentFilter) setShared("hualun.hubOverlayId", this.overlayId);
    this.filterOwner = initProps.ownerId || "all";
    this.initOwnerName = initProps.ownerName || "";
    this.filterProject = typeof initProps.filterProject === "string" && initProps.filterProject ? initProps.filterProject : "all";
    this.collapsedProjects = {};
    this.tab = ["all", "daemons", "schedules"].includes(initProps.tab) ? initProps.tab : "all"; // all | daemons | schedules
    this.showPaused = true; // 默认展开暂停/已停止，方便一眼看到全部与已过期项
    this.loading = true;
    this.error = "";
    this.data = { updatedAt: "", friends: [], schedules: [], daemons: [], summary: {} };
    this.confirmAct = null; // { action, item }
    this.busyId = null;
    if(this.center)this.loadCenter(cx,{},null,null,true);else this.refresh(cx);
    this.watchJobs(cx);
  }

  bgBin() {
    return `${home()}/.local/bin/herdr-bg`;
  }

  // Only watch services that supplied a snapshot at the last scan.
  async refreshHealth(cx, discover = false) {
    if (this.center || this.tab === "schedules" && !discover) return;
    const data = this.data;
    let changed = false;
    await Promise.all(data.daemons.map(async d => {
      const label = d.control?.label;
      if (!d.running || d.control?.kind !== "launchd" || typeof label !== "string" ||
          !/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,159}$/.test(label) || label.includes("..") ||
          (!discover && !d.hasHealth)) return;
      let raw;
      try { raw = await readTextFile(`${home()}/Library/Logs/${label}.health.json`); } catch {}
      if (raw != null) d.hasHealth = true;
      if (!d.hasHealth) return;
      let health = null;
      try {
        const h = JSON.parse(raw);
        const age = Date.now() / 1000 - h.at;
        if (Number.isFinite(h.at) && age >= 0 && age <= 90 && typeof h.phone === "boolean") {
          health = [h.phone, h.wechat, h.model].map(x => typeof x === "boolean" ? x : null);
        }
      } catch {}
      if (d.health === undefined || String(d.health) !== String(health)) {
        d.health = health;
        changed = true;
      }
    }));
    if (changed && data === this.data) cx.notify();
  }

  healthBadges(d, pal) {
    if (!d.hasHealth) return [];
    if (!d.health) return [this.renderBadge("自检未知", pal.secTop, pal.headSub, null)];
    const titles = [["手机", "已连接", "断开"], ["微信进程", "运行中", "未运行"], ["模型", "可用", "不可用"]];
    return titles.map(([name, ok, fail], i) => {
      const value = d.health[i];
      if (value == null) return this.renderBadge(name + "未知", pal.secTop, pal.headSub, null);
      return value
        ? this.renderBadge(name + ok, pal.dark ? "#1b3a24" : "#e6f9ec", pal.dark ? "#93e7b1" : "#1f7a34", null)
        : this.renderBadge(name + fail, pal.dark ? "#4a1d1d" : "#fff1f0", pal.dark ? "#ffc4bd" : "#b42318", null);
    });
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
        await this.refreshHealth(cx, true);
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
    if (this.busyId) return;
    this.batchView = null;
    cx.spawn(async (cx) => {
      await this._doRefresh(cx);
    });
  }

  runControl(cx, action, item) {
    const ctrl = item?.control;
    if (!ctrl || this.busyId || this.batchView) return;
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
      if (ctrl.changedPlist && ["start", "restart"].includes(cliAct))
        args.push("--reviewed-plist", ctrl.changedPlist);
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

  refreshAgents(cx) {
    if (this.readingAgents || this.switchBusy) return;
    this.readingAgents = true;
    this.switchModel(["status"], cx);
    cx.spawn(async (cx) => {
      try {
        const r = await exec(home() + "/.local/bin/herdr-center", ["agents"], {timeout:45000});
        const data = JSON.parse(r.stdout || "{}");
        const count = n => n == null || (Number.isSafeInteger(n) && n >= 0);
        if (r.code !== 0 || !Array.isArray(data.rows) || !data.rows.every(row =>
          row && typeof row.id === "string" && row.id && typeof row.label === "string" &&
          (row.available === null || typeof row.available === "boolean") && typeof row.sharing === "string" &&
          typeof row.detail === "string" && count(row.projects) && count(row.history))) throw Error();
        this.agentRows = data.rows;
        this.agentWarning = typeof data.warning === "string" ? data.warning : "";
      } catch {
        this.agentRows = [];
        this.agentWarning = "接入状态读取失败，请刷新。";
      } finally { this.readingAgents = false; cx.notify(); }
    });
  }

  switchModel(args, cx) {
    if (this.switchBusy) return;
    this.switchBusy = true;
    cx.spawn(async (cx) => {
      let handover;
      try {
        const r = await exec(home() + "/.local/bin/herdr-model-switch", args);
        const state = JSON.parse(r.stdout || "{}");
        if (state.error || !state.routes || !state.providers || !Array.isArray(state.available))
          throw Error(state.error || "模型列表读取失败");
        this.modelError = "";
        this.switchState = state;
        this.replaceSource = "";
        setShared("hualun.routes", state.routes);
        if (args[0] !== "status") handover = state.handover;
      } catch (e) {
        if (!this.switchState || args[0] === "status") {
          this.switchState = null;
          this.replaceSource = "";
          this.modelError = "任务开关读取失败，请刷新。";
        }
        notify({title:"模型设置未确认", body:String(e.message || e), level:"warning"});
      } finally { this.switchBusy = false; cx.notify(); }
      if (!handover) return;
      // 路由已生效。清点或通知失败不回滚，不把后台错误原文带进弹窗。
      const title = args[0] === "resume" ? "模型已恢复" : "模型已暂停";
      try {
        const r = await exec(home() + "/.local/bin/herdr-model-switch", handover, {timeout:120000});
        const report = JSON.parse(r.stdout);
        if (r.code !== 0 || (!report.ok && !report.warning)) throw Error();
        if (report.stale) return;
        notify(report.warning ? {title,body:report.warning,level:"warning"} :
          {title,body:args[0] === "resume" ? "已由原模型开启还原对话" : "已通知接班人"});
      } catch {
        notify({title,body:"交接结果未确认，请核对接班窗口",level:"warning"});
      }
    });
  }

  modelBar(pal) {
    const data = this.switchState?.providers && this.switchState?.routes && Array.isArray(this.switchState.available) ? this.switchState : {providers:{}, routes:{}, available:[]};
    const src = this.replaceSource;
    const info = new Map((this.agentRows || []).map(row => [row.id, row]));
    const label = id => info.get(id)?.label || data.providers[id] || id;
    let panel = v_flex().id(src ? "agent-replacements" : "agent-list").w_full().flex_1().min_h(0)
      .overflow_y_scroll().px(14).py(6).bg(pal.secTop).text_color(pal.text).text_size(14);
    const nameBlock = id => {
      const detail = data.details?.[id];
      const title = div().font_bold().text_size(detail ? 14 : 15).truncate().child(detail?.title || label(id));
      if (!detail) return title;
      return v_flex().flex_1().overflow_hidden().gap(2).tooltip(detail.model || detail.title)
        .child(title).child(div().text_size(12).text_color(pal.navText).truncate().child(detail.runner));
    };
    if (src) {
      const choices = data.available.filter(id => id !== src && !data.routes[id]);
      panel = panel.child(h_flex().flex_none().w_full().h(46).items_center().justify_between()
        .child(div().font_bold().child(choices.length ? "谁接替 " + label(src) + "？" : "没有可接替的模型"))
        .child(this.renderChip(pal,"switch-back","取消",false,(_e,cx)=>{
          if (!this.switchBusy) { this.replaceSource=""; cx.notify(); }
        })));
      for (const id of choices) {
        panel = panel.child(div().flex_none().h(54).w_full().py(5).child(
          h_flex().id("take-"+id).size_full().items_center().justify_between().px(14).rounded(5)
            .border_1().border_color(pal.borderSoft).bg(pal.msgBg).text_color(pal.navText)
            .cursor_pointer().hover(s=>s.bg(pal.navBg))
            .on_click((_e,cx)=>this.switchModel(["pause",src,id],cx))
            .child(nameBlock(id)).child(id === "pi" ? "按量计费" : "").child(div().text_size(17).child("›"))));
      }
      return panel;
    }
    const switches = new Set([...Object.keys(data.providers), ...Object.keys(data.routes)]);
    const ids = [...new Set([...switches, ...info.keys()])];
    for (const message of [this.modelError, this.agentWarning, this.readingAgents ? "正在读取接入状态…" : ""]) {
      if (message) panel = panel.child(div().flex_none().py(5).text_size(12).text_color(pal.navText).child(message));
    }
    for (const id of ids) {
      const entry = info.get(id);
      const details = data.details?.[id];
      const title = details?.title || label(id);
      let name = v_flex().flex_1().min_w(0).gap(2)
        .child(div().font_bold().truncate().tooltip(details?.model || title).child(title));
      const extra = entry?.detail.replace(/^(?:已检测到|检测到|未检测到)入口(?: · |$)/, "");
      const description = [...new Set([details?.runner, extra].filter(Boolean))].join(" · ");
      if (description) name = name.child(div().text_size(11.5).text_color(pal.headSub).truncate().tooltip(description).child(description));
      let row = h_flex().w_full().gap(10).items_center().child(name);
      let card = v_flex().flex_none().w_full().py(10).gap(5).border_b(1).border_color(pal.borderSoft);
      const finish = line => {
        card = card.child(line);
        if (entry) {
          let meta = h_flex().items_center().gap(7).flex_wrap().text_size(11.5).text_color(pal.navText)
            .child(div().child(entry.available == null ? "入口未核实" : entry.available ? "检测到入口" : "未检测到入口"))
            .child(div().child(entry.sharing.includes("共享规则") ? entry.sharing : "共享规则 · " + entry.sharing));
          for (const [center, caption] of [["projects","项目"],["history","上下文"]]) {
            if (entry[center] == null) continue;
            meta = meta.child(this.renderChip(pal, "agent-" + center + "-" + id, caption + " " + entry[center], false,
              () => openOverlay({mod:"hualun-bg", kind:"dialog", key:"hualun-center-" + center + "-" + id,
                width:900, height:0.86, props:{center, agentFilter:id, agentLabel:entry.label}})));
          }
          card = card.child(meta);
        }
        panel = panel.child(card);
      };
      if (!switches.has(id)) {
        finish(row.child(div().text_size(11.5).text_color(pal.headSub).child(this.switchState ? "仅查看" : "开关状态未知")));
        continue;
      }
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
      if (dst) row=row.child(div().id("replace-"+id).cursor_pointer().text_size(12.5).text_color(pal.navText)
        .on_click((_e,cx)=>{ if (!this.switchBusy) { this.replaceSource=id; cx.notify(); } })
        .child(label(dst)+" 接替"));
      finish(row.child(toggle));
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

  requestBatch(cx, action, confirm = "") {
    if (this.busyId || this.loading) return;
    this.confirmAct = null;
    this.batchView = null;
    this.busyId = "batch";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const args = confirm ? [action, "--confirm", confirm] : [action];
        const out = await exec(this.bgBin(), args, { timeout: 120000 });
        const result = JSON.parse(typeof out === "string" ? out : out.stdout);
        const list = a => Array.isArray(a) && a.every(item => typeof item === "string");
        const validStage = confirm
          ? !result?.confirm && list(result?.done) && list(result?.failed)
          : typeof result?.confirm === "string" && result.confirm.length > 0;
        if (result?.ok !== true || !list(result.items) || !list(result.skipped) || !validStage)
          throw new Error(result?.error || "未收到完整结果");
        this.batchView = { action, ...result };
      } catch (e) {
        notify({ title: "后台管家", body: String(e.message || "操作结果不明，请刷新核对").slice(0, 120), level: "warning" });
      } finally {
        if (confirm) await this._doRefresh(cx);
        this.busyId = null;
        cx.notify();
      }
    });
  }

  batchBar(pal) {
    const memory = this.data.memory || {};
    const busy = Boolean(this.busyId || this.loading);
    const view = this.batchView;
    const memLabel = memory.totalMb ? `整机 ${fmtMem(memory.totalMb)} · 压力${memory.pressure || "未知"}` : "整机内存未上报";
    const button = (key, label, tone, disabled = false) => this.renderActionBtn(pal, "bg-" + key, label, tone, busy || disabled, cx => this.requestBatch(cx, key));
    let area = v_flex().w_full().flex_none().px(10).py(6).gap(6).bg(pal.secTop).border_b(1).border_color(pal.borderSoft)
      .child(h_flex().gap(6).items_center().flex_wrap()
        .child(div().text_size(11).text_color(pal.navText).child(this.busyId === "batch" ? "正在核对…" : memLabel))
        .child(div().flex_1())
        .child(this.renderActionBtn(pal, "bg-sleep-idle", "休眠空闲会话", "normal", busy, () => run("hualun-agents.sleep_idle")))
        .child(button("release-idle", "释放内存", "normal"))
        .child(button("pause-all", "暂停全部定时", "danger", Boolean(this.data.batchError)))
        .child(button("restore-all", `恢复定时 (${this.data.pendingRestore || 0})`, "green", !this.data.pendingRestore)));
    if (this.data.batchError) area = area.child(div().text_size(11).text_color("#cd442a").child(this.data.batchError));
    if (!view) return area;
    const preview = Boolean(view.confirm);
    const label = { "pause-all": "暂停定时", "restore-all": "按原状态恢复", "release-idle": "释放空闲资源" }[view.action];
    const items = preview ? view.items : view.done;
    const failure = view.failed || [];
    const free = view.before?.freeMb != null && view.after?.freeMb != null
      ? ` · 整机空闲 ${fmtMem(view.before.freeMb)} → ${fmtMem(view.after.freeMb)}` : "";
    const summary = `${label} · 全部好友 · ${preview ? "待操作" : "完成"} ${items.length} · 跳过 ${view.skipped.length} · 未确认 ${failure.length}${free}`;
    const rows = [...failure.map(s => "未确认 · " + s), ...items.map(s => (preview ? "待操作 · " : "完成 · ") + s),
      ...view.skipped.map(s => "跳过 · " + s)];
    area = area.child(h_flex().items_center().gap(7)
      .child(div().flex_1().text_size(11.5).text_color(pal.navText).child(summary))
      .when(preview && items.length > 0, e => e.child(this.renderActionBtn(pal, "bg-batch-confirm", "确认执行", "danger", busy,
        cx => this.requestBatch(cx, view.action, view.confirm))))
      .child(this.renderActionBtn(pal, "bg-batch-close", preview ? "取消" : "关闭", "normal", busy,
        cx => { this.batchView = null; cx.notify(); })));
    if (rows.length) area = area.child(v_flex().id("bg-batch-items").overflow_y_scroll().h(Math.min(116, rows.length * 21))
      .children(rows.map(s => div().flex_none().h(21).text_size(11).text_color(pal.text).truncate().tooltip(s).child(s))));
    return area;
  }

  archiveHome(cx) {
    if(this.centerBusy)return;
    this.findCenter.set_value("");
    this.showFilters=false;
    this.groupLabel="";
    return this.loadCenter(cx,{view:"value",term:"",group:"",project:"",status:"",days:0,page:0,
      only:false,old:false,agentFilter:"",source:"",protectedOnly:false,suggestedOnly:false,
      scopeView:"",scopeGroup:"",scopeName:""},null,null,true);
  }

  renderArchive(pal) {
    const d=this.centerData||{},busy=this.centerBusy,advised=!!this.query.suggestedOnly,bucket=this.query.status,inside=!!this.query.group||advised||!!bucket;
    const size=n=>!n?"0 B":n<1024?n+" B":n<1048576?Math.ceil(n/1024)+" KB":fmtMem(n/1048576);
    const link=(id,t,fn)=>div().id("ah-"+id).text_size(11.5).text_color(pal.primary).cursor_pointer()
      .hover(s=>s.opacity(.75)).on_click((_,cx)=>{if(!this.centerBusy)return fn(cx);}).child(t);
    const button=(id,t,fn,on,enabled=true)=>div().id("ah-"+id).h(32).px(15).rounded(5).flex().items_center()
      .border_1().border_color(on?pal.primaryDark:pal.borderSoft).bg(on?pal.primary:pal.msgBg)
      .text_size(13).font_bold().text_color(on?"#ffffff":pal.btnText)
      .opacity(enabled?1:.45).when(enabled,b=>b.cursor_pointer().hover(s=>s.opacity(.8))
        .on_click((_,cx)=>fn(cx))).child(t);
    const line=()=>h_flex().items_center().gap(12);
    const small=t=>div().text_size(11.5).text_color(pal.headSub).child(t);
    const count=(title,n,w)=>div().w(w).text_size(12).text_color(pal.text).child(title+" "+n);
    const flex=()=>div().flex_1();
    const ready=!busy && !this.centerError && d.online===true;
    const browse=(cx,view,status="")=>this.loadCenter(cx,{view,status,group:"",page:0,only:false,protectedOnly:false});
    const header=line().child(div().font_bold().text_size(15).child(advised?"清理建议":bucket||(inside?this.groupLabel:"全部对话")))
      .child(small((d.total??"…")+" 条 · "+size(d.size))).child(flex())
      .when(inside,b=>b.child(link("back","返回上下文首页",cx=>this.archiveHome(cx))));
    const nav=line().child(link("find","按项目",cx=>browse(cx,"project")))
      .child(link("agents","按 Agent",cx=>browse(cx,"agent"))).child(link("list","全部对话",cx=>browse(cx,"")));
    const stats=d.statusCounts||{};
    const tiles=(values,fn)=>line().children(values.map(([name,n])=>
      h_flex().flex_1().min_w(0).items_center().rounded(5).bg(pal.secTop).px(12).py(10)
        .id("ah-state-"+name).cursor_pointer().hover(x=>x.opacity(.75))
        .on_click((_,ctx)=>{if(!busy)return fn(name,ctx);})
        .child(div().text_size(12).child(name)).child(flex())
        .child(div().text_size(16).font_bold().child(n==null?"…":String(n)))));
    const states=tiles(["当前打开","休眠","已归档"].map(k=>[k,d.statusCounts?stats[k]||0:null]),(k,cx)=>browse(cx,"",k));
    const reviewJob=this.job?.kind==="smart-clean";
    const enabled=ready&&!this.job&&!this.jobStarting;
    let bar=line();
    if(reviewJob){
      bar=bar.child(small("正在后台分析，关闭管家后继续。分析不会移动对话。"));
    }else if(advised){
      const keys=(d.rows||[]).filter(r=>r.can&&r.advice==="建议清理").map(r=>r.key);
      const picked=keys.filter(k=>this.selected.has(k));
      bar=bar.child(link("page","全选本页",cx=>{this.selected=new Set(keys);this.centerConfirm=false;cx.notify();}))
        .child(link("clear","取消选择",cx=>{this.selected.clear();this.centerConfirm=false;cx.notify();}))
        .child(flex()).child(small(size((d.rows||[]).reduce((n,r)=>n+(picked.includes(r.key)?r.size:0),0))+" · 30 天内可恢复"))
        .child(button("move",(this.centerConfirm?"确认移入回收站":"移入回收站")+" "+picked.length+" 条",cx=>{
          if(!this.centerConfirm){this.centerConfirm=true;cx.notify();return;}
          return this.loadCenter(cx,{},"put",picked);
        },true,enabled&&picked.length>0));
    }else if(!inside){
      bar=bar.child(button("analyze",this.confirmReview?"确认收费分析 "+d.pending+" 条":"开始分析",cx=>{
          if(!this.confirmReview){this.confirmReview=true;cx.notify();return;}
          this.confirmReview=false;
          return this.runReview(cx);
        },true,enabled&&!!d.pendingScope&&d.pending>0))
        .when(!!this.confirmReview,b=>b.child(link("cancel-analysis","取消",cx=>{this.confirmReview=false;cx.notify();})))
        .child(small("按需将脱敏片段发给收费 Jev。分析后不会自动回收。"))
        .child(flex()).child(button("suggestions","查看清理建议",cx=>
          this.loadCenter(cx,{suggestedOnly:true,page:0}),false,ready&&d.suggested>0));
    }else{
      bar=bar.child(link("only","只看清理建议",cx=>this.loadCenter(cx,{suggestedOnly:true,page:0})))
        .child(flex()).when(!!d.reviewState&&!["未匹配","项目已回收"].includes(d.reviewState),b=>
          b.child(link("finish",d.reviewState==="已完结"?"取消完结标记":"标为已完结",cx=>this.setReviewFinished(cx,d.reviewState!=="已完结"))));
    }
    const summary=tiles([["待分析",d.pending],["建议保留",d.kept],["建议清理",d.suggested],["不参与清理",d.protected]],
      (k,ctx)=>this.loadCenter(ctx,{status:k==="建议清理"?"":k,suggestedOnly:k==="建议清理",page:0}));
    const group=g=>line().id("ah-g-"+g.key).flex_none().py(11).border_b(1).border_color(pal.borderSoft)
      .cursor_pointer().hover(b=>b.bg(pal.secTop)).on_click((_,cx)=>{
        if(!this.centerBusy){this.groupLabel=g.title;return this.loadCenter(cx,{group:g.key,page:0});}
      }).child(div().flex_1().min_w(0).truncate().font_bold().child(g.title))
      .child(small(g.reviewState)).child(count("共",g.count,62))
      .child(count("待分析",g.pending,85)).child(count("建议清理",g.suggested,90))
      .child(div().w(95).child(small(size(g.size)))).child(small(g.days==null?"日期未知":g.days?g.days+" 天前":"今天")).child(small("›"));
    const record=r=>v_flex().flex_none().py(9).gap(4).border_b(1).border_color(pal.borderSoft)
      .child(line().when(advised&&r.can,b=>b.child(link("pick-"+r.key,this.selected.has(r.key)?"☑ 已选":"☐ 选择",cx=>{
          if(this.selected.has(r.key))this.selected.delete(r.key);else this.selected.add(r.key);
          this.centerConfirm=false;cx.notify();
        }))).child(div().id("ah-title-"+r.key).flex_1().min_w(0).truncate().tooltip(r.title||r.identifier||"").child(r.title||r.identifier||"归档对话"))
        .child(small((r.displayState||r.status)+" · "+r.source+" · "+size(r.size)))
        .child(div().font_bold().child(!r.can?"不参与清理":r.advice||"待分析"))
        .when(this.canResume(r),b=>b.child(link("resume-"+r.key,this.resumeMissing===r.key?"只读续聊":"接着聊",cx=>this.resumeChat(r,cx))))
        .when(!!r.guard && (r.manual||r.can),b=>b.child(link("pin-"+r.key,r.manual?"解除保护":"保护",cx=>
          this.loadCenter(cx,{},r.manual?"unprotect":"protect",[r.guard])))))
      .when(!!r.why,b=>b.child(small(r.why)));
    const items=inside?d.rows||[]:d.groups||[];
    const page=this.query.page||0;
    return v_flex().size_full().bg(pal.msgBg).text_color(pal.text).text_size(12).p(14).gap(12)
      .child(header).when(!inside,b=>b.child(states)
        .child(line().child(div().font_bold().text_size(14).child("智能清理"))
          .child(small("已归档 "+(d.statusCounts?stats["已归档"]||0:"…")+" 条")))
        .child(summary))
      .when(!bucket||reviewJob,b=>b.child(bar))
      .when(!!this.centerError||busy||d.online===false,b=>b.child(small(this.centerError||(busy?"正在更新…":"终端状态未核实"))))
      .when(!inside && !reviewJob && !!this.reviewNotice,b=>b.child(small(this.reviewNotice)))
      .when(!inside,b=>b.child(nav))
      .child(v_flex().id("archive-home-"+(this.query.group||"root")+page).flex_1().min_h(0).overflow_y_scroll()
        .children(items.map(inside?record:group))
        .when(!items.length&&!busy,b=>b.child(small(inside?"本组没有匹配的对话":"暂无对话"))))
      .when(inside && d.total>30,b=>b.child(line()
        .when(page>0,y=>y.child(link("prev","上一页",cx=>this.loadCenter(cx,{page:page-1}))))
        .child(small((page+1)+" / "+Math.ceil(d.total/30)))
        .when((page+1)*30<d.total,y=>y.child(link("next","下一页",cx=>this.loadCenter(cx,{page:page+1}))))));
  }

  setReviewFinished(cx,finished) {
    if(this.centerBusy || this.query.view!=="value" || !this.query.group)return;
    const q={reviewMode:"archive-all-v1",view:"value",group:this.query.group,setFinished:finished};
    this.centerConfirm=false;
    this.selected.clear();
    this.centerBusy=true;
    cx.notify();
    const work=async ctx=>{
      try {
        const res=await exec(home()+"/.local/bin/herdr-center",["review-sessions",JSON.stringify(q)],{timeout:45000});
        const r=JSON.parse(res.stdout);
        if(res.code!==0 || r.done!==1)notify({title:r.error||"未能更新完结标记",level:"warning"});
      } catch {notify({title:"完结状态未确认，请刷新",level:"warning"});}
      finally {this.centerBusy=false;ctx.notify();}
      return this.loadCenter(ctx,{page:0,suggestedOnly:false},null,null,true);
    };
    return cx.spawn?cx.spawn(work):work(cx);
  }

  close() {
    try{this.jobTimer?.cancel();}catch{}
    this.jobTimer=null;
  }

  runReview(cx) {
    if(this.centerBusy || this.center!=="history" || this.query.view!=="value" ||
       this.query.group || !this.centerData?.online || !this.centerData.pending)return;
    this.reviewNotice="";
    return this.startJob("smart-clean",[this.centerData.pendingScope],cx);
  }

  async loadCenter(cx, change={}, action=null, targets=null, refreshIndex=false) {
    if (!this.center || this.centerBusy) return;
    this.confirmReview=false;
    if (action==="put" || action==="restore") {
      const op=action==="put" && this.query.view==="value"?"put-advised":action;
      const keys=[...(targets??this.selected)];
      this.selected.clear();
      this.centerConfirm=false;
      cx.notify();
      if (keys.length) return this.startJob(op,keys,cx);
      return;
    }

    this.centerBusy=true;
    this.centerError="";
    this.centerConfirm=false;
    const term=this.findCenter.value().trim();
    const changed=term!==this.query.term || Object.keys(change).some(k=>k!=="page" && change[k]!==this.query[k]);
    if(change.view!==undefined && change.view!=="value")
      change={...change,suggestedOnly:false,scopeView:"",scopeGroup:"",scopeName:""};
    if(change.status!==undefined && this.query.view==="value" && change.status!==this.query.status || change.view!==undefined && change.view!==this.query.view || change.group!==undefined && change.group!==this.query.group || change.suggestedOnly!==undefined && !!change.suggestedOnly!==!!this.query.suggestedOnly)this.centerData=null;
    const priorPage=this.query.page;
    this.query={...this.query,term,...change,page:changed?0:(change.page??priorPage)};
    if (this.ageCenter) this.ageCenter.set_value(this.query.days?String(this.query.days):"");
    const keepSelection=!changed && (action==="protect" || action==="unprotect");
    const bin=home()+"/.local/bin/herdr-center";
    const hist=this.center==="history";
    const force=hist && (refreshIndex || !!action);
    const memo=typeof historyViews!=="undefined" ? historyViews : null;
    const remember=hist && this.query.view==="project" && !this.query.group &&
      !this.query.term && !this.query.project && !this.query.status && !this.query.agentFilter &&
      !this.query.only && !this.query.protectedOnly && !this.query.source && !this.query.days && !this.query.old;
    if(action && memo) memo.clear();
    const opening=force && !action && !this.centerData;
    if(opening && remember && memo?.has("projects")) this.centerData=memo.get("projects");
    const actionTargets=action ? [...(targets??this.selected)] : [];
    if(!keepSelection) this.selected.clear();
    cx.notify();
    const timer=cx?.timer;
    const task=async ctx=>{
      const read=async index=>{
        const query=index ? {...this.query,index,simpleStates:true} : this.query;
        const res=await exec(bin,[this.center,JSON.stringify(query)],{timeout:45000});
        const data=JSON.parse(res.stdout);
        if (res.code!==0 || !Array.isArray(data.rows)) throw Error();
        return data;
      };
      let loadedProjects=false;
      try {
        if (action) {
          const op=action==="put" && this.query.view==="value"?"put-advised":action;
          const result=await exec(bin,[op,...actionTargets],{timeout:180000});
          const report=JSON.parse(result.stdout);
          if(report.error || result.code!==0)throw Error();
          if(action==="put" || action==="restore" || action==="unprotect") {
            try { run("hualun-agents.archive_refresh"); } catch {} // 侧栏未加载也要刷新管家本页
          }
          notify({title:"完成 "+report.done+" 条，跳过 "+report.skipped+" 条",body:Object.keys(report.reasons||{}).join("、")||(report.skipped?"来源或文件已经变化":""),level:report.skipped?"warning":"info"});
        }
        if(opening && !this.centerData) {
          try {
            const cached=await read("peek");
            if(!cached.miss) { this.centerData=cached; ctx.notify(); }
          } catch { /* 缓存不可读时仍从真实来源刷新 */ }
        }
        const data=await read(hist ? (force?"refresh":"read") : null);
        if(remember && memo && Array.isArray(data.groups)) memo.set("projects",data);
        if (Number.isInteger(data.page)) this.query.page=data.page;
        if (keepSelection) {
          const old=this.selected;
          this.selected=new Set(data.rows.filter(r=>this.query.page===priorPage && r.can && old.has(r.key) && !targets?.includes(r.guard)).map(r=>r.key));
        }
        this.centerData=data;
        loadedProjects=this.center==="projects";
      } catch {
        this.selected.clear();
        if(!opening) this.centerData=null;
        this.centerError=opening && this.centerData ? "更新失败，显示上次结果，请刷新" : "操作结果未确认，请刷新核对。";
      } finally { this.recycleProgress=""; this.centerBusy=false; ctx.notify(); }
      if (loadedProjects && !this.cleanOpen && this.hasAnalyzingRows()) {
        this.startListPoll(ctx, timer);
      }
    };
    return cx.spawn ? cx.spawn(task) : task(cx);
  }

  // ── 管家后台任务：一键操作交给 herdr-center 后台进程，关掉管家也继续跑 ──
  watchJobs(cx) {
    if (this.jobTimer || this.modelsOnly || !cx?.timer) return;
    const bin=home()+"/.local/bin/herdr-center";
    this.jobTick=0;
    let healthTick = 0;
    const poll=async ctx=>{
      if (++healthTick % 10 === 0) await this.refreshHealth(ctx);
      try {
        // 平时只读进度文件；每隔一阵让后台核对一次进程是否还在。
        if(!this.jobFile || this.jobTick++%20===0){
          const r=await exec(bin,["job-status"],{timeout:15000});
          const d=JSON.parse(r.stdout);
          this.jobFile=d.file;
          this.applyJobs(d.jobs||[],ctx);
        } else {
          const t=await readTextFile(this.jobFile);
          this.applyJobs(t?(JSON.parse(t).jobs||[]):[],ctx);
        }
      } catch {}
    };
    exec(bin,["job-ack"],{timeout:15000}).catch(()=>{});
    this.jobTimer=cx.timer.every(1500,poll);
    return cx.spawn?cx.spawn(poll):poll(cx);
  }

  applyJobs(jobs,ctx) {
    const running=jobs.find(j=>j.status==="running")||null;
    const was=this.job;
    if(this.jobStarting && !running)return;
    this.job=running;
    let after=null;
    if(was && (!running || running.id!==was.id)){
      const fin=jobs.find(j=>j.id===was.id);
      exec(home()+"/.local/bin/herdr-center",["job-ack"],{timeout:15000}).catch(()=>{});
      if(fin?.kind==="smart-clean")this.reviewNotice=fin.message||"";
      if(fin?.kind==="project-junk")this.junkResult=fin.message;
      after=this.afterJob(was.kind,ctx);
    }
    if(JSON.stringify(running)!==JSON.stringify(was))ctx.notify();
    return after;
  }

  afterJob(kind,ctx) {
    if(typeof historyViews!=="undefined")historyViews.clear();
    try{run("hualun-agents.archive_refresh");}catch{}
    if(kind==="clean-restore"){
      if(this.center==="recycle" && this.recycleTab==="projects")return this.loadCleanTrash(ctx);
      return;
    }
    if(kind==="clean-apply" && this.center==="projects")this.resetCleanState();
    if(this.center && !this.centerBusy)return this.loadCenter(ctx,{},null,null,true);
  }

  // 先数出各家 Agent 留下的空目录，确认后才开始清理。
  planJunk(cx) {
    if(this.junkPlanning)return;
    this.junkPlanning=true;
    this.junkPlan="";
    this.junkResult="正在统计…";
    cx.notify();
    const work=async ctx=>{
      try {
        const r=await exec(home()+"/.local/bin/herdr-center",["junk-empties"],{timeout:60000});
        const d=JSON.parse(r.stdout);
        if(r.code!==0 || d.error || !d.counts)this.junkResult=d.error||"统计失败，未清理";
        else {
          const list=Object.entries(d.counts).map(([k,n])=>k+" "+n);
          this.junkResult="";
          this.junkPlan=(list.length?"空目录："+list.join(" · "):"没有可清的 Agent 空目录")+"，另清项目缓存和重复临时文件";
        }
      } catch {this.junkResult="统计失败，未清理";}
      finally {this.junkPlanning=false;ctx.notify();}
    };
    return cx.spawn?cx.spawn(work):work(cx);
  }

  startJob(kind,args,cx) {
    if(this.job){notify({title:"管家正在后台"+(this.job.title||"处理任务")+"，请等它结束",level:"warning"});return;}
    if(this.jobStarting)return;
    this.jobStarting=true;
    cx.notify();
    const titles={"project-junk":"清理项目垃圾","smart-clean":"智能分析","clean-apply":"项目清理","clean-restore":"恢复项目",put:"移入回收站","put-advised":"移入回收站",restore:"恢复对话"};
    const work=async ctx=>{
      try {
        const r=await exec(home()+"/.local/bin/herdr-center",["job-start",kind,...args],{timeout:30000});
        const d=JSON.parse(r.stdout);
        if(r.code!==0 || d.error || !d.id)notify({title:d.error||"后台任务没能启动",level:"warning"});
        else this.job={id:d.id,kind,title:titles[kind]||"任务",status:"running",stage:"准备中",n:0,total:0};
      } catch {notify({title:"后台任务没能启动",level:"warning"});}
      finally {this.jobStarting=false;ctx.notify();}
    };
    return cx.spawn?cx.spawn(work):work(cx);
  }

  stopJob(cx) {
    const j=this.job;
    if(!j || j.kind!=="smart-clean")return;
    j.stage="正在停止…";
    cx.notify();
    exec(home()+"/.local/bin/herdr-center",["job-stop",j.id],{timeout:15000}).catch(()=>{});
  }

  jobBanner(pal) {
    const j=this.job;
    const pct=j.total?Math.min(1,j.n/j.total):0;
    const stopping=j.stage==="正在停止…";
    return h_flex().w_full().px(12).py(7).gap(10).items_center().bg(pal.secTop).border_b(1).border_color(pal.borderSoft)
      .child(div().text_size(12).font_bold().text_color(pal.navText).child("⏳ 后台"+(j.title||"任务")))
      .child(div().text_size(11.5).text_color(pal.headSub).child((j.stage||"处理中")+(j.total?" "+j.n+"/"+j.total:"")))
      .when(j.total>0,el=>el.child(div().w(160).h(6).rounded(3).bg(pal.borderSoft)
        .child(div().w(Math.round(160*pct)).h(6).rounded(3).bg(pal.primary))))
      .child(div().flex_1())
      .child(div().text_size(11).text_color(pal.headSub).child("可以关掉管家，跑完会通知你"))
      .when(j.kind==="smart-clean",el=>el.child(this.renderChip(pal,"job-stop",stopping?"正在停止…":"停止",false,(_,cx)=>{if(!stopping)this.stopJob(cx);})));
  }

  switchCenter(mode,cx) {
    if(this.centerBusy || this.busyId || this.cleanMutating || this.cleanTrashBusy || mode===this.center)return;
    this.resetCleanState();
    this.recycleTab="sessions";
    this.cleanTrash=null;this.cleanTrashError="";this.cleanTrashConfirm="";
    this.trashSeq=(this.trashSeq||0)+1;

    this.center=mode;
    this.expanded=this.groupLabel=this.projectType=this.projectTag="";this.showFilters=false;
    this.selected.clear();
    this.centerData=this.confirmAct=this.batchView=null;
    this.findCenter.set_value("");
    if(!mode){this.query.agentFilter="";return this.refresh(cx);}
    const agentFilter=mode==="recycle"?"":this.query.agentFilter||"";
    return this.loadCenter(cx,{source:"",days:0,only:false,protectedOnly:false,old:false,page:0,
      project:"",agentFilter,view:agentFilter?"":mode==="history"?"value":"project",group:"",status:""},null,null,true);
  }

  resetCleanState() {
    this.cleanSeq=(this.cleanSeq||0)+1;
    this.listPollSeq=(this.listPollSeq||0)+1;
    this.listPolling=null;
    this.cleanOpen=false;
    this.cleanBusy=false;
    this.cleanMutating=false;
    this.cleanPlan=null;
    this.cleanError="";
    this.cleanPolling=null;
    this.cleanTarget=null;
  }

  activeCleanup(row) {
    const cu=row?.cleanup;
    if (!cu || !cu.id) return null;
    if (cu.state==="analyzing" || cu.state==="ready" || cu.state==="blocked") return cu;
    return null;
  }

  hasAnalyzingRows() {
    return (this.centerData?.rows||[]).some(r=>this.activeCleanup(r)?.state==="analyzing");
  }

  syncRowCleanup(plan, expectedId=null, expectedPath=null, replace=false) {
    const rows=this.centerData?.rows;
    if (!Array.isArray(rows) || !plan) return;
    const pid=plan.id || expectedId;
    const ppath=plan.path || expectedPath;
    for (const r of rows) {
      if (!pid || !ppath || r.path!==ppath || (!replace && r.cleanup?.id && r.cleanup.id!==pid)) continue;
      if (plan.state==="analyzing" || plan.state==="ready" || plan.state==="blocked") {
        r.cleanup=replace?{id:pid,state:plan.state}:{...(r.cleanup||{}),id:pid,state:plan.state};
      } else {
        r.cleanup=null;
      }
    }
  }

  async parseCenterJson(res, fallback) {
    let data=null;
    try { data=JSON.parse(res?.stdout || ""); } catch { data=null; }
    if (!data || typeof data!=="object") throw Error(fallback);
    if (data.error) throw Error(String(data.error));
    if (res.code!==0) throw Error(fallback);
    return data;
  }

  async waitCleanPoll(ctx, ms, fallbackTimer=null) {
    if (typeof this.cleanWait==="function") return this.cleanWait(ms, ctx);
    const timer=ctx?.timer || fallbackTimer;
    if (timer?.after) return new Promise(r=>timer.after(ms,()=>r()));
    if (typeof setTimeout==="function") return new Promise(r=>setTimeout(r,ms));
    throw Error("自动刷新不可用，请重新查看检查结果");
  }

  startListPoll(ctx, fallbackTimer=null) {
    if (this.center!=="projects" || this.cleanOpen || !this.hasAnalyzingRows()) return;
    if (this.listPolling) return this.listPollPromise;
    const seq=(this.listPollSeq||0)+1;
    this.listPollSeq=seq;
    this.listPolling=seq;
    const bin=home()+"/.local/bin/herdr-center";
    const runPoll=async pollCtx=>{
      try {
        while (this.listPollSeq===seq && this.center==="projects" && !this.cleanOpen) {
          const targets=(this.centerData?.rows||[]).filter(r=>this.activeCleanup(r)?.state==="analyzing");
          if (!targets.length) break;
          await this.waitCleanPoll(pollCtx, 3000, fallbackTimer);
          if (this.listPollSeq!==seq || this.center!=="projects" || this.cleanOpen) break;
          let changed=false;
          for (const row of targets) {
            if (this.listPollSeq!==seq || this.center!=="projects" || this.cleanOpen) break;
            const cu=this.activeCleanup(row);
            if (!cu || cu.state!=="analyzing") continue;
            try {
              const res=await exec(bin,["clean-status",cu.id],{timeout:30000});
              const next=await this.parseCenterJson(res,"获取分析状态失败");
              if (this.listPollSeq!==seq || this.center!=="projects" || this.cleanOpen) break;
              if (next.id!==cu.id || !row.path || next.path!==row.path || !this.centerData?.rows?.includes(row)) continue;
              if (next.state!==cu.state) changed=true;
              this.syncRowCleanup(next, cu.id, row.path);
            } catch { /* 单次列表查询失败保持原状态，避免误覆盖 */ }
          }
          if (changed) pollCtx.notify();
          if (!this.hasAnalyzingRows()) break;
        }
      } finally {
        if (this.listPolling===seq) this.listPolling=null;
      }
    };
    this.listPollPromise=ctx?.spawn ? ctx.spawn(runPoll) : runPoll(ctx);
    return this.listPollPromise;
  }

  backToProjectList(cx) {
    if (this.cleanBusy && this.cleanPlan) return;
    this.cleanSeq=(this.cleanSeq||0)+1;
    this.cleanOpen=false;
    this.cleanBusy=false;
    this.cleanPlan=null;
    this.cleanError="";
    this.cleanPolling=null;
    this.cleanTarget=null;
    cx.notify();
    if (this.center==="projects" && this.hasAnalyzingRows()) {
      const timer=cx?.timer;
      return this.startListPoll(cx, timer);
    }
  }

  resumeCleanPlan(row, cx) {
    const cu=this.activeCleanup(row);
    if (this.center!=="projects" || this.centerBusy || this.cleanBusy || !cu) return;
    this.listPollSeq=(this.listPollSeq||0)+1;
    this.listPolling=null;
    const seq=(this.cleanSeq||0)+1;
    this.cleanSeq=seq;
    this.cleanOpen=true;
    this.cleanBusy=true;
    this.cleanError="";
    this.cleanPlan=null;
    this.cleanPolling=null;
    this.cleanTarget={key:row.key,title:row.title||"",path:row.path||"",id:cu.id};
    const bin=home()+"/.local/bin/herdr-center";
    const timer=cx?.timer;
    cx.notify();
    const task=async ctx=>{
      try {
        const res=await exec(bin,["clean-status",cu.id],{timeout:30000});
        const plan=await this.parseCenterJson(res,"获取清理清单失败");
        if (this.cleanSeq!==seq || this.center!=="projects") return;
        if (plan.id!==cu.id || !row.path || plan.path!==row.path) {
          throw Error("清单与当前项目不符，请刷新核对");
        }
        this.syncRowCleanup(plan, cu.id, row.path);
        this.cleanPlan=plan;
        this.cleanBusy=false;
        ctx.notify();
        if (plan.state==="analyzing" && plan.id) {
          await this.pollCleanStatus(ctx, seq, plan.id, timer);
        }
      } catch (e) {
        if (this.cleanSeq!==seq || this.center!=="projects") return;
        this.cleanBusy=false;
        this.cleanError=e?.message || "获取清理清单失败";
        ctx.notify();
      }
    };
    return cx.spawn ? cx.spawn(task) : task(cx);
  }

  startCleanPlan(row, cx) {
    if (this.center!=="projects" || this.centerBusy || this.cleanBusy) return;
    this.listPollSeq=(this.listPollSeq||0)+1;
    this.listPolling=null;
    const seq=(this.cleanSeq||0)+1;
    this.cleanSeq=seq;
    this.cleanOpen=true;
    this.cleanBusy=true;
    this.cleanError="";
    this.cleanPlan=null;
    this.cleanPolling=null;
    this.cleanTarget={key:row.key,title:row.title||"",path:row.path||""};
    const previousId=row.cleanup?.id;
    const bin=home()+"/.local/bin/herdr-center";
    const timer=cx?.timer;
    cx.notify();
    const task=async ctx=>{
      try {
        const res=await exec(bin,["clean-plan",row.key],{timeout:120000});
        const plan=await this.parseCenterJson(res,"检查项目清理清单失败");
        if (this.cleanSeq!==seq || this.center!=="projects") {
          if (this.cleanCancelSeq===seq && plan.id && plan.path===row.path) {
            this.cleanCancelSeq=null;
            await exec(bin,["clean-cancel",plan.id],{timeout:30000});
          } else if (this.center==="projects" && !this.cleanOpen && plan.id && plan.path===row.path) {
            const current=this.centerData?.rows?.find(r=>r.key===row.key);
            this.syncRowCleanup(plan,plan.id,row.path,Boolean(previousId && current?.cleanup?.id===previousId));
            ctx.notify();
            if (this.hasAnalyzingRows()) this.startListPoll(ctx,timer);
          }
          return;
        }
        if (!plan.id || plan.path!==row.path) throw Error("清单与当前项目不符，请重新检查");
        this.syncRowCleanup(plan, plan.id, row.path, true);
        this.cleanPlan=plan;
        this.cleanBusy=false;
        ctx.notify();
        if (plan.state==="analyzing" && plan.id) {
          await this.pollCleanStatus(ctx, seq, plan.id, timer);
        }
      } catch (e) {
        if (this.cleanSeq!==seq || this.center!=="projects") return;
        this.cleanBusy=false;
        this.cleanError=e?.message || "检查项目清理清单失败";
        ctx.notify();
      }
    };
    return cx.spawn ? cx.spawn(task) : task(cx);
  }

  async pollCleanStatus(ctx, seq, planId, fallbackTimer=null) {
    const token=seq+":"+planId;
    if (this.cleanPolling===token) return;
    this.cleanPolling=token;
    const bin=home()+"/.local/bin/herdr-center";
    try {
      while (this.cleanSeq===seq && this.center==="projects" && this.cleanPlan?.id===planId && this.cleanPlan?.state==="analyzing") {
        await this.waitCleanPoll(ctx, 3000, fallbackTimer);
        if (this.cleanSeq!==seq || this.center!=="projects" || this.cleanPlan?.id!==planId) break;
        const res=await exec(bin,["clean-status",planId],{timeout:30000});
        const next=await this.parseCenterJson(res,"获取分析状态失败");
        if (this.cleanSeq!==seq || this.center!=="projects" || this.cleanPlan?.id!==planId) break;
        if(next.id!==planId || next.path!==this.cleanTarget?.path) throw Error("分析结果与当前项目不符");
        this.syncRowCleanup(next, planId, this.cleanTarget?.path);
        this.cleanPlan=next;
        this.cleanError="";
        ctx.notify();
        if (next.state!=="analyzing") break;
      }
    } catch (e) {
      if (this.cleanSeq===seq && this.center==="projects" && this.cleanPlan?.id===planId) {
        this.cleanError=e?.message || "获取分析状态失败";
        ctx.notify();
      }
    } finally {
      if (this.cleanPolling===token) this.cleanPolling=null;
    }
  }

  recheckCleanPlan(cx) {
    const target=this.cleanTarget;
    if (this.center!=="projects" || this.centerBusy || this.cleanBusy || !target?.key) return;
    if (this.cleanPlan && this.cleanPlan.state!=="blocked") return;
    const row=(this.centerData?.rows||[]).find(r=>r.key===target.key) || {key:target.key,title:target.title,path:target.path};
    return this.startCleanPlan(row, cx);
  }

  cancelCleanPlan(cx) {
    const pending=this.cleanBusy && !this.cleanPlan && this.cleanTarget?.id && !this.cleanMutating;
    if (this.cleanBusy && !this.cleanPlan && !pending) {
      this.cleanCancelSeq=this.cleanSeq;
      this.resetCleanState();
      cx.notify();
      return;
    }
    if (this.cleanBusy && !pending) return;
    const plan=pending?this.cleanTarget:this.cleanPlan;
    if (!plan?.id || plan.state==="cancelled") {
      this.resetCleanState();
      cx.notify();
      return;
    }
    const seq=(this.cleanSeq||0)+1;
    this.cleanSeq=seq;
    this.cleanBusy=true;
    this.cleanMutating=true;
    this.cleanError="";
    this.cleanPolling=null;
    const bin=home()+"/.local/bin/herdr-center";
    cx.notify();
    const task=async ctx=>{
      let ok=false;
      try {
        const res=await exec(bin,["clean-cancel",plan.id],{timeout:30000});
        const report=await this.parseCenterJson(res,"取消清理计划失败");
        if (this.cleanSeq!==seq || this.center!=="projects") return;
        ok=true;
        this.syncRowCleanup({id:plan.id,path:plan.path,state:"cancelled"},plan.id,plan.path);
        if (report.message) notify({title:"已取消本次清理",body:report.message,level:"info"});
        this.resetCleanState();
        ctx.notify();
      } catch (e) {
        if (this.cleanSeq!==seq || this.center!=="projects") return;
        this.cleanBusy=false;
        this.cleanMutating=false;
        this.cleanError=e?.message || "取消清理计划失败";
        ctx.notify();
      }
      if (ok && this.center==="projects") return this.loadCenter(ctx,{},null,null,true);
    };
    return cx.spawn ? cx.spawn(task) : task(cx);
  }

  applyCleanPlan(cx) {
    const plan=this.cleanPlan;
    if (this.center!=="projects" || this.cleanBusy || !plan?.id || plan.state!=="ready" || plan.blocks?.length || plan.pending?.length) return;
    this.resetCleanState();
    return this.startJob("clean-apply",[plan.id],cx);
  }

  loadCleanTrash(cx) {
    if (this.center!=="recycle" || this.cleanTrashBusy) return;
    const seq=(this.trashSeq||0)+1;
    this.trashSeq=seq;
    this.cleanTrashBusy=true;
    this.cleanTrashError="";
    this.cleanTrashConfirm="";
    const bin=home()+"/.local/bin/herdr-center";
    cx.notify();
    const task=async ctx=>{
      try {
        const res=await exec(bin,["clean-list"],{timeout:45000});
        const data=await this.parseCenterJson(res,"读取项目回收站失败");
        if (this.trashSeq!==seq || this.center!=="recycle") return;
        if (!Array.isArray(data.rows)) throw Error("项目回收站数据异常");
        this.cleanTrash=data.rows;
      } catch (e) {
        if (this.trashSeq!==seq || this.center!=="recycle") return;
        this.cleanTrashError=e?.message || "读取项目回收站失败";
      } finally {
        if (this.trashSeq===seq) {
          this.cleanTrashBusy=false;
          ctx.notify();
        }
      }
    };
    return cx.spawn ? cx.spawn(task) : task(cx);
  }

  restoreCleanTrash(id, cx) {
    if (this.center!=="recycle" || this.cleanTrashBusy || !id || this.cleanTrashConfirm!==id) return;
    this.cleanTrashConfirm="";
    return this.startJob("clean-restore",[id],cx);
  }

  applyDays(cx) {
    const raw=this.ageCenter.value().trim();
    if (!/^[0-9]{1,5}$/.test(raw)) return notify({title:"请填 0 到 99999 的整数天数",level:"warning"});
    return this.loadCenter(cx,{days:Number(raw)});
  }

  canResume(r) {
    return r.status==="归档" && !this.centerBusy && !this.centerError && !this.job && !this.jobStarting &&
      !this.resuming && (r.state==="归档" || (!r.state && r.source==="Codex归档" && !!r.identifier));
  }

  resumeChat(r,cx) {
    if(!this.canResume(r))return;
    if(r.state==="归档"){
      setShared("hualun.archiveResume",{agent:r.agent,session:r.session});
      run("hualun-agents.archive_resume");
      cx.timer.after(2500,()=>{if(this.center==="history")this.loadCenter(cx,{},null,null,true);});
      return;
    }
    const readonly=this.resumeMissing===r.key;
    this.resuming=r.key;
    this.resumeMissing=null;
    cx.notify();
    cx.spawn(async ctx=>{
      let opened=false,unarchived=false;
      try {
        const res=await exec(home()+"/.local/bin/herdr-center",
          ["resume-codex",r.key,r.identifier,readonly?"readonly":"original"],{timeout:50000});
        const d=JSON.parse(res.stdout);
        if(d.missing){
          this.resumeMissing=r.key;
          return notify({title:"原目录不存在，可点「只读续聊」在独立空目录打开",level:"warning"});
        }
        if(res.code!==0 || d.error || d.session!==r.identifier || !d.cwd || d.readonly!==readonly)
          return notify({title:d.error||"无法核实归档，请刷新重试",level:"warning"});
        unarchived=true;
        const argv=["codex","--no-daemon","-c", "notice.hide_rate_limit_model_nudge=true","-C",d.cwd];
        if(readonly)argv.push("--sandbox","read-only","--ask-for-approval","never");
        argv.push("resume",d.session);
        run("tab.new",{folder:d.cwd,argv,name:r.title||"Codex"});
        opened=true;
      } catch {
        notify({title:unarchived?"已解除归档，打开失败，请在 Codex 历史中继续":"续聊状态未确认，请刷新检查",level:"warning"});
      } finally {
        this.resuming=null;
        ctx.notify();
        if((opened||unarchived) && this.center==="history")this.loadCenter(ctx,{},null,null,true);
      }
    });
  }

  renderCenter(pal) {
    if(this.center==="history" && this.query.view==="value")return this.renderArchive(pal);
    const mode=this.center, hist=mode==="history", project=mode==="projects", recycle=mode==="recycle";
    const recycleProj=recycle && this.recycleTab==="projects";
    const d=this.centerData??{rows:[]}, q=this.query;
    const statusHint=this.centerError || (this.centerBusy ? (this.centerData?"正在更新…":"正在读取…")
      : hist && d.online===false ? "终端状态未完全核实" : hist && d.cacheUnavailable ? "缓存不可用，已从源文件读取索引" : "");
    const chip=(id,label,fn,on=false)=>this.renderChip(pal,"center-"+id,label,on,(_e,cx)=>{
      if (!this.centerBusy) return fn(cx);
    });
    const filter=(id,label,change,on=false)=>chip(id,label,cx=>this.loadCenter(cx,change),on);
    const grouped=hist && !!q.view && !q.group;
    const selectable=r=>!hist || (r.can && (q.view!=="value" || r.advice==="建议清理"));
    const activities=["近期活跃","暂时闲置","待核实","建议清理"];
    const manualTags=["长期项目","临时项目"];
    const activityOf=r=>activities.includes(r.activity)?r.activity:(r.review?"建议清理":"待核实");
    const tagOf=r=>manualTags.includes(r.category)?r.category:"";
    const matching=hist?d.rows:d.rows.filter(r=>[
      r.title,r.path,r.source,project?activityOf(r):"",r.activityReason||"",r.reviewReason||"",r.auditReason||"",
      project?tagOf(r):"",...(r.detail||[])
    ].join(" ").toLowerCase().includes(q.term.toLowerCase()));
    const presentTags=project?manualTags.filter(t=>matching.some(r=>tagOf(r)===t) || this.projectTag===t):[];
    const tagFiltered=project&&this.projectTag?matching.filter(r=>tagOf(r)===this.projectTag):matching;
    const inActivity=(r,t)=>!t || activityOf(r)===t;
    const rows=project?tagFiltered.filter(r=>inActivity(r,this.projectType))
      .sort((a,b)=>(this.activeCleanup(b)?1:0)-(this.activeCleanup(a)?1:0)):matching;
    const count=this.selected.size;
    const size=rows.filter(r=>this.selected.has(r.key)).reduce((a,r)=>a+r.size,0);
    const toggle=(r,cx)=>{
      if (this.centerBusy || this.centerError) return;
      if(this.selected.has(r.key)) this.selected.delete(r.key); else this.selected.add(r.key);
      this.centerConfirm=false; cx.notify();
    };
    const line=()=>h_flex().items_center().gap(6).flex_wrap().px(12).py(5);
    const muted=t=>div().text_size(11.5).text_color(pal.headSub).child(t);
    const age=n=>n==null?"时间未知":n===0?"今天":n===1?"昨天":n+" 天前";
    const fmtUnix=sec=>{
      if (sec==null || !Number.isFinite(Number(sec))) return "时间未知";
      const dt=new Date(Number(sec)*1000);
      const pad=x=>String(x).padStart(2,"0");
      return `${dt.getFullYear()}-${pad(dt.getMonth()+1)}-${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
    };
    const bytes=n=>n==null?"大小未知":n<1024?n+" B":n<1048576?Math.ceil(n/1024)+" KB":fmtMem(n/1048576);
    const retention=r=>r.remaining==null?"暂停转送":r.remaining===0?"已到期 · 待转送":"剩 "+r.remaining+" 天";
    const used=items=>items.some(r=>r.disk==null)?"总占用待核实":"共占用 "+bytes(items.reduce((n,r)=>n+r.disk,0));
    const expand=(key,cx)=>{this.expanded=this.expanded===key?"":key;cx.notify();};
    const heading=(key,t,fn)=>div().id("row-"+key).flex_1().min_w(0).truncate().font_bold()
      .cursor_pointer().tooltip(t).on_click((_e,cx)=>{if(!this.centerBusy)fn(cx);}).child(t);
    const detail=r=>v_flex().gap(5).py(5).px(8).bg(pal.secTop)
      .child(muted(!project&&r.path&&!r.path.startsWith("/")?"未匹配项目 · "+r.path:(r.path||(project?"路径未知":"未匹配项目"))).truncate().tooltip(r.path||""))
      .when(!project,b=>b.child(muted(r.identifier||r.session||r.title||"").truncate().tooltip(r.identifier||r.session||r.title||"")))
      .when(project,b=>{
        const tag=tagOf(r);
        return b.child(h_flex().gap(6).items_center().flex_wrap().child(muted("标签"))
          .children(manualTags.map(t=>chip("type"+r.key+t,t,cx=>this.loadCenter(cx,{},"classify",[r.key,t]),tag===t)))
          .when(Boolean(tag),x=>x.child(chip("type"+r.key+"未分类","取消标记",cx=>this.loadCenter(cx,{},"classify",[r.key,"未分类"]))))
          .when(Boolean(r.hint)&&!r.review,x=>x.child(chip("promote"+r.key,r.hint,cx=>this.loadCenter(cx,{},"classify",[r.key,"长期项目"])))))
        .child(muted("参与来源 · "+((r.participants||[]).join("、")||"未识别")))
        .when(!!r.review,x=>x.child(muted(r.reviewKind==="idle"
          ?((r.reviewReason||"满 60 天未见对话与文件改动")+"。仅作候选提示，清理前仍需核对。")
          :"目录为空，未找到关联对话。清理前仍需核对引用。")))
        .children((r.detail||[]).map(t=>muted(t).truncate().tooltip(t)));
      });
    const states=["当前打开","休眠","已归档"];
    const badge=(state,n)=>{
      const [ink,bg] = ({
        "使用中":["#126e35","#dcf7e5"],"待确认":["#935000","#fff0c7"],
        "已打开":["#245893","#dfedff"],"空闲":["#245893","#dfedff"],
        "休眠":["#6349a4","#f0ebff"],"归档":["#3f5973","#e2edf6"],
        "当前打开":["#126e35","#dcf7e5"],"已归档":["#3f5973","#e2edf6"],
        "近期活跃":["#126e35","#dcf7e5"],"暂时闲置":["#245893","#dfedff"],
        "待核实":["#935000","#fff0c7"],"建议清理":["#6349a4","#f0ebff"],
        "可清理":["#126e35","#dcf7e5"],"分析中":["#245893","#dfedff"],
        "已阻塞":["#b42318","#fee4e2"],"已取消":["#526579","#eef2f5"],"检查中":["#245893","#dfedff"]
      })[state] || ["#526579","#eef2f5"];
      return div().flex_none().rounded(4).px(5).py(2).bg(bg).text_color(ink).text_size(11)
        .child(state+(n==null?"":" "+n));
    };
    if (project && this.cleanOpen) {
      const plan=this.cleanPlan;
      const target=this.cleanTarget||{};
      const st=plan?.state || (this.cleanBusy?"loading":"blocked");
      const canConfirm=st==="ready" && !this.cleanBusy && !plan?.blocks?.length && !plan?.pending?.length;
      const stLabel={loading:"检查中",analyzing:"分析中",ready:plan?.blocks?.length?"已阻塞":"待确认",blocked:"已阻塞",cancelled:"已取消"}[st] || st;
      const section=(title,items,emptyText)=>v_flex().flex_none().gap(3).py(6).px(8).rounded(4).bg(pal.secTop)
        .child(div().font_bold().text_size(11.5).child(title))
        .children((items&&items.length)?items.map(item=>muted("· "+item)):[muted(emptyText)]);
      return v_flex().size_full().bg(pal.msgBg).text_color(pal.text).text_size(12)
        .child(line().bg(pal.secTop)
          .child(this.renderChip(pal,"center-clean-back","‹ 返回列表",false,(_e,cx)=>this.backToProjectList(cx)))
          .child(badge(stLabel))
          .child(div().flex_1().min_w(0).truncate().font_bold().child("清理清单 · "+(plan?.title || target.title || "项目")))
          .child(muted("确认后整组回收，可恢复")))
        .child(v_flex().id("project-clean-plan").flex_1().min_h(0).overflow_y_scroll().px(12).py(8).gap(8)
          .child(muted("路径 · "+(plan?.path || target.path || "路径未知")))
          .when(Boolean(this.cleanError),b=>b.child(div().rounded(4).px(8).py(6).bg("#fee4e2").text_color("#b42318").child("错误："+this.cleanError)))
          .when(this.cleanBusy && !plan,b=>b.child(muted(target.id?"正在读取清理清单状态…":"正在检查项目与独占配套，不执行删除…")))
          .when(plan?.state==="analyzing",b=>b.child(muted("检测到复杂情况，正在由冷少自动分析，请稍候（返回列表也会保留进度）…")))
          .when(Boolean(plan?.scope),b=>b.child(muted("检查范围 · "+plan.scope)))
          .when(Boolean(plan?.note),b=>b.child(v_flex().gap(3).py(6).px(8).rounded(4).bg(pal.secTop)
            .child(div().font_bold().text_size(11.5).child("说明 / 冷少意见"))
            .child(div().text_size(11.5).child(plan.note))))
          .when(Boolean(plan?.blocks?.length),b=>b.child(section("暂时无法清理",plan.blocks,"无")))
          .when(Boolean(plan?.pending?.length),b=>b.child(section("冷少正在核实",plan.pending,"无")))
          .when(Boolean(plan),b=>b.child(section("随项目回收",plan.remove,"无"))
            .child(section("保留在原处",plan.keep,"无"))))
        .child(line().bg(pal.secTop)
          .child(this.renderChip(pal,"center-clean-cancel",this.cleanBusy&&plan?"处理中…":"取消本次清理",false,(_e,cx)=>this.cancelCleanPlan(cx)))
          .when((!plan || plan.state==="blocked") && !this.cleanBusy && Boolean(target.key),b=>b.child(
            this.renderChip(pal,"center-clean-recheck","重新检查",false,(_e,cx)=>this.recheckCleanPlan(cx))))
          .when(canConfirm,b=>b.child(
            this.renderChip(pal,"center-clean-apply","确认清理",true,(_e,cx)=>this.applyCleanPlan(cx))))
          .when(!canConfirm,b=>b.child(muted(
            plan?.state==="analyzing"?"分析完成后方可确认":plan?.state==="blocked"?"存在阻塞原因，可重新检查或先处理":plan?.state==="cancelled"?"本次检查已取消":"暂不可确认清理"))));
    }
    if (recycleProj) {
      const term=(q.term||"").toLowerCase();
      const trashRows=(this.cleanTrash||[]).filter(r=>[r.title,r.path,...(r.items||[])].join(" ").toLowerCase().includes(term));
      const trashCard=r=>{
        const confirming=this.cleanTrashConfirm===r.id;
        return v_flex().flex_none().py(8).gap(4).border_b(1).border_color(pal.borderSoft)
          .child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).truncate().font_bold().tooltip(r.title||"").child(r.title||r.id))
            .child(muted(retention(r)+" · "+bytes(r.disk)))
            .when(!confirming,b=>b.child(this.renderChip(pal,"center-trash-restore-"+r.id,"恢复",false,(_e,cx)=>{
              if (this.cleanTrashBusy) return;
              this.cleanTrashConfirm=r.id;this.cleanTrashError="";cx.notify();
            })))
            .when(confirming,b=>b.child(this.renderChip(pal,"center-trash-confirm-"+r.id,"确认恢复",true,(_e,cx)=>this.restoreCleanTrash(r.id,cx)))
              .child(this.renderChip(pal,"center-trash-cancel","取消",false,(_e,cx)=>{
                if (this.cleanTrashBusy) return;
                this.cleanTrashConfirm="";cx.notify();
              }))))
          .child(muted(fmtUnix(r.at)+" 移入 · "+(r.path||"路径未知")).truncate().tooltip(r.path||""))
          .when(confirming,b=>b.child(muted("整组恢复到原位置，遇到同名文件不会覆盖。")))
          .when(Boolean(r.items?.length),b=>b.child(v_flex().gap(2).py(4).px(8).bg(pal.secTop)
            .child(muted("随项目恢复"))
            .children(r.items.map(it=>muted("· "+it)))));
      };
      return v_flex().size_full().bg(pal.msgBg).text_color(pal.text).text_size(12)
        .child(line().bg(pal.secTop)
          .child(this.renderChip(pal,"center-recycle-sessions","会话记录",false,(_e,cx)=>{
            if (this.cleanTrashBusy) return;
            this.recycleTab="sessions";this.cleanTrashConfirm="";cx.notify();
          }))
          .child(this.renderChip(pal,"center-recycle-projects","项目清理",true,()=>{}))
          .child(div().flex_1())
          .child(this.renderChip(pal,"center-trash-refresh","刷新",false,(_e,cx)=>this.loadCleanTrash(cx))))
        .child(line()
          .child(div().w(190).child(Input.new(this.findCenter).w_full().text_size(12).text_color(pal.text)))
          .child(this.renderChip(pal,"center-trash-find","搜索",false,(_e,cx)=>{
            this.query={...this.query,term:this.findCenter.value().trim()};cx.notify();
          }))
          .child(muted(used(this.cleanTrash||[])+" · 满 30 天转入系统废纸篓")))
        .when(Boolean(this.cleanTrashError),b=>b.child(div().mx(12).my(4).rounded(4).px(8).py(5).bg("#fee4e2").text_color("#b42318").child("错误："+this.cleanTrashError)))
        .child(muted(this.cleanTrashBusy?"正在读取项目回收站…":(!trashRows.length?"暂无项目回收记录":"")).px(12))
        .child(v_flex().id("center-list-recycle-projects").flex_1().min_h(0).overflow_y_scroll().px(12)
          .children(trashRows.map(trashCard)));
    }
    const groupRow=g=>{
      const open=cx=>{this.groupLabel=g.title;return this.loadCenter(cx,{group:g.key,page:0});};
      return h_flex().flex_none().items_center().gap(12).py(9).border_b(1).border_color(pal.borderSoft)
        .child(heading(g.key,g.title,open))
        .when(q.view!=="value",el=>el.children(states.filter(k=>g.states?.[k] && (!q.status || k===q.status)).map(k=>badge(k,g.states[k]))))
        .when(q.view==="value",el=>el.child(muted(g.reviewState||""))
          .when(g.kept>0,x=>x.child(muted("留 "+g.kept)))
          .when(g.suggested>0,x=>x.child(muted("建议清理 "+g.suggested)))
          .when(g.check>0,x=>x.child(muted("待复核 "+g.check)))
          .when(g.pending>0,x=>x.child(muted("待分析 "+g.pending))))
        .child(muted(g.count+" 条"))
        .child(muted(age(g.days))).child(muted(bytes(g.size)))

        .child(chip("group"+g.key,"查看 ›",open));
    };
    const record=r=>{
      const raw=r.title||"";
      const anonymous=/^[0-9a-f-]{24,}$/i.test(raw) || /^\d{8,}[-_]/.test(raw);
      const duplicate=project&&r.detail?.includes("重名，保留各自目录");
      const title=duplicate?raw+" · "+r.source:hist&&anonymous?(r.source+" 对话 · "+age(r.days)+" · "+raw.slice(-6)):raw;
      const act=project?activityOf(r):"";
      const tag=project?tagOf(r):"";
      const projDate=!r.count?["无关联对话",r.auditReason].filter(Boolean).join(" · "):r.days==null?"关联对话日期未知":
        ["最近关联",r.recent,age(r.days),r.unknownDate?"含日期未知记录":""].filter(Boolean).join(" · ");
      const cleanReason=r.review?(r.reviewReason||(r.reviewKind==="idle"
        ?("对话 "+age(r.days)+(r.fileDays!=null?" · 文件 "+r.fileDays+" 天无改动":""))
        :"空目录 · 无关联对话")):"";
      const basis=r.activityReason||"";
      const projParts=[];
      if (cleanReason) {
        if (r.recent) projParts.push(r.recent);
        projParts.push(cleanReason);
      } else if (basis && !r.count) {
        projParts.push("无关联对话",basis);
      } else {
        if (basis && !basis.startsWith("关联对话")) projParts.push(basis);
        projParts.push(projDate);
      }
      const meta=project?projParts.join(" · "):
        (hist?[r.source,r.reason===r.status || r.reason==="使用中保护"?"":r.reason,age(r.days),r.source==="Herdr"&&!r.size?"仅索引":bytes(r.size)]:
          [r.source,retention(r),bytes(r.disk??r.size)]).filter(Boolean).join(" · ");
      return v_flex().flex_none().py(7).gap(4).border_b(1).border_color(pal.borderSoft)
        .child(h_flex().gap(8).items_center()
          .when(hist,b=>b.child(badge(r.displayState||r.status)))
          .when(project,b=>b.child(badge(act)))
          .child(heading(r.key,(this.expanded===r.key?"▾ ":"▸ ")+title,cx=>expand(r.key,cx)))
          .when(project,b=>{
            const cu=this.activeCleanup(r);
            const cuLabel=cu?({analyzing:"分析中 · 查看",ready:"待确认 · 查看",blocked:"需处理 · 查看"}[cu.state]):"";
            return b.when(Boolean(tag),x=>x.child(muted(tag)))
              .child(cu?chip("clean"+r.key,cuLabel,cx=>this.resumeCleanPlan(r,cx),cu.state==="ready")
                :chip("clean"+r.key,"检查并清理",cx=>this.startCleanPlan(r,cx)))
              .child(chip("open"+r.key,"打开",()=>exec("/usr/bin/open",[r.path])))
              .child(chip("ctx"+r.key,"关联对话 "+(r.count||0),cx=>{
                this.resetCleanState();
                this.center="history";this.findCenter.set_value("");this.centerData=null;
                return this.loadCenter(cx,{source:"",only:false,protectedOnly:false,days:0,page:0,view:"",group:"",status:"",project:r.path},null,null,true);
              }));
          })
          .when(hist&&!this.centerError&&Boolean(r.guard),b=>b.child(chip("guard"+r.key,r.manual?"解除保护":"保护",cx=>
            this.loadCenter(cx,{page:q.page},r.manual?"unprotect":"protect",[r.guard]),r.manual)))
          .when(hist&&this.canResume(r),b=>b.child(chip("resume"+r.key,this.resumeMissing===r.key?"只读续聊":"接着聊",cx=>this.resumeChat(r,cx))))
          .when(!project&&!this.centerError&&selectable(r),b=>b.child(chip(r.key,this.selected.has(r.key)?"已选":"选择",cx=>toggle(r,cx),this.selected.has(r.key)))))
        .child(muted(meta))
        .when(hist && !!r.advice,b=>b.child(div().text_size(11.5).text_color(pal.text).child(r.advice+" · "+r.why+"（"+r.via+"）")))
        .when(this.expanded===r.key,b=>b.child(detail(r)));
    };
    const groups=d.groups||[];
    const activeExtra=[q.source,q.days>0?q.days+"天前":"",q.old?"最早优先":""].filter(Boolean);
    const showExtra=!grouped || this.showFilters;
    const showSources=this.showFilters;
    const moreLabel=grouped?(activeExtra.length?"筛选 · "+activeExtra.join(" · "):"更多筛选"):(q.source||"来源筛选");
    return v_flex().size_full().bg(pal.msgBg).text_color(pal.text).text_size(12)
      .when(recycle,b=>b.child(line().bg(pal.secTop)
        .child(chip("recycle-sessions","会话记录",()=>{},true))
        .child(chip("recycle-projects","项目清理",cx=>{
          this.recycleTab="projects";this.selected.clear();this.centerConfirm=false;
          return this.loadCleanTrash(cx);
        },false)).child(muted(used(d.rows)))))
      .when(project,b=>b.child(line().bg(pal.secTop).children(["",...activities].map(t=>
        chip("cat"+t,(t||"全部项目")+" "+tagFiltered.filter(r=>inActivity(r,t)).length,cx=>{
          this.projectType=t;this.expanded="";cx.notify();
        },(this.projectType||"")===t))))
        .when(presentTags.length>0,x=>x.child(line().child(muted("标签"))
          .children(presentTags.map(t=>chip("tag"+t,t+" "+matching.filter(r=>tagOf(r)===t).length,cx=>{
            this.projectTag=this.projectTag===t?"":t;this.expanded="";cx.notify();
          },this.projectTag===t))))))
      .when(hist,b=>b.child(line().bg(pal.secTop)
        .child(chip("archive-home","‹ 上下文首页",cx=>this.archiveHome(cx)))
        .children([["project","按项目"],["agent","按 Agent"],["","全部对话"]].map(([v,l])=>
          filter("view"+v,l,{view:v,group:"",project:"",source:"",only:false,protectedOnly:false,suggestedOnly:false},(q.view||"")===v)))))
      .when(hist,b=>b.child(line()
        .child(filter("status-all","全部状态",{status:""},!q.status))
        .children(states.map(k=>
          filter("status-"+k,k+(d.statusCounts?" "+(d.statusCounts[k]??0):""),{status:k},q.status===k)))))
      .child(line()
        .when(hist && q.view==="value" && !!q.scopeGroup,b=>b.child(filter("cancel-scope",q.scopeName+" ×",{scopeView:"",scopeGroup:"",scopeName:"",group:""},true)))
        .when(!!q.group,b=>b.child(filter("back","‹ 返回分组",{group:""})).child(muted(this.groupLabel||"").truncate()))
        .when(Boolean(q.project),b=>b.child(filter("reset-project","‹ "+q.project.split("/").pop()+" · 取消筛选",{project:""})))
        .child(div().w(190).child(Input.new(this.findCenter).w_full().text_size(12).text_color(pal.text)))
        .child(filter("find","搜索",{}))
        .when(project,b=>b.child(chip("project-junk","一键清理垃圾",cx=>{
          if(this.job || this.jobStarting)return;
          return this.planJunk(cx);
        }).tooltip("扫描全部项目，以及 Antigravity、Codex、Claude、本地模型留下的空目录，移入系统废纸篓，不受当前筛选影响"))
          .child(muted(this.junkPlan||this.junkResult||"全部项目 · 移入系统废纸篓"))
          .when(Boolean(this.junkPlan)&&!this.job&&!this.jobStarting,x=>x
            .child(chip("junk-ok","确认清理",cx=>{this.junkPlan="";return this.startJob("project-junk",[],cx);}))
            .child(chip("junk-cancel","取消",cx=>{this.junkPlan="";cx.notify();}))))
        .when(Boolean(q.agentFilter),b=>b.child(filter("reset-agent",(this.agentLabel || q.agentFilter)+" · 取消筛选",{agentFilter:"",source:""},true)))
        .when(hist,b=>b.child(filter("can","可回收",{only:!q.only,protectedOnly:false},q.only))
          .child(filter("manual","已保护",{protectedOnly:!q.protectedOnly,only:false},q.protectedOnly))
          .when(!grouped,x=>x.child(filter("sort",q.old?"最早优先":"最近优先",{old:!q.old})))
          .child(chip("more",moreLabel,cx=>{this.showFilters=!this.showFilters;cx.notify();},grouped?(this.showFilters||activeExtra.length>0):Boolean(q.source)))
          .when(grouped&&activeExtra.length>0,x=>x.child(filter("clear-extra","清除筛选",{source:"",days:0,old:false})))
          .when(grouped,x=>x.child(muted(d.total==null?"":d.total+" 条 · "+bytes(d.size||0))))))
      .when(hist&&showSources,b=>b.child(line().child(filter("all","全部来源",{source:"",agentFilter:""},!q.source && !q.agentFilter))
        .children(Object.entries(d.counts||{}).map(([k,n])=>filter(k,k+" "+n,{source:k},k===q.source)))))
      .when(hist&&showExtra,b=>b.child(line()
          .when(grouped,x=>x.child(filter("sort",q.old?"最早优先":"最近优先",{old:!q.old})))
          .children([0,7,30,90,180].map(n=>filter("age"+n,n?n+" 天前":"全部时间",{days:n},n===q.days)))
          .child(div().w(50).child(Input.new(this.ageCenter).w_full().text_size(12).text_color(pal.text)))
          .child(chip("customDays","天前",cx=>this.applyDays(cx),q.days>0 && ![7,30,90,180].includes(q.days)))
          .when(!grouped,x=>x.child(muted(d.total==null?"":d.total+" 条 · "+bytes(d.size||0)+" · 时间估算")))))
      .when(!project&&!grouped && (!hist || q.view!=="value" || rows.some(selectable)),b=>b.child(line()
        .child(chip("select","选本页可操作项",cx=>{this.selected=new Set(rows.filter(selectable).map(r=>r.key));this.centerConfirm=false;cx.notify();}))
        .when(count>0,x=>x.child(chip("reset","取消选择",cx=>{this.selected.clear();this.centerConfirm=false;cx.notify();}))
          .child(chip("apply",(this.centerConfirm?"确认":"")+(hist?"移入回收站":"恢复")+" "+count+" 条 · "+fmtMem(size/1048576),cx=>{
            if (!this.centerConfirm) {this.centerConfirm=true;cx.notify();return;}
            this.loadCenter(cx,{},hist?"put":"restore");
          },this.centerConfirm)))
        .child(div().text_color(pal.headSub).child(hist?"切换筛选或翻页会清空选择":"满 30 天转入系统废纸篓"))))
      .child(muted(statusHint||(!(grouped?groups:rows).length?"没有匹配的记录":"")).px(12))
      .child(v_flex().id("center-list-"+mode+(q.group||"")+(q.page||0)).flex_1().min_h(0).overflow_y_scroll().px(12)
        .children(grouped?groups.map(groupRow):rows.map(record)))
      .when(hist&&!grouped&&d.total>30,b=>b.child(line()
        .when(q.page>0,x=>x.child(filter("prev","上一页",{page:q.page-1})))
        .child(div().child((q.page+1)+" / "+Math.ceil(d.total/30)))
        .when((q.page+1)*30<d.total,x=>x.child(filter("next","下一页",{page:q.page+1})))));
  }

  hub(pal) {
    return v_flex().size_full().bg(pal.chatBg).border_1().border_color(pal.barBorder).rounded(6).overflow_hidden()
      // Title bar (unified Steward Hub tabs)
      .child(gloss(h_flex().w_full().h(36).px(10).gap(6).items_center(), pal.barTop, pal.barBot, 36)
        .border_b(1).border_color(pal.barBorder)
        .child(div().relative().text_size(12.5).font_bold().text_color("#ffffff").mr(4).child("🧰 管家"))
        .child(div().id("hub-t-bg").relative().px(6).h(24).flex().items_center().rounded(4)
          .bg(this.center?pal.primaryDark:"#ffffff").text_size(11.5).cursor_pointer().text_color(this.center?"#e6f2ff":pal.primaryDark)
          .on_click((_e,cx)=>this.switchCenter("",cx)).child("⏰ 后台"))
        .children([["projects","📁 项目"],["history","💬 上下文"],["recycle","🗑 回收站"]].map(([mode,label]) =>
          div().id("center-"+mode).relative().px(7).h(24).flex().items_center().rounded(4).cursor_pointer()
            .bg(this.center===mode?"#ffffff":pal.primaryDark).text_size(11.5)
            .text_color(this.center===mode?pal.primaryDark:"#e6f2ff").hover(s=>s.opacity(0.88))
            .on_click((_e,cx)=>this.switchCenter(mode,cx)).child(label)))
        .child(div().id("hub-t-arm").relative().px(6).h(24).flex().items_center().rounded(4).cursor_pointer()
          .bg(pal.primaryDark).text_size(11.5).text_color("#e6f2ff").hover((s) => s.opacity(0.88))
          .on_click(() => {
            const cur = this.overlayId ?? props()?.overlay;
            if (cur) closeOverlay(cur);
            const id = openOverlay({ mod: "hualun-armory", kind: "dialog", key: "hualun-hub", width: 840, height: 0.84 });
            setShared("hualun.hubOverlayId", id);
          })
          .child("⚔️ 武器库"))
        .child(div().id("hub-t-mem").relative().px(6).h(24).flex().items_center().rounded(4).cursor_pointer()
          .bg(pal.primaryDark).text_size(11.5).text_color("#e6f2ff").hover((s) => s.opacity(0.88))
          .on_click(() => {
            const cur = this.overlayId ?? props()?.overlay;
            if (cur) closeOverlay(cur);
            const id = openOverlay({ mod: "hualun-memory", kind: "dialog", key: "hualun-hub", width: 880, height: 0.85 });
            setShared("hualun.hubOverlayId", id);
          })
          .child((shared("hualun.memoryUnread") || 0) > 0 ? `📒 记忆本 ★${shared("hualun.memoryUnread")}` : "📒 记忆本"))
        .child(div().id("hub-t-wal").relative().px(6).h(24).flex().items_center().rounded(4).cursor_pointer()
          .bg(pal.primaryDark).text_size(11.5).text_color("#e6f2ff").hover((s) => s.opacity(0.88))
          .on_click(() => {
            const cur = this.overlayId ?? props()?.overlay;
            if (cur) closeOverlay(cur);
            const id = openOverlay({ mod: "hualun-wallet", kind: "dialog", key: "hualun-hub", width: 840, height: 0.84 });
            setShared("hualun.hubOverlayId", id);
          })
          .child("💰 额度"))
        .child(div().id("hub-models").relative().px(6).h(24).flex().items_center().rounded(4).cursor_pointer()
          .bg(pal.primaryDark).text_size(11.5).text_color("#e6f2ff").hover((s) => s.opacity(0.88))
          .on_click(() => openOverlay({ mod: "hualun-bg", kind: "dialog", key: "hualun-model-panel",
            width: 640, height: 0.78, props: { modelsOnly: true } }))
          .child("🔄 Agent 管理"))
        .child(div().flex_1())
        .child(div().id("bg-refresh").relative().px(8).h(22).flex().items_center().rounded(3).cursor_pointer()
          .bg(pal.btnTop).border_1().border_color(pal.btnBorder).text_size(11.5).text_color(pal.btnText)
          .hover((s) => s.opacity(0.85))
          .on_click((_e,cx)=>this.center==="recycle"&&this.recycleTab==="projects"?this.loadCleanTrash(cx):this.center==="projects"&&this.cleanOpen?null:this.center?this.loadCenter(cx,{},null,null,true):this.refresh(cx))
          .child((this.center?(this.centerBusy||this.cleanTrashBusy):this.loading) ? "…" : "🔄"))
        .child(div().id("bg-close").relative().px(8).h(22).flex().items_center().rounded(3).cursor_pointer()
          .bg(pal.btnTop).border_1().border_color(pal.btnBorder).text_size(11.5).text_color(pal.btnText)
          .hover((s) => s.opacity(0.85))
          .on_click(() => {closeOverlay(this.overlayId ?? props()?.overlay);})
          .child("✕")))
      .when(!!this.job,el=>el.child(this.jobBanner(pal)));
  }

  render(cx) {
    const pal = shared("hualun.qqPalette") ?? DEFAULT_PAL;
    // Herdr 在终端数据变化时重绘，只在状态或绑定改变时刷新，避免轮询。
    if (this.center==="history" && this.query.view!=="value" && cx?.spawn && typeof terminals==="function") {
      const signature=JSON.stringify(terminals().filter(t=>t.state==="live" && t.status)
        .map(t=>[t.address,t.status,t.labels?.["qq.session"],t.labels?.["revive.session"]]));
      if(this.lastStatus==null) this.lastStatus=signature;
      if(signature!==this.lastStatus && !this.centerBusy && !this.centerError && !this.selected.size &&
         this.findCenter.value().trim()===this.query.term && this.ageCenter.value()===(this.query.days?String(this.query.days):"")) {
        this.lastStatus=signature;
        cx.spawn(async ctx=>{ if(this.center==="history" && this.query.view!=="value" && !this.selected.size) await this.loadCenter(ctx); });
      }
    }
    if (this.center) return this.hub(pal).child(div().flex_1().min_h(0).child(this.renderCenter(pal)));
    if (this.modelsOnly) {
      return v_flex().size_full().rounded(6).overflow_hidden().bg(pal.secTop).border_1().border_color(pal.barBorder)
        .child(gloss(h_flex().w_full().h(36).px(10).items_center().justify_between(), pal.barTop, pal.barBot, 36)
          .border_b(1).border_color(pal.barBorder)
          .child(div().relative().text_size(12.5).font_bold().text_color("#ffffff").child("🔄 Agent 管理"))
          .child(div().flex_1())
          .child(div().id("agent-refresh").relative().px(10).text_color("#ffffff").text_size(12).cursor_pointer()
            .on_click((_e,cx)=>{if (!this.replaceSource) this.refreshAgents(cx);})
            .child(this.switchBusy || this.readingAgents ? "读取中…" : this.replaceSource ? "" : "刷新"))
          .child(div().id("model-close").relative().px(8).h(22).flex().items_center().rounded(3).cursor_pointer()
            .bg(pal.btnTop).border_1().border_color(pal.btnBorder).text_size(11.5).text_color(pal.btnText)
            .hover(s=>s.opacity(0.85)).on_click(()=>closeOverlay(this.overlayId ?? props()?.overlay)).child("✕")))
        .child(div().flex_none().px(14).py(7).text_size(12).text_color(pal.navText)
          .child("开关控制新任务由谁接手，不改变共享规则。"))
        .child(this.modelBar(pal));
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

    return this.hub(pal)
      // Owner filter bar
      .child(h_flex().w_full().px(10).py(6).gap(6).flex_wrap().items_center().bg(pal.secTop).border_b(1).border_color(pal.borderSoft)
        .child(this.renderChip(pal, "bg-f-all", "全部", this.filterOwner === "all", (_e, cx) => { this.filterOwner = "all"; cx.notify(); }))
        .children(Array.from(ownerMap.entries()).map(([oid, oname]) =>
          this.renderChip(pal, `bg-f-${oid}`, oname, this.filterOwner === oid, (_e, cx) => { this.filterOwner = oid; cx.notify(); })
        ))
        .child(this.renderChip(pal, "bg-f-unowned", "本地服务 / 未归属", this.filterOwner === "__unowned__", (_e, cx) => { this.filterOwner = "__unowned__"; cx.notify(); })))
      // Sub-tab bar
      .child(h_flex().w_full().px(10).py(5).gap(6).flex_wrap().items_center().bg(pal.msgBg).border_b(1).border_color(pal.borderSoft)
        .child(this.renderChip(pal, "bg-t-all", `全部 (${daemons.length + schedules.length})`, this.tab === "all", (_e, cx) => { this.tab = "all"; cx.notify(); }))
        .child(this.renderChip(pal, "bg-t-daemons", `常驻与脚本 (${daemons.length})`, this.tab === "daemons", (_e, cx) => { this.tab = "daemons"; cx.notify(); }))
        .child(this.renderChip(pal, "bg-t-sched", `定时任务 (${schedules.length})`, this.tab === "schedules", (_e, cx) => { this.tab = "schedules"; cx.notify(); }))
        .child(div().flex_1())
        .child(div().text_size(11).text_color(pal.headSub).child(`${sum.daemonRunning ?? 0} 运行 · ${fmtMem(sum.daemonMemoryMb ?? 0)}`))
        .when(pausedCount > 0, (el) => el.child(div().id("bg-toggle-paused").px(7).h(20).flex().items_center().rounded(3).cursor_pointer()
          .text_size(11).text_color(pal.headSub).border_1().border_color(pal.borderSoft)
          .on_click((_e, cx) => { this.showPaused = !this.showPaused; cx.notify(); })
          .child(this.showPaused ? `隐藏已暂停 (${pausedCount})` : `显示已暂停 (${pausedCount})`)))
        .when(Boolean(this.data.updatedAt), (el) => el.child(div().text_size(10.5).text_color(pal.headSub).child(`更新 ${this.data.updatedAt.slice(11)}`))))
      .child(this.batchBar(pal))
      // Inline confirmation banner
      .when(Boolean(this.confirmAct), (el) => el.child(h_flex().w_full().px(12).py(8).gap(8).items_center()
        .bg(isDeleteConfirm ? (pal.dark ? "#4a1b1b" : "#fff1f0") : (pal.dark ? "#3b2f10" : "#fff8d6"))
        .border_b(1).border_color(isDeleteConfirm ? "#e58c86" : "#d4a017")
        .child(div().flex_1().text_size(12).font_semibold().text_color(isDeleteConfirm ? "#cf1322" : (pal.dark ? "#fde68a" : "#7a4d00"))
          .child(isDeleteConfirm
            ? `确认删除「${this.confirmAct.item.name}」？会先停止并把后台配置移进废纸篓`
            : this.confirmAct.item.control?.changedPlist && ["enable", "start", "restart"].includes(this.confirmAct.action)
              ? `暂停后配置已改变。已核对 ${this.confirmAct.item.control.plist}，确认按新版启用「${this.confirmAct.item.name}」？`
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
            const busy = Boolean(this.busyId || this.batchView);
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
                  .children(this.healthBadges(d, pal))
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
                this.renderActionBtn(pal, `bg-dgo-${i}`, this.busyId === d.id ? "…" : "启动", "green", busy, (cx) => { this.confirmAct = { action: "start", item: d }; cx.notify(); })
              ))
              .when(Boolean(isLaunchd && d.running), (t) => t.child(
                this.renderActionBtn(pal, `bg-dr-${i}`, this.busyId === d.id ? "…" : "重启", "normal", busy, (cx) => { this.confirmAct = { action: "restart", item: d }; cx.notify(); })
              ))
              .when(Boolean(d.control && d.running), (t) => t.child(
                this.renderActionBtn(pal, `bg-ds-${i}`, this.busyId === d.id ? "…" : "停止", "danger", busy, (cx) => { this.confirmAct = { action: "stop", item: d }; cx.notify(); })
              ))
              .when(Boolean(isLaunchd), (t) => t.child(
                this.renderActionBtn(pal, `bg-dd-${i}`, "🗑", "danger", busy, (cx) => { this.confirmAct = { action: "delete", item: d }; cx.notify(); })
                  .tooltip("停止并把该后台配置移入废纸篓")
              ));
          }))))
        // Schedules section (grouped by project)
        .when(showSchedules, (el) => el.child(this.renderScheduleGroups(pal, schedules))));
  }

  groupSchedulesByProject(schedules) {
    const map = new Map();
    for (const s of schedules || []) {
      const key = (s.projectKey && String(s.projectKey)) || "builtin:other";
      const name = (s.projectName && String(s.projectName)) || "其他 / 系统";
      let g = map.get(key);
      if (!g) {
        g = { key, name, items: [], enabled: 0, expired: 0, total: 0 };
        map.set(key, g);
      }
      g.items.push(s);
      g.total += 1;
      if (s.enabled) g.enabled += 1;
      if (s.expired) g.expired += 1;
    }
    return Array.from(map.values()).sort((a, b) => {
      const aOther = a.key === "builtin:other" ? 1 : 0;
      const bOther = b.key === "builtin:other" ? 1 : 0;
      if (aOther !== bOther) return aOther - bOther;
      if (b.enabled !== a.enabled) return b.enabled - a.enabled;
      if (b.total !== a.total) return b.total - a.total;
      return a.name.localeCompare(b.name, "zh-CN");
    });
  }

  isProjectExpanded(group, activeFilter, anyEnabled) {
    if (activeFilter === group.key) return true;
    const state = this.collapsedProjects || {};
    if (Object.prototype.hasOwnProperty.call(state, group.key)) return !state[group.key];
    return anyEnabled ? group.enabled > 0 : true;
  }

  toggleProjectGroup(group, activeFilter, anyEnabled, cx) {
    if (!this.collapsedProjects) this.collapsedProjects = {};
    const expanded = this.isProjectExpanded(group, activeFilter, anyEnabled);
    this.collapsedProjects[group.key] = expanded;
    cx.notify();
  }

  configureCompat(cx, args) {
    if (this.busyId || this.batchView) return;
    this.busyId = "herdr-client-compat";
    cx.notify();
    cx.spawn(async cx => {
      try {
        const path = home()+"/.config/herdr-app/mods/hualun-chat/bin/compat.py";
        const result = await exec("python3", ["-B",path,...args], {timeout:15000});
        if (result.code !== 0 || !JSON.parse(result.stdout).agent) throw new Error();
        await this._doRefresh(cx);
      } catch {
        notify({title:"未确认设置生效，请核对 Agent 是否可用并刷新管家",level:"warning"});
      } finally { this.busyId=""; cx.notify(); }
    });
  }

  renderCompat(pal, s, busy) {
    const actions = h_flex().gap(5).items_center()
      .children([["codex","Codex"],["gemini","Gemini"],["claude","Claude"]].map(([id,label]) =>
        this.renderActionBtn(pal,"compat-"+id,label,s.agent===id?"green":"",busy,
          cx=>this.configureCompat(cx,["select",id])).tooltip("下次适配优先使用 "+label+"，服从管家暂停及接替设置")))
      .child(this.renderActionBtn(pal,"compat-toggle",s.enabled?"暂停":"启用",s.enabled?"danger":"green",busy,
        cx=>this.configureCompat(cx,[s.enabled?"pause":"resume"])).tooltip("只影响后续检查，不打断进行中的适配"));
    return v_flex().id("bg-client-compat").w_full().px(9).py(7).gap(5).rounded(4)
      .bg(pal.msgBg).border_1().border_color(pal.borderSoft)
      .child(h_flex().w_full().items_center().justify_between()
        .child(div().font_semibold().text_size(12).text_color(pal.text).child(s.name+" · "+s.engine+(s.enabled?"":" · 已暂停")))
        .child(actions))
      .child(div().text_size(11).text_color(pal.headSub).child(s.schedule))
      .child(div().text_size(11).text_color(pal.navText).child(s.timeInfo).tooltip((s.history||[]).slice().reverse().join("\n")));
  }

  renderScheduleRow(pal, s, rowIdx) {
    const busy = Boolean(this.busyId || this.batchView);
    if (s.id === "herdr-client-compat") return this.renderCompat(pal,s,busy);
    const canToggle = s.control?.kind === "launchd" || s.control?.kind === "hermes" || s.control?.kind === "project";
    const enBg = pal.dark ? "#1b3a24" : "#e6f9ec";
    const enFg = pal.dark ? "#7ee29a" : "#1f7a34";
    const enBd = pal.dark ? "#2f6b41" : "#8fd19e";
    const expBg = pal.dark ? "#4a1d1d" : "#fff1f0";
    const expFg = pal.dark ? "#ff9c97" : "#cf1322";
    const expBd = pal.dark ? "#8c3535" : "#f5b5b0";
    return h_flex().id(`bg-s-${rowIdx}`).w_full().px(9).py(7).gap(8).items_center().rounded(4)
      .bg(pal.msgBg).border_1().border_color(s.expired ? expBd : pal.borderSoft)
      .when(!s.enabled && !s.expired, (row) => row.opacity(0.72))
      .child(this.renderBadge(
        s.expired ? "已过期" : (s.enabled ? "已启用" : "已暂停"),
        s.expired ? expBg : (s.enabled ? enBg : pal.secTop),
        s.expired ? expFg : (s.enabled ? enFg : pal.headSub),
        s.expired ? expBd : (s.enabled ? enBd : pal.borderSoft)
      ))
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(h_flex().gap(5).items_center().flex_wrap()
          .child(div().min_w(0).text_size(12).font_semibold().text_color(pal.text).truncate().tooltip(s.name).child(s.name))
          .when(Boolean(s.engine), (t) => t.child(this.renderBadge(s.engine, pal.dark ? "#2c2440" : "#f3edff", pal.dark ? "#d3bfff" : "#5b2c83", pal.dark ? "#54427a" : "#d9c6f7")))
          .child(this.renderBadge(s.ownerName, pal.navBg, pal.navText, null))
          .child(this.renderBadge(SOURCE_LABEL[s.source] || s.source, pal.secTop, pal.headSub, null)))
        .child(h_flex().gap(8).items_center()
          .child(div().text_size(11).text_color(pal.headSub).truncate().child(s.schedule))
          .when(Boolean(s.timeInfo), (t) => t.child(div().flex_none().text_size(10.5).text_color(pal.headSub).child(`· ${s.timeInfo}`)))))
      .child(h_flex().flex_none().gap(4).items_center()
        .when(!canToggle, (t) => t.child(this.renderBadge("只读", pal.secTop, pal.headSub, pal.borderSoft)))
        .when(Boolean(canToggle && !s.enabled), (t) => t.child(
          this.renderActionBtn(pal, `bg-son-${rowIdx}`, this.busyId === s.id ? "…" : "启用", "green", busy, (cx) => { this.confirmAct = { action: "enable", item: s }; cx.notify(); })
        ))
        .when(Boolean(canToggle && s.enabled), (t) => t.child(
          this.renderActionBtn(pal, `bg-soff-${rowIdx}`, this.busyId === s.id ? "…" : "暂停", "danger", busy, (cx) => { this.confirmAct = { action: "pause", item: s }; cx.notify(); })
        ))
        .when(Boolean(canToggle), (t) => t.child(
          this.renderActionBtn(pal, `bg-sdel-${rowIdx}`, "🗑", "danger", busy, (cx) => { this.confirmAct = { action: "delete", item: s }; cx.notify(); })
            .tooltip("停止并彻底删除此定时任务（移入废纸篓或备份后移除）")
        )));
  }

  renderScheduleGroups(pal, schedules) {
    const groups = this.groupSchedulesByProject(schedules);
    const activeFilter = (this.filterProject && this.filterProject !== "all" && groups.some((g) => g.key === this.filterProject))
      ? this.filterProject : "all";
    const visibleGroups = activeFilter === "all" ? groups : groups.filter((g) => g.key === activeFilter);
    const anyEnabled = groups.some((g) => g.enabled > 0);
    const totalEnabled = groups.reduce((acc, g) => acc + g.enabled, 0);
    const allExpanded = visibleGroups.length > 0 && visibleGroups.every((g) => this.isProjectExpanded(g, activeFilter, anyEnabled));
    const enBg = pal.dark ? "#1b3a24" : "#e6f9ec";
    const enFg = pal.dark ? "#7ee29a" : "#1f7a34";
    const enBd = pal.dark ? "#2f6b41" : "#8fd19e";
    const expBg = pal.dark ? "#4a1d1d" : "#fff1f0";
    const expFg = pal.dark ? "#ff9c97" : "#cf1322";
    const expBd = pal.dark ? "#8c3535" : "#f5b5b0";

    let rowIdx = 0;
    return v_flex().gap(7)
      .child(h_flex().items_center().justify_between().gap(8).px(2)
        .child(h_flex().items_center().gap(6).min_w(0)
          .child(div().text_size(12).font_bold().text_color(pal.navText).child(`📅 定时任务 (${schedules.length})`))
          .when(groups.length > 0, (t) => t.child(div().text_size(11).text_color(pal.headSub).child(`${totalEnabled} 启用 · ${groups.length} 个项目`))))
        .when(activeFilter === "all" && groups.length > 1, (t) => t.child(
          div().id("bg-pg-toggle-all").flex_none().px(7).h(20).flex().items_center().rounded(3).cursor_pointer()
            .text_size(11).text_color(pal.headSub).border_1().border_color(pal.borderSoft).bg(pal.msgBg)
            .hover((s) => s.opacity(0.85))
            .on_click((_e, cx) => {
              if (!this.collapsedProjects) this.collapsedProjects = {};
              for (const g of groups) this.collapsedProjects[g.key] = allExpanded;
              cx.notify();
            })
            .child(allExpanded ? "全部折叠" : "全部展开")
        )))
      .when(groups.length > 1, (t) => t.child(h_flex().w_full().gap(5).flex_wrap().items_center().px(2)
        .child(this.renderChip(pal, "bg-pf-all", `全部 (${schedules.length})`, activeFilter === "all", (_e, cx) => {
          this.filterProject = "all";
          cx.notify();
        }))
        .children(groups.map((g, gi) => this.renderChip(
          pal,
          `bg-pf-${gi}`,
          `${g.name} ${g.enabled}/${g.total}`,
          activeFilter === g.key,
          (_e, cx) => {
            this.filterProject = activeFilter === g.key ? "all" : g.key;
            cx.notify();
          }
        )))))
      .when(schedules.length === 0, (b) => b.child(div().p(10).rounded(4).bg(pal.msgBg).border_1().border_color(pal.borderSoft)
        .text_size(11.5).text_color(pal.headSub).child(this.loading ? "正在扫描…" : "当前筛选下没有定时任务")))
      .children(visibleGroups.map((g, gi) => {
        const expanded = this.isProjectExpanded(g, activeFilter, anyEnabled);
        const startIdx = rowIdx;
        rowIdx += g.items.length;
        return v_flex().id(`bg-pg-${gi}`).w_full().rounded(5).border_1().border_color(pal.borderSoft).bg(pal.secTop).overflow_hidden()
          .child(h_flex().id(`bg-pgh-${gi}`).w_full().px(10).py(6).gap(6).items_center().cursor_pointer()
            .bg(pal.secTop).hover((s) => s.opacity(0.9))
            .when(expanded, (h) => h.border_b(1).border_color(pal.borderSoft))
            .on_click((_e, cx) => {
              if (activeFilter === g.key) return;
              this.toggleProjectGroup(g, activeFilter, anyEnabled, cx);
            })
            .child(div().flex_none().text_size(11).text_color(pal.headSub).child(expanded ? "▾" : "▸"))
            .child(div().flex_1().min_w(0).text_size(12).font_bold().text_color(pal.navText).truncate().tooltip(g.name).child(g.name))
            .when(g.expired > 0, (h) => h.child(this.renderBadge(`${g.expired} 过期`, expBg, expFg, expBd)))
            .child(this.renderBadge(
              `${g.enabled}/${g.total} 启用`,
              g.enabled > 0 ? enBg : pal.msgBg,
              g.enabled > 0 ? enFg : pal.headSub,
              g.enabled > 0 ? enBd : pal.borderSoft
            )))
          .when(expanded, (box) => box.child(v_flex().p(6).gap(5).bg(pal.chatBg)
            .children(g.items.map((s, idx) => this.renderScheduleRow(pal, s, startIdx + idx)))));
      }));
  }
}
