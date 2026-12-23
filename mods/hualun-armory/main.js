// 花伦：QQ 2007「⚔️ 武器库」弹窗——统一查看和管理本地 Skill、MCP 与本地工具，支持拖拽/一键转共享、按 Agent 开关接入与安全移入废纸篓。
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

// ---- Skill 页的纯函数（测试直接取这一段）----
// 每家 Agent 装了几个 Skill（链接 + 自有都算）。
function agentCounts(skills, agents) {
  const out = {};
  for (const ag of agents || []) out[ag] = (skills || []).filter((s) => (s.presentAgents || []).includes(ag)).length;
  return out;
}

// 选中某家时：它自己的（没进共享）排最前，部分共享其次，全员共享最后；同组保持原顺序。
function sortForAgent(skills, ag) {
  if (!ag || ag === "all") return skills;
  const rank = (s) => (!s.inShared ? 0 : s.scope === "partial_shared" ? 1 : 2);
  return skills.map((s, i) => [s, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([s]) => s);
}

// 行里 Agent 小按钮的悬停说明。
function agentToggleTip(s, ag, hasIt) {
  if (s.inShared) return hasIt ? `已接入 ${ag}，点击解除接入（仅断开链接，不删原件）` : `未接入 ${ag}，点击立即接入`;
  return hasIt
    ? `这是 ${ag} 自己的，没进共享，先点「↗ 设为共享」才能按 Agent 开关`
    : `这个 Skill 没进共享，${ag} 没有它；先点「↗ 设为共享」才能按 Agent 开关`;
}

// 垃圾桶确认文字：写清影响哪几家、删的是哪份、剩哪些。
function deleteLabel(s) {
  const linked = s.linkedAgents || [], own = s.exclusiveAgents || [];
  const join = (xs) => xs.join("、");
  if (s.inShared) {
    const parts = [`确认删除共享 Skill「${s.name}」？`];
    parts.push(linked.length ? `会断开 ${join(linked)} 的链接，并把共享原件移进废纸篓。` : "目前没有 Agent 接入，只把共享原件移进废纸篓。");
    if (own.length) parts.push(`${join(own)} 有自己的同名副本，不是链接，这次不删，会保留。`);
    return parts.join("");
  }
  const who = own[0] || "";
  const rest = own.slice(1);
  return `确认删除 ${who} 自己的 Skill「${s.name}」？只把 ${who} 那份移进废纸篓` +
    (rest.length ? `；${join(rest)} 也各有一份，这次不删，会保留。` : "，其他 Agent 没有这个 Skill。");
}
// ---- 纯函数结束 ----

const SCOPE_META = {
  all_shared: { label: "全员共享", bg: "#e6f9ec", fg: "#1f7a34", bd: "#8fd19e" },
  partial_shared: { label: "部分共享", bg: "#eef5ff", fg: "#1d5ca8", bd: "#a6c8f0" },
  exclusive: { label: "单家独有", bg: "#fff7e6", fg: "#a85d00", bd: "#f0c986" },
};

export default class HualunArmory extends View {
  init(_p, cx) {
    this.overlayId = props()?.overlay;
    if (this.overlayId) setShared("hualun.hubOverlayId", this.overlayId);
    this.tab = "skills"; // skills | mcps | tools
    this.scopeFilter = "all"; // all | all_shared | partial_shared | exclusive
    this.agentFilter = "all";
    this.onlyLinkedTools = true;
    this.loading = true;
    this.error = "";
    this.busyKey = null;
    this.confirmAct = null;
    this.draggingSkill = null; // { name, agent }
    this.dropHover = false;
    this.data = { updatedAt: "", agents: [], skills: [], candidates: [], mcps: [], tools: [], summary: {} };
    this.searchIn = InputState.new({ placeholder: "搜 Skill / MCP / 工具名…" });
    this.searchIn.on("change", (_e, cx) => cx.notify());
    this.searchIn.on("submit", (_e, cx) => cx.notify());
    this.refresh(cx);
  }

  armoryBin() {
    return `${home()}/.local/bin/herdr-armory`;
  }

  async _doRefresh(cx) {
    const scanId = this.scanId = (this.scanId || 0) + 1;
    this.loading = true;
    this.error = "";
    cx.notify();
    try {
      const out = await exec(this.armoryBin(), ["--include-workbuddy", "scan"], { timeout: 15000 });
      const text = typeof out === "string" ? out : (out?.stdout ?? "");
      if (scanId !== this.scanId) return;
      const parsed = JSON.parse(text || "{}");
      if (parsed && Array.isArray(parsed.skills)) {
        this.data = parsed;
      } else {
        this.error = parsed?.error || "扫描返回格式异常";
      }
    } catch (e) {
      if (scanId !== this.scanId) return;
      this.error = `扫描失败：${String(e?.message ?? e).slice(0, 120)}`;
    } finally {
      if (scanId === this.scanId) this.loading = false;
      cx.notify();
    }
  }

  refresh(cx) {
    cx.spawn(async (cx) => {
      await this._doRefresh(cx);
    });
  }

  insertToChat(text) {
    setShared("hualun.chatInsert", { text, ts: Date.now() });
    closeOverlay(this.overlayId ?? props()?.overlay);
  }

  runAction(cx, act) {
    if (!act || this.busyKey) return;
    this.busyKey = act.busyKey || act.name;
    this.confirmAct = null;
    cx.notify();

    let args = [];
    if (act.kind === "skill-toggle") {
      args = ["skill-toggle", "--name", act.name, "--agent", act.agent, "--enable", act.enable ? "true" : "false"];
    } else if (act.kind === "skill-share") {
      args = ["skill-share", "--name", act.name, "--agent", act.agent];
    } else if (act.kind === "skill-delete") {
      args = ["skill-delete", "--name", act.name, "--scope", act.scope];
      if (act.agent) args.push("--agent", act.agent);
    } else if (act.kind === "mcp-delete") {
      args = ["mcp-delete", "--name", act.name, "--all", "--revision", act.rev];
    } else if (act.kind === "mcp-toggle") {
      args = ["mcp-toggle", "--name", act.name, "--agent", act.agent, "--enable", String(act.enable), "--revision", act.rev];
      if (act.source) args.push("--source", act.source);
    } else if (act.kind === "candidate-delete") {
      args = ["candidate-delete", "--path", act.path];
    }

    cx.spawn(async (cx) => {
      try {
        const out = await exec(this.armoryBin(), ["--include-workbuddy", ...args], { timeout: 20000 });
        const text = typeof out === "string" ? out : (out?.stdout ?? "");
        let res;
        try { res = JSON.parse(text); }
        catch { throw new Error("未取得操作回执，请刷新核对"); }
        if (out?.code || res?.ok !== true) throw new Error(res?.error || "操作未确认，请刷新核对");
        const msg = res.message || "操作完成";
        notify({ title: "武器库", body: msg });
        await this._doRefresh(cx);
      } catch (e) {
        if (act.kind.startsWith("mcp-")) await this._doRefresh(cx);
        notify({ title: "武器库操作失败", body: String(e?.message ?? e).slice(0, 150), level: "warning" });
      } finally {
        this.busyKey = null;
        cx.notify();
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

  renderConfirm(pal, isDel, key) {
    const act = this.confirmAct;
    return h_flex().id(`arm-cfm-${key}`).w_full().px(12).py(8).gap(8).items_center()
      .bg(isDel ? (pal.dark ? "#4a1b1b" : "#fff1f0") : (pal.dark ? "#3b2f10" : "#fff8d6"))
      .border_color(isDel ? "#e58c86" : "#d4a017")
      .child(div().flex_1().text_size(12).font_semibold().text_color(isDel ? "#cf1322" : (pal.dark ? "#fde68a" : "#7a4d00"))
        .child(act.label))
      .child(this.renderActionBtn(pal, `arm-cfm-yes-${key}`, "确认执行", isDel ? "danger" : "green", false, (cx) => this.runAction(cx, this.confirmAct)))
      .child(this.renderActionBtn(pal, `arm-cfm-no-${key}`, "取消", "normal", false, (cx) => { this.confirmAct = null; cx.notify(); }));
  }

  renderAgentToggle(pal, id, agentName, hasIt, clickable, disabled, onClick, mcp = false, tipText = "") {
    const tip = mcp ? (hasIt ? "仅解除 " + agentName + " 的关联" : "关联到 " + agentName) : clickable
      ? (hasIt ? `已接入 ${agentName}，点击解除接入（仅断开链接，不删原件）` : `未接入 ${agentName}，点击立即接入`)
      : (hasIt ? `${agentName} 独有（设为全员共享后可按 Agent 开关）` : `未接入 ${agentName}`);
    return div().id(id).px(6).h(20).flex().items_center().rounded(3)
      .when(clickable, (el) => el.cursor_pointer().hover((s) => s.opacity(0.82)))
      // 点不了的（没进共享）：虚线框 + 变淡，悬停说明原因。
      .when(!clickable && !mcp, (el) => el.cursor_not_allowed().border_dashed().opacity(0.55))
      .border_1().border_color(hasIt ? "#8fd19e" : pal.borderSoft)
      .bg(hasIt ? (pal.dark ? "#1b3a24" : "#e6f9ec") : pal.secTop)
      .text_size(10.5).font_semibold()
      .text_color(hasIt ? "#1f7a34" : pal.headSub)
      .when(disabled, (el) => el.opacity(0.45))
      .tooltip(tipText || tip)
      .on_click((_e, cx) => { if (clickable && !disabled) onClick(cx); })
      .child(hasIt ? `✓ ${agentName}` : `+ ${agentName}`);
  }

  askMcp(cx, m, agent) {
    if (this.busyKey || this.loading || this.confirmAct || !m.revision || this.data.mcpErrors?.length) return;
    const owners = m.configuredAgents;
    const enable = !!agent && !m.agents.includes(agent);
    const sources = enable && !owners.includes(agent) ? owners : [];
    const blocked = m.privateAgents || [];
    this.confirmAct = { kind: agent ? "mcp-toggle" : "mcp-delete", name: m.name,
      title: m.title || m.name, rev: m.revision, owners, agent, enable, sources, blocked,
      source: sources.find(a => !blocked.includes(a)) || sources[0] };
    cx.notify();
  }

  renderMcpDialog(pal, act) {
    const del = act.kind === "mcp-delete";
    const primary = del ? "全部删除" : act.enable ? "确认关联" : "解除关联";
    const label = del ? "删除整个 MCP？" : (act.enable ? "关联到 " : "解除关联 · ") + act.agent + "？";
    const blocked = act.source && act.blocked.includes(act.source);
    const hint = del ? "移除 " + act.owners.join("、") + " 中的全部同名配置，包括已停用项。不会卸载软件。"
      : !act.enable ? "只解除 " + act.agent + "，其他 Agent 不变。以后可重新关联。"
      : act.source ? "沿用 " + act.source + " 的连接配置。目标 Agent 下次启动时可能运行该服务。"
      : "重新启用 " + act.agent + " 已有的配置。";
    return v_flex().size_full().items_center().justify_center().bg(pal.chatBg)
      .child(v_flex().w(420).p(18).gap(12).rounded(8).bg(pal.msgBg).border_1().border_color(pal.barBorder)
        .child(div().text_size(15).font_bold().text_color(del ? "#dc4343" : pal.text).child(label))
        .child(div().text_size(13).font_semibold().text_color(pal.text).child(act.title === act.name ? act.name : act.title + " · " + act.name))
        .when(act.sources.length > 1, e => e.child(h_flex().gap(5).flex_wrap().items_center()
          .child(div().text_size(12).text_color(pal.headSub).child("配置来源"))
          .children(act.sources.map(a => this.renderChip(pal, "arm-source-"+a, a, act.source === a,
            (_e,cx) => { act.source = a; cx.notify(); })))))
        .child(div().text_size(12).text_color(pal.headSub).child(blocked ? "来源包含凭据，请在目标端单独配置，或换一个来源。" : hint))
        .child(h_flex().w_full().gap(8).items_center()
          .child(div().flex_1())
          .child(this.renderActionBtn(pal,"arm-cfm-no","取消","normal",false,cx => { this.confirmAct=null; cx.notify(); }))
          .child(this.renderActionBtn(pal,"arm-cfm-yes",primary,del || !act.enable ? "danger" : "green",
            !!blocked || !!this.busyKey, cx => { if (this.confirmAct === act) this.runAction(cx,act); }))));
  }

  render() {
    const pal = shared("hualun.qqPalette") ?? DEFAULT_PAL;
    if (this.confirmAct?.kind?.startsWith("mcp-")) return this.renderMcpDialog(pal,this.confirmAct);
    const sum = this.data.summary || {};
    const agents = this.data.agents || [];
    const q = (this.searchIn.value() || "").trim().toLowerCase();

    const counts = agentCounts(this.data.skills, agents);
    const skills = sortForAgent((this.data.skills || []).filter((s) => {
      if (this.scopeFilter !== "all" && s.scope !== this.scopeFilter) return false;
      if (this.agentFilter !== "all" && !(s.presentAgents || []).includes(this.agentFilter)) return false;
      if (q && !matchQuery(q, s.name, s.title, s.desc)) return false;
      return true;
    }), this.agentFilter);
    // Skill 的确认条出现在所点那一行下面；只有那一行不在当前列表里时才放到顶部。
    const inlineConfirm = this.tab === "skills" && /^skill-/.test(this.confirmAct?.kind || "") &&
      skills.some((s) => s.name === this.confirmAct.name);

    const mcps = (this.data.mcps || []).filter((m) => {
      if (q && !matchQuery(q, m.name, m.title, m.detail)) return false;
      return true;
    });

    const tools = (this.data.tools || []).filter((t) => {
      if (this.onlyLinkedTools && !t.relatedSkill) return false;
      if (q && !matchQuery(q, t.name, t.usage, t.relatedSkill)) return false;
      return true;
    });

    const candidates = (this.data.candidates || []).filter((c) => {
      if (q && !matchQuery(q, c.title, c.name, c.category, c.desc)) return false;
      return true;
    });

    const isDelConfirm = this.confirmAct?.kind === "skill-delete" || this.confirmAct?.kind === "mcp-delete" || this.confirmAct?.kind === "candidate-delete";

    return v_flex().size_full().bg(pal.chatBg).border_1().border_color(pal.barBorder).rounded(6).overflow_hidden()
      .on_mouse_up("left", (_e, cx) => {
        if (this.draggingSkill) {
          this.draggingSkill = null;
          this.dropHover = false;
          cx.notify();
        }
      })
      // Title bar (unified Steward Hub tabs)
      .child(gloss(h_flex().w_full().h(36).px(10).gap(6).items_center(), pal.barTop, pal.barBot, 36)
        .border_b(1).border_color(pal.barBorder)
        .child(div().relative().text_size(12.5).font_bold().text_color("#ffffff").mr(4).child("🧰 管家"))
        .child(div().id("hub-t-bg").relative().px(6).h(24).flex().items_center().rounded(4).cursor_pointer()
          .bg(pal.primaryDark).text_size(11.5).text_color("#e6f2ff").hover((s) => s.opacity(0.88))
          .on_click(() => {
            const cur = this.overlayId ?? props()?.overlay;
            if (cur) closeOverlay(cur);
            const id = openOverlay({ mod: "hualun-bg", kind: "dialog", key: "hualun-hub", width: 840, height: 0.84 });
            setShared("hualun.hubOverlayId", id);
          })
          .child("⏰ 后台"))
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
        .child(div().id("hub-t-arm").relative().px(6).h(24).flex().items_center().rounded(4)
          .bg("#ffffff").text_size(11.5).font_bold().text_color(pal.primaryDark).child("⚔️ 武器库"))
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
        .child(div().id("arm-refresh").relative().px(8).h(22).flex().items_center().rounded(3).cursor_pointer()
          .bg(pal.btnTop).border_1().border_color(pal.btnBorder).text_size(11.5).text_color(pal.btnText)
          .hover((s) => s.opacity(0.85))
          .on_click((_e, cx) => this.refresh(cx))
          .child(this.loading ? "…" : "🔄"))
        .child(div().id("arm-close").relative().px(8).h(22).flex().items_center().rounded(3).cursor_pointer()
          .bg(pal.btnTop).border_1().border_color(pal.btnBorder).text_size(11.5).text_color(pal.btnText)
          .hover((s) => s.opacity(0.85))
          .on_click(() => closeOverlay(this.overlayId ?? props()?.overlay))
          .child("✕")))
      // Main tabs + search bar
      .child(h_flex().w_full().px(10).py(6).gap(6).items_center().bg(pal.secTop).border_b(1).border_color(pal.borderSoft)
        .child(this.renderChip(pal, "arm-t-skills", `🧩 Skills (${sum.skillTotal ?? 0})`, this.tab === "skills", (_e, cx) => { this.tab = "skills"; cx.notify(); }))
        .child(this.renderChip(pal, "arm-t-cand", `🌟 候选 (${sum.candidateTotal ?? 0})`, this.tab === "candidates", (_e, cx) => { this.tab = "candidates"; cx.notify(); }))
        .child(this.renderChip(pal, "arm-t-mcps", `🔌 MCP (${sum.mcpTotal ?? 0})`, this.tab === "mcps", (_e, cx) => { this.tab = "mcps"; cx.notify(); }))
        .child(this.renderChip(pal, "arm-t-tools", `🛠 本地工具 (${sum.toolTotal ?? 0})`, this.tab === "tools", (_e, cx) => { this.tab = "tools"; cx.notify(); }))
        .child(div().flex_1())
        .child(div().w(190).h(24).px(6).flex().items_center().rounded(3).bg(pal.msgBg).border_1().border_color(pal.border)
          .child(Input.new(this.searchIn).w_full().text_size(11.5).text_color(pal.text))))
      // Skill sub-filters + drag-to-share drop zone
      .when(this.tab === "skills", (el) => el.child(v_flex().w_full().bg(pal.msgBg).border_b(1).border_color(pal.borderSoft)
        .child(h_flex().w_full().px(10).py(5).gap(5).flex_wrap().items_center()
          .child(this.renderChip(pal, "arm-s-all", "全部", this.scopeFilter === "all", (_e, cx) => { this.scopeFilter = "all"; cx.notify(); }))
          .child(this.renderChip(pal, "arm-s-full", `全员共享 (${sum.skillAllShared ?? 0})`, this.scopeFilter === "all_shared", (_e, cx) => { this.scopeFilter = "all_shared"; cx.notify(); }))
          .child(this.renderChip(pal, "arm-s-part", `部分共享 (${sum.skillPartial ?? 0})`, this.scopeFilter === "partial_shared", (_e, cx) => { this.scopeFilter = "partial_shared"; cx.notify(); }))
          .child(this.renderChip(pal, "arm-s-excl", `单家独有 (${sum.skillExclusive ?? 0})`, this.scopeFilter === "exclusive", (_e, cx) => { this.scopeFilter = "exclusive"; cx.notify(); }))
          .child(div().w(1).h(14).bg(pal.borderSoft).mx(2))
          .child(this.renderChip(pal, "arm-a-all", "全部 Agent", this.agentFilter === "all", (_e, cx) => { this.agentFilter = "all"; cx.notify(); }))
          .children(agents.map((ag) => this.renderChip(pal, `arm-a-${ag}`, `${ag} (${counts[ag] ?? 0})`, this.agentFilter === ag, (_e, cx) => { this.agentFilter = ag; cx.notify(); }))))
        // Drag-to-share drop zone (only shown while dragging to keep UI airy)
        .when(Boolean(this.draggingSkill), (z) => z.child(div().id("arm-drop-zone").mx(10).mb(6).px(10).h(34).flex().items_center().justify_center().rounded(4)
          .border_1().border_color(this.dropHover ? "#1f7a34" : "#5cb85c")
          .bg(this.dropHover ? "#d4f7dc" : "#eefdf1")
          .text_size(11.5).font_semibold().text_color("#1f7a34")
          .on_mouse_move((_e, cx) => { if (this.draggingSkill && !this.dropHover) { this.dropHover = true; cx.notify(); } })
          .on_mouse_up("left", (_e, cx) => {
            if (this.draggingSkill) {
              const ds = this.draggingSkill;
              this.draggingSkill = null;
              this.dropHover = false;
              cx.stop_propagation();
              this.confirmAct = { kind: "skill-share", name: ds.name, agent: ds.agent, label: `把 ${ds.agent} 独有的「${ds.name}」转为全员共享并同步给各 Agent？` };
              cx.notify();
            }
          })
          .child(`📦 松开鼠标：立即把「${this.draggingSkill.name}」转为全员共享`)))))
      // Tools sub-filter
      .when(this.tab === "tools", (el) => el.child(h_flex().w_full().px(10).py(5).gap(6).items_center().bg(pal.msgBg).border_b(1).border_color(pal.borderSoft)
        .child(this.renderChip(pal, "arm-tl-linked", `已关联 Skill (${sum.toolLinked ?? 0})`, this.onlyLinkedTools, (_e, cx) => { this.onlyLinkedTools = true; cx.notify(); }))
        .child(this.renderChip(pal, "arm-tl-all", `全部本地工具 (${sum.toolTotal ?? 0})`, !this.onlyLinkedTools, (_e, cx) => { this.onlyLinkedTools = false; cx.notify(); }))
        .child(div().flex_1())
        .child(div().text_size(11).text_color(pal.headSub).child("点击绿色/灰色 Agent 徽章即可手动加入或移出共享名单"))))
      // Confirmation banner（Skill 行的确认条在行内显示）
      .when(Boolean(this.confirmAct) && !inlineConfirm, (el) => el.child(this.renderConfirm(pal, isDelConfirm, "top").border_b(1)))
      // Error banner
      .when(Boolean(this.error), (el) => el.child(div().w_full().px(12).py(8).bg("#fff1f0").border_b(1).border_color("#ffa39e")
        .text_size(12).text_color("#cf1322").child(this.error)))
      // Scrollable list body
      .child(v_flex().id("arm-body").flex_1().min_h(0).overflow_y_scroll().p(10).gap(6)
        // 1. Skills list
        .when(this.tab === "skills", (el) => el
          .when(skills.length === 0, (b) => b.child(div().p(12).rounded(4).bg(pal.msgBg).border_1().border_color(pal.borderSoft)
            .text_size(11.5).text_color(pal.headSub).child(this.loading ? "正在扫描武器库…" : "没有匹配的 Skill")))
          .children(skills.map((s, i) => {
            const sm = SCOPE_META[s.scope] || SCOPE_META.exclusive;
            const busy = this.busyKey === s.name;
            const isDraggingThis = this.draggingSkill?.name === s.name;
            const firstExclAgent = (s.exclusiveAgents || [])[0] || "";
            const row = h_flex().id(`arm-sk-${i}`).w_full().px(9).py(7).gap(8).items_center().rounded(4)
              .bg(isDraggingThis ? "#eefdf1" : pal.msgBg)
              .border_1().border_color(isDraggingThis ? "#5cb85c" : pal.borderSoft)
              .when(s.scope === "exclusive" && Boolean(firstExclAgent), (row) => row.child(
                div().id(`arm-drag-${i}`).px(5).h(22).flex().items_center().rounded(3).cursor_pointer()
                  .bg(pal.secTop).border_1().border_color(pal.borderSoft).text_size(11).text_color(pal.headSub)
                  .tooltip("按住拖到上方绿色共享框，即可转为全员共享")
                  .on_mouse_down("left", (_e, cx) => {
                    cx.stop_propagation();
                    this.draggingSkill = { name: s.name, agent: firstExclAgent };
                    this.dropHover = false;
                    cx.notify();
                  })
                  .child("⠿")
              ))
              .child(div().flex_none().px(5).py(1).rounded(3).bg(sm.bg).border_1().border_color(sm.bd)
                .text_size(10.5).font_semibold().text_color(sm.fg).child(sm.label))
              .child(v_flex().flex_1().min_w(0).gap(4)
                .child(h_flex().gap(6).items_center().flex_wrap()
                  .child(div().flex_none().text_size(12.5).font_semibold().text_color(pal.text).child(s.title || s.name))
                  .when(Boolean(s.title && s.title !== s.name), (t) => t.child(div().flex_none().px(5).py(1).rounded(3).bg(pal.secTop).text_size(10).text_color(pal.headSub).child(s.name))))
                .when(Boolean(s.desc), (t) => t.child(div().text_size(11).text_color(pal.headSub).truncate().child(s.desc)))
                .child(h_flex().gap(4).flex_wrap().items_center()
                  .children(agents.map((ag) => {
                    const hasIt = (s.presentAgents || []).includes(ag);
                    const clickable = s.inShared;
                    return this.renderAgentToggle(pal, `arm-at-${i}-${ag}`, ag, hasIt, clickable, busy, (cx) => {
                      if (hasIt) {
                        const title = s.title || s.name;
                        this.confirmAct = {
                          kind: "skill-toggle",
                          name: s.name,
                          agent: ag,
                          enable: false,
                          busyKey: s.name,
                          label: `确认解除 ${ag} 对「${title}」的接入？（仅断开链接，不删原件，随时可点 + ${ag} 恢复）`,
                        };
                        cx.notify();
                      } else {
                        this.runAction(cx, { kind: "skill-toggle", name: s.name, agent: ag, enable: true, busyKey: s.name });
                      }
                    }, false, agentToggleTip(s, ag, hasIt));
                  }))))
              .child(this.renderActionBtn(pal, `arm-ins-${i}`, "📎 用这个", "normal", busy, () => {
                const label = s.title && s.title !== s.name ? `「${s.title}」（${s.name}）` : `「${s.name}」`;
                this.insertToChat(`请使用 Skill ${label} 来处理：`);
              }).tooltip("把这条 Skill 直接插进当前聊天框"))
              .when(s.scope === "exclusive" && Boolean(firstExclAgent), (t) => t.child(
                this.renderActionBtn(pal, `arm-prom-${i}`, busy ? "…" : "↗ 设为共享", "green", busy, (cx) => {
                  this.confirmAct = { kind: "skill-share", name: s.name, agent: firstExclAgent, label: `把 ${firstExclAgent} 独有的「${s.name}」转为全员共享并同步给各 Agent？` };
                  cx.notify();
                })
              ))
              .when(s.name !== "skill-share", (t) => t.child(
                this.renderActionBtn(pal, `arm-sdel-${i}`, "🗑", "danger", busy, (cx) => {
                  if (s.inShared) {
                    this.confirmAct = { kind: "skill-delete", name: s.name, scope: "shared", label: deleteLabel(s) };
                  } else {
                    this.confirmAct = { kind: "skill-delete", name: s.name, scope: "agent", agent: firstExclAgent, label: deleteLabel(s) };
                  }
                  cx.notify();
                }).tooltip("安全删除（移进废纸篓）")
              ));
            if (!(inlineConfirm && this.confirmAct?.name === s.name)) return row;
            return v_flex().id(`arm-skw-${i}`).w_full().gap(0).child(row)
              .child(this.renderConfirm(pal, isDelConfirm, `row-${i}`).rounded(4).border_1());
          })))
        // 1.5 Candidate Skills list
        .when(this.tab === "candidates", (el) => el
          .when(candidates.length === 0, (b) => b.child(div().p(12).rounded(4).bg(pal.msgBg).border_1().border_color(pal.borderSoft)
            .text_size(11.5).text_color(pal.headSub).child(this.loading ? "正在扫描候选 Skill…" : "没有匹配的候选 Skill")))
          .children(candidates.map((c, i) => {
            const busy = this.busyKey === c.path;
            return h_flex().id(`arm-cd-${i}`).w_full().px(9).py(7).gap(8).items_center().rounded(4)
              .bg(pal.msgBg).border_1().border_color(pal.borderSoft)
              .child(div().flex_none().px(5).py(1).rounded(3).bg("#fff7e6").border_1().border_color("#f0c986")
                .text_size(10.5).font_semibold().text_color("#a85d00").child(c.category))
              .child(v_flex().flex_1().min_w(0).gap(3)
                .child(div().text_size(12.5).font_semibold().text_color(pal.text).child(c.title))
                .when(Boolean(c.desc), (t) => t.child(div().text_size(11).text_color(pal.headSub).truncate().child(c.desc))))
              .child(this.renderActionBtn(pal, `arm-cins-${i}`, "📎 聊聊", "normal", busy, () => {
                this.insertToChat(`帮我看看这个候选 Skill：${c.title}（${c.path}）`);
              }).tooltip("把这个候选 Skill 插进聊天框"))
              .child(this.renderActionBtn(pal, `arm-copen-${i}`, "📄 查看", "normal", busy, () => {
                exec("open", [c.path]).catch(() => {});
              }))
              .child(this.renderActionBtn(pal, `arm-cdel-${i}`, "🗑", "danger", busy, (cx) => {
                this.confirmAct = { kind: "candidate-delete", name: c.title, path: c.path, busyKey: c.path, label: `确认把候选 Skill「${c.title}」移进废纸篓？` };
                cx.notify();
              }));
          })))
        // 2. MCP list
        .when(this.tab === "mcps", (el) => el
          .when(!!this.data.mcpErrors?.length, b => b.child(div().p(10).text_size(12).text_color("#c44").child((this.data.mcpErrors || []).join(" "))))
          .when(mcps.length === 0, (b) => b.child(div().p(12).rounded(4).bg(pal.msgBg).border_1().border_color(pal.borderSoft)
            .text_size(11.5).text_color(pal.headSub).child(this.loading ? "正在扫描 MCP…" : "没有匹配的 MCP")))
          .children(mcps.map((m, i) => {
            const busy = !!this.busyKey || this.loading || !m.revision || !!this.data.mcpErrors?.length;
            const editable = m.editableAgents || [];
            return h_flex().id(`arm-mcp-${i}`).w_full().px(9).py(7).gap(8).items_center().rounded(4)
              .bg(pal.msgBg).border_1().border_color(pal.borderSoft)
              .child(div().flex_none().px(5).py(1).rounded(3).bg(pal.navBg).text_size(10.5).font_semibold().text_color(pal.navText).child("MCP"))
              .child(v_flex().flex_1().min_w(0).gap(4)
                .child(h_flex().gap(6).items_center().flex_wrap()
                  .child(div().flex_none().text_size(12.5).font_semibold().text_color(pal.text).child(m.title || m.name))
                  .when(Boolean(m.title && m.title !== m.name), (t) => t.child(div().flex_none().px(5).py(1).rounded(3).bg(pal.secTop).text_size(10).text_color(pal.headSub).child(m.name))))
                .when(Boolean(m.detail), (t) => t.child(div().text_size(11).text_color(pal.headSub).truncate().child(m.detail)))
                .child(h_flex().gap(4).flex_wrap().items_center()
                  .children(editable.map(ag =>
                    this.renderAgentToggle(pal, `arm-ma-${i}-${ag}`, ag, m.agents.includes(ag),
                      true, busy, cx => this.askMcp(cx,m,ag), true)))))
              .child(this.renderActionBtn(pal, `arm-mdel-${i}`, "🗑", "danger", busy,
                cx => this.askMcp(cx,m,null)).tooltip("删除此 MCP 在所有 Agent 的配置"));
          })))
        // 3. Local Tools list
        .when(this.tab === "tools", (el) => el
          .when(tools.length === 0, (b) => b.child(div().p(12).rounded(4).bg(pal.msgBg).border_1().border_color(pal.borderSoft)
            .text_size(11.5).text_color(pal.headSub).child(this.loading ? "正在扫描本地工具…" : "没有匹配的本地工具")))
          .children(tools.map((t, i) => {
            const busy = this.busyKey === t.relatedSkill;
            return h_flex().id(`arm-tl-${i}`).w_full().px(9).py(7).gap(8).items_center().rounded(4)
              .bg(pal.msgBg).border_1().border_color(pal.borderSoft)
              .child(v_flex().flex_1().min_w(0).gap(4)
                .child(h_flex().gap(6).items_center().flex_wrap()
                  .child(div().text_size(12).font_semibold().text_color(pal.text).child(t.name))
                  .when(Boolean(t.relatedSkill), (b) => b.child(div().px(5).py(1).rounded(3)
                    .bg(pal.dark ? "#2c2440" : "#f3edff").border_1().border_color(pal.dark ? "#54427a" : "#d9c6f7")
                    .text_size(10.5).font_semibold().text_color(pal.dark ? "#d3bfff" : "#5b2c83")
                    .child(t.relatedSkillTitle && t.relatedSkillTitle !== t.relatedSkill
                      ? `关联：${t.relatedSkillTitle} (${t.relatedSkill})`
                      : `关联：${t.relatedSkill}`))))
                .child(div().text_size(11).text_color(pal.headSub).truncate().child(t.usage))
                .when(Boolean(t.relatedSkill), (b) => b.child(h_flex().gap(4).flex_wrap().items_center()
                  .children(agents.map((ag) => {
                    const hasIt = (t.presentAgents || []).includes(ag);
                    return this.renderAgentToggle(pal, `arm-ta-${i}-${ag}`, ag, hasIt, t.skillInShared, busy, (cx) => {
                      this.runAction(cx, { kind: "skill-toggle", name: t.relatedSkill, agent: ag, enable: !hasIt, busyKey: t.relatedSkill });
                    });
                  })))))
              .child(this.renderActionBtn(pal, `arm-tins-${i}`, "📎 用这个", "normal", busy, () => {
                const skHint = t.relatedSkill ? `（对应 Skill：${t.relatedSkill}）` : "";
                this.insertToChat(`请使用本地工具「${t.name}」${skHint} 来处理：`);
              }).tooltip("把这个本地工具直接插进当前聊天框"));
          }))));
  }
}
