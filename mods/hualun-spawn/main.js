// 花伦：给选中的对话开一个子代理（可选角色），或请选中的对话帮你建一个角色。
// 角色 = ~/.config/herdr-core/templates/<名字>.md（hc 的模板）。子代理挂在父对话下面，做完用 hc send 回报父对话。
import { View, div } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea } from "gpui-base";
import { exec, props, closeOverlay, theme, agents, notify, checking, home, readTextFile, shared } from "herdr";
// 数据文件夹：先看指针 ~/.config/herdr-app/hualun-qq2007.json 里的 dataDir，没有就用旧位置 ~/.claude/herdr-quota。
// DATA 先给旧位置，指针读到后改掉；一启动就要读数据的地方先 await DATA_READY。
let DATA = `${home()}/.claude/herdr-quota`;
const DATA_READY = readTextFile(`${home()}/.config/herdr-app/hualun-qq2007.json`).then((x) => {
  try { let d = JSON.parse(x || "{}").dataDir; if (typeof d === "string" && d.startsWith("~/")) d = home() + d.slice(1); if (typeof d === "string" && (d.startsWith("/") || /^[A-Za-z]:[\\/]/.test(d))) DATA = d.replace(/[\/]+$/, "") || d; } catch {}
  return DATA;
}).catch(() => DATA);
const dread = (rel) => DATA_READY.then((d) => readTextFile(`${d}/${rel}`));
// 个人设置：<数据文件夹>/personal.json（只在本机，install.sh / uninstall.sh 都不碰），字段见 templates/personal.example.json；没有就全用默认。
let PERSONAL = {};
const PERSONAL_READY = dread("personal.json").then((x) => {
  try { const p = JSON.parse(x || "{}"); if (p && typeof p === "object" && !Array.isArray(p)) PERSONAL = p; } catch {}
  return PERSONAL;
}).catch(() => PERSONAL);

const NONE = "";
// 子代理能用的大模型：从 <数据文件夹>/models.json 生成（只列用户实际装了的）。
// 本地模型（ollama）不能执行 hc send 回报，不列。
const SPAWNABLE = new Set(["claude", "deepseek", "gemini", "codex", "pi", "codebuddy", "doubao"]);
function modelOptions(cfg) {
  const out = [];
  for (const pv of cfg?.providers ?? []) {
    if (!SPAWNABLE.has(pv.id)) continue;
    const catalog = pv.id === "codex" ? shared("hualun.codexPicker")?.models : null;
    const ms = catalog?.length ? catalog : Array.isArray(pv.models) && pv.models.length ? pv.models : [{ id: pv.defaultModel ?? "", label: "默认" }];
    for (const m of ms) {
      const label = ms.length > 1 ? `${pv.label ?? pv.id} ${m.label ?? m.id}` : (pv.label ?? pv.id);
      out.push({ key: `${pv.id}:${m.id ?? ""}`, label, pv, sub: m.id ?? "", levels: m.levels, preferred: m.preferred });
    }
  }
  return out;
}

// hc 报错翻成人话（原文英文 JSON 不糊给用户看）。
const hcErr = (raw) => {
  const s = typeof raw === "string" ? raw : JSON.stringify(raw ?? "");
  if (/blocked|answer its dialog|refused/i.test(s)) return "它正等你在卡片里拍板，先点卡片";
  if (/not_found|no terminal|exited|finished|not live|lost/i.test(s)) return "这个对话已经关了";
  if (/name_taken/i.test(s)) return "名字撞了，再点一次「派出去」";
  if (/template|unknown/i.test(s)) return "这个角色模板读不出来，换一个或选「不用角色」";
  return "没派出去，去终端看看";
};

// 交给对话去建角色时附带的规范：角色要写清的几件事，以及文件放哪、什么格式。
const ROLE_SPEC = `请帮我新建一个子代理角色。我的想法：
「{ask}」

做法：
1. 有不清楚的先问我；能指向我现有的 Skill 就指向，不要把 Skill 内容重抄一遍。
2. 角色文件写清：负责什么／不做什么、按什么标准、开工需要拿到什么、交付什么（长结果写文件）、什么算做完、能否改文件和联网。回报方式开子代理时会自动补上，不用写。
3. 格式（Herdr 模板）：
---
name: <名字>
description: <一句话说明>
command: <管家当前可用的模型启动命令，先用 herdr-model-switch resolve 确认，不写死已暂停的模型>
---
<正文>
4. 先把全文给我看，我同意后再保存到 ~/.config/herdr-core/templates/<名字>.md，然后用 hc templates 确认能列出来。`;

export default class Spawn extends View {
  init(_props, cx) {
    this.view = "spawn";
    this.roles = [];
    this.role = NONE;
    this.models = [];
    this.model = "";   // modelOptions 的 key
    this.loadModels(cx);
    this.busy = false;
    this.error = "";
    this.task = TextareaState.new({ placeholder: "让它去做什么？例：查一下 Gemini 5 的定价，写进 定价.md" });
    this.task.set_auto_grow(4, 10);
    this.ask = TextareaState.new({ placeholder: "想要什么样的角色，说一句就行" });
    this.ask.set_auto_grow(3, 8);
    this.handle = cx.focus_handle();
    this.task.focus();
    cx.timer.after(400, () => this.task.focus());
    this.loadRoles(cx);
  }

  loadModels(cx) {
    cx.spawn(async (cx) => {
      let cfg = null;
      try { const raw = await dread(`models.json`); cfg = raw ? JSON.parse(raw) : null; } catch { cfg = null; }
      this.models = modelOptions(cfg);
      const dp = (cfg?.providers ?? []).find((x) => x.id === cfg?.defaultProvider);
      // 个人设置 spawn.defaultKey（如 "claude:sonnet"）对得上就默认选它，否则跟 models.json 的默认大模型
      const mine = String((await PERSONAL_READY).spawn?.defaultKey ?? "");
      const pick = this.models.find((o) => mine && o.key === mine) ?? this.models.find((o) => dp && o.pv.id === dp.id && o.sub === (dp.defaultModel ?? "")) ?? this.models.find((o) => dp && o.pv.id === dp.id) ?? this.models[0];
      this.model = pick?.key ?? "";
      cx.notify();
    });
  }

  loadRoles(cx) {
    cx.spawn(async (cx) => {
      try {
        const r = await exec("hc", ["templates", "--json"]);
        this.roles = JSON.parse(r.stdout).templates ?? [];
      } catch { this.roles = []; }
      cx.notify();
    });
  }

  parent() {
    const p = props() ?? {};
    return agents().find((a) => a.address === p.parent) ?? null;
  }

  close() { closeOverlay(props().overlay); }

  start(cx) {
    const p = props() ?? {};
    const task = this.task.value().trim();
    if (!p.parent) { this.error = "先在左边选中一个对话"; return cx.notify(); }
    if (!task) { this.error = "先写上要它做什么"; this.task.focus(); return cx.notify(); }
    if (checking() || this.busy) return;
    const role = this.role, model = this.model;
    this.busy = true;
    this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const tail = `\n\n（你是 ${p.parent} 派出的子代理。不要再开子代理。做完或卡住时用 hc send ${p.parent} "结果或卡点" 回报；内容长就写进文件，只发路径。）`;
        let opt = this.models.find((o) => o.key === model);
        const r0 = await exec(home()+"/.local/bin/herdr-model-switch", ["status"]).catch(() => null);
        let state;
        try { state = JSON.parse(r0?.stdout || "{}"); } catch { state = {}; }
        const routes = state?.routes;
        if (r0?.code !== 0 || !routes || typeof routes !== "object" || Array.isArray(routes) || !Array.isArray(state.available))
          throw Error("无法核实管家模型状态，未派发");
        if (role && Object.keys(routes).length) throw Error("角色模板可能指定已暂停模型，请直接选模型");
        const target = routes[opt?.pv?.id];
        if (target === "ollama") throw Error("本地模型不能回传子任务结果，请用普通单聊");
        if (target && (!state.available.includes(target) || routes[target])) throw Error("管家接替模型不可用，未派发");
        if (target) opt = this.models.find((o) => o.pv.id === target && o.sub === o.pv.defaultModel) ?? this.models.find((o) => o.pv.id === target);
        if (!role && !opt) throw Error("未找到可用的子代理模型，未派发");
        const pid = role ? "" : opt.pv.id;
        const slug = pid && pid !== "claude" ? pid : /^[a-z0-9_-]+$/.test(role) ? role.slice(0, 24) : "sub";
        const name = `${slug}-${Math.random().toString(36).slice(2, 6)}`;
        const base = ["run", "--bg", "--json", "--parent", p.parent, "--name", name];
        if (p.cwd) base.push("--cwd", p.cwd);
        // Gemini / Codex：回报要求放最前面，口吻像用户本人，不提子代理/派出。
        const gHead = `做完以后一定在终端执行 hc send ${p.parent} "你的回答"，把回答发给我，只在屏幕上说我收不到；内容长就写进文件，只发路径。任务：`;
        let cmd;
        if (role) cmd = [role, task + tail];
        else if (pid === "gemini") {
          const lv = opt.pv.defaultLevel ?? "";
          const full = opt.sub ? (lv && !/-(low|medium|high|xhigh)$/.test(opt.sub) ? `${opt.sub}-${lv}` : opt.sub) : "";
          cmd = ["agy", ...(full ? ["--model", full] : []), "-i", gHead + task];
        } else if (pid === "codex") {
          base.push("--keep", "--label", "qq.nick=Codex 子对话", "--");
          const wanted = opt.pv.defaultLevel;
          const lv = !opt.levels?.length || opt.levels.includes(wanted) ? wanted
            : opt.levels.includes(opt.preferred) ? opt.preferred : opt.levels[0];
          cmd = ["codex", "--no-daemon", "-c", "notice.hide_rate_limit_model_nudge=true", ...(opt.sub ? ["--model", opt.sub] : []),
            ...(lv ? ["-c", `model_reasoning_effort="${lv}"`] : []), task + tail];
        }
        else if (pid === "pi") cmd = ["pi", ...(opt.sub ? ["--model", opt.sub] : []), gHead + task];
        else if (pid === "codebuddy" || pid === "doubao") cmd = [pid, ...(opt.sub ? ["--model", opt.sub] : []), gHead + task];
        else if (pid === "claude" || pid === "deepseek") cmd = [pid === "deepseek" ? "deepseek-code" : "claude", ...(opt.sub ? ["--model", opt.sub] : []), task + tail];
        else throw Error("不支持这个模型，未派发");
        const args = [...base, ...cmd];
        const r = await exec("hc", args, { timeout: 90000 });
        let out = {};
        try { out = JSON.parse(r.stdout || "{}"); } catch {}
        if (r.code !== 0 || out.error) throw new Error(hcErr(out.error || r.stderr || r.stdout));
        if (!out.address) throw new Error("未确认子对话已启动，请先查看会话列表，不要重复派单");
        if (out.first_message && out.first_message.sent === false) {
          notify({ title: "子代理已开，但任务没发出去", body: `去终端（${out.address}）里看看，必要时手动把任务贴进去`, level: "warning" });
        } else {
          notify({ title: "子代理已开", body: `${role || opt?.label || ""} · ${out.address}` });
        }
        this.close();
      } catch (e) {
        this.busy = false;
        const m = String(e?.message ?? e);
        this.error = /^[\u4e00-\u9fff]/.test(m) ? m.slice(0, 200) : "没派出去，去终端看看";   // 中文的是 hcErr 翻好的人话，英文原文（超时等）不显示
        cx.notify();
      }
    });
  }

  // 把想法连同角色规范发给选中的对话，由它起草、问清、给你过目后保存。
  askRole(cx) {
    const p = props() ?? {};
    const ask = this.ask.value().trim();
    if (!p.parent) { this.error = "先在左边选中一个对话"; return cx.notify(); }
    if (!ask) { this.error = "说一句想要什么角色"; return cx.notify(); }
    if (checking()) return;
    this.busy = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await exec("hc", ["send", p.parent, ROLE_SPEC.replace("{ask}", ask)], { timeout: 90000 });
        if (r.code !== 0) throw new Error(hcErr(r.stderr || r.stdout));
        notify({ title: "已交给对话去建角色", body: this.parent()?.space_name ?? p.parent });
        this.close();
      } catch (e) {
        this.busy = false;
        const m = String(e?.message ?? e);
        this.error = /^[\u4e00-\u9fff]/.test(m) ? m.slice(0, 200) : "没派出去，去终端看看";   // 中文的是 hcErr 翻好的人话，英文原文（超时等）不显示
        cx.notify();
      }
    });
  }

  key(e, cx) {
    if (e.key !== "escape") return;
    cx.stop_propagation();
    if (this.view === "role") { this.view = "spawn"; this.error = ""; cx.notify(); }
    else this.close();
  }

  render(cx) {
    const t = theme();
    const chip = (id, text, on, action, tip) => h_flex().id(id).h(28).px(11).items_center().rounded(7)
      .border_1().border_color(on ? t.accent : t.input).bg(on ? t.selected : t.raised)
      .text_size(12.5).text_color(on ? t.foreground : t.muted).cursor_pointer()
      .hover((s) => s.text_color(t.foreground))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click(action).child(text);
    const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .when(this.busy, (el) => el.opacity(0.5))
      .hover((s) => s.opacity(0.88)).on_click(action).child(text);
    const field = (el) => el.px(10).py(6).rounded(9).border_1().border_color(t.input).bg(t.background).text_size(12.8).text_color(t.foreground);
    const set = (fn) => (_e, cx) => { fn(); this.error = ""; cx.notify(); };
    const parent = this.parent();
    const to = parent ? ` → ${parent.space_name || parent.address}` : "";
    const head = (title) => h_flex().items_center().pb(14)
      .child(div().flex_1().min_w(0).truncate().text_size(15).font_semibold().child(title))
      .child(div().text_size(11).text_color(t.dim).child("Esc"));
    const err = () => div().pt(8).text_size(11.5).text_color(t.blocked).child(this.error);

    if (this.view === "role") {
      return v_flex().id("hs-role").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
        .w_full().p(18).gap(10).bg(t.popover).text_color(t.foreground)
        .child(head(`新建角色${to}`))
        .child(field(Textarea.new(this.ask)))
        .when(Boolean(this.error), (el) => el.child(err()))
        .child(h_flex().pt(8).gap(8).justify_end()
          .child(button("hs-back", "返回", false, set(() => { this.view = "spawn"; })))
          .child(button("hs-ask", this.busy ? "发送中…" : "交给它建", true, (_e, cx) => { if (!this.busy) this.askRole(cx); })));
    }

    // 有角色才出现角色一排；没有时只留「新建角色」入口。
    const roleChips = this.roles.length
      ? [chip("r-none", "不用角色", this.role === NONE, set(() => { this.role = NONE; })),
         ...this.roles.map((r) => chip(`r-${r.name}`, r.name, this.role === r.name, set(() => { this.role = r.name; }), `${r.description ?? ""}\n${r.command ?? ""}`))]
      : [];
    return v_flex().id("hs-spawn").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .w_full().p(18).gap(10).bg(t.popover).text_color(t.foreground)
      .child(head(`子代理${to}`))
      // 角色多了这一排会很高：限高可滚，保证底部「派出去」按钮不被挤出弹窗
      .when(roleChips.length > 0, (el) => el.child(h_flex().id("hs-roles").flex_wrap().gap(6).max_h(132).overflow_y_scrollbar().children(roleChips)))
      .when(this.role === NONE, (el) => el.child(h_flex().flex_wrap().gap(6).children(this.models.map((o, i) => chip(`m-${i}`, o.label, this.model === o.key, set(() => { this.model = o.key; }))))))
      .child(field(Textarea.new(this.task)))
      .when(Boolean(this.error), (el) => el.child(err()))
      .child(h_flex().pt(8).gap(8).items_center()
        .child(div().id("hs-new").text_size(12).text_color(t.dim).cursor_pointer()
          .hover((s) => s.text_color(t.foreground))
          .on_click(set(() => { this.view = "role"; this.ask.focus(); })).child("＋ 新建角色"))
        .child(div().flex_1())
        .child(button("hs-cancel", "取消", false, () => this.close()))
        .child(button("hs-go", this.busy ? "派出中…" : "派出去", true, (_e, cx) => { if (!this.busy) this.start(cx); })));
  }
}
