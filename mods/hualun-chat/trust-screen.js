// Canonical folder-trust reader. Generated copies in mods must match this file.
import { exec, home } from "herdr";
import { providerOf } from "./provider-identity.js";

const trustShell = g => ["zsh", "bash", "fish", "sh"].includes(String(g?.foreground?.name ?? "").toLowerCase());
export function trustAgent(g) {
  if (g?.state !== "live" || !g.foreground?.pid || trustShell(g)) return "";
  const kind = providerOf(g);
  return kind === "ds" ? "claude" : ["codex", "claude", "grok"].includes(kind) ? kind : "";
}

// 只读当前屏幕。标题、成对选项、底部按键提示必须一起出现，正文引用或已滚过的菜单不算。
export async function folderScreen(g) {
  const agent = trustAgent(g);
  const folder = g.foreground?.cwd || g.cwd;
  if (!agent || !folder) return null;
  const r = await exec("hc", ["read", g.address, "--lines", "0"], {timeout:3000});
  if (r.code !== 0) return null;
  // Grok's trust screen can live on the alternate terminal screen, so `hc read`
  // may return no menu text even while core reports the exact permission prompt.
  if (agent === "grok" && g.status?.state === "blocked" && g.status?.kind === "permission" &&
      /^Trust this folder\?$/i.test(String(g.status?.msg ?? "").trim())) {
    return {agent, folder, pid:g.foreground.pid, second:false, yesKey:"y", noKey:"n"};
  }
  const lines = r.stdout.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "").split("\n")
    .map(l => l.trim().replace(/^[│┃]\s*|\s*[│┃]$/g, "").trim())
    .filter(l => l && !/^(?:\[hc\]|[╰╭└┌─━═]{2,})/.test(l));
  const text = lines.join(" ");
  const codex = agent === "codex";
  const grok = agent === "grok";
  const menu = codex
    ? /(?:^|\s)([❯>›▶]?)\s*1[.)]\s*Trust and continue\s+([❯>›▶]?)\s*2[.)]\s*Back to Agent Command Center\s+enter (?:to )?continue\s*[·•|]\s*esc (?:to )?(?:go )?back$/i
    : grok
      ? /(?:^|\s)Yes, proceed\s+y\s+No, quit\s+n(?:\s|$)/i
    : /(?:^|\s)([❯>›▶]?)\s*1[.)]\s*Yes, (?:I trust this folder|proceed)\s+([❯>›▶]?)\s*2[.)]\s*No, exit\s+enter to confirm\s*[·•|]\s*esc to cancel$/i;
  const heading = codex ? /^(?:[●◆•]\s*)?Folder access\b/i : grok ? /^Do you trust the contents of this directory\?/i : /^Do you trust the files in this folder\?/i;
  const match = menu.exec(text);
  if (match && lines.some(l => heading.test(l)) && (!codex || /Trust this folder\?/i.test(text.slice(0,match.index)))) {
    const path = lines.map(l => l.replace(/^(?:Folder|Path|Directory):\s*/i,""))
      .find(l => /^(?:~?\/|[A-Za-z]:[\\/])/.test(l));
    if (path && path.replace(/^~\//, home()+"/") !== folder) return null;
    return {agent, folder, pid:g.foreground.pid, second:grok ? false : Boolean(match[2]), ...(grok ? {yesKey:"y", noKey:"n"} : {})};
  }
  return {input: !lines.some(l => /^Agent Command Center$/i.test(l)) &&
    lines.slice(-8).some(l => /^[›❯>](?:\s|$)(?!\s*\d[.)])/.test(l))};
}

// 信任前还没开始第一轮，同一终端、进程、目录、轮次下屏幕上只可能是这一个信任提示。
export function sameTrust(card, g, screen) {
  return Boolean(card?.folder && g && screen?.folder && g.state === "live" &&
    g.created_ms === card.created && String(g.foreground?.pid ?? "") === String(card.pid) &&
    (g.turn ?? null) === (card.turn ?? null) && trustAgent(g) === card.agent &&
    screen.agent === card.agent && screen.folder === card.folder && String(screen.pid) === String(card.pid));
}
