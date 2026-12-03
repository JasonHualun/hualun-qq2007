# Sourced by install.sh under Git Bash. Keep MSYS paths inside Bash and native
# paths in files/commands consumed by Herdr, Python and cmd.exe.
win_shell_path() { cygpath -u "$1"; }
win_app_exe() { printf '%s/Programs/herdr-app/herdr-app.exe' "$WIN_LOCALAPPDATA"; }
win_has_hc() { [ -x "${WIN_LOCALAPPDATA}/Programs/herdr-core/hc.exe" ]; }
win_has_chrome() {
  [ -f "${PROGRAMFILES:-C:/Program Files}/Google/Chrome/Application/chrome.exe" ] ||
    [ -f "${PROGRAMFILES_X86:-C:/Program Files (x86)}/Google/Chrome/Application/chrome.exe" ] ||
    [ -f "${WIN_LOCALAPPDATA}/Google/Chrome/Application/chrome.exe" ];
}
win_open_app() {
  HERDR_OPEN_TARGET="$(cygpath -m "$1")" powershell -NoProfile -NonInteractive -Command 'Start-Process -FilePath $env:HERDR_OPEN_TARGET' >/dev/null 2>&1 || true
}
win_need_herdr() {
  die '请先从 https://herdr.dev 安装 Windows 版 Herdr 并启动一次，再运行本脚本。'
}
win_prepare() {
  local c p='' shim
  WIN_LOCALAPPDATA="$(win_shell_path "${LOCALAPPDATA:?缺少 LOCALAPPDATA}")"
  for c in python python3 py; do
    command -v "$c" >/dev/null || continue
    p="$("$c" -c 'import sys; assert sys.version_info >= (3,9); print(sys.executable)' 2>/dev/null | tr -d '\r')" || continue
    [ -n "$p" ] && [ -f "$p" ] && break
    p=''
  done
  [ -n "$p" ] || die 'Windows 上需要 Python 3.9 或更新版本。'
  WIN_PY="$(cygpath -m "$p")"
  WIN_BIN_DST="$(cygpath -m "$BIN_DST")"
  mkdir -p "$BIN_DST"
  shim="${BIN_DST}/python3"
  # 不覆盖用户安装的真实 python3；我们自己的垫片可原样重建。
  if [ ! -e "$shim" ] || grep -q '^export PYTHONIOENCODING=utf-8' "$shim"; then
    WIN_SHIM=1
    printf '#!/bin/sh\nexport PYTHONIOENCODING=utf-8\nexport PYTHONUTF8=1\nexec %q "$@"\n' "$WIN_PY" > "$shim"
    chmod +x "$shim"
  fi
  if [ ! -e "${shim}.cmd" ] || grep -qi '^set PYTHONIOENCODING=utf-8' "${shim}.cmd"; then
    WIN_SHIM_CMD=1
    printf '@echo off\r\nsetlocal\r\nchcp 65001 >nul\r\nset PYTHONIOENCODING=utf-8\r\nset PYTHONUTF8=1\r\n"%s" %%*\r\n' "${WIN_PY//%/%%}" > "${shim}.cmd"
  fi
  export PATH="${BIN_DST}:${PATH}"
}
win_prepare_uninstall() {
  export PYTHONIOENCODING=utf-8 PYTHONUTF8=1
  # Keep a native interpreter available after the installation's shims are removed.
  WIN_PY="$(PATH="${BIN_DST}:$PATH" python3 -c 'import sys; sys.stdout.write(sys.executable)')" || return 1
  python3() { "$WIN_PY" "$@"; }
}
win_record_shims() {
  if [ "${WIN_SHIM:-0}" = 1 ]; then record "${BIN_DST}/python3"; fi
  if [ "${WIN_SHIM_CMD:-0}" = 1 ]; then record "${BIN_DST}/python3.cmd"; fi
}
win_allow_installed_command() {
  # Unlike stock bin/ names, wrappers and shims are only removed if actually recorded.
  [ -f "$MANIFEST" ] && grep -Fxq "${BIN_DST}/$1" "$MANIFEST" || return 1
  case "$1" in
    python3|python3.cmd) grep -qi 'PYTHONIOENCODING=utf-8' "${BIN_DST}/$1" ;;
    *.cmd) [ -f "${REPO}/bin/${1%.cmd}" ] ;;
    *) return 1 ;;
  esac
}
win_command_wrapper() {
  local src="$1" dst="$2" wrap="$2.cmd" runner
  case "$src" in *.py) return 0 ;; esac # imported module, not a CLI
  if [ -e "$wrap" ]; then backup_before_replace "$wrap" bin; fi
  if head -1 "$src" | grep -q python; then runner="$WIN_PY"; else runner="$(cygpath -m "$(command -v bash)")"; fi
  # The command may live under a non-ASCII user profile; resolve the sibling
  # relative to the wrapper so cmd.exe needn't decode that path from the batch file.
  printf '@echo off\r\nsetlocal\r\nchcp 65001 >nul\r\nset PYTHONIOENCODING=utf-8\r\nset PYTHONUTF8=1\r\n"%s" "%%~dp0%s" %%*\r\n' "${runner//%/%%}" "$(basename "$dst")" > "$wrap"
  record "$wrap"
}
win_init_keys() {
  # A freshly started 0.1.18 desktop may not have any user key overrides yet.
  [ -e "$KEYS_FILE" ] || (set -C; printf '{}\n' > "$KEYS_FILE")
}
win_cc_hooks() {
  sl="\"${WIN_BIN_DST}/herdr-statusline.cmd\""
  hk="\"${WIN_BIN_DST}/herdr-session-label.cmd\""
}
