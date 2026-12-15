import { exec, home, readTextFile, window } from "herdr";

export const isWin = () => window()?.platform === "windows";
export async function readWindowsTranscript(script, args) {
  const argv = ["-X", "utf8", script, ...args];
  const result = await exec("python", argv).catch(() => null);
  // Some Windows installations only register the py launcher.
  return result && result.code !== 9009 ? result : exec("py", ["-3", ...argv]);
}

// 两个平台共用 Claude 的进程登记。标签缺失或指向不存在的文件时，不能按目录里最新的记录猜。
export async function claudeSessionForPid(g) {
  const fg = g.foreground;
  if (!Number.isSafeInteger(fg?.pid) || fg.pid <= 0) return "";
  const binary = String(fg.argv?.[0] || "").split(/[\\/]/).pop();
  if (![fg.name, binary].some(s => /^claude(?:-real)?(?:\.exe)?$/i.test(s || "")) &&
      !/[/\\]claude-code[/\\]cli\.js$/.test(fg.argv?.[1] || "")) return "";
  const win = isWin();
  const norm = p => (win ? String(p || "").replace(/\\/g, "/").toLowerCase() : String(p || "")).replace(/\/+$/, "");
  const cwd = norm(fg.cwd || g.cwd);
  const matches = new Set();
  for (const dir of [".claude", ".claude-deepseek"]) {
    try {
      const meta = JSON.parse(await readTextFile(`${home()}/${dir}/sessions/${fg.pid}.json`));
      if (meta.startedAt > 1e12 && meta.startedAt < g.created_ms) continue;
      if (meta.pid === fg.pid && cwd && norm(meta.cwd) === cwd && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(meta.sessionId))
        matches.add(meta.sessionId);
    } catch {}
  }
  return matches.size === 1 ? [...matches][0] : "";
}

const psQuote = (s) => `'${String(s).replace(/['\u2018-\u201b]/g, "'$&")}'`;
const winPS = (script, timeout = 20000, cwd) => exec("powershell", ["-NoProfile", "-STA", "-Command", "$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false);\n" + script], { timeout, ...(cwd ? { cwd } : {}) });

export const mkDir = (dir) => winPS(`New-Item -ItemType Directory -Force -Path ${psQuote(dir)} | Out-Null`);

export const makeThumb = (src, dst) => winPS(`Add-Type -AssemblyName System.Drawing
$img = [System.Drawing.Image]::FromFile(${psQuote(src)})
$w = $img.Width; $h = $img.Height
$s = [Math]::Min(1.0, 160.0 / [Math]::Max($w, $h))
$nw = [Math]::Max(1, [int]($w * $s)); $nh = [Math]::Max(1, [int]($h * $s))
$bmp = New-Object System.Drawing.Bitmap $nw, $nh
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.InterpolationMode = 'HighQualityBicubic'
$g.DrawImage($img, 0, 0, $nw, $nh)
$g.Dispose()
$bmp.Save(${psQuote(dst)}, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose(); $img.Dispose()`);

export const videoThumb = (src, dst) => exec("ffmpeg", ["-v", "error", "-y", "-i", src, "-frames:v", "1", "-vf", "scale=160:-2", dst]).catch(() => {});

export const cleanAttachments = (DATA) => winPS(`Add-Type -AssemblyName Microsoft.VisualBasic
$cutoff = (Get-Date).AddDays(-7)
foreach ($dir in @(${[DATA + "/paste", home() + "/.config/herdr-app/mods/hualun-chat/paste", home() + "/.config/herdr-app/mods/hualun-chat/thumbs"].map(psQuote).join(", ")})) {
  if (Test-Path -LiteralPath $dir -PathType Container) {
    Get-ChildItem -LiteralPath $dir -File | Where-Object { $_.LastWriteTime -lt $cutoff } | ForEach-Object {
      [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($_.FullName, 'OnlyErrorDialogs', 'SendToRecycleBin')
    }
  }
}`);

export const runQuick = (q, cwd) => winPS(`$env:Path = ${psQuote(home() + "/.local/bin;")} + $env:Path\n${q.cmd}\nif (!$?) { exit 1 }`, 30000, cwd);

export const pickPic = () => winPS(`Add-Type -AssemblyName System.Windows.Forms
$d = New-Object System.Windows.Forms.OpenFileDialog
try {
  $d.Title = '选择要发给 AI 的图片'
  $d.Filter = '图片|*.png;*.jpg;*.jpeg;*.gif;*.webp;*.heic;*.heif;*.bmp;*.tif;*.tiff'
  if ($d.ShowDialog() -eq 'OK') { [Console]::Write($d.FileName) }
} finally { $d.Dispose() }`, 300000);

export const shake = () => winPS(`Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class Shake {
  public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rect r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int height, uint flags);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
}
'@
$p = Get-Process -Name Herdr,herdr-app -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (!$p) { throw '找不到 Herdr 窗口' }
$h = $p.MainWindowHandle
if ([Shake]::IsZoomed($h)) { exit 0 }
$r = New-Object 'Shake+Rect'
if (![Shake]::GetWindowRect($h, [ref]$r)) { throw '读取窗口位置失败' }
try {
  foreach ($dx in 12,-12,10,-10,7,-7,4,-4) {
    if (![Shake]::SetWindowPos($h, [IntPtr]::Zero, ($r.Left + $dx), $r.Top, 0, 0, 21)) { throw '移动窗口失败' }
    Start-Sleep -Milliseconds 30
  }
} finally { [void][Shake]::SetWindowPos($h, [IntPtr]::Zero, $r.Left, $r.Top, 0, 0, 21) }`);

export const pastePic = (file) => winPS(`Add-Type -AssemblyName System.Windows.Forms
$img = [System.Windows.Forms.Clipboard]::GetImage()
if (!$img) { exit 1 }
try { $img.Save(${psQuote(file)}, [System.Drawing.Imaging.ImageFormat]::Png) } finally { $img.Dispose() }`);

export const pasteText = () => winPS("Add-Type -AssemblyName System.Windows.Forms; [Console]::Write([System.Windows.Forms.Clipboard]::GetText())");
