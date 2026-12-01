#!/usr/bin/env node
// 插件「用了但没定义」检查：node scripts/check_undefined.mjs
// herdr-app check 只看插件能不能加载；代码里用到一个没定义的名字，要点到那一步才报错（比如「xxx is not defined」）。
// 本脚本借 TypeScript 编译器把 mods/ 下所有 .js 扫一遍，只报「找不到这个名字」这一类错误。
// 需要 TypeScript：全局装过（npm i -g typescript）或用 TS_PATH 指向 typescript 包目录；找不到就提示并退出码 2。
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
let ts = null;
const tries = [process.env.TS_PATH, "typescript"];
try { tries.push(path.join(execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim(), "typescript")); } catch {}
for (const t of tries) { if (!t) continue; try { ts = require(t); break; } catch {} }
if (!ts) { console.error("未找到 TypeScript：npm i -g typescript，或设 TS_PATH=<typescript 包目录>"); process.exit(2); }

const files = [];
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith(".js")) files.push(p); } };
walk(path.join(root, "mods"));

const program = ts.createProgram(files, { allowJs: true, checkJs: true, noEmit: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, lib: ["lib.es2022.d.ts", "lib.dom.d.ts"], skipLibCheck: true, noResolve: false });
// 2304 找不到名字；2552 找不到名字（你是不是想写…）；2662/2663 找不到名字（是不是少了 this.）
const CODES = new Set([2304, 2552, 2662, 2663]);
const bad = [];
for (const sf of program.getSourceFiles()) {
  if (!files.includes(path.resolve(sf.fileName))) continue;
  for (const d of program.getSemanticDiagnostics(sf)) {
    if (!CODES.has(d.code) || !d.file) continue;
    const { line } = d.file.getLineAndCharacterOfPosition(d.start);
    bad.push(`${path.relative(root, d.file.fileName)}:${line + 1}  ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`);
  }
}
if (bad.length) { console.log(`未定义名字检查：发现 ${bad.length} 处`); for (const b of bad) console.log("  " + b); process.exit(1); }
console.log(`未定义名字检查：通过（${files.length} 个文件）`);
