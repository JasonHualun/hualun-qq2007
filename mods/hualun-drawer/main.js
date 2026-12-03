// 花伦：右侧抽屉。两页——
// 「协作与交付」：正在看的对话派出的子对话（状态 + 最新回报），以及它的文件夹里最近 3 小时改过的文件；
// 「批注」：打开文字/代码文件，划选一段写批注，攒好后一键发给正在看的对话去改；
// 「网页预览」：用本机 Chrome 无头模式把网址或本地 HTML 截成图显示在这里；要交互或要登录态就用浏览器打开。截图存在 ~/Library/Caches/herdr-qq/，不写进 mod 目录。
// 由 hualun-agents 的 ⌘⇧J / 「抽屉」按钮切开关（layout 里 panel-body 栈的 drawer 子项）。
import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextView } from "gpui-base";
import { exec, home, focused, terminals, theme, notify, run, layout, nextCommand, readTextFile, agents, shared } from "herdr";
// 数据文件夹：先看指针 ~/.config/herdr-app/hualun-qq2007.json 里的 dataDir，没有就用旧位置 ~/.claude/herdr-quota。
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

const findNode = (n, id) => n?.id === id ? n : (n?.children ?? []).reduce((f, c) => f ?? findNode(c, id), null);
const save = (k, v) => { try { localStorage.setItem(k, String(v)); } catch {} };
const load = (k) => { try { return localStorage.getItem(k); } catch { return null; } };

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
// 截图真身放缓存目录（不进 mod 目录，也就不会被同步进仓库）；
// image() 只认 ~/.config/herdr-app 下的相对路径，所以在 mod 目录里放一个指向它的软链接用来显示（已在 .gitignore）。
const SHOT_DIR = `${home()}/Library/Caches/herdr-qq`;
const SHOT_FILE = `${SHOT_DIR}/drawer-preview.png`;
const SHOT = "mods/hualun-drawer/preview.png";

// 回报可能是文字，也可能是 {msg, state, ...}。
const say = (r) => (typeof r === "string" ? r : r?.msg ?? r?.message ?? r?.text ?? "");

// 能在批注页打开的文字文件。
const TEXT = /\.(md|markdown|txt|js|mjs|ts|tsx|jsx|py|json|sh|css|toml|ya?ml|srt)$/i;
// 点了直接用默认程序打开也安全的（只看不运行）。
const VIEW = /\.(png|jpe?g|gif|webp|heic|svg|bmp|tiff?|mp4|mov|m4v|webm|mp3|wav|m4a|aac|flac|pdf)$/i;
const LANG = { js: "js", mjs: "js", ts: "ts", tsx: "tsx", jsx: "jsx", py: "python", json: "json", sh: "bash", css: "css", toml: "toml", yml: "yaml", yaml: "yaml" };

const ago = (ms) => {
  const m = Math.round(ms / 60000);
  return m < 1 ? "刚刚" : m < 60 ? `${m}分前` : `${Math.floor(m / 60)}时前`;
};

export default class Drawer extends View {
  init(_props, cx) {
    this.cx0 = cx;
    // 收起再打开抽屉时，接着上次的页面和截图。
    this.tab = load("tab") === "talk" ? "collab" : load("tab") || "collab";
    this.files = [];
    this.cwd = null;
    this.url = InputState.new({ placeholder: "网址或本地 HTML 路径" });
    this.url.on("submit", (_e, cx) => this.shoot(cx));
    this.shotAt = Number(load("shotAt")) || 0;
    // 缓存被清掉（或第一次用）时没有截图：回到占位提示，不显示空白图。
    if (this.shotAt) exec("test", ["-f", SHOT_FILE]).then((r) => { if (r.code !== 0) { this.shotAt = 0; save("shotAt", 0); cx.notify(); } }).catch(() => {});
    if (load("url")) this.url.set_value(load("url"));
    this.busy = false;
    // 批注页
    this.doc = null;         // { path, src(渲染用的 Markdown), pre(代码围栏前缀长度), text(原文) }
    this.sel = null;         // 当前划选
    this.notes = [];         // [{ start, end, quote, line, note }]
    this.note = InputState.new({ placeholder: "对选中的这段写批注，回车加入" });
    this.note.on("submit", (_e, cx) => this.addNote(cx));
    this.chatFiles = [];
    this.chatFilesSig = "";
    this.chatFilesVer = 0;
    this.lastScanAddr = null;
    const initDoc = shared("hualun.openDoc");
    if (initDoc && initDoc.path && Date.now() - (initDoc.t || 0) < 5000) {
      this.openDocT = initDoc.t;
      this.openDoc(initDoc.path, cx);
    } else {
      this.openDocT = initDoc?.t;
      if (load("doc")) this.openDoc(load("doc"), cx);
    }
    this.scan(cx);
    this.syncChatFiles(cx);
    // 聊天窗里点了文档小卡片（shared("hualun.openDoc") = { path, t }）：在批注页打开；同步当前对话交付与子对话目录。
    cx.timer.every(400, (cx) => {
      const d = shared("hualun.openDoc");
      if (d && d.path && d.t !== this.openDocT) { this.openDocT = d.t; this.openDoc(d.path, cx); cx.notify(); }
      this.syncChatFiles(cx);
      const curAddr = this.currentTarget().addr;
      if (curAddr && curAddr !== this.lastScanAddr) this.scan(cx);
    });
    cx.timer.every(15000, (cx) => this.scan(cx));
    // 小窗在不在：看有没有真的窗口，不只看程序（Mac 上点红叉关窗口，程序还会留在后台）。
    cx.timer.every(3000, (cx) => {
      this.dockOpen().then((on) => { if (on !== this.docked) { this.docked = on; cx.notify(); } }).catch(() => {});
    });
    // hualun-drawer.preview_latest：预览最近改过的那个 HTML（和点文件效果一样）。
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        const p = this.files.find((f) => /\.html?$/i.test(f));
        if (c === "dock") this.browse(cx);
        if (c === "open_latest_text") { const d = this.files.find((f) => TEXT.test(f)); if (d) this.openDoc(d, cx); }
        if (c === "preview_latest" && p) { this.url.set_value(p); this.tab = "preview"; save("tab", "preview"); this.shoot(cx, p); }
        cx.notify();
      }
    });
  }

  currentTarget() {
    const f = focused();
    const inChat = findNode(layout(), "main-stack")?.active === "chat";
    const grp = inChat ? shared("hualun.group") : null;
    if (grp?.parent) {
      const term = terminals().find((k) => k.address === grp.parent);
      return { key: `grp:${grp.parent}`, addr: grp.parent, cwd: term?.cwd || f?.cwd || null };
    }
    const addr = (inChat ? (shared("hualun.chatTarget")?.addr || shared("hualun.chatViewAddr")) : null) || f?.agent || f?.terminal || null;
    const term = addr ? terminals().find((k) => k.address === addr) : null;
    return { key: addr, addr, cwd: term?.cwd || f?.cwd || null };
  }

  syncChatFiles(cx) {
    const { key } = this.currentTarget();
    const cf = shared("hualun.chatFiles");
    const raw = (key && cf && cf.key === key && Array.isArray(cf.files)) ? cf.files : [];
    const sig = `${key || ""}\0${raw.join("\0")}`;
    if (sig === this.chatFilesSig) return;
    this.chatFilesSig = sig;
    if (!raw.length) { this.chatFiles = []; cx.notify(); return; }
    const myVer = ++this.chatFilesVer;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("python3", ["-c", "import os,sys,json; print(json.dumps([p for p in sys.argv[1:] if os.path.isfile(p)]))", ...raw], { timeout: 4000 });
        if (myVer !== this.chatFilesVer) return;
        this.chatFiles = JSON.parse(r.stdout || "[]");
      } catch {
        if (myVer !== this.chatFilesVer) return;
        this.chatFiles = raw;
      }
      cx.notify();
    });
  }

  // 正在看的对话的文件夹里，最近 3 小时改过的文件（新的在前，最多 20 个）。
  scan(cx) {
    const { addr, cwd } = this.currentTarget();
    this.lastScanAddr = addr;
    if (!cwd) return;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("/bin/sh", ["-c",
          'find "$1" -maxdepth 4 -mindepth 1 \\( -name ".*" -o -name "node_modules" \\) -prune -o -type f -mmin -180 -print0 2>/dev/null | xargs -0 ls -t 2>/dev/null | head -20',
          "sh", cwd], { timeout: 8000 });
        this.files = (r.stdout ?? "").split("\n").filter(Boolean);
        this.cwd = cwd;
      } catch {}
      cx.notify();
    });
  }

  target(raw = this.url.value()) {
    const v = (raw ?? "").trim();
    if (!v) return null;
    if (/^https?:\/\//.test(v) || v.startsWith("file://")) return v;
    const p = v.startsWith("~") ? home() + v.slice(1) : v;
    return "file://" + encodeURI(p);
  }

  shoot(cx, raw) {
    const url = this.target(raw);
    if (!url || this.busy) return;
    this.busy = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const mk = await exec("mkdir", ["-p", SHOT_DIR]);
        if (mk.code !== 0) throw new Error(mk.stderr || "建缓存目录失败");
        const r = await exec(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--window-size=1280,1800", `--screenshot=${SHOT_FILE}`, url], { timeout: 45000 });
        if (r.code !== 0) throw new Error(r.stderr || "截图失败");
        // 每次重建软链接：mod 目录里有变动，界面才会重新读图。
        const ln = await exec("ln", ["-sfn", SHOT_FILE, `${home()}/.config/herdr-app/${SHOT}`]);
        if (ln.code !== 0) throw new Error(ln.stderr || "建软链接失败");
        this.shotAt = Date.now();
        save("shotAt", this.shotAt);
        save("url", raw ?? this.url.value());
      } catch (e) {
        notify({ title: "网页截图失败", body: "网址打不开，或者本机 Chrome 有问题；可以点「浏览器打开」看看", level: "warning" });
      }
      this.busy = false;
      cx.notify();
    });
  }

  // 真浏览器：开一个没有地址栏的 Chrome 小窗，贴在 Herdr 窗口右侧（占 42% 宽，避开顶部标签栏和底部状态栏）。
  // 用单独的 Chrome 资料夹，跟平时的 Chrome 互不影响；要登录态的页面用默认浏览器。
  dock() {
    const url = this.target();
    if (!url) return;
    const js = 'ObjC.import("CoreGraphics");const l=ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1|16,0));let r="";for(let i=0;i<l.count;i++){const w=l.objectAtIndex(i);if(ObjC.unwrap(w.objectForKey("kCGWindowOwnerName"))==="Herdr"&&ObjC.unwrap(w.objectForKey("kCGWindowLayer"))===0){const b=w.objectForKey("kCGWindowBounds");r=["X","Y","Width","Height"].map(k=>ObjC.unwrap(b.objectForKey(k))).join(",");break}}r';
    PERSONAL_READY.then(() => exec("osascript", ["-l", "JavaScript", "-e", js], { timeout: 5000 })).then((r) => {
      const [x, y, w, h] = (r.stdout ?? "").trim().split(",").map(Number);
      const args = ["--no-first-run", "--no-default-browser-check", `--user-data-dir=${home()}/Library/Application Support/herdr-dock-chrome`, `--app=${url}`];
      // 个人设置 drawer.devtoolsPort：给这个小窗开本机调试端口（自己的工具要接管小窗时用）；没写就不开
      const port = Number(PERSONAL.drawer?.devtoolsPort);
      if (Number.isInteger(port) && port >= 1024 && port <= 65535) args.unshift(`--remote-debugging-port=${port}`, `--remote-allow-origins=http://127.0.0.1:${port}`);
      if (w > 0) {
        const dw = Math.round(w * 0.42), top = 72, bottom = 30;
        args.push(`--window-position=${x + w - dw - 8},${y + top}`, `--window-size=${dw},${h - top - bottom}`);
      }
      // 用 open 启动：窗口会被带到最前面，不会藏在 Herdr 后面。
      return exec("open", ["-n", "-a", "Google Chrome", "--args", ...args], { timeout: 15000 });
    }).catch(() => notify({ title: "打不开浏览器", body: "本机 Chrome 没启动起来，去「应用程序」里确认装了 Google Chrome", level: "warning" }));
  }

  async dockPids() {
    const r = await exec("pgrep", ["-f", "[G]oogle Chrome.*herdr-dock-chrome"]);
    return (r.stdout ?? "").split("\n").map(Number).filter(Boolean);
  }

  async dockOpen() {
    const pids = await this.dockPids();
    if (!pids.length) return false;
    const js = `ObjC.import("CoreGraphics");const p=${JSON.stringify(pids)};const l=ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1|16,0));let n=0;for(let i=0;i<l.count;i++){const w=l.objectAtIndex(i);if(p.includes(ObjC.unwrap(w.objectForKey("kCGWindowOwnerPID")))&&ObjC.unwrap(w.objectForKey("kCGWindowLayer"))===0)n++}n`;
    const r = await exec("osascript", ["-l", "JavaScript", "-e", js], { timeout: 5000 });
    return Number((r.stdout ?? "0").trim()) > 0;
  }

  // 一个按钮自动分流：本地文件和本机网址 → 贴边小窗；外网网址（可能要登录）→ 默认浏览器。
  browse(cx) {
    const kill = () => exec("pkill", ["-f", "[G]oogle Chrome.*herdr-dock-chrome"]).catch(() => {});
    if (this.docked) {   // 小窗开着 → 关掉（连后台程序一起退出）
      kill().then(() => { this.docked = false; cx?.notify(); });
      return;
    }
    const u = this.target();
    if (!u) return;
    if (u.startsWith("file://") || /^https?:\/\/(localhost|127\.0\.0\.1)/.test(u)) {
      // 先清掉关了窗口但还留在后台的旧程序，再开新的，窗口位置才会生效。
      kill().then(() => { this.dock(); this.docked = true; cx?.notify(); });
    } else exec("open", [u]);
  }


  // 打开一个文字文件到批注页；代码文件包进代码块，保持等宽和原样。
  openDoc(path, cx) {
    cx.spawn(async (cx) => {
      const text = await readTextFile(path);
      if (text == null) return notify({ title: "读不了这个文件", body: path, level: "warning" });
      const ext = (path.split(".").pop() || "").toLowerCase();
      const md = /^(md|markdown|txt|srt)$/.test(ext);
      const pre = md ? "" : "```" + (LANG[ext] ?? "") + "\n";
      this.doc = { path, text, pre: pre.length, src: md ? text : pre + text + "\n```" };
      if (this.notesFor !== path) { this.notes = []; this.notesFor = path; }
      this.sel = null;
      this.tab = "notes";
      save("tab", "notes");
      save("doc", path);
      cx.notify();
    });
  }

  addNote(cx) {
    const note = this.note.value().trim();
    const r = this.sel?.range;
    if (!note || !r || !this.doc) return;
    const at = Math.max(0, r.start - this.doc.pre);
    const line = this.doc.text.slice(0, at).split("\n").length;
    this.notes.push({ start: r.start, end: r.end, quote: this.sel.text.slice(0, 200), line, note });
    this.note.set_value("");
    this.sel = null;
    cx.notify();
  }

  // 打包发给正在看的对话（没有就发给第一个在等你的）。
  // 发给用户正在看的那个对话：聊天视图里 focused() 是空的，要从聊天窗当前目标认；不再退回「随便一个在等拍板的」。
  sendNotes(cx) {
    const f = focused();
    const inChat = findNode(layout(), "main-stack")?.active === "chat";
    const to = (inChat ? (shared("hualun.chatTarget")?.addr || shared("hualun.chatViewAddr")) : null) || f?.agent || f?.terminal;
    if (!to || !this.notes.length || !this.doc) return notify({ title: "先在左边点开要改文件的那个对话，再发批注", level: "warning" });
    const list = [...this.notes].sort((a, b) => a.start - b.start)
      .map((n, i) => `${i + 1}. 第 ${n.line} 行「${n.quote.replace(/\s+/g, " ")}」\n   批注：${n.note}`).join("\n");
    const msg = `请按下面的批注修改文件 ${this.doc.path}，改完告诉我改了哪些：\n${list}`;
    exec("hc", ["get", to, "--json"]).then(async (gr) => {
      if (gr.code !== 0) throw new Error(gr.stderr || "not_found");
      const g = JSON.parse(gr.stdout);
      const st = String(g.status?.state ?? g.status ?? "").toLowerCase();
      if (st === "blocked") throw new Error("blocked");
      // 前台退回裸 shell（睡着了）就不发，免得批注被打进 zsh 当命令
      if (["zsh", "bash", "fish", "sh"].includes(String(g.foreground?.name ?? "").toLowerCase()) && g.status == null) throw new Error("asleep");
      const r = await exec("hc", ["send", to, msg]);
      if (r.code !== 0) throw new Error(r.stderr || r.stdout || "发送失败");
      notify({ title: `已发出 ${this.notes.length} 条批注` });
      this.notes = [];
      cx.notify();
    }).catch((e) => {
      const s = String(e?.message ?? e);
      const why = s === "asleep" ? "它睡着了，先在侧栏「休眠」里点一下唤醒"
        : /blocked|answer its dialog|refused/i.test(s) ? "它正等你在卡片里拍板，先点卡片"
        : /not_found|no terminal|exited|finished|lost/i.test(s) ? "这个对话已经关了" : "没发出去，去终端看看";
      notify({ title: "批注没发出去", body: why, level: "warning" });
    });
  }

  notesView(t) {
    if (!this.doc) return div().p(14).text_size(12).text_color(t.dim).child("在「协作与交付」里点一个 md、txt 或代码文件，就在这里打开。");
    let view = TextView.markdown("dn-doc", this.doc.src).selectable(true).raw_html(false)
      .on_selection_change((sel, cx) => { this.sel = sel?.range ? sel : null; cx.notify(); });
    for (const n of this.notes) view = view.highlight_range(n.start, n.end, t.working + "55");
    const name = this.doc.path.split("/").pop();
    return v_flex().flex_1().min_h(0)
      .child(h_flex().px(12).h(30).gap(6).items_center().flex_none().text_size(11.5)
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).tooltip(this.doc.path).child(name))
        .child(div().id("dn-reload").cursor_pointer().text_color(t.dim).hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => this.openDoc(this.doc.path, cx)).child("刷新")))
      .child(div().id("dn-body").flex_1().min_h(0).mx(10).px(10).py(6).rounded(8).border_1().border_color(t.border).bg(t.background)
        .overflow_y_scrollbar().text_size(12.5).child(view))
      .when(Boolean(this.sel), (el) => el.child(v_flex().mx(10).mt(8).p(8).gap(6).rounded(8).bg(t.raised).flex_none()
        .child(div().text_size(11).text_color(t.dim).truncate().child(`选中：${this.sel.text.replace(/\s+/g, " ")}`))
        .child(div().h(30).px(8).flex().items_center().rounded(7).border_1().border_color(t.accent).bg(t.background)
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .child(Input.new(this.note).w_full().text_size(12).text_color(t.foreground)))))
      .child(v_flex().mx(10).my(8).gap(4).flex_none()
        .children(this.notes.map((n, i) => h_flex().id(`dn-n${i}`).gap(6).items_start().text_size(11.5)
          .child(div().flex_none().text_color(t.dim).child(`${i + 1}. L${n.line}`))
          .child(div().flex_1().min_w(0).text_color(t.foreground).child(n.note))
          .child(div().id(`dn-x${i}`).flex_none().cursor_pointer().text_color(t.dim).hover((s) => s.text_color(t.blocked))
            .on_click((_e, cx) => { this.notes.splice(i, 1); cx.notify(); }).child("×"))))
        .when(this.notes.length > 0, (el) => el.child(div().id("dn-send").mt(4).h(30).flex().items_center().justify_center().rounded(7)
          .bg(t.solid).text_color(t.solid_foreground).text_size(12.5).cursor_pointer().hover((s) => s.opacity(0.85))
          .on_click((_e, cx) => this.sendNotes(cx)).child(`发给 Agent 去改（${this.notes.length} 条）`))));
  }

  tabs(t) {
    const tab = (id, label) => div().id(`dt-${id}`).px(10).h(26).flex().items_center().rounded(7).cursor_pointer()
      .text_size(12.5).text_color(this.tab === id ? t.foreground : t.dim)
      .when(this.tab === id, (el) => el.bg(t.raised))
      .hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { this.tab = id; save("tab", id); cx.notify(); });
    return h_flex().px(10).h(40).gap(4).items_center().flex_none().border_b(1).border_color(t.border)
      .child(tab("collab", "协作与交付").child("协作与交付"))
      .child(tab("notes", "批注").child(this.notes.length ? `批注 ${this.notes.length}` : "批注"))
      .child(tab("preview", "网页预览").child("网页预览"))
      .child(div().flex_1())
      .child(div().id("dt-hide").p(4).rounded(6).cursor_pointer().text_color(t.dim)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("收起右栏（⌘⇧J）")
        .on_click(() => run("layout.hide", { id: "panel" }))
        .child(svg("mods/workspace-chrome/panel-right.svg").size(15)));
  }

  section(t, title) {
    return div().px(14).pt(12).pb(6).text_size(11).font_medium().text_color(t.dim).child(title);
  }

  collab(t) {
    const { addr } = this.currentTarget();
    const kids = addr ? terminals().filter((k) => k.parent === addr && k.state === "live") : [];
    const base = this.cwd ? this.cwd.replace(/\/$/, "") + "/" : "";
    const shortPath = (p) => (base && p.startsWith(base)) ? p.slice(base.length) : p.split("/").slice(-2).join("/");
    const fileRow = (p, id, label) => h_flex().id(id).mx(10).px(6).h(24).gap(6).rounded(6).items_center().cursor_pointer()
      .hover((s) => s.bg(t.hover)).tooltip(p)
      .on_click((_e, cx) => {
        // HTML 不开外部浏览器，直接在抽屉里截图预览；文字文件进批注页；
        // 图片/视频/PDF 等用默认程序打开；其他（.command、.app、.pkg 这类可能直接运行的）只在 Finder 里显示。
        if (/\.html?$/i.test(p)) { this.url.set_value(p); this.tab = "preview"; save("tab", "preview"); this.shoot(cx, p); }
        else if (TEXT.test(p)) this.openDoc(p, cx);
        else if (VIEW.test(p)) exec("open", [p]).catch(() => {});
        else exec("open", ["-R", p]).catch(() => {});
        cx.notify();
      })
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(label));
    return v_flex().id("dr-collab").flex_1().min_h(0).overflow_y_scrollbar()
      .child(this.section(t, `子对话 ${kids.length || ""}`))
      .when(kids.length === 0, (el) => el.child(div().px(14).text_size(12).text_color(t.dim).child("这个对话没有派出子对话")))
      .children(kids.map((k) => v_flex().id(`dk-${k.address}`).mx(10).mb(6).p(8).gap(3).rounded(8).bg(t.raised).cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click(() => run("terminal.peek", { terminal: k.address }))
        .child(h_flex().gap(6).items_center().text_size(12.5)
          .child(div().size(7).rounded(4).flex_none().bg(t[k.status] ?? t.dim))
          .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(k.name || k.address)))
        .when(Boolean(say(k.report)), (el) => el.child(div().text_size(11.5).text_color(t.muted).max_h(48).overflow_hidden().child(say(k.report))))))
      .child(this.section(t, `本对话交付 ${this.chatFiles.length || ""}`))
      .when(this.chatFiles.length === 0, (el) => el.child(div().px(14).text_size(12).text_color(t.dim).child("这个对话里还没出现交付文件")))
      .children(this.chatFiles.map((p, i) => fileRow(p, `dcf-${i}`, shortPath(p))))
      .child(this.section(t, "最近 3 小时改动"))
      .when(this.files.length === 0, (el) => el.child(div().px(14).text_size(12).text_color(t.dim).child("没有")))
      .children(this.files.map((p, i) => fileRow(p, `df-${i}`, p.startsWith(base) ? p.slice(base.length) : p)));
  }

  preview(t) {
    const btn = (id, label, click, solid) => div().id(id).px(10).h(28).flex().items_center().flex_none().rounded(7).cursor_pointer()
      .text_size(12).when(solid, (el) => el.bg(t.solid).text_color(t.solid_foreground)).when(!solid, (el) => el.border_1().border_color(t.border).text_color(t.foreground))
      .hover((s) => s.opacity(0.85))
      .on_click((_e, cx) => click(cx)).child(label);
    return v_flex().flex_1().min_h(0)
      .child(v_flex().p(10).gap(8).flex_none()
        .child(div().h(30).px(8).flex().items_center().rounded(7).border_1().border_color(t.border).bg(t.background)
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .child(Input.new(this.url).w_full().text_size(12).text_color(t.foreground)))
        .child(h_flex().gap(6)
          .child(btn("dp-shot", this.busy ? "截图中…" : "截图预览", (cx) => this.shoot(cx), true))
          .child(btn("dp-dock", this.docked ? "关闭浏览器" : "浏览器打开", (cx) => this.browse(cx), false))
          .child(div().flex_1())
          .when(this.shotAt > 0, (el) => el.child(div().text_size(11).text_color(t.dim).child(ago(Date.now() - this.shotAt))))))
      .child(div().id("dp-img").flex_1().min_h(0).mx(10).mb(10).rounded(8).border_1().border_color(t.border).overflow_y_scrollbar().bg(t.background)
        .when(this.shotAt === 0, (el) => el.child(div().p(14).text_size(12).text_color(t.dim).child("填网址或本地 HTML，点「截图预览」。要点、要滚就点「浏览器打开」。")))
        .when(this.shotAt > 0, (el) => {
          // 图片要给出宽高才画得出来：按抽屉宽度、1280×1800 的比例算。
          const w = Math.max(200, (findNode(layout(), "panel")?.size?.px ?? 368) - 22);
          return el.child(image(SHOT).w(w).h(Math.round((w * 1800) / 1280)));
        }));
  }

  render() {
    const t = theme();
    return v_flex().size_full().bg(t.chrome).text_color(t.foreground)
      .child(this.tabs(t))
      .child(this.tab === "collab" ? this.collab(t) : this.tab === "notes" ? this.notesView(t) : this.preview(t));
  }
}
