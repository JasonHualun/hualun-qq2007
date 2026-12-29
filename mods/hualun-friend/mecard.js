// 花伦：「我」的资料卡用到的纯函数（不碰界面、不读写文件，方便单独测）。
// 火星文转换规则只写在下面 MARTIAN 这一份里；命令行 bin/herdr-martian 也是读这一段 JSON 来转，保证和界面一模一样。
// MARTIAN 两个标记之间必须是严格 JSON（双引号、无注释、无尾逗号），否则 herdr-martian 读不出来。

export const MARTIAN = /*MARTIAN-JSON*/ {
  "chars": {
    "的": "の", "我": "偶", "你": "伱", "是": "昰", "爱": "嗳", "不": "吥", "么": "庅", "了": "ㄋ",
    "一": "①", "个": "箇", "好": "恏", "心": "芯", "喜": "禧", "欢": "歡", "伤": "傷", "忆": "憶",
    "梦": "夢", "没": "沒", "有": "洧", "人": "亽", "这": "這", "说": "說", "们": "們", "会": "浍",
    "很": "佷", "要": "婹", "在": "茬", "就": "僦", "时": "塒", "小": "尛", "天": "兲", "可": "岢",
    "以": "苡", "还": "還", "女": "囡", "男": "侽", "美": "羙", "泪": "淚", "快": "赽", "乐": "樂",
    "恋": "戀", "难": "難", "过": "過", "为": "爲", "都": "嘟", "再": "侢", "见": "見", "对": "對",
    "情": "凊", "远": "遠", "只": "呮", "单": "單", "传": "傳", "冷": "泠",
    "爷": "爺", "吧": "叭"
  },
  "frames": [["╰☆", "☆╮"], ["ゞ", "灬"], ["★", "★"], ["丶", "ゞ"], ["灬", "丶"], ["ミ", "彡"], ["ヤ", "丶"], ["☆", "ゞ"]],
  "sigFrames": [["╰☆", "灬"], ["ゞ", "丶"], ["★", "☆"], ["╰ゞ", "ゞ╮"], ["灬", "ゞ"], ["ミ", "彡"]],
  "breaks": "，,。.、；;！!？? 　~～…",
  "sep": "丶",
  "deco": "╰╮☆★ゞ灬丶ミ彡ヤ"
} /*MARTIAN-END*/;

// 同一段文字算出同一个数，用来挑装饰（不随机，保证同一输入同一输出）。
export function textHash(s) {
  let h = 5381;
  for (const ch of String(s)) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0;
  return h;
}

const stripDeco = (s) => {
  const d = new Set([...MARTIAN.deco]);
  const a = [...s];
  while (a.length && d.has(a[0])) a.shift();
  while (a.length && d.has(a[a.length - 1])) a.pop();
  return a.join("");
};
const mapChars = (s) => [...s].map((c) => MARTIAN.chars[c] ?? c).join("");

// kind: "name"（昵称）或 "sig"（签名）。签名里的标点、空格换成「丶」。
export function toMartian(text, kind = "name") {
  const raw = String(text ?? "").trim();
  if (!raw) return "";
  let core = stripDeco(raw).trim();
  if (!core) return raw;
  if (kind === "sig") {
    const br = new Set([...MARTIAN.breaks]);
    let out = "";
    for (const c of core) {
      if (br.has(c)) { if (out && !out.endsWith(MARTIAN.sep)) out += MARTIAN.sep; }
      else out += c;
    }
    core = out.endsWith(MARTIAN.sep) ? out.slice(0, -MARTIAN.sep.length) : out;
  }
  const frames = kind === "sig" ? MARTIAN.sigFrames : MARTIAN.frames;
  const [l, r] = frames[textHash(core) % frames.length];
  return `${l}${mapChars(core)}${r}`;
}

// 「随机一个」用的词库（原创，2007 非主流味）。
export const RANDOM_POOL = {
  nameHead: ["葬爱", "冷少", "伤城", "残梦", "断弦", "墨染", "孤傲", "浅夏", "夜猫", "烟雨"],
  nameCore: ["小飞侠", "不睡觉的人", "风一样的男子", "回忆的猫", "排单的传说", "键盘侠", "爱吃泡面", "半杯可乐", "等你的人", "迷路的星星"],
  sigs: [
    "不要迷恋我，我只是个熬夜的传说",
    "心若没有栖息的地方，到哪里都是流浪",
    "你说的快乐，我还在等",
    "一个人的网吧，一个人的天涯",
    "没有你的QQ，再亮也是灰的",
    "我不是冷漠，只是懒得说话",
    "回忆是一座桥，却是通往寂寞的牢",
    "今天也要好好吃饭，好好睡觉",
  ],
  zodiacs: ["白羊座", "金牛座", "双子座", "巨蟹座", "狮子座", "处女座", "天秤座", "天蝎座", "射手座", "摩羯座", "水瓶座", "双鱼座"],
  mbtis: ["INTJ", "INTP", "ENTJ", "ENTP", "INFJ", "INFP", "ENFJ", "ENFP", "ISTJ", "ISFJ", "ESTJ", "ESFJ", "ISTP", "ISFP", "ESTP", "ESFP"],
  cities: ["北京", "上海", "广州", "深圳", "成都", "杭州", "青岛", "武汉", "西安", "长沙", "重庆", "南京"],
  hobbies: ["听周杰伦", "偷菜", "抢车位", "打劲舞团", "看韩剧", "踢球", "熬夜", "养QQ宠物", "写日志", "转发日志"],
  skills: ["熬夜", "装酷", "写非主流日志", "给好友改签名", "抢沙发", "挂QQ升太阳", "听歌单曲循环", "做 PPT", "讲冷笑话"],
};

const pickR = (arr, rng) => arr[Math.floor(rng() * arr.length) % arr.length];

// QQ 等级图标换算：1 星 = 1 级，4 级 = 1 个月亮，16 级 = 1 个太阳，64 级 = 1 个皇冠。
// 每类最多显示 3 个（再多也只画 3 个，跟 QQ 客户端一致），返回 [{ kind, count }]，kind 对应 hualun-agents/icons/grade-<kind>.png。
export function gradeParts(lv) {
  let n = Math.floor(Number(lv) || 0);
  if (!Number.isFinite(n) || n <= 0) return [];
  n = Math.min(n, 9999);
  const out = [];
  for (const [unit, kind] of [[64, "crown"], [16, "sun"], [4, "moon"], [1, "star"]]) {
    const c = Math.floor(n / unit);
    n -= c * unit;
    if (c > 0) out.push({ kind, count: Math.min(c, 3) });
  }
  return out;
}

// 没自定义等级时按名字算一个稳定等级（同人同名永远一样，4~59：月亮、太阳档），跟 textHash 一个思路。
export function gradeOf(name) {
  return 4 + (textHash(String(name ?? "")) % 56);
}

// rng 可传入（测试用），默认 Math.random。返回编辑弹窗的表单内容（原文，火星文由开关决定）。
export function randomProfile(rng = Math.random) {
  const P = RANDOM_POOL;
  const hobby1 = pickR(P.hobbies, rng);
  let hobby2 = pickR(P.hobbies, rng);
  if (hobby2 === hobby1) hobby2 = P.hobbies[(P.hobbies.indexOf(hobby1) + 1) % P.hobbies.length];
  return {
    name: `${pickR(P.nameHead, rng)}·${pickR(P.nameCore, rng)}`,
    sig: pickR(P.sigs, rng),
    avatar: `a${2 + Math.floor(rng() * 130) % 130}`,
    tags: [pickR(P.zodiacs, rng), pickR(P.mbtis, rng), pickR(P.cities, rng), hobby1, hobby2],
    skills: `${pickR(P.skills, rng)}、${pickR(P.skills, rng)}`.replace(/^(.+)、\1$/, "$1"),
  };
}

// me.json → 编辑弹窗表单。callName 是 profile.json 里的称呼，没写昵称时拿来当默认。
export function meToForm(me, callName = "") {
  const m = me && typeof me === "object" && !Array.isArray(me) ? me : {};
  const s = (k) => (typeof m[k] === "string" ? m[k].trim() : "");
  return {
    // name/sig 是卡上显示的（开了火星文就是火星文），nameRaw/sigRaw 是原文
    nameRaw: s("nameRaw") || s("name") || String(callName || "").trim(),
    sigRaw: s("sigRaw") || s("sig"),
    name: s("name") || (m.martian !== false ? toMartian(String(callName || "").trim(), "name") : String(callName || "").trim()),
    sig: s("sig"),
    avatar: s("avatar") || "a1",
    tags: s("profile") ? s("profile").split(/\s*·\s*/).filter(Boolean) : [],
    skills: s("skills"),
    qzoneUrl: s("qzoneUrl"),
    qzoneLabel: s("qzoneLabel"),
    grade: Number(m.grade) > 0 ? Math.floor(Number(m.grade)) : "",
    martian: m.martian !== false,
  };
}

// 表单 → 新的 me.json（保留原文件里其他字段，比如 group、modelLabel）。
export function formToMe(old, form) {
  const base = old && typeof old === "object" && !Array.isArray(old) ? { ...old } : {};
  const t = (v) => String(v ?? "").trim();
  const on = form.martian !== false;
  const name = t(form.name), sig = t(form.sig);
  const set = (k, v) => { if (v) base[k] = v; else delete base[k]; };
  // 框里是什么就存什么（火星文在编辑窗里点开关时已经转好）；原文另存
  set("name", name);
  set("nameRaw", t(form.nameRaw) || name);
  set("sig", sig);
  set("sigRaw", t(form.sigRaw) || sig);
  base.martian = on;
  set("avatar", t(form.avatar));
  const tags = (form.tags || []).map(t).filter(Boolean);
  set("profile", [...new Set(tags)].join(" · "));
  set("skills", t(form.skills));
  const url = t(form.qzoneUrl);
  set("qzoneUrl", /^https?:\/\//.test(url) ? url : "");
  set("qzoneLabel", t(form.qzoneLabel));
  set("grade", Number(form.grade) > 0 ? Math.floor(Number(form.grade)) : 0);
  return base;
}
