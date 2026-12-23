// 花伦：QQ 2007「📒 记忆本与规则中心」弹窗——4 层统一视图（全员共享规则 / 各 Agent 独立规则 / Bot 记忆本 / 项目层），支持在线编辑、自动备份、新增内容 ★ 金星高亮与已读消除。
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea } from "gpui-base";
import { exec, home, props, openOverlay, closeOverlay, writeTextFile, pickFolder, shared, setShared, notify } from "herdr";

const DEFAULT_PAL = {
  label: "QQ 冰蓝", barTop: "#6fb6f5", barBot: "#2f84d4", barBorder: "#17579d",
  btnTop: "#fbfdff", btnBot: "#d4e8fa", btnBorder: "#4b8bc5", btnText: "#14365a",
  msgBg: "#ffffff", chatBg: "#eff7fe", text: "#112233", headSub: "#5b7898",
  border: "#79a7d4", borderSoft: "#b8d4ee", secTop: "#eef5fc", secBot: "#cde2f5",
  primary: "#2475c9", primaryDark: "#175599", navBg: "#e6f2ff", navText: "#174370",
  dark: false,
};

const gloss = (el, top, bottom, h) => el.relative().bg(bottom).child(div().absolute().top(0).left(0).right(0).h(h / 2).bg(top));

const matchQuery = (q, ...fields) => {
  const raw = (q || "").trim().toLowerCase();
  if (!raw) return true;
  const hay = fields.filter(Boolean).join(" ").toLowerCase();
  const hayCompact = hay.replace(/\s+/g, "");
  const qCompact = raw.replace(/\s+/g, "");
  if (hay.includes(raw) || hayCompact.includes(qCompact)) return true;
  const tokens = raw.split(/\s+/).flatMap((w) => w.match(/[a-z0-9_-]+|[^a-z0-9_\s-]+/g) || [w]).filter(Boolean);
  return tokens.length > 1 && tokens.every((t) => hayCompact.includes(t));
};

const LAYER_META = {
  global_shared: { label: "共享规则", bg: "#f3edff", fg: "#5b2c83", bd: "#d9c6f7" },
  agent_rules: { label: "Agent规则", bg: "#eef5ff", fg: "#1d5ca8", bd: "#a6c8f0" },
  bot_memory: { label: "Bot记忆", bg: "#e6f9ec", fg: "#1f7a34", bd: "#8fd19e" },
  project_memory: { label: "项目层", bg: "#fff7e6", fg: "#a85d00", bd: "#f0c986" },
};

export default class HualunMemory extends View {
  init(_p, cx) {
    const initProps = props() || {};
    this.overlayId = initProps.overlay;
    if (this.overlayId) setShared("hualun.hubOverlayId", this.overlayId);
    this.initBotId = initProps.botId || "";
    this.layerFilter = this.initBotId ? "bot_memory" : "all";
    this.onlyUnread = false;
    this.loading = true;
    this.saving = false;
    this.error = "";
    this.confirmAct = null;
    this.data = { updatedAt: "", items: [], summary: {} };
    this.selected = null;
    this.origContent = "";
    this.curNewLines = [];
    this.curHasNew = false;
    this.searchIn = InputState.new({ placeholder: "搜好友 / 项目 / 文件名…" });
    this.searchIn.on("change", (_e, cx) => cx.notify());
    this.searchIn.on("submit", (_e, cx) => cx.notify());
    this.editorIn = TextareaState.new({ placeholder: "点击左侧任意规则或记忆本即可查看和直接编辑…" });
    this.editorIn.on("change", (_e, cx) => cx.notify());
    this.refresh(cx, true);
  }

  memBin() {
    return `${home()}/.local/bin/herdr-memory`;
  }

  filteredItems(items = this.data.items, layerFilter = this.layerFilter, onlyUnread = this.onlyUnread, pinBotId = this.initBotId) {
    const q = (this.searchIn.value() || "").trim().toLowerCase();
    const list = (items || []).filter((it) => {
      if (onlyUnread && !it.hasNew) return false;
      if (layerFilter !== "all" && it.layer !== layerFilter) return false;
      if (q && !matchQuery(q, it.title, it.group, it.path)) return false;
      return true;
    });
    if (pinBotId && (layerFilter === "bot_memory" || layerFilter === "all")) {
      const pinned = list.filter((it) => it.botId === pinBotId);
      if (pinned.length > 0) {
        pinned.sort((a, b) => (a.title === "主记忆本" ? -1 : (b.title === "主记忆本" ? 1 : 0)));
        const rest = list.filter((it) => it.botId !== pinBotId);
        return [...pinned, ...rest];
      }
    }
    return list;
  }

  setFilter(cx, nextLayer, nextOnlyUnread) {
    const nextPin = nextLayer === "bot_memory" ? this.initBotId : "";
    const nextList = this.filteredItems(this.data.items, nextLayer, nextOnlyUnread, nextPin);
    const stillVisible = Boolean(this.selected && nextList.some((x) => x.path === this.selected.path));
    const apply = (cx2) => {
      this.layerFilter = nextLayer;
      this.onlyUnread = nextOnlyUnread;
      this.initBotId = nextPin;
      if (!stillVisible) {
        if (nextList.length > 0) {
          this.openItem(cx2, nextList[0]);
        } else {
          this.selected = null;
          this.origContent = "";
          this.curHasNew = false;
          this.curNewLines = [];
          this.editorIn.set_value("");
          cx2.notify();
        }
      } else {
        cx2.notify();
      }
    };
    if (stillVisible) {
      apply(cx);
    } else {
      this.requestSwitch(cx, apply);
    }
  }

  async _doRefresh(cx, autoPick = false) {
    this.loading = true;
    this.error = "";
    cx.notify();
    try {
      const out = await exec(this.memBin(), ["--include-workbuddy", "scan"], { timeout: 15000 });
      const text = typeof out === "string" ? out : (out?.stdout ?? "");
      const parsed = JSON.parse(text || "{}");
      if (parsed && Array.isArray(parsed.items)) {
        this.data = parsed;
        setShared("hualun.memoryUnread", parsed.summary?.unreadTotal ?? 0);
        if (autoPick) {
          const visible = this.filteredItems(parsed.items);
          let pick = null;
          if (this.initBotId) {
            pick = visible.find((x) => x.botId === this.initBotId && x.title === "主记忆本")
              || visible.find((x) => x.botId === this.initBotId);
          }
          if (!pick) pick = visible[0] || null;
          if (pick) await this._doOpenItem(cx, pick);
        } else if (this.selected) {
          const fresh = parsed.items.find((x) => x.path === this.selected.path);
          const visible = this.filteredItems(parsed.items);
          const inVisible = Boolean(fresh && visible.some((x) => x.path === fresh.path));
          if (inVisible) {
            this.selected = fresh;
            this.curHasNew = Boolean(fresh.hasNew);
          } else if (this.editorIn.value() === this.origContent) {
            if (visible.length > 0) {
              await this._doOpenItem(cx, visible[0]);
            } else {
              this.selected = null;
              this.origContent = "";
              this.curHasNew = false;
              this.curNewLines = [];
              this.editorIn.set_value("");
            }
          }
        }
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

  refresh(cx, autoPick = false) {
    cx.spawn(async (cx) => {
      await this._doRefresh(cx, autoPick);
    });
  }

  requestSwitch(cx, nextAction) {
    const dirty = Boolean(this.selected && this.editorIn.value() !== this.origContent);
    if (dirty) {
      this.confirmAct = { kind: "discard", nextAction, label: `「${this.selected.title}」还有未保存的修改，确定放弃修改并继续？` };
      cx.notify();
      return;
    }
    nextAction(cx);
  }

  async _doOpenItem(cx, item) {
    this.selected = item;
    this.confirmAct = null;
    this.error = "";
    cx.notify();
    try {
      const out = await exec(this.memBin(), ["--include-workbuddy", "read", "--path", item.path], { timeout: 10000 });
      const text = typeof out === "string" ? out : (out?.stdout ?? "");
      const res = JSON.parse(text || "{}");
      if (res.ok === false) throw new Error(res.error || "读取失败");
      this.origContent = res.content ?? "";
      this.curHasNew = Boolean(res.hasNew);
      this.curNewLines = Array.isArray(res.newLines) ? res.newLines : [];
      this.editorIn.set_value(this.origContent);
    } catch (e) {
      this.error = `读取失败：${String(e?.message ?? e).slice(0, 120)}`;
    }
    cx.notify();
  }

  openItem(cx, item) {
    cx.spawn(async (cx) => {
      await this._doOpenItem(cx, item);
    });
  }

  saveCurrent(cx) {
    if (!this.selected || this.saving) return;
    const targetPath = this.selected.path;
    const content = this.editorIn.value();
    this.saving = true;
    this.confirmAct = null;
    cx.notify();
    const tmp = `/tmp/.mem-save-${Date.now()}-${Math.floor(Math.random() * 10000)}.tmp`;
    cx.spawn(async (cx) => {
      try {
        await writeTextFile(tmp, content);
        const out = await exec(this.memBin(), ["--include-workbuddy", "save", "--path", targetPath, "--from", tmp], { timeout: 15000 });
        const text = typeof out === "string" ? out : (out?.stdout ?? "");
        const res = JSON.parse(text || "{}");
        if (res.ok === false) throw new Error(res.error || "保存失败");
        this.origContent = content;
        this.curHasNew = false;
        this.curNewLines = [];
        notify({ title: "记忆本", body: res.message || "已保存" });
        await this._doRefresh(cx, false);
      } catch (e) {
        notify({ title: "保存失败", body: String(e?.message ?? e).slice(0, 140), level: "warning" });
      } finally {
        this.saving = false;
        cx.notify();
      }
    });
  }

  markSeen(cx, pathStr, all = false) {
    cx.spawn(async (cx) => {
      try {
        const args = all ? ["--include-workbuddy", "mark-seen", "--all"] : ["--include-workbuddy", "mark-seen", "--path", pathStr];
        const out = await exec(this.memBin(), args, { timeout: 10000 });
        const res = JSON.parse((typeof out === "string" ? out : out?.stdout) || "{}");
        if (res.ok === false) throw new Error(res.error || "标记失败");
        if (all || (this.selected && this.selected.path === pathStr)) {
          this.curHasNew = false;
          this.curNewLines = [];
        }
        notify({ title: "记忆本", body: res.message || "已标为已读" });
        await this._doRefresh(cx, false);
      } catch (e) {
        notify({ title: "操作失败", body: String(e?.message ?? e).slice(0, 120), level: "warning" });
      }
    });
  }

  moveSelectedToProject(cx) {
    if (!this.selected || !this.selected.movable) return;
    const targetPath = this.selected.path;
    cx.spawn(async (cx) => {
      try {
        const folder = await pickFolder();
        if (!folder) return;
        const out = await exec(this.memBin(), ["move-project", "--path", targetPath, "--target-dir", folder], { timeout: 15000 });
        const res = JSON.parse((typeof out === "string" ? out : out?.stdout) || "{}");
        if (res.ok === false) throw new Error(res.error || "转移失败");
        notify({ title: "记忆本", body: res.message || "已转移到目标项目" });
        await this._doRefresh(cx, false);
        if (res.newPath) {
          const hit = (this.data.items || []).find((x) => x.path === res.newPath);
          if (hit) await this._doOpenItem(cx, hit);
        }
      } catch (e) {
        notify({ title: "转移失败", body: String(e?.message ?? e).slice(0, 140), level: "warning" });
      }
    });
  }

  syncShared(cx) {
    this.confirmAct = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const out = await exec(this.memBin(), ["sync-shared"], { timeout: 20000 });
        const res = JSON.parse((typeof out === "string" ? out : out?.stdout) || "{}");
        if (res.ok === false) throw new Error(res.error || "同步失败");
        notify({ title: "全员共享规则", body: res.message || "已同步到各 Agent" });
        await this._doRefresh(cx, false);
      } catch (e) {
        notify({ title: "同步失败", body: String(e?.message ?? e).slice(0, 140), level: "warning" });
      }
    });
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

  renderActionBtn(pal, id, label, tone, disabled, onClick) {
    const isDanger = tone === "danger";
    const isGreen = tone === "green";
    const isGold = tone === "gold";
    const bd = isDanger ? "#e58c86" : (isGreen ? "#5cb85c" : (isGold ? "#d4a017" : pal.btnBorder));
    const bg = isDanger ? (pal.dark ? "#3b1d1d" : "#fff5f5") : (isGreen ? (pal.dark ? "#1b3a24" : "#f0fff4") : (isGold ? "#fff8d6" : pal.btnTop));
    const fg = isDanger ? "#c9382e" : (isGreen ? "#1f7a34" : (isGold ? "#8a5600" : pal.btnText));
    return div().id(id).px(7).h(22).flex().items_center().rounded(3)
      .cursor_pointer().text_size(11).border_1().border_color(bd).bg(bg).text_color(fg)
      .when(disabled, (el) => el.opacity(0.45))
      .hover((s) => s.opacity(0.85))
      .on_click((_e, cx) => { if (!disabled) onClick(cx); })
      .child(label);
  }

  render() {
    const pal = shared("hualun.qqPalette") ?? DEFAULT_PAL;
    const sum = this.data.summary || {};
    const dirty = Boolean(this.selected && this.editorIn.value() !== this.origContent);
    const list = this.filteredItems();

    const unreadTotal = sum.unreadTotal ?? 0;

    return v_flex().size_full().bg(pal.chatBg).border_1().border_color(pal.barBorder).rounded(6).overflow_hidden()
      // Title bar (unified Steward Hub tabs)
      .child(gloss(h_flex().w_full().h(36).px(10).gap(6).items_center(), pal.barTop, pal.barBot, 36)
        .border_b(1).border_color(pal.barBorder)
        .child(div().relative().text_size(12.5).font_bold().text_color("#ffffff").mr(4).child("🧰 管家"))
        .child(div().id("hub-t-bg").relative().px(6).h(24).flex().items_center().rounded(4).cursor_pointer()
          .bg(pal.primaryDark).text_size(11.5).text_color("#e6f2ff").hover((s) => s.opacity(0.88))
          .on_click((_e, cx) => this.requestSwitch(cx, () => {
            const cur = this.overlayId ?? props()?.overlay;
            if (cur) closeOverlay(cur);
            const id = openOverlay({ mod: "hualun-bg", kind: "dialog", key: "hualun-hub", width: 840, height: 0.84 });
            setShared("hualun.hubOverlayId", id);
          }))
          .child("⏰ 后台"))
        .children([["projects","📁 项目"],["history","💬 上下文"],["recycle","🗑 回收站"]].map(([mode,label]) =>
          div().id("center-"+mode).relative().px(7).h(24).flex().items_center().rounded(4).cursor_pointer()
            .bg(this.center===mode?"#ffffff":pal.primaryDark).text_size(11.5)
            .text_color(this.center===mode?pal.primaryDark:"#e6f2ff").hover(s=>s.opacity(0.88))
            .on_click((_e,cx)=>this.requestSwitch(cx, () => {
              const cur=this.overlayId ?? props()?.overlay;
              if(cur) closeOverlay(cur);
              const id=openOverlay({mod:"hualun-bg",kind:"dialog",key:"hualun-hub",
                width:840,height:0.84,props:{center:mode}});
              setShared("hualun.hubOverlayId",id);
            })).child(label)))
        .child(div().id("hub-t-arm").relative().px(6).h(24).flex().items_center().rounded(4).cursor_pointer()
          .bg(pal.primaryDark).text_size(11.5).text_color("#e6f2ff").hover((s) => s.opacity(0.88))
          .on_click((_e, cx) => this.requestSwitch(cx, () => {
            const cur = this.overlayId ?? props()?.overlay;
            if (cur) closeOverlay(cur);
            const id = openOverlay({ mod: "hualun-armory", kind: "dialog", key: "hualun-hub", width: 840, height: 0.84 });
            setShared("hualun.hubOverlayId", id);
          }))
          .child("⚔️ 武器库"))
        .child(div().id("hub-t-mem").relative().px(6).h(24).flex().items_center().rounded(4)
          .bg("#ffffff").text_size(11.5).font_bold().text_color(pal.primaryDark)
          .child(unreadTotal > 0 ? `📒 记忆本 ★${unreadTotal}` : "📒 记忆本"))
        .child(div().id("hub-t-wal").relative().px(6).h(24).flex().items_center().rounded(4).cursor_pointer()
          .bg(pal.primaryDark).text_size(11.5).text_color("#e6f2ff").hover((s) => s.opacity(0.88))
          .on_click((_e, cx) => this.requestSwitch(cx, () => {
            const cur = this.overlayId ?? props()?.overlay;
            if (cur) closeOverlay(cur);
            const id = openOverlay({ mod: "hualun-wallet", kind: "dialog", key: "hualun-hub", width: 840, height: 0.84 });
            setShared("hualun.hubOverlayId", id);
          }))
          .child("💰 额度"))
        .child(div().id("hub-models").relative().px(6).h(24).flex().items_center().rounded(4).cursor_pointer()
          .bg(pal.primaryDark).text_size(11.5).text_color("#e6f2ff").hover((s) => s.opacity(0.88))
          .on_click(() => openOverlay({ mod: "hualun-bg", kind: "dialog", key: "hualun-model-panel",
            width: 640, height: 0.78, props: { modelsOnly: true } }))
          .child("🔄 Agent 管理"))
        .child(div().flex_1())
        .child(div().id("mem-refresh").relative().px(8).h(22).flex().items_center().rounded(3).cursor_pointer()
          .bg(pal.btnTop).border_1().border_color(pal.btnBorder).text_size(11.5).text_color(pal.btnText)
          .hover((s) => s.opacity(0.85))
          .on_click((_e, cx) => this.refresh(cx, false))
          .child(this.loading ? "…" : "🔄"))
        .child(div().id("mem-close").relative().px(8).h(22).flex().items_center().rounded(3).cursor_pointer()
          .bg(pal.btnTop).border_1().border_color(pal.btnBorder).text_size(11.5).text_color(pal.btnText)
          .hover((s) => s.opacity(0.85))
          .on_click((_e, cx) => this.requestSwitch(cx, () => closeOverlay(this.overlayId ?? props()?.overlay)))
          .child("✕")))
      // Filter bar
      .child(h_flex().w_full().px(10).py(6).gap(5).flex_wrap().items_center().bg(pal.secTop).border_b(1).border_color(pal.borderSoft)
        .child(this.renderChip(pal, "mem-l-all", `全部 (${sum.total ?? 0})`, this.layerFilter === "all" && !this.onlyUnread, (_e, cx) => this.setFilter(cx, "all", false)))
        .child(this.renderChip(pal, "mem-l-new", `★ 新变动 (${unreadTotal})`, this.onlyUnread, (_e, cx) => this.setFilter(cx, this.layerFilter, !this.onlyUnread)))
        .child(this.renderChip(pal, "mem-l-gs", `🌐 共享规则 (${sum.globalShared ?? 0})`, this.layerFilter === "global_shared", (_e, cx) => this.setFilter(cx, "global_shared", false)))
        .child(this.renderChip(pal, "mem-l-ag", `🤖 Agent (${sum.agentRules ?? 0})`, this.layerFilter === "agent_rules", (_e, cx) => this.setFilter(cx, "agent_rules", false)))
        .child(this.renderChip(pal, "mem-l-bot", `👥 Bot (${sum.botMemory ?? 0})`, this.layerFilter === "bot_memory", (_e, cx) => this.setFilter(cx, "bot_memory", false)))
        .child(this.renderChip(pal, "mem-l-proj", `📁 项目层 (${sum.projectMemory ?? 0})`, this.layerFilter === "project_memory", (_e, cx) => this.setFilter(cx, "project_memory", false)))
        .child(div().flex_1())
        .when(unreadTotal > 0, (el) => el.child(this.renderActionBtn(pal, "mem-seen-all", "✓ 全部已读", "gold", false, (cx) => this.markSeen(cx, "", true))))
        .child(div().w(160).h(23).px(6).flex().items_center().rounded(3).bg(pal.msgBg).border_1().border_color(pal.border)
          .child(Input.new(this.searchIn).w_full().text_size(11.5).text_color(pal.text))))
      // Confirmation banner
      .when(Boolean(this.confirmAct), (el) => el.child(h_flex().w_full().px(12).py(7).gap(8).items_center()
        .bg(pal.dark ? "#3b2f10" : "#fff8d6").border_b(1).border_color("#d4a017")
        .child(div().flex_1().text_size(12).font_semibold().text_color(pal.dark ? "#fde68a" : "#7a4d00").child(this.confirmAct.label))
        .child(this.renderActionBtn(pal, "mem-cfm-yes", this.confirmAct.kind === "discard" ? "放弃并继续" : "确认执行", this.confirmAct.kind === "discard" ? "danger" : "green", false, (cx) => {
          const act = this.confirmAct;
          this.confirmAct = null;
          if (act.kind === "save") this.saveCurrent(cx);
          else if (act.kind === "sync") this.syncShared(cx);
          else if (act.kind === "discard" && act.nextAction) {
            this.origContent = this.editorIn.value();
            act.nextAction(cx);
          }
        }))
        .child(this.renderActionBtn(pal, "mem-cfm-no", "取消", "normal", false, (cx) => { this.confirmAct = null; cx.notify(); }))))
      // Error banner
      .when(Boolean(this.error), (el) => el.child(div().w_full().px(12).py(7).bg("#fff1f0").border_b(1).border_color("#ffa39e")
        .text_size(12).text_color("#cf1322").child(this.error)))
      // Main split pane: Left list + Right editor
      .child(h_flex().flex_1().min_h(0).w_full()
        // Left navigation list
        .child(v_flex().id("mem-list").w(265).h_full().overflow_y_scroll().p(8).gap(5)
          .bg(pal.msgBg).border_r(1).border_color(pal.borderSoft)
          .when(list.length === 0, (b) => b.child(div().p(10).text_size(11.5).text_color(pal.headSub).child(this.loading ? "正在扫描…" : "没有匹配的记录")))
          .children(list.map((it, i) => {
            const active = this.selected?.path === it.path;
            const lm = LAYER_META[it.layer] || LAYER_META.project_memory;
            return v_flex().id(`mem-it-${i}`).w_full().px(8).py(6).gap(3).rounded(4).cursor_pointer()
              .border_1().border_color(active ? pal.primary : (it.hasNew ? "#e6b800" : pal.borderSoft))
              .bg(active ? pal.navBg : (it.hasNew ? (pal.dark ? "#352c14" : "#fffdf0") : pal.msgBg))
              .hover((s) => s.opacity(0.9))
              .on_click((_e, cx) => {
                if (this.selected?.path === it.path) return;
                this.requestSwitch(cx, (cx2) => this.openItem(cx2, it));
              })
              .child(h_flex().gap(5).items_center()
                .when(it.hasNew, (s) => s.child(div().flex_none().text_size(12).font_bold().text_color("#d48806").child("★")))
                .child(div().flex_1().min_w(0).text_size(12).font_semibold().text_color(pal.text).truncate().child(it.title))
                .child(div().flex_none().px(4).py(1).rounded(3).bg(lm.bg).text_size(9.5).font_semibold().text_color(lm.fg).child(lm.label)))
              .child(h_flex().gap(6).items_center().justify_between()
                .child(div().flex_1().min_w(0).text_size(10.5).font_semibold().text_color(pal.navText).truncate().child(
                  it.layer === "project_memory" ? `📁 ${it.group}` : it.group
                ))
                .child(div().flex_none().text_size(10).text_color(pal.headSub).child(it.updatedAt)))
              .when(it.layer === "project_memory" && Boolean(it.displayPath), (el) => el.child(
                div().text_size(9.5).text_color(pal.headSub).truncate().child(it.displayPath.replace(/^项目路径：/, "").split("  ·  ")[0])
              ));
          })))
        // Right editor pane
        .child(v_flex().flex_1().min_w(0).h_full().p(10).gap(8).bg(pal.chatBg)
          .when(!this.selected, (b) => b.child(div().p(16).text_size(12).text_color(pal.headSub).child("在左侧点选任意一条规则、Bot 记忆本或项目记忆即可查看并直接编辑")))
          .when(Boolean(this.selected), (b) => {
            const isUncreated = this.selected.exists === false;
            return b
            // Selected item header + actions
            .child(h_flex().w_full().gap(6).items_center().flex_wrap()
              .child(v_flex().flex_1().min_w(0).gap(2)
                .child(h_flex().gap(6).items_center()
                  .when(this.curHasNew, (s) => s.child(div().flex_none().text_size(13).font_bold().text_color("#d48806").child("★")))
                  .child(div().text_size(13).font_bold().text_color(pal.text).truncate().child(`${this.selected.group} · ${this.selected.title}`))
                  .when(dirty, (d) => d.child(div().flex_none().px(5).py(1).rounded(3).bg("#fff1f0").text_size(10).text_color("#cf1322").child("未保存")))
                  .when(isUncreated && !dirty, (d) => d.child(div().flex_none().px(5).py(1).rounded(3).bg(pal.secTop).text_size(10).text_color(pal.headSub).child("未创建"))))
                .child(div().text_size(10.5).text_color(pal.headSub).truncate().child(this.selected.displayPath || this.selected.path)))
              .when(this.curHasNew, (t) => t.child(this.renderActionBtn(pal, "mem-seen-one", "✓ 标为已读（灭星）", "gold", false, (cx) => this.markSeen(cx, this.selected.path, false))))
              .child(this.renderActionBtn(pal, "mem-save", this.saving ? "保存中…" : (isUncreated ? "💾 新建并保存" : "💾 保存"), dirty ? "green" : "normal", this.saving || !dirty, (cx) => {
                if (this.selected.isSharedMaster) {
                  this.confirmAct = { kind: "save", label: `确认保存全员共享母本「${this.selected.title}」？（原文件会自动留备份）` };
                  cx.notify();
                } else {
                  this.saveCurrent(cx);
                }
              }))
              .when(Boolean(this.selected.isSharedMaster && sum.canSyncShared), (t) => t.child(
                this.renderActionBtn(pal, "mem-sync", "🔄 同步全员", "normal", false, (cx) => {
                  this.confirmAct = { kind: "sync", label: "确认把全员共享规则同步到各 Agent 的全局规则文件？" };
                  cx.notify();
                })
              ))
              .when(Boolean(this.selected.movable), (t) => t.child(
                this.renderActionBtn(pal, "mem-move", "📂 改项目文件夹", "normal", false, (cx) => this.moveSelectedToProject(cx))
                  .tooltip("选择新的目标项目文件夹，自动转移这条项目记忆并更新两边索引")
              ))
              .child(this.renderActionBtn(pal, "mem-open", "📄 外部打开", "normal", isUncreated, () => exec("open", [this.selected.path]).catch(() => {}))))
            // New lines highlight box (when unread)
            .when(Boolean(this.curHasNew && this.curNewLines.length > 0), (box) => box.child(v_flex().w_full().px(10).py(7).gap(3).rounded(4)
              .bg(pal.dark ? "#352c14" : "#fffbe6").border_1().border_color("#e6b800")
              .child(div().text_size(11).font_bold().text_color("#ad6800").child(`★ 最近新增 / 变动内容（${this.curNewLines.length} 行）`))
              .children(this.curNewLines.slice(0, 6).map((ln, idx) =>
                div().id(`mem-nl-${idx}`).text_size(11).text_color(pal.dark ? "#fde68a" : "#613400").truncate().child(`+ ${ln}`)
              ))))
            .when(isUncreated, (box) => box.child(div().w_full().px(10).py(6).rounded(4)
              .bg(pal.secTop).border_1().border_color(pal.borderSoft)
              .text_size(11.5).text_color(pal.headSub)
              .child("该 Bot 还没有创建主记忆本，在下方填写后点「新建并保存」会自动创建")))
            // Editable textarea
            .child(div().flex_1().min_h(0).w_full().p(8).rounded(4).bg(pal.msgBg).border_1().border_color(pal.border)
              .child(Textarea.new(this.editorIn).size_full().text_size(12).text_color(pal.text)));
          })));
  }
}
