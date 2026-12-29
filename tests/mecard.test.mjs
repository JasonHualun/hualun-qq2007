// 「我的资料卡」纯函数测试：node tests/mecard.test.mjs（不用装任何包）
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const M = await import(new URL("../mods/hualun-friend/mecard.js", import.meta.url));
const py = (args) => execFileSync(process.env.PYTHON || "python3", ["-X", "utf8", path.join(root, "bin/herdr-martian"), ...args], { encoding: "utf8" }).trim();
let n = 0; const ok = (name, fn) => { fn(); n++; console.log("✓", name); };

const samples = [["不要迷恋哥，哥只是个排单的传说", "sig"], ["我爱你", "name"], ["小明", "name"], ["你说的快乐，我还在等。", "sig"], ["一个人的天涯", "name"], ["Hello 世界", "name"], ["", "name"]];
ok("同一输入同一输出", () => { for (const [t, k] of samples) assert.equal(M.toMartian(t, k), M.toMartian(t, k)); });
ok("常用字替换", () => { const r = M.toMartian("我是你的爱", "name"); for (const c of "偶昰伱の嗳") assert.ok(r.includes(c), r); });
ok("签名标点换成丶、结尾无多余丶", () => { const r = M.toMartian("你好，世界。", "sig"); assert.ok(r.includes("恏丶世界"), r); assert.ok(!/丶丶/.test(r)); });
ok("空串返回空", () => assert.equal(M.toMartian("  "), ""));
ok("已带装饰再转不叠加", () => { const a = M.toMartian("小明"); assert.equal(M.toMartian(a), M.toMartian("尛明")); assert.ok(!a.startsWith(a[0] + a[0]) || a[0] === "★"); });
ok("JS 和 herdr-martian 结果一致", () => { for (const [t, k] of samples) assert.equal(py(k === "sig" ? ["--sig", t] : [t]), M.toMartian(t, k), t); });
ok("随机一个：字段齐全、头像合法", () => { for (let i = 0; i < 200; i++) { const r = M.randomProfile(); assert.ok(r.name && r.sig && r.skills); assert.match(r.avatar, /^a([2-9]|[1-9]\d|1[0-2]\d|13[01])$/); assert.equal(r.tags.length, 5); assert.notEqual(r.tags[3], r.tags[4]); } });
ok("随机一个：可注入随机数，结果可复现", () => { let s = 1; const rng = () => (s = (s * 16807) % 2147483647) / 2147483647; const a = M.randomProfile(rng); s = 1; assert.deepEqual(M.randomProfile(rng), a); });
ok("me.json 读写来回一致、保留其他字段", () => {
  const old = { group: "我的分组", modelLabel: "人类", unknown: 1 };
  const nm = M.toMartian("我爱你", "name"), sm = M.toMartian("你好，世界", "sig");
  const me = M.formToMe(old, { name: nm, nameRaw: "我爱你", sig: sm, sigRaw: "你好，世界", avatar: "a9", tags: ["白羊座", " INTJ ", "白羊座", ""], skills: "剪片", qzoneUrl: "https://x.example", qzoneLabel: "", martian: true });
  assert.equal(me.group, "我的分组"); assert.equal(me.unknown, 1);
  assert.equal(me.nameRaw, "我爱你"); assert.equal(me.name, nm);
  assert.equal(me.profile, "白羊座 · INTJ"); assert.equal(me.qzoneLabel, undefined);
  const f = M.meToForm(me, "大哥"); assert.equal(f.name, nm); assert.equal(f.nameRaw, "我爱你"); assert.equal(f.sig, sm); assert.equal(f.sigRaw, "你好，世界"); assert.deepEqual(f.tags, ["白羊座", "INTJ"]); assert.equal(f.martian, true);
});
ok("关掉火星文保留原文", () => { const me = M.formToMe({}, { name: "我爱你", sig: "好", martian: false }); assert.equal(me.name, "我爱你"); assert.equal(me.martian, false); assert.equal(M.meToForm(me).martian, false); });
ok("非法空间网址丢弃；旧 me.json 无 raw 字段也能读", () => { assert.equal(M.formToMe({}, { qzoneUrl: "javascript:1" }).qzoneUrl, undefined); assert.equal(M.meToForm({ sig: "老签名" }, "你").sig, "老签名"); assert.equal(M.meToForm(null, "阿强").nameRaw, "阿强"); });
ok("框里改过的火星文照存，原文没给就用框里的", () => { const me = M.formToMe({}, { name: "尛明改", martian: true }); assert.equal(me.name, "尛明改"); assert.equal(me.nameRaw, "尛明改"); });
ok("新用户默认开火星文，称呼直接显示成火星文", () => { const f = M.meToForm(null, "阿强"); assert.equal(f.nameRaw, "阿强"); assert.equal(f.name, M.toMartian("阿强", "name")); });
ok("QQ 等级换算：星星/月亮/太阳/皇冠", () => {
  assert.deepEqual(M.gradeParts(0), []);
  assert.deepEqual(M.gradeParts(1), [{ kind: "star", count: 1 }]);
  assert.deepEqual(M.gradeParts(4), [{ kind: "moon", count: 1 }]);
  assert.deepEqual(M.gradeParts(16), [{ kind: "sun", count: 1 }]);
  assert.deepEqual(M.gradeParts(64), [{ kind: "crown", count: 1 }]);
  assert.deepEqual(M.gradeParts(21), [{ kind: "sun", count: 1 }, { kind: "moon", count: 1 }, { kind: "star", count: 1 }]);
  assert.deepEqual(M.gradeParts(85), [{ kind: "crown", count: 1 }, { kind: "sun", count: 1 }, { kind: "moon", count: 1 }, { kind: "star", count: 1 }]);
});
ok("QQ 等级：非法输入不算、每类 3 个封顶", () => {
  assert.deepEqual(M.gradeParts(-5), []);
  assert.deepEqual(M.gradeParts("abc"), []);
  assert.deepEqual(M.gradeParts("12"), [{ kind: "moon", count: 3 }]);
  assert.deepEqual(M.gradeParts(12.9), [{ kind: "moon", count: 3 }]);
  const big = M.gradeParts(9999);
  assert.equal(big[0].kind, "crown"); assert.equal(big[0].count, 3);
  for (const p of big) assert.ok(p.count <= 3);
});
ok("按名字自动等级稳定且在 4~59", () => {
  assert.equal(M.gradeOf("小明"), M.gradeOf("小明"));
  assert.notEqual(M.gradeOf("小明"), M.gradeOf("小红"));
  for (const n of ["", "阿强", "葬爱·ゞ测试灬"]) { const g = M.gradeOf(n); assert.ok(g >= 4 && g <= 59, `${g}`); }
});
ok("等级随表单保存：填了存数字，清空删字段", () => {
  const me = M.formToMe({}, { name: "测试", grade: "21", martian: false });
  assert.equal(me.grade, 21);
  assert.equal(M.meToForm(me).grade, 21);
  const cleared = M.formToMe({ grade: 21 }, { name: "测试", grade: "", martian: false });
  assert.equal(cleared.grade, undefined);
  const bad = M.formToMe({}, { name: "测试", grade: "abc", martian: false });
  assert.equal(bad.grade, undefined);
});
console.log(`全部通过：${n} 项`);
for (const [t, k] of samples.slice(0, 6)) console.log(`  ${k}: ${t} → ${M.toMartian(t, k)}`);
for (let i = 0; i < 3; i++) { const r = M.randomProfile(); console.log("  随机:", JSON.stringify({ ...r, nameM: M.toMartian(r.name), sigM: M.toMartian(r.sig, "sig") })); }
