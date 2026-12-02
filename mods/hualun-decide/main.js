// 花伦：快速拍板条，放在对话窗口正下方。选项由 hualun-agents 从屏幕读出来放进 shared("hualun.choice")，
// 支持跨上下文随时点击或按 ⌘1/2/3 直选；自动汉化常见英文权限选项，配色融入 QQ 2007 冰蓝主题。
import { View, div } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { shared, setShared, theme, run } from "herdr";

// 换皮肤：下面代码里写的是冰蓝配色，显示时按当前皮肤换成对应颜色（皮肤表在 hualun-agents 的 SKINS）
const SKIN_KEY = {"#ffffff": "msgBg", "#5b9ad5": "border", "#d4e9fc": "secBot", "#5aaaf5": "barTop", "#2475c9": "primary", "#2f84d4": "barBot", "#17579d": "barBorder", "#175599": "primaryDark", "#15569c": "primaryDark", "#14365a": "btnText", "#5b7898": "headSub", "#6f8aa4": "headSub", "#79a7d4": "border", "#7aaed8": "border", "#8abae8": "border", "#4b8bc5": "btnBorder", "#e6f2ff": "navBg", "#e8f3ff": "navBg", "#e4f2fd": "navBg", "#9cc3e6": "borderSoft", "#b8d4ee": "borderSoft", "#a9cbea": "borderSoft", "#b5d4f0": "borderSoft", "#a6c9e8": "secBorder", "#0b2c52": "headText", "#f3f9ff": "headTop", "#f7fbff": "headTop", "#f6fbff": "toolTop", "#dbeeff": "btnBot", "#d4e8fa": "btnBot", "#f5faff": "btnTop", "#fbfdff": "btnTop", "#f3f8fd": "btnTop", "#174370": "navText", "#eff7fe": "chatBg", "#eef7ff": "codeBg", "#eef5fc": "secTop", "#e1f0fc": "secTop", "#cde2f5": "secBot", "#cce4f8": "secBot", "#e2f0fc": "toolBot", "#dceefc": "codeHead", "#d7ebfb": "headBot", "#0b5cb8": "aiColor"};
const skc = (hex) => (shared("hualun.qqPalette") ?? {})[SKIN_KEY[hex]] ?? hex;

const gloss = (el, top, bottom, h) => el.relative().bg(bottom).child(div().absolute().top(0).left(0).right(0).h(h / 2).bg(top));

// 把 Claude Code / Antigravity 常见英文权限选项翻成简短大白话中文（悬停仍可看原文）。
function zhCore(raw) {
  const l = String(raw ?? "").trim().toLowerCase();
  if (/^yes,?\s*(and\s+)?always allow\b.*conversation/.test(l) || /allow all.*this session/.test(l)) return "本次对话始终允许";
  if (/^yes,?\s*(and\s+)?always allow\b.*command/.test(l) || /don'?t ask again/.test(l)) return "同类命令始终允许";
  if (/^yes,?\s*(and\s+)?always allow/.test(l)) return "始终允许";
  if (/^yes,?\s*run\b/.test(l)) return "允许执行";
  if (/^yes,?\s*(edit|write|create|modify)\b/.test(l)) return "允许改文件";
  if (/^yes,?\s*read\b/.test(l)) return "允许读文件";
  if (/^yes,?\s*allow\b/.test(l) || l === "yes" || l === "allow" || l === "allow once") return "允许一次";
  if (/^no,?\s*(cancel|deny|reject|stop)/.test(l) || l === "no" || l === "cancel" || l === "deny") return "拒绝 / 取消";
  if (/trust (this|the) (folder|project|workspace)/.test(l) && /^yes|^trust/.test(l)) return "信任这个文件夹";
  if (/^no,?\s*(exit|quit)/.test(l)) return "不信任，退出";
  if (/switch to auto mode/.test(l)) return "允许，并切到自动模式";
  // Gemini（agy）的「Write-in…」= 自己填，同 Claude 的 Type something
  if (/tell claude what to do|type something|other|^write[- ]?in\b/.test(l)) return "改口 / 自己说";
  if (/^submit( answers| all| selection)?$/.test(l)) return "提交";
  if (/^chat about this/.test(l)) return "聊聊这个（先不选）";
  if (/^next( question)?$/.test(l)) return "下一题";
  if (/^back$/.test(l)) return "返回";
  return "";
}

function zhChoice(raw) {
  const s0 = String(raw ?? "").trim();
  // 多选题的勾选框换成好认的 ☐ / ☑；框后面的字照样翻成中文
  const box = /^\[([ xX✔✓☑])\]\s*/.exec(s0);
  const prefix = box ? `${box[1] === " " ? "☐" : "☑"} ` : "";
  const body = box ? s0.slice(box[0].length).trim() : s0;
  return prefix + (zhCore(body) || body);
}

export default class Decide extends View {
  init(_p, cx) {
    cx.timer.every(1000, (cx) => cx.notify());
    // 多选题「改口 / 自己说」：在卡片上直接打字，点「勾好了，下一题」时一起填进去
    this.say = InputState.new({ placeholder: "在这里写你想说的，写完按回车" });
    this.say.on("submit", () => (shared("hualun.choice")?.multi ? this.next() : this.sayOne()));
  }
  // 单选题「改口 / 自己说」：写的话交给 hualun-agents，由它移到打字那一行、粘进去回车
  sayOne() {
    const c = shared("hualun.choice");
    const text = this.say.value().trim();
    if (!c || !text) return;
    setShared("hualun.otherText", { addr: c.addr, text });
    this.sayOn = false;
    this.say.set_value("");
    run("hualun-agents.card_say");
  }
  // 翻下一题：卡片输入框里写了话就经 shared("hualun.otherText") 交给 hualun-agents，由它粘进打字框
  next() {
    const c = shared("hualun.choice");
    setShared("hualun.otherText", c && this.sayOn ? { addr: c.addr, text: this.say.value() } : null);
    this.sayOn = false;
    this.say.set_value("");
    run("hualun-agents.card_next");
  }
  render() {
    const t = theme();
    const c = shared("hualun.choice");
    const qq = String(shared("hualun.skin") || "QQ冰蓝").startsWith("QQ");
    if (!c) return div();
    // 按按钮文字估算要几排，自动调卡片高度（问题区约 50，每排按钮 32）。
    const est = c.items.map((x) => Math.min(260, 50 + [...zhChoice(x.label)].reduce((w, ch) => w + (ch.charCodeAt(0) > 255 ? 12 : 7), 0)));
    let rows = 1, line = 0;
    for (const w of est) { if (line && line + 6 + w > 700) { rows++; line = w; } else line += (line ? 6 : 0) + w; }
    // 多选题最后一个带勾的选项就是「Type something」打字框
    // 单选题：认翻译成「改口 / 自己说」的那项（Claude 的 Type something、Gemini 的 Write-in）
    const otherN = c.multi ? Math.max(0, ...c.items.filter((x) => /^\[[ xX✔✓☑]\]/.test(x.label)).map((x) => x.n))
      : (c.items.find((x) => zhChoice(x.label) === "改口 / 自己说")?.n ?? 0);
    if (this.sayAddr !== c.addr) { this.sayAddr = c.addr; this.sayOn = false; this.say.set_value(""); }
    const px = 50 + rows * 32 + (otherN && this.sayOn ? 32 : 0);
    if (px !== this.px) { this.px = px; run("layout.resize", { id: "decide", px }); }
    // 两行：上面是「等你拍板 + 哪个对话 + 问的什么」（最多两行），下面一排按钮放不下就换行。
    const card = v_flex().size_full().px(10).py(8).gap(6).rounded(qq ? 6 : 10).border_1().overflow_hidden();
    const box = qq
      ? gloss(card.border_color(skc("#5b9ad5")), skc("#eef7ff"), skc("#d4e9fc"), 40)
      : card.bg(t.blocked + "14").border_color(t.blocked + "55");
    const head = h_flex().relative().w_full().gap(8).items_start()
      .child(div().relative().flex_none().px(7).h(20).flex().items_center().rounded(4)
        .bg(qq ? "#e5534b" : t.blocked).text_size(11.5).font_bold().text_color("#ffffff")
        .child("⚡ 等你拍板"))
      .when(Boolean(c.name), (el) => el.child(div().id("dc-src").relative().flex_none().max_w(160).truncate()
        .px(6).h(20).flex().items_center().rounded(3).cursor_pointer()
        .bg(qq ? skc("#ffffff") : t.background).border_1().border_color(qq ? skc("#9cc3e6") : t.border)
        .text_size(11).text_color(qq ? skc("#14365a") : t.muted)
        .tooltip("点击查看这个对话的完整终端")
        .on_click(() => run("terminal.peek", { terminal: c.addr }))
        .child(c.name)))
      .when(Boolean(c.rec && c.deadline), (el) => {
        const left = Math.max(0, Math.ceil((c.deadline - Date.now()) / 1000));
        const mm = Math.floor(left / 60), ss = String(left % 60).padStart(2, "0");
        return el.child(div().id("dc-cd").relative().flex_none().px(6).h(20).flex().items_center().rounded(3)
          .bg(qq ? "#fff6dc" : t.background).border_1().border_color(qq ? "#e2bf6a" : t.border)
          .text_size(11).text_color(qq ? "#8a5a00" : t.muted)
          .tooltip("到点没点，就自动选标了「推荐」的那项")
          .child(`⏱ ${mm}:${ss} 后自动选推荐`));
      })
      .child(div().id("dc-sum").relative().flex_1().min_w(0).max_h(34).overflow_hidden().whitespace_normal()
        .cursor_pointer().text_size(11.5).text_color(qq ? skc("#14365a") : t.foreground)
        .tooltip((c.detail || c.summary || "点击查看完整内容") + "\n\n（点击查看完整终端）")
        .on_click(() => run("terminal.peek", { terminal: c.addr }))
        // Gemini 题头带「Question 1/2: 」：只有一题就去掉，多题翻成「第 1/2 题：」
        .child(String(c.summary || "点击查看详情后再拍板").replace(/^question\s+(\d+)\s*\/\s*(\d+)\s*[:：]\s*/i, (_m, i, n) => n === "1" ? "" : `第 ${i}/${n} 题：`)));
    const btns = h_flex().relative().w_full().flex_wrap().gap(6)
      .children(c.items.map((x) => {
        // 接了 API 网关（DeepSeek、中转站等）的对话里，「切到自动模式」选了就会卡住（安全检查只认 Anthropic 官方接口），标出来
        const cn = (x.n === otherN && this.sayOn ? (c.multi ? "☑ 改口 / 自己说 ✍" : "✍ 改口 / 自己说") : zhChoice(x.label)) + (c.gw && /auto mode/i.test(x.label) ? `（${c.gw} 上用不了，别选）` : "");
        const isNo = /^拒绝|^取消/.test(cn);
        const primary = x.n === c.cur;
        const key = x.n <= 3 ? `⌘${x.n}` : `${x.n}`;
        const btnBase = div().id(`dc-${x.n}`).relative().h(26).px(10).flex().items_center().gap(6).rounded(qq ? 4 : 7)
          .cursor_pointer().flex_none().max_w(260).overflow_hidden().text_size(11.5).border_1()
          .tooltip(x.n <= 3 ? `${x.label}（快捷键 ⌘${x.n}）` : x.label)
          .hover((s) => s.opacity(0.88))
          .on_click((_e, cx) => {
            // 改口 / 自己说：点一下打勾、下面冒出输入框；再点一下取消
            if (x.n !== otherN) return run(`hualun-agents.card_${x.n}`);
            this.sayOn = !this.sayOn;
            if (this.sayOn) this.say.focus();
            cx?.notify?.();
          });
        const label = (color, bold) => [
          div().relative().text_size(10).opacity(0.7).text_color(color).child(key),
          div().relative().min_w(0).truncate().text_color(color).when(bold, (e) => e.font_semibold()).child(cn),
        ];
        if (qq) {
          if (primary) return gloss(btnBase.border_color(skc("#15569c")), skc("#5aaaf5"), skc("#2475c9"), 26).children(label("#ffffff", true));
          return gloss(btnBase.border_color(isNo ? "#d99a96" : skc("#7aaed8")), isNo ? "#ffffff" : skc("#ffffff"), isNo ? "#fdeeee" : skc("#e1f0fc"), 26)
            .children(label(isNo ? "#a8322c" : skc("#14365a"), false));
        }
        return btnBase
          .bg(primary ? t.accent : t.background)
          .border_color(primary ? t.accent : t.border)
          .children(label(primary ? "#ffffff" : t.foreground, primary));
      }));
    // 多选题：勾完点「下一题」，不用每勾一个卡片就收起来
    const nextBtn = c.multi ? div().id("dc-next").relative().h(26).px(12).flex().items_center().rounded(qq ? 4 : 7)
      .cursor_pointer().flex_none().text_size(11.5).font_semibold().border_1()
      .bg(qq ? "#ffd34d" : t.accent).border_color(qq ? "#c98a12" : t.accent).text_color(qq ? "#7a3d00" : "#ffffff")
      .tooltip("这题勾好了，翻到下一题（最后会有一页让你确认提交）")
      .hover((s) => s.opacity(0.88))
      .on_click(() => this.next())
      .child("勾好了，下一题 →") : null;
    const sayRow = otherN && this.sayOn ? h_flex().relative().w_full().h(26).px(8).gap(6).items_center().rounded(4).border_1()
      .bg(qq ? skc("#ffffff") : t.background).border_color(qq ? skc("#9cc3e6") : t.border)
      .child(div().relative().flex_none().text_size(11.5).font_semibold().text_color(qq ? skc("#175599") : t.accent).child("✍ 改口 / 自己说："))
      .child(Input.new(this.say).flex_1().text_size(11.5).text_color(qq ? skc("#14365a") : t.foreground))
      .when(!c.multi, (el) => el.child(div().id("dc-say").relative().flex_none().h(20).px(10).flex().items_center().rounded(qq ? 3 : 6)
        .cursor_pointer().text_size(11.5).font_semibold().bg(qq ? skc("#2475c9") : t.accent).text_color("#ffffff")
        .hover((s) => s.opacity(0.88)).on_click(() => this.sayOne()).child("发送"))) : null;
    return box.child(head).child(nextBtn ? btns.child(nextBtn) : btns).when(Boolean(sayRow), (el) => el.child(sayRow));
  }
}
