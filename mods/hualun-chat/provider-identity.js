// Canonical provider resolver. Generated copies in mods must match this file.
const aliases = {"claude-code":"claude", "claude-real":"claude", "deepseek-code":"ds", deepseek:"ds", gemini:"agy", antigravity:"agy", cbc:"codebuddy", "herdr-local-dsh":"ollama", "hualun-dsh":"ollama"};
const known = new Set(["claude", "ds", "agy", "codex", "grok", "pi", "codebuddy", "doubao", "ollama"]);
export function providerName(value) {
  const base = String(value || "").replace(/\\/g, "/").split("/").pop().replace(/\.(?:exe|cmd)$/i, "").toLowerCase();
  const id = aliases[base] || base;
  return known.has(id) ? id : null;
}
export function argvProvider(argv) {
  if (!Array.isArray(argv) || !argv.length) return null;
  let i = 0;
  const base = x => String(x || "").replace(/\\/g, "/").split("/").pop().toLowerCase();
  if (["zsh", "bash", "sh"].includes(base(argv[i])) && /^-.*c/.test(String(argv[i+1] || ""))) {
    const script = String(argv[i+2] || "").trim();
    if (/^["']?\$@["']?;\s*exec\s+["']?\$0["']?\s+-li$/.test(script) && base(argv[i+3]) === base(argv[i])) i += 4;
    else if (/^(?:exec\s+)?[A-Za-z0-9_./-]+(?:\s|$)/.test(script)) {
      const word = script.replace(/^exec\s+/, "").split(/\s/)[0];
      return providerName(word);
    } else return null;
  }
  if (base(argv[i]) === "env") {
    i++;
    while (i < argv.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(String(argv[i]))) i++;
  }
  if (["node", "node.exe", "python", "python3"].includes(base(argv[i]))) i++;
  const script = String(argv[i] || "").replace(/\\/g, "/");
  if (/(?:^|\/)pi-coding-agent\/dist\/(?:bundle\/)?cli\.js$/i.test(script)) return "pi";
  if (/@tencent-ai\/codebuddy-code(?:\/|$)/i.test(script)) return "codebuddy";
  if (/@bytedance\/doubao-cli(?:\/|$)/i.test(script)) return "doubao";
  return providerName(argv[i]);
}
export function providerOf(g) {
  const fg = g?.foreground || {};
  const active = argvProvider(fg.argv) || providerName(fg.name) || providerName(g?.status?.app) || providerName(g?.report?.app);
  if (active) return active;
  if (fg.pid && String(g?.labels?.["qq.pid"] || "") === String(fg.pid)) {
    const matched = providerName(g?.labels?.["qq.agent"]);
    if (matched) return matched;
  }
  if (fg.pid) return null; // A live but unknown foreground must not inherit the initial command.
  return argvProvider(g?.argv) || providerName(g?.program?.key) || providerName(g?.app) || null;
}

export function grokSessionOf(g) {
  if (providerOf(g) !== "grok" || !g?.foreground?.pid) return "";
  const argv = g.foreground.argv || [];
  const flags = ["--session-id", "--resume", "-s", "-r"];
  let explicit = "";
  for (let i=1; i<argv.length; i++) {
    const word=String(argv[i]);
    if (flags.includes(word)) { explicit=String(argv[i+1] || ""); break; }
    const flag=flags.find(x=>word.startsWith(x+"="));
    if (flag) { explicit=word.slice(flag.length+1); break; }
  }
  const valid=x=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(x || ""));
  if (explicit) return valid(explicit) ? explicit : "";
  const l=g.labels || {};
  return l["qq.agent"] === "grok" && String(l["qq.pid"] || "") === String(g.foreground.pid) && valid(l["qq.session"]) ? l["qq.session"] : "";
}

// Grok 终端标题形如「⚠ Action required - ⠙ - 当前动作 - 会话名 - grok」，转圈字符和当前动作每秒在变。
// 只取稳定的会话名（末尾 grok 前一段）。「Action required」只是状态；转圈字符后面紧跟的一段是当前动作，都不算名字。
// 拿不准返回 ""；不是这种格式返回 null。
export function grokTitleOf(title) {
  const segs = String(title ?? "").split(/\s+-\s+/).map(s => s.trim());
  if (segs.length < 2 || !/^grok$/i.test(segs[segs.length - 1])) return null;
  let last = -1;
  for (let i = 0; i < segs.length - 1; i++) if (/^[⠀-⣿]/u.test(segs[i])) last = i;
  const at = segs.length - 2;
  if (last >= 0 && at <= last + 1) return "";
  if (/^(?:⚠️?\s*)?Action required$/i.test(segs[at])) return "";
  return segs[at].replace(/^[^\p{L}\p{N}]+/u, "").trim();
}

// 写进休眠 / 归档记录的标题：Grok 只留稳定会话名，别家照旧去掉开头符号。
export function termTitle(t) {
  return grokTitleOf(t?.title) ?? String(t?.title ?? "").replace(/^[^\p{L}\p{N}]+/u, "");
}
