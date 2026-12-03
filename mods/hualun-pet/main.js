// 花伦：桌宠（QQ 皮肤下为 2007 真·动态企鹅 QGG，59 帧动作循环；其他皮肤下为像素小猫）。
// 动作帧来自 QQpet-codex 精灵图切帧：idle / waving / jumping / running / review / waiting / failed。
import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, spaces, shared, setShared, theme, run, props, closeOverlay, home, readTextFile, exec } from "herdr";
// 数据文件夹：先看指针 ~/.config/herdr-app/hualun-qq2007.json 里的 dataDir，没有就用旧位置 ~/.claude/herdr-quota。
// DATA 先给旧位置，指针读到后改掉；一启动就要读数据的地方先 await DATA_READY。
let DATA = `${home()}/.claude/herdr-quota`;
const DATA_READY = readTextFile(`${home()}/.config/herdr-app/hualun-qq2007.json`).then((x) => {
  try { let d = JSON.parse(x || "{}").dataDir; if (typeof d === "string" && d.startsWith("~/")) d = home() + d.slice(1); if (typeof d === "string" && (d.startsWith("/") || /^[A-Za-z]:[\\/]/.test(d))) DATA = d.replace(/[\/]+$/, "") || d; } catch {}
  return DATA;
}).catch(() => DATA);
const dread = (rel) => DATA_READY.then((d) => readTextFile(`${d}/${rel}`));

// 用户称呼：读 <数据文件夹>/profile.json 的 callName，没填默认「你」。CALL 给界面用，PCALL 给发给 AI 的提示词用（默认「用户」，避免「跟你说话」指错人）。
let CALL = "你";
let PCALL = "用户";
try {
  dread(`profile.json`).then((x) => {
    const v = String(JSON.parse(x).callName || "").trim();
    if (v) { CALL = v; PCALL = v; }
  }).catch(() => {});
} catch {}
// 换皮肤：冰蓝配色按当前皮肤换成对应颜色
const SKIN_KEY = {"#ffffff": "msgBg", "#12365c": "btnText", "#f7fbff": "btnTop", "#cce4fa": "btnBot", "#5994c9": "btnBorder", "#6ba2d4": "border"};
const skc = (hex) => (shared("hualun.qqPalette") ?? {})[SKIN_KEY[hex]] ?? hex;

const gloss = (el, top, bottom, h) => el.relative().bg(bottom).child(div().absolute().top(0).left(0).right(0).h(h / 2).bg(top));

const FRAME_COUNTS = {
  idle: 6,
  waving: 4,
  jumping: 5,
  running: 6,
  "running-left": 8,
  "running-right": 8,
  waiting: 6,
  review: 8,
  failed: 8,
};

const IDLE_QQ = [
  "主人，今天也要加油打工鸭~",
  "{称}喝口水，别光盯着终端啦~",
  "非主流永不为奴，AI 继续干活！",
  "肚子有点咕噜噜，赏条小鱼干呗~",
  "点我逗逗我，心情好干活快！",
  "都忙完啦，要不要逛逛 QQ 空间？",
];
const IDLE_CAT = ["喵～", "{称}，喝口水", "都忙完啦", "摸摸头？"];

const PAT_LINES = [
  "嘿嘿，举起小拳头给{称}打气！心情+2~",
  "摸摸头，今天又是元气满满的 Q 宠！",
  "哎呀别戳我红围巾啦 >_<",
  "{称}加油，我帮你盯着那帮 AI！",
];
const FEED_LINES = [
  "端起小绿碗干饭啦！真香，心情+4~",
  "咕噜咕噜喝汤吃饭，干劲十足！",
  "谢谢{称}投喂，吃饱继续监工~",
];
const SING_LINES = [
  "🎤 啦啦啦~ 来一首2007经典《素颜》！",
  "🎤 啊~~ 谁在用琵琶弹奏一曲东风破~",
  "🎤 唱首歌给{称}提提神，心情+3！",
];

// ---------- 情绪价值：干久了提醒喝水、起来动动，夜深劝睡，夸夸，欢迎回来 ----------
// 「在干活」= 键盘鼠标在动（macOS 自带的空闲时长，不看你敲了什么）；离开 5 分钟以上算歇过了，计时从头算。
const MIN = 60000;
const CARE = { water: 45, move: 90, rest: 5, away: 30, snooze: 10, ignore: 15, night: 30, praiseGap: 60 };
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const WATER_LINES = [
  "{称}，连着肝了 {m} 分钟啦，喝口水呗~ 💧",
  "滴滴~ 补水时间到！端起杯子咕咚两口再继续~",
  "{m} 分钟没歇了，多喝水对身体好，偶帮你盯着 AI~",
  "报告！{称}的水杯已经寂寞了 {m} 分钟 🥤",
];
const MOVE_LINES = [
  "坐了 {m} 分钟啦！站起来伸个懒腰，看看窗外~ 🙆",
  "起来走两步嘛，腰会谢谢你的！AI 偶先替你盯着~",
  "{称}，{m} 分钟没挪窝了，活动活动脖子再战！",
];
const NIGHT_LINES = {
  0: ["都 12 点多啦，今天的活差不多就收工吧~ 🌙", "过零点了哦，AI 可以通宵，{称}不行嘛~"],
  1: ["1 点多了！明天还要早起呢，早点睡嘛 😴", "{称}，熬夜伤肝，偶先帮你把 AI 盯着，你去睡~"],
  2: ["2 点了！！再不睡偶要生气了 >_<", "我晕，都 2 点多了，赶紧关灯睡觉觉！"],
  3: ["凌晨 3 点了{称}……身体要紧，快去睡吧 🥺", "我靠，3 点多了还不睡？AI 跑着呢，你放心睡！"],
};
const PRAISE_DONE = [
  "哇，{n} 个活都交了！{称}带队有方，顶你！👍",
  "一口气搞定 {n} 个，今天效率爆表~ 🎉",
];
const PRAISE_DECIDE = [
  "连拍 {n} 次板，辛苦啦{称}！喝口水歇歇~",
  "拍板拍到手软了吧？{称}最靠谱！",
];
const WELCOME_LINES = [
  "欢迎回来~ 你离开的 {m} 分钟里，AI 交了 {n} 个活 ✅",
  "{称}回来啦！刚才 {m} 分钟偶一直在站岗，干完了 {n} 个~",
];
const WELCOME_IDLE = ["欢迎回来~ 歇了 {m} 分钟，满血复活了吧！", "{称}回来啦~ 偶一直在这儿等你哦 🐧"];
const fill = (t, o) => t.replace(/\{(\w)\}/g, (_x, k) => String(o[k] ?? ""));
const today = () => new Date().toDateString();

export default class Pet extends View {
  init(_p, cx) {
    setShared("hualun.petId", props()?.overlay ?? null);  // 顶栏「Q宠」按钮靠它知道桌宠开着没，好做开关
    this.tick = 0;
    this.frame = 0;
    this.mood = Math.max(20, Math.min(100, Number(localStorage.getItem("pet.mood") ?? 98) || 98));
    this.hudOpen = false;
    this.reply = null;      // { text, badge, anim, until }
    this.quickQueue = [];   // 聊天窗「▶ 快捷」发来的回执队列
    this.tempOpen = false;  // 是否因快捷回执临时叫出来的（点完「收到」自动关）
    this.initCare();
    this.pullQuick(cx, false);
    cx.timer.every(250, (cx) => this.pullQuick(cx, true));
    cx.timer.every(30000, (cx) => this.careTick(cx));
    // 180ms 切一帧，在所有 QQ 皮肤（动态企鹅）下刷新。
    cx.timer.every(180, (cx) => {
      if (!String(shared("hualun.skin") || "QQ冰蓝").startsWith("QQ")) return;
      this.frame++;
      cx.notify();
    });
    cx.timer.every(4000, (cx) => {
      this.tick++;
      // 爱心值只靠陪它（喂食、逗它、K歌、睡觉、点「喝了/动过了」）涨；AI 交活不算。没人陪每 10 分钟 -1，最低 30
      if (this.tick % 150 === 0 && this.mood > 30) this.addMood(-1);
      cx.notify();
    });
  }

  addMood(delta) {
    this.mood = Math.max(10, Math.min(100, this.mood + delta));
    try { localStorage.setItem("pet.mood", String(this.mood)); } catch {}
  }

  initCare() {
    const now = Date.now();
    this.activeSince = now;        // 这一段连续在干活从什么时候开始
    this.waterAt = now + CARE.water * MIN;
    this.moveAt = now + CARE.move * MIN;
    this.awayFrom = 0;             // 离开电脑的起点（0 = 人在）
    this.awayDone = 0;             // 离开期间交了几个活
    this.nightAt = 0;              // 上次劝睡的时间
    this.praiseAt = 0;             // 上次夸的时间
    this.doneLog = [];             // 最近交活、拍板的时间点，用来判断「一连好几个」
    this.decideLog = [];
    this.lastWait = agents().filter((a) => a.status === "blocked").length;
    this.care = null;              // 正挂着的关心气泡 { kind, text, badge, anim, since, ask }
    try {
      const d = JSON.parse(localStorage.getItem("pet.water") || "{}");
      this.water = d.day === today() ? d.n : 0;
    } catch { this.water = 0; }
  }

  // 每 30 秒看一眼：人在不在、干了多久、AI 交了几个活、该不该冒关心气泡
  careTick(cx) {
    exec("/bin/sh", ["-c", "ioreg -c IOHIDSystem | awk '/HIDIdleTime/ {print int($NF/1000000000); exit}'"]).then((r) => {
      const idle = Number(String(r.stdout ?? "").trim());
      if (!Number.isFinite(idle)) return;
      this.careStep(idle * 1000, cx);
    }).catch(() => {});
  }

  careStep(idleMs, cx) {
    const now = Date.now();
    const all = agents();
    // 交活、拍板计数（拍板 = 在等你的少了）
    const done = all.filter((a) => a.status === "done").length;
    const wait = all.filter((a) => a.status === "blocked").length;
    if (this.careDone !== undefined && done > this.careDone) {
      for (let i = 0; i < done - this.careDone; i++) this.doneLog.push(now);
      if (this.awayFrom) this.awayDone += done - this.careDone;
    }
    if (wait < this.lastWait && !this.awayFrom) for (let i = 0; i < this.lastWait - wait; i++) this.decideLog.push(now);
    this.careDone = done; this.lastWait = wait;
    const win = now - 30 * MIN;
    this.doneLog = this.doneLog.filter((x) => x > win);
    this.decideLog = this.decideLog.filter((x) => x > win);

    // 人走开了：空闲超过 5 分钟
    if (idleMs >= CARE.rest * MIN) {
      if (!this.awayFrom) { this.awayFrom = now - idleMs; this.awayDone = 0; }
      // 歇过了，挂着的喝水/动动提醒作废
      if (this.care && (this.care.kind === "water" || this.care.kind === "move")) this.care = null;
      return;
    }
    // 人回来了
    if (this.awayFrom) {
      const away = Math.round((now - idleMs - this.awayFrom) / MIN);
      this.awayFrom = 0;
      this.activeSince = now - idleMs;
      this.waterAt = now + CARE.water * MIN;
      this.moveAt = now + CARE.move * MIN;
      if (away >= CARE.away) {
        const n = this.awayDone;
        this.showCare(cx, { kind: "welcome", text: fill(pick(n ? WELCOME_LINES : WELCOME_IDLE), { m: away, n }), badge: "👋", anim: "waving" }, 9000);
        return;
      }
    }
    // 挂着的关心气泡没人理：过一会儿收起，稍后再提醒
    if (this.care?.ask && now - this.care.since > 5 * MIN) {
      if (this.care.kind === "water") this.waterAt = now + CARE.ignore * MIN;
      if (this.care.kind === "move") this.moveAt = now + CARE.ignore * MIN;
      this.care = null;
    }
    if (this.care) return;
    const m = Math.round((now - this.activeSince) / MIN);
    const h = new Date().getHours();
    if (h < 5 && now - this.nightAt > CARE.night * MIN) {
      this.nightAt = now;
      return this.showCare(cx, { kind: "night", text: pick(NIGHT_LINES[Math.min(h, 3)]), badge: "🌙", anim: "waiting" }, 12000);
    }
    if (now >= this.moveAt) return this.showCare(cx, { kind: "move", text: fill(pick(MOVE_LINES), { m }), badge: "🙆", anim: "jumping", ask: ["动过了 ✅", "等会儿"] });
    if (now >= this.waterAt) return this.showCare(cx, { kind: "water", text: fill(pick(WATER_LINES), { m }), badge: "💧", anim: "waving", ask: ["喝了 ✅", "等会儿"] });
    if (now - this.praiseAt > CARE.praiseGap * MIN) {
      if (this.doneLog.length >= 3) {
        this.praiseAt = now; const n = this.doneLog.length; this.doneLog = [];
        return this.showCare(cx, { kind: "praise", text: fill(pick(PRAISE_DONE), { n }), badge: "🎉", anim: "jumping" }, 8000);
      }
      if (this.decideLog.length >= 5) {
        this.praiseAt = now; const n = this.decideLog.length; this.decideLog = [];
        return this.showCare(cx, { kind: "praise", text: fill(pick(PRAISE_DECIDE), { n }), badge: "💪", anim: "waving" }, 8000);
      }
    }
  }

  // ms：不需要按按钮的气泡显示多久；带按钮的一直挂着，等你点或 5 分钟没理再收
  showCare(cx, c, ms = 0) {
    this.care = { ...c, text: String(c.text).replace(/\{称\}/g, CALL), since: Date.now(), until: c.ask ? 0 : Date.now() + ms };
    this.frame = 0;
    cx.notify();
  }

  answerCare(ok, cx) {
    const c = this.care;
    if (!c) return;
    const now = Date.now();
    this.care = null;
    if (c.kind === "water") {
      if (ok) {
        this.water += 1;
        try { localStorage.setItem("pet.water", JSON.stringify({ day: today(), n: this.water })); } catch {}
        this.addMood(3);
        this.waterAt = now + CARE.water * MIN;
        return this.say(`好耶！今天第 ${this.water} 杯水，心情+3~`, cx, 5000, `💧×${this.water}`, "jumping");
      }
      this.waterAt = now + CARE.snooze * MIN;
      return this.say(`好嘞，${CARE.snooze} 分钟后偶再叫你~`, cx, 4000, "⏰", "idle");
    }
    if (c.kind === "move") {
      if (ok) {
        this.addMood(3);
        this.moveAt = now + CARE.move * MIN;
        this.waterAt = Math.max(this.waterAt, now + 15 * MIN);
        return this.say("舒服~ 活动完再战，{称}最棒！心情+3", cx, 5000, "🙆 +3", "jumping");
      }
      this.moveAt = now + CARE.snooze * MIN;
      return this.say(`行，${CARE.snooze} 分钟后再来催你~`, cx, 4000, "⏰", "idle");
    }
  }

  pullQuick(cx, doNotify = true) {
    const incoming = shared("hualun.petQuickQueue");
    if (!Array.isArray(incoming) || incoming.length === 0) return;
    setShared("hualun.petQuickQueue", []);
    for (const m of incoming) {
      if (!m || !m.title) continue;
      if (m.autoClose) this.tempOpen = true;
      this.quickQueue.push(m);
    }
    this.frame = 0;
    if (doNotify) cx.notify();
  }

  ackQuick(cx) {
    this.quickQueue.shift();
    if (this.quickQueue.length === 0 && this.tempOpen) {
      this.tempOpen = false;
      setShared("hualun.petId", null);
      closeOverlay(props().overlay);
      return;
    }
    this.frame = 0;
    cx.notify();
  }

  toggleHud(cx) {
    this.hudOpen = !this.hudOpen;
    cx.notify();
  }

  say(text, cx, ms = 5500, badge = "", anim = "waving") {
    this.reply = { text: String(text).replace(/\{称\}/g, CALL), badge, anim, until: Date.now() + ms };
    this.frame = 0;
    cx.notify();
  }

  doFeed(cx) {
    this.addMood(4);
    this.say(FEED_LINES[Math.floor(Math.random() * FEED_LINES.length)], cx, 5500, "🍚 +4", "review");
  }

  doPat(cx) {
    this.addMood(2);
    this.say(PAT_LINES[Math.floor(Math.random() * PAT_LINES.length)], cx, 5500, "❤️ +2", "jumping");
  }

  doSing(cx) {
    this.addMood(3);
    this.say(SING_LINES[Math.floor(Math.random() * SING_LINES.length)], cx, 5500, "🎤 +3", "waving");
  }

  doSleep(cx) {
    this.addMood(2);
    this.say("钻进波点小被子眯一会儿 Zzz... 心情+2", cx, 6500, "💤 +2", "waiting");
  }

  doWork(cx) {
    const all = agents();
    const wait = all.filter((a) => a.status === "blocked").length;
    const work = all.filter((a) => a.status === "working").length;
    const done = all.filter((a) => a.status === "done").length;
    if (wait) {
      this.say(`报告${CALL}！有 ${wait} 个 AI 卡着等你拍板，我带你过去！`, cx, 4500, "⚡ 拍板", "jumping");
      run("hualun-agents.next_pending");
      return;
    }
    if (work) {
      this.addMood(1);
      this.say(`巡逻完毕：${work} 个 AI 正在埋头苦干，没摸鱼！`, cx, 5500, "🏃 巡逻", "running");
      return;
    }
    if (done) {
      this.say(`报告！有 ${done} 个活干完了等你验收，点我带你去看~`, cx, 5500, "✅ 验收", "jumping");
      run("hualun-agents.next_pending");
      return;
    }
    this.say("全员空闲中~ 我先盖被子打个盹 Zzz", cx, 6000, "💤 空闲", "waiting");
  }

  stateInfo(isQQ) {
    // 聊天窗「▶ 快捷」发来的回执最高优且常驻，直到用户点「收到」才关闭。
    if (this.quickQueue.length > 0) {
      const q = this.quickQueue[0];
      const warn = q.level === "warning" || q.level === "error";
      return { text: q.title, hot: false, anim: warn ? "failed" : "waving", badge: warn ? "⚠" : "📌", quick: q, warn };
    }
    // 刚点击互动按钮（喂食/K歌/逗它/睡觉）5 秒内优先播互动动作，不被「等你拍板」抢走画面。
    if (this.reply && Date.now() < this.reply.until) {
      return { text: this.reply.text, hot: false, anim: this.reply.anim || "waving", badge: this.reply.badge || "" };
    }
    const all = agents();
    const wait = all.filter((a) => a.status === "blocked").length;
    const work = all.filter((a) => a.status === "working").length;
    if (wait) {
      const a = all.find((x) => x.status === "blocked");
      const tab = spaces().flatMap((s) => s.tabs).find((tb) => tb.id === a.tab);
      const name = tab?.named ? tab.name : String(a.title ?? "").replace(/^[^\p{L}\p{N}]+/u, "") || a.space_name;
      return { text: wait > 1 ? `主人，「${name}」等 ${wait} 个在等你拍板呢~` : `主人，「${name}」等你拍板呢~`, hot: true, anim: "waving", badge: "⚡" };
    }
    // 关心气泡排在「等你拍板」后面：拍板优先，处理完再冒出来
    if (this.care && (this.care.ask || Date.now() < this.care.until)) {
      return { text: this.care.text, hot: false, anim: this.care.anim, badge: this.care.badge, ask: this.care.ask };
    }
    if (this.care && !this.care.ask) this.care = null;
    if (work) return { text: `${work} 个在干活，我盯着呢~`, hot: false, anim: "running", badge: "" };
    const pool = isQQ ? IDLE_QQ : IDLE_CAT;
    const sleepy = this.tick % 6 === 5;
    return { text: sleepy ? "有点困了，眯一小会儿 Zzz..." : pool[this.tick % pool.length].replace(/\{称\}/g, CALL), hot: false, anim: sleepy ? "waiting" : "idle", badge: sleepy ? "💤" : "" };
  }

  render() {
    const t = theme();
    const isQQ = String(shared("hualun.skin") || "QQ冰蓝").startsWith("QQ");
    const { text, hot, anim, badge, ask, quick, warn } = this.stateInfo(isQQ);
    const total = FRAME_COUNTS[anim] ?? 6;
    const idx = this.frame % total;
    const sprite = `mods/hualun-pet/frames/${anim}_${idx}.png`;

    const hudBtn = (id, label, onClick) => div().id(id).px(4).h(18).flex().items_center().rounded(3).cursor_pointer()
      .bg(skc("#ffffff")).border_1().border_color(skc("#6ba2d4")).text_size(10).text_color(skc("#12365c"))
      .hover((s) => s.bg("#ffe899").border_color("#c98d1e"))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => onClick(cx))
      .child(label);

    const bubbleBorder = hot ? t.blocked : warn ? (isQQ ? "#d97706" : t.blocked) : isQQ ? "#c9972e" : t.border;
    const bubbleBg = hot ? t.blocked : warn ? (isQQ ? "#fff7ed" : t.surface) : isQQ ? "#fff9db" : t.surface;
    const bubbleColor = hot ? "#ffffff" : warn ? (isQQ ? "#7c2d12" : t.foreground) : isQQ ? "#3a2808" : t.foreground;
    const quickLines = quick?.body ? String(quick.body).split(/\r?\n/).filter((l) => l.length > 0) : [];

    // 按住企鹅拖动时告诉聊天窗「别选字」：Herdr 拖浮窗时，按键也会落到底下聊天记录上，被当成拖选文字（松手就撤）
    return v_flex().id("pet").items_center().gap(2).cursor_pointer()
      .on_mouse_down("left", () => { setShared("hualun.petDrag", Date.now()); })
      .on_window_mouse_up("left", () => { if (shared("hualun.petDrag")) setShared("hualun.petDrag", 0); })
      .child(h_flex().w_full().justify_end()
        .child(div().id("pet-x").px(5).rounded(8).text_size(11).text_color(t.dim).bg(t.surface + "cc")
          .hover((s) => s.text_color(t.blocked))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click(() => { this.quickQueue = []; this.tempOpen = false; setShared("hualun.petId", null); closeOverlay(props().overlay); }).child("×")))
      // 气泡和企鹅本体不拦截 mouse_down，按住即可自由拖动整个 Q 宠窗口。
      .child(div().id("pet-bubble").max_w(quick ? 260 : 188).px(8).py(4).rounded(8).border_1()
        .border_color(bubbleBorder)
        .bg(bubbleBg)
        .text_size(11).text_color(bubbleColor)
        .on_click((_e, cx) => (quick ? null : hot ? run("hualun-agents.next_pending") : ask ? null : this.doPat(cx)))
        .child(quick
          ? v_flex().gap(2)
            .child(div().font_bold().child(quick.title))
            .children(quickLines.map((line) => div().text_size(11).child(line)))
          : text))
      .when(Boolean(quick), (el) => el.child(h_flex().gap(4)
        .child(hudBtn("pet-quick-ok", this.quickQueue.length > 1 ? `收到 (${this.quickQueue.length})` : "收到", (cx) => this.ackQuick(cx)))))
      .when(Boolean(ask && !quick), (el) => el.child(h_flex().gap(4)
        .child(hudBtn("pet-care-ok", ask[0], (cx) => this.answerCare(true, cx)))
        .child(hudBtn("pet-care-later", ask[1], (cx) => this.answerCare(false, cx)))))
      .child(div().id("pet-cat").relative()
        .on_click((_e, cx) => (quick ? null : hot ? run("hualun-agents.next_pending") : this.doPat(cx)))
        .child(isQQ
          ? image(sprite).w(104).h(104)
          : image("mods/hualun-pet/cat.png").w(96).h(115))
        .when(Boolean(badge), (el) => el.child(div().absolute().top(2).right(-4).px(4).py(1).rounded(6)
          .bg("#fff3b8").border_1().border_color("#d69d2c").text_size(10).font_bold().text_color("#7a3d00").child(badge))))
      .child(this.hudOpen
        ? gloss(h_flex().id("pet-hud").px(5).h(23).gap(3).items_center().rounded(6)
          .border_1().border_color(isQQ ? skc("#5994c9") : t.border), isQQ ? skc("#f7fbff") : t.surface, isQQ ? skc("#cce4fa") : t.raised, 23)
          .child(div().relative().text_size(10).text_color(isQQ ? skc("#12365c") : t.muted).child(`♥${this.mood}`))
          .child(div().relative().child(hudBtn("pet-feed", "喂食", (cx) => this.doFeed(cx))))
          .child(div().relative().child(hudBtn("pet-sing", "K歌", (cx) => this.doSing(cx))))
          .child(div().relative().child(hudBtn("pet-pat", "逗它", (cx) => this.doPat(cx))))
          .child(div().relative().child(hudBtn("pet-sleep", "睡觉", (cx) => this.doSleep(cx))))
          .child(div().relative().child(hudBtn("pet-work", "巡逻", (cx) => this.doWork(cx))))
          .child(div().relative().child(hudBtn("pet-hud-toggle", "▴", (cx) => this.toggleHud(cx))))
        : gloss(h_flex().id("pet-hud").px(6).h(22).gap(4).items_center().rounded(11)
          .border_1().border_color(isQQ ? skc("#5994c9") : t.border), isQQ ? skc("#f7fbff") : t.surface, isQQ ? skc("#cce4fa") : t.raised, 22)
          .child(div().relative().text_size(10).text_color(isQQ ? skc("#12365c") : t.muted).child(`♥${this.mood}`))
          .child(div().relative().child(hudBtn("pet-hud-toggle", "▾", (cx) => this.toggleHud(cx)))));
  }
}
