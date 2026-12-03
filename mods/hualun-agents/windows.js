import { exec, notify } from "herdr";

// 将路径和通知正文作为数据传给 PowerShell，不拼入可执行文本（也保留中文和引号）。
const psLiteral = (s) => "(-join [char[]]@(" + String(s).split("").map((c) => c.charCodeAt(0)).join(",") + "))";

export function playSound(file) {
  exec("powershell", ["-NoProfile", "-NonInteractive", "-Command",
        `(New-Object System.Media.SoundPlayer(${psLiteral(file)})).PlaySync()`]).catch(() => {});
}

export function showNotification(title, body) {
  const script = `$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
$icon = New-Object System.Windows.Forms.NotifyIcon
try {
  $icon.Icon = [System.Drawing.SystemIcons]::Information
  $icon.Visible = $true
  $icon.ShowBalloonTip(3000, ${psLiteral("Herdr · " + title)}, ${psLiteral(body.slice(0, 255))}, [System.Windows.Forms.ToolTipIcon]::Info)
  Start-Sleep -Seconds 4
} finally { $icon.Dispose() }`;
  const fallback = () => notify({ title, body });
  exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { timeout: 10000 })
          .then((r) => { if (r.code !== 0) fallback(); }, fallback);
}
