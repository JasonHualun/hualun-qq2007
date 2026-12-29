// 花伦：QQ 2007「添加 / 编辑身份 Agent 好友」弹窗。
// 持久化保存到 <数据文件夹>/friends.json；添加成功播原版 QQ 咳嗽声（cough.wav）。
import { View, div, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea } from "gpui-base";
import { exec, home, props, closeOverlay, readTextFile, writeTextFile, pickFolder, pickFiles, setShared, shared, notify } from "herdr";
import { toMartian, randomProfile, meToForm, formToMe, gradeParts, gradeOf } from "./mecard.js";
// 数据文件夹：先看指针 ~/.config/herdr-app/hualun-qq2007.json 里的 dataDir，没有就用旧位置 ~/.claude/herdr-quota。
// DATA 先给旧位置，指针读到后改掉；一启动就要读数据的地方先 await DATA_READY。
let DATA = `${home()}/.claude/herdr-quota`;
const DATA_READY = readTextFile(`${home()}/.config/herdr-app/hualun-qq2007.json`).then((x) => {
  try { let d = JSON.parse(x || "{}").dataDir; if (typeof d === "string" && d.startsWith("~/")) d = home() + d.slice(1); if (typeof d === "string" && (d.startsWith("/") || /^[A-Za-z]:[\\/]/.test(d))) DATA = d.replace(/[\/]+$/, "") || d; } catch {}
  return DATA;
}).catch(() => DATA);
const dread = (rel) => DATA_READY.then((d) => readTextFile(`${d}/${rel}`));

// 换皮肤：下面代码里写的是冰蓝配色，显示时按当前皮肤换成对应颜色（皮肤表在 hualun-agents 的 SKINS）
const SKIN_KEY = {"#ffffff": "msgBg", "#2475c9": "primary", "#2f84d4": "barBot", "#17579d": "barBorder", "#175599": "primaryDark", "#15569c": "primaryDark", "#14365a": "btnText", "#5b7898": "headSub", "#6f8aa4": "headSub", "#79a7d4": "border", "#7aaed8": "border", "#8abae8": "border", "#4b8bc5": "btnBorder", "#e6f2ff": "navBg", "#e8f3ff": "navBg", "#e4f2fd": "navBg", "#9cc3e6": "borderSoft", "#b8d4ee": "borderSoft", "#a9cbea": "borderSoft", "#b5d4f0": "borderSoft", "#a6c9e8": "secBorder", "#0b2c52": "headText", "#f3f9ff": "headTop", "#f7fbff": "headTop", "#f6fbff": "toolTop", "#dbeeff": "btnBot", "#d4e8fa": "btnBot", "#f5faff": "btnTop", "#fbfdff": "btnTop", "#f3f8fd": "btnTop", "#174370": "navText", "#eff7fe": "chatBg", "#eef7ff": "codeBg", "#eef5fc": "secTop", "#e1f0fc": "secTop", "#cde2f5": "secBot", "#cce4f8": "secBot", "#e2f0fc": "toolBot", "#dceefc": "codeHead", "#d7ebfb": "headBot", "#0b5cb8": "aiColor"};
const skc = (hex) => (shared("hualun.qqPalette") ?? {})[SKIN_KEY[hex]] ?? hex;

// 自己的图片当头像：复制进 avatars/custom/（Herdr 只能显示自己目录里的图），居中裁成正方形、缩到 128 像素。
const AVA_CUSTOM = "mods/hualun-agents/avatars/custom";
const AVA_SH = 'mkdir -p "$(dirname "$2")" && w=$(sips -g pixelWidth "$1" | awk \'/pixelWidth/{print $2}\') && h=$(sips -g pixelHeight "$1" | awk \'/pixelHeight/{print $2}\') && m=$(( w < h ? w : h )) && sips -s format png -c "$m" "$m" "$1" --out "$2" >/dev/null && sips -Z 128 "$2" >/dev/null';
const isCustomAva = (v) => /[/.]/.test(v || "");
const AVATARS = Array.from({ length: 130 }, (_, i) => `a${i + 2}`);
const DEFAULT_GROUPS = ["葬爱·ゞAI家族灬"];
const DEFAULT_MODELS_CFG = {
  defaultProvider: "claude",
  providers: [
    { id: "claude", label: "Claude", defaultModel: "opus", defaultLevel: "medium", models: [{ id: "opus", label: "Opus 5.6" }, { id: "sonnet", label: "Sonnet 5.6" }, { id: "haiku", label: "Haiku 5.5", levels: ["low", "medium", "high"] }, { id: "claude-opus-5-5", label: "Opus 5.5", levels: ["low", "medium", "high"] }], levels: ["low", "medium", "high", "xhigh", "max"] },
    { id: "gemini", label: "Gemini", defaultModel: "gemini-4-neon", defaultLevel: "medium", models: [{ id: "gemini-4-neon", label: "4 Neon" }, { id: "gemini-4-carbon", label: "4 Carbon" }, { id: "gemini-helium", label: "Helium", levels: ["low", "medium", "high", "xhigh"] }, { id: "gemini-4-hydrogen", label: "4 Hydrogen", levels: ["low", "medium", "high", "xhigh"] }, { id: "gemini-3.8-flash", label: "3.8 Flash" }], levels: ["low", "medium", "high"] },
    { id: "codex", label: "Codex", defaultModel: "", defaultLevel: "medium", models: [{ id: "", label: "默认" }], levels: ["low", "medium", "high"] },
    { id: "pi", label: "Pi", defaultModel: "", defaultLevel: "medium", models: [{ id: "", label: "默认" }], levels: ["low", "medium", "high"] },
    { id: "codebuddy", label: "CodeBuddy", defaultModel: "hy4flash-free", defaultLevel: "medium", models: [{ id: "hy4flash-free", label: "Hy4 Flash (免费)" }, { id: "glm-5.4", label: "GLM-5.4" }, { id: "deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash" }, { id: "kimi-k3.1-pro", label: "Kimi K3.1 Pro" }, { id: "minimax-m4", label: "MiniMax M4" }], levels: ["low", "medium", "high"] },
    { id: "doubao", label: "豆包", defaultModel: "seed-lite-7b", defaultLevel: "medium", models: [{ id: "seed-lite-7b", label: "豆包 2.1 Lite" }, { id: "4", label: "Doubao 2.1 Turbo" }, { id: "9", label: "Auto" }, { id: "person-deepseek-v4-1-flash-261017", label: "DeepSeek V4.1 Flash" }, { id: "person-glm-5-4", label: "GLM 5.4" }, { id: "person-qwen4-max", label: "Qwen 4 Max" }, { id: "person-kimi-k3-1-pro-261111", label: "Kimi K3.1 Pro" }, { id: "person-minimax-m4", label: "MiniMax M4" }], levels: ["low", "medium", "high"] },
    // 本地模型名因人而异，由安装脚本从 `ollama list` 取后写进 models.json；这里不写死。
    { id: "ollama", label: "本地模型", defaultModel: "", defaultLevel: "", models: [], levels: [] },
  ],
};
const LEVEL_LABELS = { low: "低", medium: "中", high: "高", xhigh: "超高", max: "最高" };
const NON_MAIN = [
  (s) => `葬爱·ゞ${s}灬`,
  (s) => `冷少·ヤ${s}丶`,
  (s) => `傷城·★${s}★`,
  (s) => `殘夢·☆${s}ゞ`,
  (s) => `斷弦·灬${s}丶`,
  (s) => `墨染·ミ${s}彡`,
  (s) => `孤傲·ゞ${s}丶`,
  (s) => `淺夏·ヤ${s}灬`,
];
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const PERSONA_POOL = {
  archetypes: [
    { tag: "御姐", gender: "女", age: [28, 34], vibe: "气场强、果断护短、说话干脆利落" },
    { tag: "萝莉", gender: "女", age: [18, 22], vibe: "古灵精怪、反应快、爱撒娇但干活不糊弄" },
    { tag: "毒舌女王", gender: "女", age: [26, 32], vibe: "嘴毒心善、一针见血、最擅长挑刺" },
    { tag: "软萌学妹", gender: "女", age: [20, 24], vibe: "温柔细心、爱鼓励人、做事认真" },
    { tag: "冷面大叔", gender: "男", age: [34, 41], vibe: "冷幽默、沉得住气、先定调再动手" },
    { tag: "热血小哥", gender: "男", age: [22, 26], vibe: "手快急性子、直爽冲劲足" },
    { tag: "佛系老哥", gender: "男", age: [30, 36], vibe: "稳重松弛、不慌不忙、兜底靠谱" },
    { tag: "毒舌甜妹", gender: "女", age: [23, 27], vibe: "表面甜甜的、吐槽极准、细节控" },
  ],
  zodiacs: ["白羊座", "金牛座", "双子座", "巨蟹座", "狮子座", "处女座", "天秤座", "天蝎座", "射手座", "摩羯座", "水瓶座", "双鱼座"],
  bloods: ["A型", "B型", "O型", "AB型"],
  mbtis: ["ENTJ", "INTJ", "ENFP", "INTP", "ISTJ", "ENTP", "INFJ", "ESTP", "ISFP", "ESFJ", "ISTP", "ENFJ"],
  regions: [
    { name: "东北", talk: "偶尔带点东北爽快味（如「没毛病」「整明白」「妥妥的」），正文保持清晰普通话" },
    { name: "川渝", talk: "偶尔带点川渝爽辣语感（如「莫慌」「巴适」「搞快点」），正文保持清晰普通话" },
    { name: "广东", talk: "偶尔带点粤语务实词（如「搞掂」「稳阵」「唔使急」），正文保持清晰普通话" },
    { name: "闽南", talk: "偶尔带点闽南松弛感（如「安啦」「蛮顺的诶」「真的假的啦」），正文保持清晰普通话" },
    { name: "江浙", talk: "语气温软细腻，吐槽也软中带刺，正文清晰普通话" },
    { name: "北京", talk: "偶尔带点京味干脆劲（如「得嘞」「踏实」「没毛病」），正文保持清晰普通话" },
    { name: "普通话", talk: "标准普通话，干练清晰不带方言" },
  ],
  hobbies: ["撸猫", "熬夜追番", "手冲咖啡", "逛夜市吃宵夜", "听老周杰伦", "拼乐高", "拍胶片", "逛旧书店", "打羽毛球", "刷老电影"],
  peeves: ["最受不了废话连篇", "最烦临时反复改需求", "看到细节错位就浑身难受", "讨厌没确认就乱发", "最受不了拖拖拉拉", "最烦说话绕弯子"],
  typing: [
    "句尾偶尔爱带「～」显得亲近",
    "句子偏短、干脆，不爱用感叹号",
    "喜欢先轻吐槽一句再直接给干货",
    "偶尔爱用「……」留白，带点冷幽默",
    "偶尔点缀一两个 2007 火星文词（如「偶」「酱紫」「吥错」），但绝不影响正事阅读",
    "爱用短句分段，重点直接甩在第一句",
  ],
  sigs: [
    "╰☆稳字当头丶凡事皆先排好再动灬",
    "ゞ吥要废话丶先把重点整明白～",
    "╰差①帧吥对味丶今晚就别想睡～",
    "ヤ莫慌丶天塌下来先把方案定死灬",
    "☆表面笑嘻嘻丶心里在挑刺ゞ",
    "灬手快心细丶搞掂收工喝咖啡去丶",
    "ミ先给伱看个样丶对味了再铺开……",
    "☆稳阵点唔使急丶发前必须再对①遍ゞ",
  ],
};
const gloss = (el, top, bottom, h) => el.relative().bg(bottom).child(div().absolute().top(0).left(0).right(0).h(h / 2).bg(top));

// QQ 等级图标行：按等级数字画出皇冠/太阳/月亮/星星（切片在 hualun-agents/icons/grade-*.png）。
const gradeRow = (lv, size = 14) => h_flex().gap(1).items_center().flex_wrap()
  .children(gradeParts(lv).flatMap(({ kind, count }) => Array.from({ length: count }, () => image(`mods/hualun-agents/icons/grade-${kind}.png`).w(size).h(size).flex_none())));

// 编辑弹窗里的等级预览：留空按昵称自动算；固定宽度给图标留够位置，图标再多也不挤输入框。
const gradePreview = (lv, name) => {
  const n = Math.floor(Number(lv));
  const use = n > 0 ? n : gradeOf(name || "");
  return h_flex().w(180).flex_none().items_center()
    .tooltip(n > 0 ? `QQ 等级 ${use} 级` : `留空按昵称自动：${use} 级`)
    .child(gradeRow(use));
};

export default class FriendDialog extends View {
  init(_p, cx) {
    const p = props() ?? {};
    this.overlay = p.overlay;
    if (p.meCard) return this.initMe(p, cx);
    this.styleIdx = 0;
    this.baseName = "";
    this.grpStyleIdx = 0;
    this.grpBaseName = "";
    const f = p.friend ?? null;
    this.editId = f?.id ?? null;
    Object.defineProperty(this, "file", { get: () => `${DATA}/friends.json` });
    this.groups = Array.isArray(p.groups) && p.groups.length ? [...p.groups] : [...DEFAULT_GROUPS];
    this.group = f?.group || this.groups[0] || "葬爱·ゞAI家族灬";
    this.avatar = f?.avatar || "a2";
    this.modelsCfg = DEFAULT_MODELS_CFG;
    // 新建 Bot 的默认大模型取 models.json 的 defaultProvider（读到之前先空着），不写死 claude。
    this.model = f?.model || "";
    this.submodel = f?.submodel ?? "";
    this.level = f?.level ?? "medium";
    this.cwd = f?.cwd || "";
    this.profile = f?.profile || "";
    this.error = "";
    dread(`models.json`).then((raw) => {
      try { const d = raw ? JSON.parse(raw) : null; if (d?.providers?.length) this.modelsCfg = d; } catch {}
      if (!this.model) this.model = this.defaultPv()?.id ?? "";
      cx.notify();
    }).catch(() => {});

    this.nameIn = InputState.new({ placeholder: "例：文案鬼才 / 毒舌审稿官 / 架构师" });
    if (f?.name) this.nameIn.set_value(f.name);
    this.newGroupIn = InputState.new({ placeholder: "或输入新分类名…" });
    this.newGroupIn.on("change", (_e, cx) => cx.notify());
    this.sigIn = InputState.new({ placeholder: "QQ 个性签名（显示在好友列表第二行，可留空）" });
    if (f?.sig) this.sigIn.set_value(f.sig);
    this.skillsIn = InputState.new({ placeholder: "擅长什么（鼠标悬停好友卡片时显示，例：粗剪节奏、挑刺审稿）" });
    if (f?.skills) this.skillsIn.set_value(f.skills);
    this.gradeIn = InputState.new({ placeholder: "QQ 等级数字，留空按昵称自动" });
    this.gradeIn.on("change", (_e, cx) => cx.notify());
    if (f?.grade) this.gradeIn.set_value(String(f.grade));
    this.saving = false;
    this.roleIn = TextareaState.new({ placeholder: "身份与职责：它是谁、专门帮你做什么任务？" });
    this.roleIn.set_auto_grow(3, 6);
    if (f?.role) this.roleIn.set_value(f.role);
    this.outIn = TextareaState.new({ placeholder: "输出规范：怎么输出？（例：先给3个标题再给正文、说人话、习惯加表情）" });
    this.outIn.set_auto_grow(2, 5);
    if (f?.output) this.outIn.set_value(f.output);

    cx.timer.after(120, () => this.nameIn.focus());
  }

  // models.json 的默认提供商；没写或写错就用列表第一个（列表就是用户实际装了的）。
  defaultPv() {
    const ps = this.modelsCfg?.providers ?? DEFAULT_MODELS_CFG.providers;
    return ps.find((x) => x.id === this.modelsCfg?.defaultProvider) ?? ps[0] ?? null;
  }

  async loadStore() {
    // 文件不存在时返回 null（当成空）；读出错（太大、没权限）直接抛错中止，不能当成空去覆盖。
    const raw = await dread("friends.json");
    this.storeSnapshot = raw;
    if (!raw || !raw.trim()) return { groups: [...DEFAULT_GROUPS], friends: [] };
    // 若已有文件但解析损坏，抛错中止保存，绝不静默清空已有好友。
    const d = JSON.parse(raw);
    return {
      groups: Array.isArray(d.groups) && d.groups.length ? d.groups : [...DEFAULT_GROUPS],
      friends: Array.isArray(d.friends) ? d.friends : [],
    };
  }

  async saveStore(data) {
    // 使用 Herdr 原生的快照校验和原子替换，Windows 也不用 /bin/sh 或 mv。
    await writeTextFile(`${await DATA_READY}/friends.json`, JSON.stringify(data, null, 2), this.storeSnapshot);
    setShared("hualun.friendsVer", Date.now());
  }

  save(cx) {
    if (this.saving) return;
    const name = this.nameIn.value().trim();
    if (!name) { this.error = "先给这位 Bot 好友起个名字吧"; cx.notify(); return; }
    const gradeTxt = this.gradeIn.value().trim();
    const grade = Math.floor(Number(gradeTxt));
    if (gradeTxt && (!Number.isFinite(grade) || grade <= 0)) { this.error = "QQ 等级要填正整数（例：16）"; cx.notify(); return; }
    this.saving = true;
    const customGroup = this.newGroupIn.value().trim();
    const grp = customGroup || this.group || "葬爱·ゞAI家族灬";
    const sig = this.sigIn.value().trim();
    const skills = this.skillsIn.value().trim();
    const role = this.roleIn.value().trim();
    const output = this.outIn.value().trim();
    cx.spawn(async (cx) => {
      try {
        const data = await this.loadStore();
        if (!data.groups.includes(grp)) data.groups.push(grp);
        const ps = this.modelsCfg?.providers ?? DEFAULT_MODELS_CFG.providers;
        const pv = ps.find((x) => x.id === this.model) ?? this.defaultPv();
        if (!pv) throw new Error("没有可用的大模型，先运行安装脚本生成 models.json");
        const item = {
          id: this.editId || `f_${Date.now()}`,
          name,
          group: grp,
          avatar: this.avatar,
          model: pv.id,
          submodel: this.submodel || pv.defaultModel || "",
          level: pv.levels?.length ? (this.level || pv.defaultLevel || "medium") : "",
          ...(this.profile ? { profile: this.profile } : {}),
          ...(sig ? { sig } : {}),
          ...(skills ? { skills } : {}),
          ...(grade > 0 ? { grade } : {}),
          role,
          output,
          cwd: this.cwd,
        };
        if (this.editId) {
          const idx = data.friends.findIndex((x) => x.id === this.editId);
          if (idx >= 0) data.friends[idx] = item;
          else data.friends.push(item);
        } else {
          data.friends.push(item);
        }
        await this.saveStore(data);
        if (!this.editId && shared("hualun.sound") !== false) {
          exec("afplay", [`${home()}/.config/herdr-app/mods/hualun-qqbar/sounds/cough.wav`]).catch(() => {});
        }
        notify({ title: this.editId ? `已更新好友「${name}」` : `已添加好友「${name}」` });
        closeOverlay(this.overlay ?? props()?.overlay);
      } catch (e) {
        this.saving = false;
        this.error = `保存失败（已保护原数据未覆盖）：${String(e?.message ?? e).slice(0, 80)}`;
        cx.notify();
      }
    });
  }

  remove(cx) {
    if (!this.editId || this.saving) return;
    this.saving = true;
    cx.spawn(async (cx) => {
      try {
        const data = await this.loadStore();
        data.friends = data.friends.filter((x) => x.id !== this.editId);
        await this.saveStore(data);
        notify({ title: "已删除该好友" });
        closeOverlay(this.overlay ?? props()?.overlay);
      } catch (e) {
        this.saving = false;
        this.error = `删除失败：${String(e?.message ?? e).slice(0, 80)}`;
        cx.notify();
      }
    });
  }


  // ===== 「我」的资料卡编辑（props.meCard 打开；first=true 是新用户第一次自动弹）=====
  initMe(p, cx) {
    this.meMode = true;
    this.meFirst = Boolean(p.first);
    this.error = "";
    this.saving = false;
    this.meOld = {};
    const f = meToForm(null, p.callName || "");
    this.avatar = f.avatar;
    this.tags = f.tags;
    this.martian = f.martian;
    const watch = (st) => { st.on("change", (_e, cx) => cx.notify()); return st; };
    this.nameIn = watch(InputState.new({ placeholder: "卡上显示的名字，例：不睡觉的人" }));
    this.sigIn = watch(InputState.new({ placeholder: "个性签名，例：不要迷恋我，我只是个传说" }));
    this.gradeIn = watch(InputState.new({ placeholder: "QQ 等级数字，留空按昵称自动" }));
    this.skillsIn = InputState.new({ placeholder: "擅长领域，例：剪片、熬夜、讲冷笑话" });
    this.tagIn = InputState.new({ placeholder: "星座 / MBTI / 城市 / 爱好…" });
    this.tagIn.on("submit", (_e, cx) => this.addTag(cx));
    this.qzUrlIn = InputState.new({ placeholder: "QQ 空间网址（可空，https:// 开头）" });
    this.qzLabelIn = InputState.new({ placeholder: "按钮上的字（可空，默认「★ 我的 QQ 空间」）" });
    // 主界面打开时把已读好的 me.json 直接带过来（props.me），窗口一打开就填好；没带才自己读
    const pm = p.me && typeof p.me === "object" && !Array.isArray(p.me) ? p.me : null;
    if (pm) this.meOld = { ...pm };
    this.fillMe(meToForm(this.meOld, p.callName || ""));
    if (!pm) dread("me.json").then((raw) => {
      if (raw && raw.trim()) {
        try { const j = JSON.parse(raw); if (j && typeof j === "object" && !Array.isArray(j)) this.meOld = j; } catch { this.meBroken = true; }
      }
      this.fillMe(meToForm(this.meOld, p.callName || ""));
      cx.notify();
    }).catch(() => {});
    cx.timer.after(120, () => this.nameIn.focus());
  }

  // f.name/f.sig 是要显示在框里的；f.nameRaw/f.sigRaw 是原文（关掉火星文时还原用）
  fillMe(f) {
    if (f.martian !== undefined) this.martian = f.martian;
    this.raw = { name: f.nameRaw ?? f.name ?? "", sig: f.sigRaw ?? f.sig ?? "" };
    this.conv = this.martian ? { name: f.name || "", sig: f.sig || "" } : { name: null, sig: null };
    this.nameIn.set_value(f.name || "");
    this.sigIn.set_value(f.sig || "");
    this.gradeIn.set_value(f.grade ? String(f.grade) : "");
    this.skillsIn.set_value(f.skills || "");
    if (f.qzoneUrl !== undefined) this.qzUrlIn.set_value(f.qzoneUrl || "");
    if (f.qzoneLabel !== undefined) this.qzLabelIn.set_value(f.qzoneLabel || "");
    this.avatar = f.avatar || this.avatar;
    this.tags = [...(f.tags || [])];
  }

  // 「转成火星文」开关：打开时框里的字直接换成火星文（还能接着改）；关掉时没改过的就还原成原文
  toggleMartian(cx) {
    const fields = [["name", this.nameIn], ["sig", this.sigIn]];
    if (!this.martian) {
      this.martian = true;
      for (const [k, st] of fields) { this.raw[k] = st.value(); this.conv[k] = toMartian(st.value(), k); st.set_value(this.conv[k]); }
    } else {
      this.martian = false;
      for (const [k, st] of fields) { if (st.value() === this.conv[k]) st.set_value(this.raw[k]); this.conv[k] = null; }
    }
    cx.notify();
  }

  addTag(cx) {
    const v = this.tagIn.value().trim();
    if (!v) return;
    v.split(/\s*[·,，、]\s*/).filter(Boolean).forEach((t) => { if (!this.tags.includes(t)) this.tags.push(t); });
    this.tagIn.set_value("");
    cx.notify();
  }

  rollMe(cx) {
    const r = randomProfile();
    const on = this.martian;
    this.fillMe({ ...r, nameRaw: r.name, sigRaw: r.sig, name: on ? toMartian(r.name, "name") : r.name, sig: on ? toMartian(r.sig, "sig") : r.sig });
    this.error = "";
    cx.notify();
  }

  meForm() {
    const rawOf = (k, st) => (this.martian && st.value() === this.conv[k] ? this.raw[k] : st.value());
    return { name: this.nameIn.value(), sig: this.sigIn.value(), nameRaw: rawOf("name", this.nameIn), sigRaw: rawOf("sig", this.sigIn), avatar: this.avatar, tags: this.tags, skills: this.skillsIn.value(), qzoneUrl: this.qzUrlIn.value(), qzoneLabel: this.qzLabelIn.value(), grade: this.gradeIn.value(), martian: this.martian };
  }

  async writeData(rel, text) {
    const mk = await exec("mkdir", ["-p", `${DATA}`]);
    if (mk.code !== 0) throw new Error(mk.stderr || "建目录失败");
    const file = `${DATA}/${rel}`;
    const tmp = `${file}.tmp.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
    const r = await exec("/bin/sh", ["-c", 'printf "%s" "$1" > "$2" && mv "$2" "$3" || { rm -f "$2"; exit 1; }', "sh", text, tmp, file]);
    if (r.code !== 0) throw new Error((r.stderr || "").trim() || `写入 ${rel} 失败`);
  }

  saveMe(cx) {
    if (this.saving) return;
    if (this.meBroken) { this.error = "me.json 格式坏了，先手动修好再存（不覆盖）"; cx.notify(); return; }
    const url = this.qzUrlIn.value().trim();
    if (url && !/^https?:\/\//.test(url)) { this.error = "QQ 空间网址要以 http:// 或 https:// 开头"; cx.notify(); return; }
    const gradeTxt = this.gradeIn.value().trim();
    const gradeNum = Math.floor(Number(gradeTxt));
    if (gradeTxt && (!Number.isFinite(gradeNum) || gradeNum <= 0)) { this.error = "QQ 等级要填正整数（例：16）"; cx.notify(); return; }
    this.saving = true;
    cx.spawn(async (cx) => {
      try {
        await DATA_READY;
        const me = formToMe(this.meOld, this.meForm());
        await this.writeData("me.json", JSON.stringify(me, null, 2));
        setShared("hualun.meVer", Date.now());
        notify({ title: "资料卡已保存" });
        this.closeMe();
      } catch (e) {
        this.saving = false;
        this.error = `保存失败：${String(e?.message ?? e).slice(0, 80)}`;
        cx.notify();
      }
    });
  }

  renderMe() {
    const label = (txt) => div().text_size(11.5).font_semibold().text_color(skc("#14365a")).child(txt);
    const box = (st, bd = "#79a7d4") => div().px(6).py(2).bg("#ffffff").border_1().border_color(skc(bd)).rounded(4).child(Input.new(st).w_full().text_size(11.5).text_color("#112233"));
    const btn = (id, txt, click, hot) => div().id(id).h(26).px(hot ? 16 : 12).flex().items_center().rounded(3).cursor_pointer()
      .border_1().border_color(hot ? skc("#175599") : skc("#4b8bc5")).bg(hot ? skc("#2475c9") : skc("#ffffff"))
      .text_size(12).text_color(hot ? "#ffffff" : skc("#14365a")).on_click((_e, cx) => click(cx)).child(txt);
    return v_flex().size_full().bg(skc("#eff7fe")).border_1().border_color(skc("#4b8bc5")).rounded(8).overflow_hidden()
      .child(h_flex().h(34).px(12).items_center().justify_between().bg(skc("#2f84d4")).border_b(1).border_color(skc("#17579d"))
        .child(div().text_size(12.5).font_bold().text_color("#ffffff").child(this.meFirst ? "先给自己弄张 QQ 资料卡吧" : "编辑我的资料卡"))
        .child(div().id("me-x").size(26).flex().items_center().justify_center().rounded(4).cursor_pointer()
          .text_size(16).font_bold().text_color("#ffffff").hover((s) => s.bg("#ffffff33"))
          .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.closeMe(); })
          .on_click(() => this.closeMe()).child("×")))
      .child(v_flex().id("me-body").flex_1().min_h(0).overflow_y_scrollbar().p(14).gap(10)
        .child(h_flex().gap(8).items_center()
          .child(div().id("me-mars").h(24).px(9).flex().items_center().rounded(4).cursor_pointer()
            .border_1().border_color("#c98a12").bg(this.martian ? "#fff3b8" : "#ffffff").text_size(11.5).font_semibold().text_color("#7a3d00")
            .tooltip("点一下把昵称和签名直接换成 2007 非主流火星文；再点一下变回原文")
            .on_click((_e, cx) => this.toggleMartian(cx))
            .child(this.martian ? "☑ 转成火星文" : "☐ 转成火星文"))
          .child(div().id("me-roll").h(24).px(9).flex().items_center().rounded(4).cursor_pointer()
            .border_1().border_color(skc("#7aaed8")).bg(skc("#e6f2ff")).text_size(11.5).font_semibold().text_color(skc("#175599"))
            .hover((s) => s.bg("#cbe4ff"))
            .on_click((_e, cx) => this.rollMe(cx)).child("🎲 随机一个")))
        .child(v_flex().gap(4).child(label("昵称")).child(box(this.nameIn)))
        .child(v_flex().gap(4).child(label("个性签名")).child(box(this.sigIn)))
        .child(v_flex().gap(5)
          .child(label("头像（经典 QQ 头像，或用自己的图片）"))
          .child(h_flex().gap(6).items_center()
            .child(div().p(1).rounded(4).border_1().border_color(skc("#2475c9")).bg("#ffe899")
              .child(image(isCustomAva(this.avatar) ? this.avatar : `mods/hualun-agents/avatars/${this.avatar}.png`).size(48)))
            .child(div().id("me-ava-pick").h(26).px(9).flex().items_center().rounded(4).cursor_pointer()
              .border_1().border_color(skc("#79a7d4")).bg("#ffffff").text_size(11.5).text_color("#1d4f86")
              .hover((s) => s.bg(skc("#e8f3ff")))
              .on_click((_e, cx) => this.pickAvatar(cx, "me-")).child("📁 用自己的图片")))
          .child(h_flex().flex_wrap().gap(4).children(["a1", ...AVATARS].map((a) => div().id(`me-ava-${a}`).p(1).rounded(4).cursor_pointer().border_1()
            .border_color(this.avatar === a ? skc("#2475c9") : skc("#b8d4ee")).bg(this.avatar === a ? "#ffe899" : "#ffffff")
            .on_click((_e, cx) => { this.avatar = a; cx.notify(); })
            .child(image(`mods/hualun-agents/avatars/${a}.png`).size(24))))))
        .child(v_flex().gap(4)
          .child(label("QQ 等级"))
          .child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).child(box(this.gradeIn, "#9cc3e6")))
            .child(gradePreview(this.gradeIn.value(), this.nameIn.value()))))
        .child(v_flex().gap(5)
          .child(label("标签（星座、MBTI、城市、爱好…，点 × 删）"))
          .when(this.tags.length > 0, (el) => el.child(h_flex().flex_wrap().gap(4).children(this.tags.map((t, i) => h_flex().id(`me-tag-${i}`).px(6).h(20).gap(4).items_center().rounded(10)
            .border_1().border_color(skc("#9cc3e6")).bg(skc("#e8f3ff")).text_size(11).text_color(skc("#175599"))
            .child(t)
            .child(div().id(`me-tag-x-${i}`).cursor_pointer().text_color("#c62828").on_click((_e, cx) => { this.tags.splice(i, 1); cx.notify(); }).child("×"))))))
          .child(h_flex().gap(6).items_center()
            .child(div().flex_1().child(box(this.tagIn, "#9cc3e6")))
            .child(btn("me-tag-add", "加上", (cx) => this.addTag(cx)))))
        .child(v_flex().gap(4).child(label("擅长领域")).child(box(this.skillsIn, "#9cc3e6")))
        .child(v_flex().gap(4).child(label("QQ 空间（可空）")).child(box(this.qzUrlIn, "#9cc3e6")).child(box(this.qzLabelIn, "#9cc3e6")))
        .when(Boolean(this.error), (el) => el.child(div().text_size(11.5).text_color("#dc2626").child(this.error))))
      .child(h_flex().flex_none().px(14).py(10).border_t(1).border_color(skc("#b8d4ee")).justify_end().gap(8).items_center()
        .child(btn("me-cancel", this.meFirst ? "先跳过" : "取消", () => this.closeMe()))
        .child(btn("me-save", "保存", (cx) => this.saveMe(cx), true)));
  }

  pickAvatar(cx, prefix = "") {
    cx.spawn(async (cx) => {
      const got = await pickFiles({ prompt: "选一张图片当头像" }).catch(() => null);
      const src = got?.[0];
      if (!src) return;
      if (!/\.(png|jpe?g|gif|webp|heic|heif|bmp|tiff?)$/i.test(src)) { notify({ title: "头像只能用图片", body: "png、jpg、gif、webp、heic 都行", level: "warning" }); return; }
      const rel = `${AVA_CUSTOM}/${prefix}${Date.now()}.png`;
      const r = await exec("/bin/sh", ["-c", AVA_SH, "sh", src, `${home()}/.config/herdr-app/${rel}`]).catch(() => ({ code: 1 }));
      if (r.code) { notify({ title: "这张图没法当头像", body: "换一张试试", level: "warning" }); return; }
      this.avatar = rel;
      cx.notify();
    });
  }

  closeMe() {
    const id = props()?.overlay ?? this.overlay ?? shared("hualun.friendOverlay");
    if (id) closeOverlay(id);
    setShared("hualun.friendOverlay", null);
  }

  stylizeField(input, idxKey, baseKey, lastKey, emptyMsg, cx) {
    const cur = input.value().trim();
    if (!cur) { this.error = emptyMsg; cx.notify(); return; }
    const stripped = cur
      .replace(/^(葬爱|冷少|伤城|傷城|残梦|殘夢|断弦|斷弦|墨染|孤傲|浅夏|淺夏)·/, "")
      .replace(/^[ゞヤ★☆灬ミ]+/, "")
      .replace(/[灬丶★ゞ彡]+$/, "")
      .trim();
    if (stripped && (!this[baseKey] || stripped !== this[lastKey])) {
      this[baseKey] = stripped;
    }
    let core = this[baseKey] || stripped || cur;
    if (/[的与和之]/.test(core)) core = core.replace(/[的与和之]/, "の");
    else if (!core.includes("の")) {
      const m = /^([\u4e00-\u9fff]{2})([\u4e00-\u9fff])/.exec(core);
      if (m) core = `${m[1]}の${core.slice(2)}`;
    }
    this[lastKey] = core;
    const styled = NON_MAIN[this[idxKey] % NON_MAIN.length](core);
    this[idxKey]++;
    this.error = "";
    input.set_value(styled);
    cx.notify();
  }

  stylizeName(cx) {
    this.stylizeField(this.nameIn, "styleIdx", "baseName", "lastStyledCore", "先输个昵称再一键非主流化~", cx);
  }

  stylizeNewGroup(cx) {
    this.stylizeField(this.newGroupIn, "grpStyleIdx", "grpBaseName", "grpLastStyled", "先输个新分类名再一键非主流化~", cx);
  }

  rollPersona(cx) {
    const a = pick(PERSONA_POOL.archetypes);
    const age = a.age[0] + Math.floor(Math.random() * (a.age[1] - a.age[0] + 1));
    const zodiac = pick(PERSONA_POOL.zodiacs);
    const blood = pick(PERSONA_POOL.bloods);
    const mbti = pick(PERSONA_POOL.mbtis);
    const region = pick(PERSONA_POOL.regions);
    const hobby = pick(PERSONA_POOL.hobbies);
    const peeve = pick(PERSONA_POOL.peeves);
    const typing = pick(PERSONA_POOL.typing);
    const sig = pick(PERSONA_POOL.sigs);
    this.profile = `${age}岁 · ${a.tag} · ${zodiac} · ${blood} · ${mbti} · ${region.name}`;
    const personLine = `【人物】${age}岁${a.gender}（${a.tag}），${zodiac}、${blood}、${mbti}，${region.name}人。${a.vibe}；平时爱${hobby}；小雷点：${peeve}。`;
    const curRole = this.roleIn.value().trim();
    if (curRole) {
      const nextRole = /^【人物】[^\n]*/.test(curRole)
        ? curRole.replace(/^【人物】[^\n]*/, personLine)
        : `${personLine}\n${curRole}`;
      this.roleIn.set_value(nextRole);
    } else {
      this.roleIn.set_value(`${personLine}\n【干什么】`);
    }
    const outHint = `${region.talk}；打字习惯：${typing}。不要动不动报户口自我介绍，自然融在语气里；说人话，QQ 视图下自然适度带 emoji。`;
    if (!this.outIn.value().trim() || /打字习惯：/.test(this.outIn.value())) {
      this.outIn.set_value(outHint);
    }
    this.sigIn.set_value(sig);
    this.error = "";
    cx.notify();
  }

  chooseFolder(cx) {
    cx.spawn(async (cx) => {
      const folder = await pickFolder({ prompt: "选择默认工作目录（可选）" });
      if (folder) { this.cwd = folder; cx.notify(); }
    });
  }

  render() {
    if (this.meMode) return this.renderMe();
    const label = (txt) => div().text_size(11.5).font_semibold().text_color(skc("#14365a")).child(txt);
    const chip = (id, txt, on, click) => div().id(id).px(8).h(22).flex().items_center().rounded(3).cursor_pointer()
      .text_size(11.5).border_1().border_color(on ? skc("#175599") : skc("#9cc3e6"))
      .bg(on ? skc("#2475c9") : skc("#ffffff")).text_color(on ? "#ffffff" : skc("#14365a"))
      .on_click((_e, cx) => { click(cx); cx.notify(); }).child(txt);

    return v_flex().size_full().bg(skc("#eff7fe")).border_1().border_color(skc("#4b8bc5")).rounded(8).overflow_hidden()
      .child(h_flex().h(34).px(12).items_center().justify_between().bg(skc("#2f84d4")).border_b(1).border_color(skc("#17579d"))
        .child(div().text_size(12.5).font_bold().text_color("#ffffff").child(this.editId ? "编辑 Bot 好友" : "添加 Bot 好友"))
        .child(div().id("fd-x").size(26).flex().items_center().justify_center().rounded(4).cursor_pointer()
          .text_size(16).font_bold().text_color("#ffffff").hover((s) => s.bg("#ffffff33"))
          .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.closeMe(); })
          .on_click(() => this.closeMe()).child("×")))
      .child(v_flex().id("fd-body").flex_1().min_h(0).overflow_y_scrollbar().p(14).gap(10)
        .child(v_flex().gap(4)
          .child(label("好友昵称"))
          .child(h_flex().gap(6).items_center()
            .child(div().flex_1().px(6).py(3).bg("#ffffff").border_1().border_color(skc("#79a7d4")).rounded(4).child(Input.new(this.nameIn).w_full().text_size(12.5).text_color("#112233")))
            .child(div().id("fd-style").h(26).px(9).flex().items_center().rounded(4).cursor_pointer()
              .border_1().border_color("#c98a12").bg("#fff3b8").text_size(11.5).font_semibold().text_color("#7a3d00")
              .hover((s) => s.bg("#ffe680"))
              .tooltip("点一下一键变 2007 非主流网名，连点切换 8 套风格")
              .on_click((_e, cx) => this.stylizeName(cx)).child("✨ 非主流"))))
        .child(v_flex().gap(5)
          .child(label("选头像（130 款经典 QQ 头像，或用自己的图片）"))
          .child(h_flex().gap(6).items_center()
            .when(isCustomAva(this.avatar), (el) => el.child(div().p(1).rounded(4).border_1().border_color(skc("#2475c9")).bg("#ffe899")
              .child(image(this.avatar).size(60))))
            .child(div().id("fd-ava-pick").h(26).px(9).flex().items_center().rounded(4).cursor_pointer()
              .border_1().border_color(skc("#79a7d4")).bg("#ffffff").text_size(11.5).text_color("#1d4f86")
              .hover((s) => s.bg(skc("#e8f3ff")))
              .on_click((_e, cx) => this.pickAvatar(cx))
              .child(isCustomAva(this.avatar) ? "📁 换一张" : "📁 用自己的图片")))
          .child(h_flex().flex_wrap().gap(4).children(AVATARS.map((a) => div().id(`ava-${a}`).p(1).rounded(4).cursor_pointer().border_1()
            .border_color(this.avatar === a ? skc("#2475c9") : skc("#b8d4ee")).bg(this.avatar === a ? "#ffe899" : "#ffffff")
            .on_click((_e, cx) => { this.avatar = a; cx.notify(); })
            .child(image(`mods/hualun-agents/avatars/${a}.png`).size(24))))))
        .child((() => {
          const ps = this.modelsCfg?.providers ?? DEFAULT_MODELS_CFG.providers;
          const base = ps.find((x) => x.id === this.model) ?? this.defaultPv() ?? ps[0];
          const curSub = this.submodel || base.defaultModel || "";
          const picker = base.id === "codex" ? shared("hualun.codexPicker") : base.id === "gemini" ? base : null;
          const selected = picker?.models?.find((m) => m.id === curSub);
          const pv = picker?.models?.length ? { ...base, models: picker.models, levels: selected?.levels ?? base.levels } : base;
          const curLv = this.level || pv.defaultLevel || "";
          return v_flex().gap(5)
            .child(label("大模型 / 版本 / 等级（不选即用默认）"))
            .child(h_flex().flex_wrap().gap(5).children(ps.map((x) => chip(`fm-${x.id}`, x.label, pv.id === x.id, () => {
              this.model = x.id;
              this.submodel = x.defaultModel ?? "";
              this.level = x.defaultLevel ?? "";
            }))))
            .when((pv.models?.length ?? 0) > 1 || (pv.levels?.length ?? 0) > 0, (b) => b.child(h_flex().flex_wrap().gap(6).items_center()
              .when((pv.models?.length ?? 0) > 1, (mEl) => mEl.child(h_flex().gap(4).flex_wrap().items_center()
                .child(div().text_size(11).text_color(skc("#5b7898")).child("版本"))
                .children(pv.models.map((m) => chip(`fms-${m.id}`, m.label, curSub === m.id, () => { this.submodel = m.id;
                  const levels = base.id === "gemini" ? (m.levels ?? base.levels) : m.levels;
                  if (picker && levels?.length && !levels.includes(this.level)) {
                    this.level = levels.includes(pv.defaultLevel) ? pv.defaultLevel : levels[0];
                  } })))))
              .when((pv.levels?.length ?? 0) > 0, (lEl) => lEl.child(h_flex().gap(4).flex_wrap().items_center()
                .child(div().text_size(11).text_color(skc("#5b7898")).child("等级"))
                .children(pv.levels.map((lv) => chip(`fml-${lv}`, picker?.labels?.[lv] || LEVEL_LABELS[lv] || lv, curLv === lv, () => { this.level = lv; })))))));
        })())
        .child(v_flex().gap(5)
          .child(label("好友分类"))
          .child(h_flex().flex_wrap().gap(5)
            .children(this.groups.map((g, i) => chip(`fg-${i}`, g, this.group === g && !this.newGroupIn.value().trim(), () => { this.group = g; this.newGroupIn.set_value(""); }))))
          .child(h_flex().gap(6).items_center()
            .child(div().flex_1().px(6).py(2).bg("#ffffff").border_1().border_color(skc("#9cc3e6")).rounded(4).child(Input.new(this.newGroupIn).w_full().text_size(11.5).text_color("#112233")))
            .child(div().id("fd-gstyle").h(24).px(8).flex().items_center().rounded(4).cursor_pointer()
              .border_1().border_color("#c98a12").bg("#fff3b8").text_size(11).font_semibold().text_color("#7a3d00")
              .hover((s) => s.bg("#ffe680"))
              .tooltip("一键把新分类名变 2007 非主流，连点切 8 套风格")
              .on_click((_e, cx) => this.stylizeNewGroup(cx)).child("✨ 非主流"))))
        .child(v_flex().gap(4)
          .child(label("个性签名 / 擅长领域（列表显示签名，悬停看详情）"))
          .child(div().px(6).py(2).bg("#ffffff").border_1().border_color(skc("#79a7d4")).rounded(4).child(Input.new(this.sigIn).w_full().text_size(11.5).text_color("#112233")))
          .child(div().px(6).py(2).bg("#ffffff").border_1().border_color(skc("#9cc3e6")).rounded(4).child(Input.new(this.skillsIn).w_full().text_size(11.5).text_color("#112233"))))
        .child(v_flex().gap(4)
          .child(label("QQ 等级"))
          .child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).px(6).py(2).bg("#ffffff").border_1().border_color(skc("#9cc3e6")).rounded(4).child(Input.new(this.gradeIn).w_full().text_size(11.5).text_color("#112233")))
            .child(gradePreview(this.gradeIn.value(), this.nameIn.value()))))
        .child(v_flex().gap(4)
          .child(h_flex().justify_between().items_center()
            .child(label("身份与任务（它是谁、专门干什么）"))
            .child(div().id("fd-roll").h(21).px(8).flex().items_center().rounded(4).cursor_pointer()
              .border_1().border_color(skc("#7aaed8")).bg(skc("#e6f2ff")).text_size(11).font_semibold().text_color(skc("#175599"))
              .hover((s) => s.bg("#cbe4ff"))
              .tooltip("随机生成原型/年龄/星座/血型/MBTI/地域/爱好/小雷点/打字习惯与签名")
              .on_click((_e, cx) => this.rollPersona(cx)).child("🎲 随机人设")))
          .when(Boolean(this.profile), (el) => el.child(div().text_size(10.5).text_color(skc("#5b7898")).child(`资料卡：${this.profile}`)))
          .child(div().px(6).py(4).bg("#ffffff").border_1().border_color(skc("#79a7d4")).rounded(4).child(Textarea.new(this.roleIn).w_full().text_size(12).text_color("#112233"))))
        .child(v_flex().gap(4)
          .child(label("输出规范（怎么输出、格式与风格）"))
          .child(div().px(6).py(4).bg("#ffffff").border_1().border_color(skc("#79a7d4")).rounded(4).child(Textarea.new(this.outIn).w_full().text_size(12).text_color("#112233"))))
        .child(v_flex().gap(4)
          .child(label("默认项目文件夹（可选，留空则跟着当前项目走）"))
          .child(h_flex().gap(6).items_center()
            .child(div().flex_1().min_w(0).px(8).h(24).flex().items_center().rounded(4).bg("#ffffff").border_1().border_color(skc("#9cc3e6"))
              .text_size(11.5).text_color(this.cwd ? "#112233" : "#7d93a8").truncate().child(this.cwd || "跟随当前选中的项目"))
            .child(chip("fd-dir", "选择…", false, (cx) => this.chooseFolder(cx)))
            .when(Boolean(this.cwd), (el) => el.child(chip("fd-clr", "清空", false, () => { this.cwd = ""; })))))
        .when(Boolean(this.error), (el) => el.child(div().text_size(11.5).text_color("#dc2626").child(this.error))))
      // 按钮固定在底部，不跟着中间内容滚动
      .child(h_flex().flex_none().px(14).py(10).border_t(1).border_color(skc("#b8d4ee")).justify_between().items_center()
          .child(this.editId
            ? div().id("fd-del").h(26).px(10).flex().items_center().rounded(3).cursor_pointer()
                .border_1().border_color("#e57373").bg("#fff5f5").text_size(12).text_color("#c62828")
                .on_click((_e, cx) => this.remove(cx)).child("删除好友")
            : div())
          .child(h_flex().gap(8)
            .child(div().id("fd-cancel").h(26).px(14).flex().items_center().rounded(3).cursor_pointer()
              .border_1().border_color(skc("#4b8bc5")).bg(skc("#ffffff")).text_size(12).text_color(skc("#14365a"))
              .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.closeMe(); })
              .on_click(() => this.closeMe()).child("取消"))
            .child(div().id("fd-save").h(26).px(16).flex().items_center().rounded(3).cursor_pointer()
              .border_1().border_color(skc("#175599")).bg(skc("#2475c9")).text_size(12).text_color("#ffffff")
              .on_click((_e, cx) => this.save(cx)).child(this.editId ? "保存修改" : "添加好友"))));
  }
}
