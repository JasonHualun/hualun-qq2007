// 花伦：QQ 2007 皮肤的顶部标题栏（支持 4 套 QQ 配色动态换肤，由 hualun-agents 共享 hualun.qqPalette）。
import { View, div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, run, openOverlay, closeOverlay, exec, home, shared, setShared, readTextFile, notify } from "herdr";

// 换皮肤：下面代码里写的是冰蓝配色，显示时按当前皮肤换成对应颜色（皮肤表在 hualun-agents 的 SKINS）
const SKIN_KEY = {"#2475c9": "primary", "#2f84d4": "barBot", "#17579d": "barBorder", "#175599": "primaryDark", "#15569c": "primaryDark", "#14365a": "btnText", "#5b7898": "headSub", "#6f8aa4": "headSub", "#79a7d4": "border", "#7aaed8": "border", "#8abae8": "border", "#4b8bc5": "btnBorder", "#e6f2ff": "navBg", "#e8f3ff": "navBg", "#e4f2fd": "navBg", "#9cc3e6": "borderSoft", "#b8d4ee": "borderSoft", "#a9cbea": "borderSoft", "#b5d4f0": "borderSoft", "#a6c9e8": "secBorder", "#0b2c52": "headText", "#f3f9ff": "headTop", "#f7fbff": "headTop", "#f6fbff": "toolTop", "#dbeeff": "btnBot", "#d4e8fa": "btnBot", "#f5faff": "btnTop", "#fbfdff": "btnTop", "#f3f8fd": "btnTop", "#174370": "navText", "#eff7fe": "chatBg", "#eef7ff": "codeBg", "#eef5fc": "secTop", "#e1f0fc": "secTop", "#cde2f5": "secBot", "#cce4f8": "secBot", "#e2f0fc": "toolBot", "#dceefc": "codeHead", "#d7ebfb": "headBot", "#0b5cb8": "aiColor"};
const skc = (hex) => (shared("hualun.qqPalette") ?? {})[SKIN_KEY[hex]] ?? hex;

const DEFAULT_PAL = {
  label: "QQ 冰蓝", barTop: "#6fb6f5", barBot: "#2f84d4", barBorder: "#17579d",
  btnTop: "#fbfdff", btnBot: "#d4e8fa", btnBorder: "#4b8bc5", btnText: "#14365a",
  msgBg: "#ffffff", border: "#3a78b8", headSub: "#6f8aa4", dark: false,
};
// 亮面效果：底色是下半截的深色，上半截叠一层浅色（gpui 背景不支持渐变）。
const gloss = (el, top, bottom, h) => el.relative().bg(bottom).child(div().absolute().top(0).left(0).right(0).h(h / 2).bg(top));
const btn = (pal, id, label, click, hot) => gloss(div().id(id).h(22).px(9).flex().items_center().gap(4).rounded(3).overflow_hidden(), hot ? "#fff3b8" : pal.btnTop, hot ? "#ffd34d" : pal.btnBot, 22)
  .cursor_pointer().text_size(11.5).border_1()
  .border_color(hot ? "#c98a12" : pal.btnBorder).text_color(hot ? "#7a3d00" : pal.btnText)
  .hover((s) => s.opacity(0.85))
  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
  .on_click((_e, cx) => click(cx)).child(div().relative().child(label));

export default class QQBar extends View {
  init(_p, cx) {
    this.sound = localStorage.getItem("hualun.sound") !== "0";
    setShared("hualun.sound", this.sound);
    this.jobs = [];
    this.toasted = new Set();
    this.jobTick = 0;
    cx.timer.every(3000, (cx) => { cx.notify(); this.pollJobs(cx); });
  }

  // 管家后台任务：按钮上显示进度；任务结束弹一次提示，按钮留 ✓ 直到打开管家看过。
  async pollJobs(cx) {
    if (this.jobBusy) return;
    this.jobBusy = true;
    try {
      const bin = `${home()}/.local/bin/herdr-center`;
      let jobs;
      const live = this.jobs.some((j) => j.status === "running");
      if (!this.jobFile || (live && this.jobTick++ % 10 === 0)) {
        const r = await exec(bin, ["job-status"], { timeout: 15000 });
        const d = JSON.parse(r.stdout);
        this.jobFile = d.file;
        jobs = d.jobs || [];
      } else {
        const t = await readTextFile(this.jobFile);
        jobs = t ? (JSON.parse(t).jobs || []) : [];
      }
      for (const j of jobs) {
        if (j.status === "running" || j.notified || this.toasted.has(j.id)) continue;
        this.toasted.add(j.id);
        const end = j.status === "done" ? "完成" : j.status === "stopped" ? "已停止" : "没有完成";
        notify({ title: `🧰 管家：${j.title}${end}`, body: j.message || "", level: j.level || "info" });
        try { run("hualun-agents.archive_refresh"); } catch {}
        exec(bin, ["job-notified", j.id], { timeout: 15000 }).catch(() => {});
      }
      if (JSON.stringify(jobs) !== JSON.stringify(this.jobs)) { this.jobs = jobs; cx.notify(); }
    } catch {} finally { this.jobBusy = false; }
  }

  hubLabel() {
    const jobs = this.jobs || [];
    const job = jobs.find((j) => j.status === "running");
    if (job) return `🧰 ${job.title} ${job.total ? job.n + "/" + job.total : "…"}`;
    const n = shared("hualun.memoryUnread") || 0;
    const base = n > 0 ? `🧰 管家 ★${n}` : "🧰 管家";
    return jobs.some((j) => j.status !== "running" && !j.acked) ? base + " ✓" : base;
  }

  toggleSound(cx) {
    this.sound = !this.sound;
    try { localStorage.setItem("hualun.sound", this.sound ? "1" : "0"); } catch {}
    setShared("hualun.sound", this.sound);
    if (this.sound) exec("afplay", [`${home()}/.config/herdr-app/mods/hualun-qqbar/sounds/didi.wav`]).catch(() => {});
    cx.notify();
  }

  render() {
    const pal = shared("hualun.qqPalette") ?? DEFAULT_PAL;
    const wait = agents().filter((a) => a.status === "blocked").length;
    return gloss(h_flex().size_full().pl(80).pr(10).gap(8).items_center(), pal.barTop, pal.barBot, 34)
      .border_b(1).border_color(pal.barBorder)
      .child(div().relative().child(image("mods/hualun-qqbar/logo.png").w(20).h(21)))
      .child(div().relative().text_size(12.5).font_bold().text_color("#ffffff").child("Hualun QQ2007 · Herdr 正式版"))
      .child(div().flex_1())
      .child(div().id("qb-search").relative().w(220).h(22).px(8).flex().items_center().rounded(3).cursor_pointer()
        .bg(pal.msgBg).border_1().border_color(pal.border).text_size(11.5).text_color(pal.headSub)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => run("mod.open", { name: "picker" }))
        .child(div().flex_1().child("查找好友 / 会话…"))
        .child(div().text_size(10).text_color(pal.headSub).child("⌘D")))
      .child(div().flex_1())
      .child(btn(pal, "qb-next", wait ? `⚡ 下一个待拍板 ${wait}` : "⚡ 下一个待拍板", () => run("hualun-agents.next_pending"), wait > 0))
      .child(btn(pal, "qb-hub", this.hubLabel(), () => {
        const prev = shared("hualun.hubOverlayId");
        if (prev) closeOverlay(prev);
        const id = openOverlay({ mod: "hualun-bg", kind: "dialog", key: "hualun-hub", width: 840, height: 0.84 });
        setShared("hualun.hubOverlayId", id);
      }))
      .child(btn(pal, "qb-sound", this.sound ? "🔊 音效" : "🔇 静音", (cx) => this.toggleSound(cx)))
      .child(btn(pal, "qb-pet", "Q宠", () => {
        // 开关：桌宠开着就收起，收着就叫出来
        const id = shared("hualun.petId");
        if (id) { setShared("hualun.petId", null); closeOverlay(id); }
        else openOverlay({ mod: "hualun-pet", kind: "window", frame: "none", key: "desk-pet", keep: true });
      }))
      .child(btn(pal, "qb-skin", `皮肤：${pal.label || "QQ 冰蓝"}`, () => run("hualun-agents.skin_next")))
      // 帮助：用默认浏览器打开本插件目录下的 help.html（功能说明）
      .child(btn(pal, "qb-help", "❓ 帮助", () => exec("open", [`${home()}/.config/herdr-app/mods/hualun-qqbar/help.html`]).catch(() => {})));
  }
}
