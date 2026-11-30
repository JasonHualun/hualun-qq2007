// 基于 Herdr 自带的 pane 插件修改（Herdr 0.1.18），原代码 Apache-2.0，见 licenses/Herdr-Apache-2.0.txt。
// 改动：汉化界面文字；zh-pane 另加了 QQ 皮肤的对话标题栏。本文件不适用本项目的 PolyForm 非商用许可，仍按 Apache-2.0。
// A pane's header, for layouts that frame their panes:
//   { "tab": "active", "pane": { "header": { "content": { "mod": "zh-pane" } } } }
// Shows the program's icon (the app's program table), the agent's name or
// the terminal's title, the folder, and the agent's status; buttons split, zoom and close
// this pane. Props from the app: { pane, terminal }. Click: focus the pane.

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home, layout, shared, spaces } from "herdr";

const gloss = (el, top, bottom, h) => el.relative().bg(bottom).child(div().absolute().top(0).left(0).right(0).h(h / 2).bg(top));

// Match the first visible tab frame, including the active child of a stack.
function paneFrame(node) {
  if (!node || node.hidden) return null;
  if (node.content?.tab && node.content.pane) return node.content.pane;
  let children = node.children ?? [];
  if (node.type === "stack") {
    const visible = children.filter(child => !child.hidden);
    children = [visible.find(child => child.id === node.active) ?? visible[0]];
  }
  for (const child of children) {
    const frame = paneFrame(child);
    if (frame) return frame;
  }
  return null;
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

export default class Pane extends View {
  init() { this.hovered = false; }

  me() {
    return panes().find((p) => p.pane === props()?.pane);
  }

  button(t, id, icon, command, args) {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(`mods/zh-pane/${icon}.svg`).size(14));
  }

  render(cx) {
    const t = theme();
    const p = this.me();
    if (!p) return div();
    const name = p.name || ((p.program?.agent || p.program?.shell) && p.program.name) || p.title || p.program?.name || "shell";
    const pic = icon(p.program, 14, t.dim);
    const st = p.status;
    const pane = p.pane;
    const bottom = paneFrame(layout())?.header?.position === "bottom";
    // QQ 皮肤：照原型——项目小标签 + 对话标题（加粗）+ 程序名，右边「右侧面板」按钮。
    if (String(shared("hualun.skin") || "QQ冰蓝").startsWith("QQ")) {
      // 所有 QQ 皮肤都用这个头（带「对话 / 终端」切换），颜色跟着当前皮肤走
      const q = shared("hualun.qqPalette") ?? {};
      const c = (k, d) => q[k] ?? d;
      const sp = spaces().find((s) => s.tabs.some((tb) => tb.id === p.tab));
      const tab = sp?.tabs.find((tb) => tb.id === p.tab);
      const title = (tab?.named ? tab.name : String(p.title ?? "").replace(/^[^\p{L}\p{N}]+/u, "")) || name;
      return gloss(h_flex().id(`pane-head-${pane}`).size_full().px(10).gap(8).items_center().border_b(1).border_color(c("border", "#7aaed8")), c("headTop", "#f3f9ff"), c("headBot", "#d7ebfb"), 30)
        .text_size(12).on_click(() => run("pane.focus", { pane }))
        .when(Boolean(sp), (el) => el.child(div().relative().flex_none().px(5).h(17).flex().items_center().rounded(2)
          .bg("#ffffff").border_1().border_color("#c9a6e0").text_size(10.5).text_color("#8e44ad").child(sp.name)))
        .child(div().relative().flex_none().truncate().max_w(360).font_bold().text_color(c("headText", "#0b2c52")).child(title))
        .child(div().relative().flex_1().truncate().text_color(c("headSub", "#5b7898")).child(name))
        .when(st === "blocked", (el) => el.child(div().relative().flex_none().px(6).h(18).flex().items_center().rounded(3).bg("#dc2626").text_size(10.5).font_semibold().text_color("#ffffff").child("等你拍板")))
        .child(h_flex().relative().flex_none().h(22).rounded(3).border_1().border_color(c("btnBorder", "#4b8bc5")).overflow_hidden()
          .children([["chat", "对话"], ["main", "终端"]].map(([k, label]) => div().id(`ph-${k}-${pane}`).h_full().px(9).flex().items_center().cursor_pointer()
            .text_size(11.5).bg(k === "main" ? c("primary", "#2475c9") : c("msgBg", "#ffffff")).text_color(k === "main" ? "#ffffff" : c("btnText", "#14365a"))
            .on_click((_e, cx) => { cx.stop_propagation(); run("layout.select", { stack: "main-stack", child: k }); }).child(label))))
        .child(div().id(`ph-panel-${pane}`).relative().flex_none().h(22).px(8).flex().items_center().rounded(3).cursor_pointer()
          .bg(c("msgBg", "#ffffff")).border_1().border_color(c("btnBorder", "#4b8bc5")).text_size(11.5).text_color(c("btnText", "#14365a")).hover((s) => s.opacity(0.85))
          .on_click((_e, cx) => { cx.stop_propagation(); run("hualun-agents.drawer"); }).child("右侧面板"));
    }
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(10)
      .gap(8)
      .items_center()
      .bg(t.background)
      .when(bottom, el => el.border_t(1))
      .when(!bottom, el => el.border_b(1))
      .border_color(t.border)
      .text_size(12)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(pic), (el) => el.child(pic))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(t.foreground).child(name))
      .child(div().flex_1().truncate().text_color(t.dim).child(folder(p.cwd)))
      .when(st === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(st === "blocked", el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).child("等你")))
      .when(st === "done", el => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(this.hovered, el => el
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })));
  }
}
