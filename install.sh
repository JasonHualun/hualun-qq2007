#!/usr/bin/env bash
# Hualun QQ2007 插件一键安装（仅 Apple 芯片的 Mac；没装 Herdr 会问你要不要帮装官方最新版）
# 用法：./install.sh [--yes] [--install-agents 列表] [--mirror] [--call-name 名字] [--deepseek | --no-deepseek] [--deepseek-key-file 文件] [--gateway 网关地址 [--gateway-name 名字]] [--no-open-permissions]
#   --yes              不提问，全部按默认（已有配置一律保留、不覆盖；没装 Herdr 直接帮装；不弹 AI 工具菜单、不帮装）
#   --install-agents   不弹菜单，直接帮装这几家（逗号隔开）：claude,deepseek,gemini,codex,ollama
#   --mirror           帮装 AI 工具时 npm 直接走国内镜像 registry.npmmirror.com（--yes 时也生效）
#   --call-name        想被 AI 怎么称呼，默认「你」；已装过时用它可以直接改称呼
#   --deepseek         接入 DeepSeek（本机没装 Claude Code 会先帮你装）
#   --no-deepseek      不接 DeepSeek，也不问
#   --deepseek-key-file  从这个文件读 API Key（适合脚本化部署；文件内容读完不删）
#   --gateway          不用 DeepSeek，接别的兼容 Anthropic 接口的 API 网关（要 Key 的方式和 DeepSeek 一样）
#   --gateway-name     给这个网关起个名字，聊天界面里显示它（不填就显示网址的域名）
#   --no-open-permissions  不放开 Agent 权限（默认会问，回车或 --yes 都是放开）
set -euo pipefail
# 注意：macOS 自带 bash 3.2 在 UTF-8 下会把紧跟 $变量 的中文标点当成变量名的一部分，
# 所以本文件里凡是变量后面紧跟非 ASCII 字符的，一律写成 ${变量}。

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TS="$(date +%Y%m%d-%H%M%S)"
HERDR_DIR="${HOME}/.config/herdr-app"
MODS_DST="${HERDR_DIR}/mods"
LAYOUTS_DST="${HERDR_DIR}/layouts"
THEMES_DST="${HERDR_DIR}/themes"
KEYS_FILE="${HERDR_DIR}/keys.json"
SHARED_FILE="${HERDR_DIR}/shared.json"
BIN_DST="${HOME}/.local/bin"
DATA="${HOME}/.claude/herdr-quota"
BACKUP_ROOT="${HOME}/.herdr-qq-backup"
BACKUP="${BACKUP_ROOT}/${TS}"
# 同一秒跑两次也不能共用一个备份目录（否则后一次会盖掉前一次备份的原版）
_i=1; while [ -e "$BACKUP" ]; do _i=$((_i+1)); BACKUP="${BACKUP_ROOT}/${TS}-${_i}"; done
MANIFEST="${DATA}/.herdr-qq-installed"
KEYS_ADDED="${DATA}/.herdr-qq-keys-added.json"
CFG_SRC="${REPO}/herdr-config"
LAYOUT_NAME="hualun"

ASSUME_YES=0
CALL_NAME=""
CALL_NAME_SET=0
DS_MODE="auto"   # auto | yes | no
DS_KEY_FILE=""
DS_URL="https://api.deepseek.com/anthropic"
GW_LABEL=""
GW_URL="$DS_URL"   # 要接的网关地址：默认 DeepSeek，--gateway 换成别的
OPEN_PERMS=ask    # ask | no
INSTALL_AGENTS="" # --install-agents 给的列表（空格隔开）
USE_MIRROR=0      # --mirror：npm 直接走国内镜像（--yes 时也生效）
while [ $# -gt 0 ]; do
  case "$1" in
    -y|--yes) ASSUME_YES=1 ;;
    --call-name)
      [ $# -ge 2 ] || { echo "--call-name 后面要跟名字" >&2; exit 2; }
      shift; CALL_NAME="$1"; CALL_NAME_SET=1 ;;
    --deepseek) DS_MODE=yes ;;
    --no-deepseek) DS_MODE=no ;;
    --deepseek-key-file)
      [ $# -ge 2 ] || { echo "--deepseek-key-file 后面要跟文件路径" >&2; exit 2; }
      shift; DS_KEY_FILE="$1"; DS_MODE=yes ;;
    --gateway)
      [ $# -ge 2 ] || { echo "--gateway 后面要跟网关地址（比如 https://example.com/anthropic）" >&2; exit 2; }
      shift; GW_URL="${1%/}"; DS_MODE=yes
      # 只有本机地址允许 http（http://localhost.别人的域名 这种不算本机，Key 会明文发出去）
      # 地址里带 @ 的一律不收：http://localhost:80@别人的域名 真正连的是 @ 后面那台
      case "$GW_URL" in *@*) echo "网关地址里不能有 @" >&2; exit 2 ;; esac
      case "$GW_URL" in https://*|http://localhost|http://localhost[:/]*|http://127.0.0.1|http://127.0.0.1[:/]*) ;; *) echo "网关地址要以 https:// 开头" >&2; exit 2 ;; esac ;;
    --gateway-name)
      [ $# -ge 2 ] || { echo "--gateway-name 后面要跟名字" >&2; exit 2; }
      shift; GW_LABEL="$(printf '%s' "$1" | tr -d '\r\n')" ;;
    --no-open-permissions) OPEN_PERMS=no ;;
    --install-agents)
      [ $# -ge 2 ] || { echo "--install-agents 后面要跟列表，比如 claude,codex" >&2; exit 2; }
      shift; INSTALL_AGENTS="$(printf '%s' "$1" | tr ',' ' ')"
      for _a in $INSTALL_AGENTS; do
        case "$_a" in claude|deepseek|gemini|codex|ollama) ;; *) echo "--install-agents 不认识：${_a}（只能是 claude,deepseek,gemini,codex,ollama）" >&2; exit 2 ;; esac
      done
      [ -n "$INSTALL_AGENTS" ] || { echo "--install-agents 后面的列表是空的" >&2; exit 2; } ;;
    --mirror) USE_MIRROR=1 ;;
    -h|--help) sed -n '2,13p' "$0"; exit 0 ;;
    *) echo "不认识的参数：${1}" >&2; exit 2 ;;
  esac
  shift
done
# Claude Code 的配置目录。固定写 ~/.claude：Herdr 从 Finder 双击启动时环境里没有
# CLAUDE_CONFIG_DIR，如果跟着它走，配置会写到一个 Herdr 永远读不到的地方。
CC_DIR="${HOME}/.claude"
if [ "$GW_URL" = "$DS_URL" ]; then GW_NAME="DeepSeek"; else GW_NAME="API 网关（${GW_URL}）"; fi
if [ -n "${CLAUDE_CONFIG_DIR:-}" ] && [ "${CLAUDE_CONFIG_DIR}" != "${CC_DIR}" ]; then
  printf '⚠️  检测到你设了 CLAUDE_CONFIG_DIR=%s；从 Finder 打开的 Herdr 不带这个变量，所以配置仍写在 %s\n' "${CLAUDE_CONFIG_DIR}" "${CC_DIR}" >&2
fi

say()  { printf '%s\n' "$*"; }
warn() { printf '⚠️  %s\n' "$*" >&2; }
die()  { printf '❌ %s\n' "$*" >&2; exit 1; }

# 读一行回答：/dev/tty 能打开就从它读（curl | bash 时标准输入是管道，也能问到键盘），否则退回标准输入。
# HERDR_QQ_TEST_STDIN=1 仅测试用：强制从标准输入读，方便把回答喂进去
read_answer() {
  if [ "${HERDR_QQ_TEST_STDIN:-0}" != 1 ] && ( : < /dev/tty ) 2>/dev/null; then
    IFS= read -r REPLY < /dev/tty
  else
    IFS= read -r REPLY
  fi
}
# 提问：ask "问题" 默认值 → 输出回答；--yes 或读不到输入时用默认值
ask() {
  local q="$1" def="$2" ans=""
  if [ "$ASSUME_YES" = 1 ]; then printf '%s' "$def"; return; fi
  printf '%s ' "$q" >&2
  if read_answer; then ans="$REPLY"; else ans=""; fi
  [ -n "$ans" ] || ans="$def"
  printf '%s' "$ans"
}

# ---------- DeepSeek 接入用的函数 ----------
# 读隐藏输入：优先在终端读（不回显），没有终端就用系统弹窗（也是隐藏显示）。
# 一定走 /dev/tty：用户要是 curl | bash 跑的，标准输入是管道，普通 read 读不到键盘。
read_secret() {
  local prompt_text="$1" v="" esc got=0
  if [ -r /dev/tty ]; then
    printf '%s' "$prompt_text" >&2
    if IFS= read -rs v < /dev/tty; then :; else v=""; fi
    printf '\n' >&2
    got=1
  fi
  if [ "$got" = 0 ] && command -v osascript >/dev/null 2>&1; then
    esc="$(printf '%s' "$prompt_text" | sed 's/\\/\\\\/g; s/"/\\"/g')"
    v="$(osascript -e "display dialog \"${esc}\" default answer \"\" with hidden answer buttons {\"取消\",\"确定\"} default button \"确定\"" 2>/dev/null | sed -n 's/.*text returned:\(.*\)$/\1/p')" || v=""
  fi
  printf '%s' "$v"
}

# 这台机器的 claude 是不是登录过 Claude 订阅（oauthAccount）；登录过就不能随便覆盖
claude_has_subscription() {
  local f
  for f in "${HOME}/.claude.json" "${CC_DIR}/.claude.json"; do
    [ -f "$f" ] || continue
    if python3 - "$f" <<'PY' 2>/dev/null
import json, sys
try:
    d = json.load(open(sys.argv[1], encoding="utf-8"))
except Exception:
    sys.exit(1)
acc = d.get("oauthAccount") if isinstance(d, dict) else None
sys.exit(0 if isinstance(acc, dict) and (acc.get("emailAddress") or acc.get("accountUuid")) else 1)
PY
    then return 0; fi
  done
  return 1
}

# 这台机器的 claude 是不是已经配了 Anthropic API Key（环境变量或 ~/.claude.json 的 primaryApiKey）；
# 配了就别再问要不要接 DeepSeek。只看有没有，不读出 Key 的内容
claude_has_api_key() {
  local f
  [ -n "${ANTHROPIC_API_KEY:-}" ] && return 0
  for f in "${HOME}/.claude.json" "${CC_DIR}/.claude.json"; do
    [ -f "$f" ] || continue
    if python3 - "$f" <<'PY' 2>/dev/null
import json, sys
try:
    d = json.load(open(sys.argv[1], encoding="utf-8"))
except Exception:
    sys.exit(1)
sys.exit(0 if isinstance(d, dict) and d.get("primaryApiKey") else 1)
PY
    then return 0; fi
  done
  return 1
}

# settings.json 里现在配的是哪个 BASE_URL（没有就空）
existing_base_url() {
  local f="${CC_DIR}/settings.json"
  [ -f "$f" ] || return 0
  python3 - "$f" <<'PY' 2>/dev/null || true
import json, sys
try:
    d = json.load(open(sys.argv[1], encoding="utf-8"))
    e = d.get("env") if isinstance(d, dict) else None
    if isinstance(e, dict) and e.get("ANTHROPIC_BASE_URL"):
        print(e["ANTHROPIC_BASE_URL"])
except Exception:
    pass
PY
}

# ---------- 帮装软件（Herdr、AI 工具）用的函数 ----------
NPM_MIRROR="https://registry.npmmirror.com"
HELPED_FILE="${DATA}/.herdr-qq-helped"   # 记下帮装了什么，卸载时提示怎么删（卸载本身不删这些软件）
NEXT_STEPS=""                              # 帮装完每家下一步怎么登录，最后一起打印
note_helped() {  # note_helped <名字:装法>
  mkdir -p "$DATA"
  { if [ -f "$HELPED_FILE" ]; then cat "$HELPED_FILE"; fi; printf '%s\n' "$1"; } | sort -u > "${HELPED_FILE}.tmp"
  mv "${HELPED_FILE}.tmp" "$HELPED_FILE"
}
add_next() { NEXT_STEPS="${NEXT_STEPS}  · $*
"; }
# ~/.local/bin 常常不在 PATH 里，装完要直接调用新命令，先补进来
use_local_bin() {
  case ":${PATH}:" in *":${HOME}/.local/bin:"*) ;; *) export PATH="${HOME}/.local/bin:${PATH}" ;; esac
  hash -r 2>/dev/null || true
}
# 跑官方安装脚本：先下载到临时文件再跑，下载失败（含超时）和安装出错能分开说。返回 2 = 下载失败
run_official_script() {  # run_official_script <名字> <网址> <sh|bash>
  local name="$1" url="$2" runner="$3" tmp rc=0
  tmp="$(mktemp)"
  say "  下载 ${name} 的官方安装脚本：${url}"
  if ! curl -fsSL --connect-timeout 20 --max-time 300 "$url" -o "$tmp"; then
    rm -f "$tmp"; warn "下载 ${url} 失败（网络连不上或超时）。"; return 2
  fi
  say "  运行官方安装脚本（下面是安装过程）..."
  "$runner" "$tmp" || rc=$?
  rm -f "$tmp"
  [ "$rc" = 0 ] || warn "${name} 的官方安装脚本出错了（返回码 ${rc}）。"
  return "$rc"
}
# 用 npm 装到 ~/.local（不用管理员密码）；下载失败时问要不要换国内镜像重试，不偷偷换源
npm_install_user() {  # npm_install_user <包名>
  local pkg="$1" a
  if [ "$USE_MIRROR" = 1 ]; then
    say "  用 npm 装官方的 ${pkg}（--mirror：走国内镜像 ${NPM_MIRROR}，装到 ~/.local，不需要管理员密码；下面是安装过程）..."
    npm install -g --prefix "${HOME}/.local" "$pkg" --registry="$NPM_MIRROR"
    return
  fi
  say "  用 npm 装官方的 ${pkg}（装到 ~/.local，不需要管理员密码；下面是安装过程）..."
  if npm install -g --prefix "${HOME}/.local" "$pkg"; then return 0; fi
  warn "npm 装 ${pkg} 失败（多半是连不上 npm 官方源或超时）。"
  a="$(ask "要改用国内镜像 ${NPM_MIRROR} 重试吗？[y/N]" n)"
  case "$a" in y|Y|yes) ;; *) return 1 ;; esac
  say "  改用国内镜像重试（只这一次，不改你的 npm 设置）..."
  npm install -g --prefix "${HOME}/.local" "$pkg" --registry="$NPM_MIRROR"
}

# 装 Claude Code：先试用户级 npm（不用管理员密码），不行再试官方安装脚本
# 来源：https://code.claude.com/docs/en/setup
install_claude_code() {
  if command -v claude >/dev/null 2>&1; then say "  已经有 claude 命令，跳过安装。"; return 0; fi
  say "正在安装 Claude Code（装到 ~/.local，不需要管理员密码）..."
  if command -v npm >/dev/null 2>&1 && npm_install_user @anthropic-ai/claude-code; then
    use_local_bin
    command -v claude >/dev/null 2>&1 && note_helped claude:npm
  fi
  use_local_bin
  if ! command -v claude >/dev/null 2>&1; then
    say "  改用 Anthropic 官方安装脚本 https://claude.ai/install.sh ..."
    run_official_script "Claude Code" https://claude.ai/install.sh bash || true
    use_local_bin
    command -v claude >/dev/null 2>&1 && note_helped claude:native
  fi
  if command -v claude >/dev/null 2>&1; then
    say "  ✅ Claude Code 装好了"
    return 0
  fi
  warn "Claude Code 没装上。可以自己装（见 https://code.claude.com/docs/en/setup ），装好后再运行本脚本。"
  warn "在国内网络可以用 npm 镜像装（没有 npm 先装 Node.js：https://nodejs.org ）：npm install -g --prefix ~/.local @anthropic-ai/claude-code --registry=${NPM_MIRROR}"
  return 1
}

# 装 Codex（OpenAI）：有 npm 先用 npm（能换国内镜像），不行再用官方安装脚本（装到 ~/.local/bin）
# 来源：https://github.com/openai/codex
install_codex() {
  if command -v codex >/dev/null 2>&1; then say "  已经有 codex 命令，跳过安装。"; return 0; fi
  say "正在安装 Codex..."
  if command -v npm >/dev/null 2>&1 && npm_install_user @openai/codex; then
    use_local_bin; command -v codex >/dev/null 2>&1 && note_helped codex:npm
  fi
  use_local_bin
  if ! command -v codex >/dev/null 2>&1; then
    run_official_script Codex https://chatgpt.com/codex/install.sh sh || true
    use_local_bin; command -v codex >/dev/null 2>&1 && note_helped codex:native
  fi
  if command -v codex >/dev/null 2>&1; then
    say "  ✅ Codex 装好了"
    add_next "Codex：终端里运行 codex，选「Sign in with ChatGPT」用 ChatGPT 账号登录（Plus 及以上）。"
    return 0
  fi
  warn "Codex 没装上。手动装法见 https://github.com/openai/codex （国内网络可装 Node.js 后用 npm install -g --prefix ~/.local @openai/codex --registry=${NPM_MIRROR}）"
  return 1
}

# 装 Gemini（agy，Google Antigravity 的命令行）：官方脚本，装到 ~/.local/bin/agy，不用管理员密码
# 来源：https://antigravity.google/docs/install?tab=cli
install_agy() {
  if command -v agy >/dev/null 2>&1; then say "  已经有 agy 命令，跳过安装。"; return 0; fi
  say "正在安装 Gemini（agy）..."
  run_official_script "Gemini（agy）" https://antigravity.google/cli/install.sh bash || true
  use_local_bin
  if command -v agy >/dev/null 2>&1; then
    note_helped agy:native
    say "  ✅ agy 装好了"
    add_next "Gemini（agy）：终端里运行 agy，会自动打开浏览器，用 Google 账号登录。"
    return 0
  fi
  warn "agy 没装上。它没有可靠的国内镜像：换一个能连上 Google 的网络再重跑，或照 https://antigravity.google/docs/install?tab=cli 手动装。"
  return 1
}

# 装 Ollama（本地模型）：官方脚本，装到 /Applications/Ollama.app；
# 建 /usr/local/bin/ollama 命令时这个目录不可写会要开机密码（官方脚本自己用 sudo）
# 来源：https://ollama.com/download/mac
install_ollama() {
  if command -v ollama >/dev/null 2>&1; then say "  已经有 ollama 命令，跳过安装。"; return 0; fi
  say "准备安装 Ollama：用官方脚本装到 /Applications/Ollama.app。"
  say "  ⚠️ 建 ollama 命令时可能要你输开机密码；不想输就去 https://ollama.com/download/mac 下载 dmg 自己装，装好再重跑本脚本。"
  if [ "$ASSUME_YES" = 0 ] && [ -z "$INSTALL_AGENTS" ]; then
    local a; a="$(ask '继续用官方脚本装 Ollama 吗？[Y/n]' y)"
    case "$a" in y|Y|yes) ;; *) say "  跳过 Ollama。"; return 1 ;; esac
  fi
  say "正在安装 Ollama..."
  run_official_script Ollama https://ollama.com/install.sh sh || true
  hash -r 2>/dev/null || true
  if command -v ollama >/dev/null 2>&1; then
    note_helped ollama:native
    say "  ✅ Ollama 装好了"
    add_next "Ollama：先下一个模型，比如 ollama pull qwen3（几 GB），再重新运行本脚本把它接上。"
    return 0
  fi
  warn "Ollama 没装上。可以手动下载 https://ollama.com/download/Ollama.dmg 安装（国内下载慢就多试几次，或换个网络）。"
  return 1
}

# 用给定 key 真发一条消息，通不通以返回码为准（macOS 没有 GNU timeout，用看门狗进程兜底）
verify_deepseek() {
  local key="$1" tmp rc=0 pid wd code
  # 先花不到一秒问一下 Key 认不认（查模型列表，不扣钱）：Key 填错当场说，不用干等下面那 90 秒。
  # Key 从标准输入喂给 curl，不进命令行参数（别的程序用 ps 看不到）。
  # 别的网关：问它的模型列表（Anthropic 接口的 /v1/models），两种钥匙头都带上，各家认一种就行。
  if command -v curl >/dev/null 2>&1; then
    if [ "$GW_URL" = "$DS_URL" ]; then
      code="$(printf 'Authorization: Bearer %s\n' "$key" | curl -s -o /dev/null -w '%{http_code}' -m 15 -H @- https://api.deepseek.com/models 2>/dev/null || true)"
    else
      code="$(printf 'Authorization: Bearer %s\nx-api-key: %s\nanthropic-version: 2023-06-01\n' "$key" "$key" | curl -s -o /dev/null -w '%{http_code}' -m 15 -H @- "${GW_URL}/v1/models" 2>/dev/null || true)"
    fi
    case "$code" in
      401|403) echo "${GW_NAME} 不认这个 Key（返回 ${code}），多半是复制错了或者已经作废"; return 1 ;;
      000|"")  echo "15 秒内连不上 ${GW_URL}，检查一下网关地址和网络"; return 1 ;;
    esac
  fi
  tmp="$(mktemp -d)"
  (
    unset ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN ANTHROPIC_BASE_URL ANTHROPIC_MODEL \
          ANTHROPIC_DEFAULT_OPUS_MODEL ANTHROPIC_DEFAULT_SONNET_MODEL ANTHROPIC_DEFAULT_HAIKU_MODEL \
          ANTHROPIC_DEFAULT_MODEL CLAUDE_CODE_SUBAGENT_MODEL 2>/dev/null || true
    export CLAUDE_CONFIG_DIR="$tmp"
    export ANTHROPIC_BASE_URL="$GW_URL"
    export ANTHROPIC_AUTH_TOKEN="$key"
    export CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
    printf '%s\n' "只回复两个字：通了" | claude -p
  ) &
  pid=$!
  # 看门狗的输出一定要丢掉：否则它会一直占着调用方的输出管道，变成要等满 90 秒
  ( sleep 90; pkill -TERM -P "$pid" 2>/dev/null; kill "$pid" 2>/dev/null ) >/dev/null 2>&1 &
  wd=$!
  wait "$pid" || rc=$?
  kill "$wd" 2>/dev/null || true
  rm -rf "$tmp"
  return "$rc"
}

# 把 key 合并进 settings.json 的 env 块（先备份原文件；不整个覆盖用户配置）
write_deepseek_settings() {
  local key="$1" f="${CC_DIR}/settings.json" mark=0
  # 卸载时要不要撤回：原来没配网关、或者是我们上次写的、或者用户同意换掉别的网关，才记下来；
  # 用户自己早就配好的同一个网关（只是这次换 Key），卸载时不能当成我们的删掉
  if [ -z "$(existing_base_url)" ] || [ -f "${DATA}/.herdr-qq-gateway" ] || [ "${GW_REPLACED:-0}" = 1 ]; then mark=1; fi
  mkdir -p "$CC_DIR"
  if [ -f "$f" ]; then
    _bk="${f}.bak-deepseek-$(date +%Y%m%d-%H%M%S)"
    cp "$f" "$_bk" && chmod 600 "$_bk"  # 备份里可能有旧 Key，只给自己看
  fi
  # 写失败（原文件是坏的）要把失败传出去，不能往下接着提示「已写进」
  DSK="$key" GWU="$GW_URL" python3 - "$f" <<'PY' || return 1
import json, os, sys
p = sys.argv[1]
d = {}
if os.path.exists(p):
    try:
        d = json.load(open(p, encoding="utf-8"))
    except Exception:
        sys.exit(3)          # 原来的文件坏了，别覆盖
    if not isinstance(d, dict):
        sys.exit(3)
env = d.get("env")
if not isinstance(env, dict):
    env = {}
env["ANTHROPIC_BASE_URL"] = os.environ["GWU"]
env["ANTHROPIC_AUTH_TOKEN"] = os.environ["DSK"]
d["env"] = env
p = os.path.realpath(p)  # 软链接的配置写到真文件上，链接保留
tmp = p + ".tmp"
# 临时文件一建出来就是 600：里面有 Key，不能有一瞬间是别人可读的
fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, "w", encoding="utf-8") as fh:
    json.dump(d, fh, ensure_ascii=False, indent=2)
    fh.write("\n")
os.replace(tmp, p)
PY
  chmod 600 "$f" 2>/dev/null || true
  # 记下这次写的是哪个网关，卸载时只撤这一个（用户自己配的别的不碰）
  if [ "$mark" = 1 ]; then
    mkdir -p "$DATA" && printf '%s\n' "$GW_URL" > "${DATA}/.herdr-qq-gateway"
    # 网关名字单独存一份（界面显示用），和上面那个地址配对；没起名字就清掉旧的
    if [ -n "$GW_LABEL" ]; then printf '%s\n' "$GW_LABEL" > "${DATA}/.herdr-qq-gateway-name"; else rm -f "${DATA}/.herdr-qq-gateway-name"; fi
  fi
}

# 完整流程：要不要装 → 要 key → 验证 → 写配置
# DS_TARGET=keyfile：并存模式（deepseek-code），Key 写进 ~/.claude-deepseek/deepseek-key，claude 本身不改；
# 默认 settings：Key 写进 ~/.claude/settings.json，claude 整个走 DeepSeek
DS_TARGET=settings
write_deepseek_keyfile() {
  local key="$1" kf="${HOME}/.claude-deepseek/deepseek-key"
  mkdir -p "${HOME}/.claude-deepseek"
  if [ -f "$kf" ]; then _bk="${kf}.bak-$(date +%Y%m%d-%H%M%S)"; cp "$kf" "$_bk" && chmod 600 "$_bk"; fi
  # Key 从环境变量传给 python，不进命令行参数；临时文件一建出来就是 600
  DSK="$key" python3 - "$kf" <<'PY' || return 1
import os, sys
p = os.path.realpath(sys.argv[1]); tmp = p + ".tmp"
fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, "w", encoding="utf-8") as fh:
    fh.write(os.environ["DSK"] + "\n")
os.replace(tmp, p)
PY
  chmod 600 "$kf" 2>/dev/null || true
  # 记下是安装脚本写的，卸载时挪走
  mkdir -p "$DATA" && : > "${DATA}/.herdr-qq-dskey"
}
setup_deepseek() {
  local f="${CC_DIR}/settings.json" key="" tries=0 out="" rc=0 cur a
  [ "$DS_TARGET" = keyfile ] && f="${HOME}/.claude-deepseek/deepseek-key"
  cur="$(existing_base_url)"
  if [ "$DS_TARGET" = keyfile ]; then
    say "  并存模式：claude 照旧用 Claude 账号，另加一家 DeepSeek（用 deepseek-code 启动）。"
  elif [ -n "$cur" ] && [ "$cur" != "$GW_URL" ]; then
    a="$(ask "已有的 ${f} 里配了别的网关（${cur}），要改成 ${GW_NAME} 吗？[y/N]" n)"
    case "$a" in
      y|Y|yes) GW_REPLACED=1 ;;
      *) warn "没改，保留原来的网关配置。"; return 0 ;;
    esac
  elif [ -n "$cur" ]; then
    say "  已经是 ${GW_NAME} 的配置，这次只更新 Key。"
  fi

  command -v claude >/dev/null 2>&1 || { install_claude_code || return 1; }

  if [ "$ASSUME_YES" = 1 ] && [ -z "$DS_KEY_FILE" ]; then
    warn "--yes 模式没法读 Key，跳过 ${GW_NAME}。要接请改用 --deepseek-key-file。"
    return 1
  fi
  if [ -n "$DS_KEY_FILE" ]; then
    key="$(tr -d '[:space:]' < "$DS_KEY_FILE" 2>/dev/null || true)"
    [ -n "$key" ] || warn "从 ${DS_KEY_FILE} 没读到内容。"
  fi
  while [ -z "$key" ] && [ "$tries" -lt 3 ]; do
    if [ "$tries" -eq 0 ]; then
      say ""
      if [ "$GW_URL" = "$DS_URL" ]; then
        say "去 https://platform.deepseek.com 申请一个 API Key（sk- 开头）。"
      else
        say "填 ${GW_URL} 这个网关给你的 API Key。"
      fi
      say "下面输入时不会显示，也不会写进任何日志。"
    fi
    key="$(read_secret "${GW_NAME} 的 API Key：")"
    key="$(printf '%s' "$key" | tr -d '[:space:]')"
    tries=$((tries+1))
  done
  [ -n "$key" ] || { warn "没拿到 Key，跳过 ${GW_NAME} 接入。之后可以重新运行本脚本加 --deepseek（别的网关加 --gateway 地址）。"; return 1; }

  if [ "$GW_URL" = "$DS_URL" ]; then
    case "$key" in sk-*) ;; *) warn "这不是 sk- 开头的 Key，可能粘贴错了，先照样试一下。" ;; esac
  fi

  say "正在用这个 Key 发一条测试消息（最多等 90 秒）..."
  out="$(verify_deepseek "$key" 2>&1)" || rc=$?
  if [ "$rc" -ne 0 ] || [ -z "$out" ]; then
    warn "测试没通过（返回码 ${rc}）：$(printf '%s' "$out" | head -3)"
    warn "Key 可能不对、账户没余额，或者网络连不上 ${GW_URL}。"
    return 1
  fi
  say "  ✅ 通了：$(printf '%s' "$out" | head -1)"

  if [ "$DS_TARGET" = keyfile ]; then
    write_deepseek_keyfile "$key" || { warn "写 ${f} 失败。"; return 1; }
    say "  ✅ Key 已写进 ${f}（权限 600，只有你自己能读）；claude 没改，照旧走 Claude 账号"
    return 0
  fi
  write_deepseek_settings "$key" || { warn "写 ${f} 失败（文件可能是坏的），没改动它。"; return 1; }
  say "  ✅ Key 已写进 ${f}（权限 600，只有你自己能读）"
  say "  想换 Key：重新运行本脚本加 --deepseek（别的网关加 --gateway 地址）；想撤掉：删掉这个文件 env 里的 ANTHROPIC_AUTH_TOKEN 和 ANTHROPIC_BASE_URL"
  return 0
}

backup_path() {  # backup_path <源路径> <备份里的相对目录>
  local src="$1" sub="$2"
  mkdir -p "${BACKUP}/${sub}"
  cp -Rp "$src" "${BACKUP}/${sub}/"
}

# ---------- 1. 环境检查 ----------
[ "$(uname -s)" = "Darwin" ] || die "只支持 macOS。"
# Herdr 官网写明 macOS 版只支持 Apple 芯片。用 Rosetta 跑的终端 uname -m 会报 x86_64，再看一眼 proc_translated
if [ "$(uname -m)" != arm64 ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)" != 1 ]; then
  die "这台 Mac 是 Intel 芯片（$(uname -m)）。Herdr 的 macOS 版只支持 Apple 芯片（M1 及以后，见 https://herdr.dev ），所以本插件也装不了。"
fi
HERDR_INSTALL_URL="https://releases.herdr.dev/app/install.sh"
# hc 是 Herdr 自带的命令，装在 ~/.local/bin；这个目录不在 PATH 里也能继续，最后会提示怎么加
has_hc() { command -v hc >/dev/null 2>&1 || [ -x "${BIN_DST}/hc" ]; }
herdr_app_path() {
  local p
  # HERDR_QQ_APP_DIRS 仅测试用（只认这一个目录）：在假 HOME 里测试时不让它看到真机 /Applications 里的 Herdr
  if [ -n "${HERDR_QQ_APP_DIRS:-}" ]; then set -- "$HERDR_QQ_APP_DIRS"; else set -- "${HOME}/Applications" /Applications; fi
  for p in "$@"; do
    p="${p}/Herdr.app"
    [ -d "$p" ] && { printf '%s' "$p"; return 0; }
  done
  return 0
}
# 没装 Herdr：问一句，用官方命令装最新版；装好（或早就装了但没打开过）就打开一次，等配置目录和 hc 出现
# 官方安装脚本把 Herdr.app 放进 ~/Applications、herdr-app / herdr-core / hc 放进 ~/.local/bin，不用 sudo
ensure_herdr() {
  local app a waited=0 limit="${HERDR_QQ_WAIT_SECS:-180}"
  app="$(herdr_app_path)"
  if [ -z "$app" ] && ! command -v herdr-app >/dev/null 2>&1 && [ ! -x "${BIN_DST}/herdr-app" ]; then
    say "== 安装 Herdr =="
    say "没找到 Herdr（本插件是装在 Herdr 里的）。可以帮你装官方最新版："
    say "  官方命令：curl -fsSL ${HERDR_INSTALL_URL} | sh"
    say "  装到 ~/Applications/Herdr.app，命令放在 ~/.local/bin，不需要管理员密码。"
    a="$(ask '要帮你装 Herdr 吗？[Y/n]' y)"
    case "$a" in
      y|Y|yes) ;;
      *) die "那就先自己装好 Herdr（https://herdr.dev ）并打开一次，再运行本脚本。" ;;
    esac
    if ! run_official_script Herdr "$HERDR_INSTALL_URL" sh; then
      die "Herdr 没装上。可以手动下载 https://releases.herdr.dev/app/Herdr.dmg 安装、打开一次，再运行本脚本。"
    fi
    note_helped herdr
    say "  ✅ Herdr 装好了"
    app="$(herdr_app_path)"
  fi
  say "正在打开 Herdr，等它第一次启动生成配置（最多等 ${limit} 秒）..."
  if [ -n "$app" ]; then open "$app" >/dev/null 2>&1 || true; else open -a Herdr >/dev/null 2>&1 || true; fi
  while [ ! -d "$HERDR_DIR" ] || ! has_hc; do
    if [ "$waited" -ge "$limit" ]; then
      die "等了 ${limit} 秒还没看到 ${HERDR_DIR} 和 hc 命令。请手动打开一次 Herdr，等窗口出来后再运行本脚本。"
    fi
    sleep 2; waited=$((waited+2))
  done
  say "  ✅ Herdr 已就绪"
}
if [ ! -d "$HERDR_DIR" ] || ! has_hc; then ensure_herdr; fi
# 界面汉化插件（zh-*）是照 Herdr 0.1.18 自带插件改的；版本不一样不拦，只提醒
HERDR_TESTED="0.1.18"
_ha="$(command -v herdr-app 2>/dev/null || true)"; [ -n "$_ha" ] || { [ -x "${BIN_DST}/herdr-app" ] && _ha="${BIN_DST}/herdr-app"; }
HERDR_VER="$([ -n "$_ha" ] && "$_ha" --version 2>/dev/null | awk '{print $NF}' || true)"
if [ -n "$HERDR_VER" ] && [ "$HERDR_VER" != "$HERDR_TESTED" ]; then
  warn "你的 Herdr 是 ${HERDR_VER}，本插件是照 ${HERDR_TESTED} 做的：大部分功能照常，个别汉化过的标签栏、面板可能对不上或显示英文。遇到了请回报 Issue。"
fi
command -v python3 >/dev/null 2>&1 || die "找不到 python3（插件的命令行工具需要它），可运行 xcode-select --install 安装。"
python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)' \
  || die "python3 版本太旧（需要 3.9 或更新），当前：$(python3 -V 2>&1)"
command -v ffmpeg >/dev/null 2>&1 || say "（提示：没装 ffmpeg，聊天窗里的视频不会显示缩略图，其他功能不受影响）"
[ -d "/Applications/Google Chrome.app" ] || say "（提示：没装 Google Chrome，抽屉里的网页预览和贴边小窗用不了，其他功能不受影响）"
if ! command -v zstd >/dev/null 2>&1 \
   && ! python3 -c 'from compression import zstd' >/dev/null 2>&1 \
   && ! python3 -c 'import zstandard' >/dev/null 2>&1; then
  say "（提示：没装 zstd，Codex 对话的聊天记录读不了、只能看终端；brew install zstd 后就行，其他功能不受影响）"
fi

# 命令 → 插件里的 provider id（顺序即默认优先级：claude > agy > codex > ollama）
CMDS=(claude agy codex ollama)
PIDS=(claude gemini codex ollama)
DS_CODE_DIR="${HOME}/.claude-deepseek"
detect_agents() {
FOUND=()
OLLAMA_MODEL=""
for i in "${!CMDS[@]}"; do
  c="${CMDS[$i]}"
  if ! command -v "$c" >/dev/null 2>&1; then
    say "  —  ${c}（没装）"
    continue
  fi
  if [ "$c" = ollama ]; then
    OLLAMA_MODEL="$(ollama list 2>/dev/null | awk 'NR==2{print $1}' || true)"
    if [ -z "$OLLAMA_MODEL" ]; then
      say "  —  ollama（装了，但还没有模型或服务没开，先不接入；ollama pull 一个模型后重新运行本脚本）"
      continue
    fi
    if ! printf '%s' "$OLLAMA_MODEL" | grep -Eq '^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$'; then
      say "  —  ollama（模型名 ${OLLAMA_MODEL} 含不支持的字符，先不接入）"
      OLLAMA_MODEL=""
      continue
    fi
    say "  ✅ ollama（默认模型 ${OLLAMA_MODEL}）"
  else
    say "  ✅ ${c}"
  fi
  FOUND+=("${PIDS[$i]}")
done
# deepseek-code：借 Claude Code 外壳跑 DeepSeek、和 Claude 订阅并存的启动器（本仓库 bin/ 里带，下面会装到 ~/.local/bin）。
# 只在你放好了 Key（~/.claude-deepseek/deepseek-key 或环境变量 DEEPSEEK_API_KEY）时接成单独一家「DeepSeek」；怎么放见 docs/INSTALL.md
if command -v claude >/dev/null 2>&1 && { [ -s "${DS_CODE_DIR}/deepseek-key" ] || [ -n "${DEEPSEEK_API_KEY:-}" ]; }; then
  say "  ✅ deepseek-code（找到 DeepSeek 的 Key，单独接成一家 DeepSeek）"
  FOUND+=(deepseek)
fi
}
say "== 查找本机的 AI Agent 命令行 =="
detect_agents

# ---------- 没装的 AI 工具：列菜单让用户勾（--yes 不弹、不帮装；--install-agents 直接装列出的） ----------
MENU_DONE=0
want_agent() { case " ${AGENT_PICK} " in *" $1 "*) return 0 ;; esac; return 1; }
AGENT_PICK=""
if [ -n "$INSTALL_AGENTS" ]; then
  AGENT_PICK=" ${INSTALL_AGENTS} "
  MENU_DONE=1
elif [ "$ASSUME_YES" = 0 ]; then
  # 编号固定：1 Claude Code  2 DeepSeek  3 Gemini  4 Codex  5 Ollama；只列没装的
  MENU_IDS=""
  say ""
  say "== 想再装哪些 AI 工具？（可多选，直接回车跳过）=="
  if ! command -v claude >/dev/null 2>&1; then
    say "  1) Claude Code —— Anthropic 官方，要 Claude 账号（Pro / Max 等订阅）或 Anthropic API"
    MENU_IDS="${MENU_IDS} 1"
  fi
  if [ "$DS_MODE" = auto ] && [ "$GW_URL" = "$DS_URL" ] && [ "$(existing_base_url)" != "$DS_URL" ] \
     && ! { [ -s "${DS_CODE_DIR}/deepseek-key" ] || [ -n "${DEEPSEEK_API_KEY:-}" ]; }; then
    say "  2) DeepSeek —— 借 Claude Code 的外壳跑 DeepSeek，要 DeepSeek 的 API Key（按量付费）。在中国大陆等用不了 Claude 的地方选这个"
    MENU_IDS="${MENU_IDS} 2"
  fi
  if ! command -v agy >/dev/null 2>&1; then
    say "  3) Gemini（agy）—— Google Antigravity 的命令行，用 Google 账号登录"
    MENU_IDS="${MENU_IDS} 3"
  fi
  if ! command -v codex >/dev/null 2>&1; then
    say "  4) Codex —— OpenAI 出的，用 ChatGPT 账号登录"
    MENU_IDS="${MENU_IDS} 4"
  fi
  if ! command -v ollama >/dev/null 2>&1; then
    say "  5) Ollama —— 在本机跑开源模型，不花钱，但要下几 GB 模型，人设、聊天记录这几块功能用不了"
    MENU_IDS="${MENU_IDS} 5"
  fi
  if [ -n "$MENU_IDS" ]; then
    MENU_DONE=1
    a="$(ask "输入编号（多个用空格或逗号隔开，直接回车跳过）：" "")"
    for n in $(printf '%s' "$a" | sed 's/，/ /g; s/,/ /g'); do
      case " ${MENU_IDS} " in *" ${n} "*) ;; *) warn "没有 ${n} 这个选项，忽略。"; continue ;; esac
      case "$n" in 1) AGENT_PICK="${AGENT_PICK} claude" ;; 2) AGENT_PICK="${AGENT_PICK} deepseek" ;;
                   3) AGENT_PICK="${AGENT_PICK} gemini" ;; 4) AGENT_PICK="${AGENT_PICK} codex" ;; 5) AGENT_PICK="${AGENT_PICK} ollama" ;; esac
    done
    [ -n "$AGENT_PICK" ] || say "  跳过，不帮装。"
  else
    say "  五家都装了，不用再装。"
  fi
fi
DS_DONE=0
if [ -n "$AGENT_PICK" ]; then
  say ""
  say "== 帮你装选中的 AI 工具（登录、填 Key 由你自己来）=="
  if want_agent claude; then
    _had_claude=0; command -v claude >/dev/null 2>&1 && _had_claude=1
    install_claude_code || true
  fi
  if want_agent deepseek; then
    # 同时勾了 Claude Code（或 claude 已登录订阅）：并存模式，claude 保持走 Claude 账号
    if [ "$GW_URL" = "$DS_URL" ] && { want_agent claude || claude_has_subscription; }; then DS_TARGET=keyfile; fi
    if setup_deepseek; then
      [ "$DS_TARGET" = keyfile ] || DS_DONE=1
    fi
    DS_TARGET=settings
    DS_MODE=no   # 这次已经试过接 DeepSeek（成没成都算），后面不再问、不再重试
  fi
  # 新装的 Claude Code 没接上 DeepSeek，就要用户自己登录 Claude 账号
  if want_agent claude && [ "$_had_claude" = 0 ] && [ "$DS_DONE" = 0 ] && command -v claude >/dev/null 2>&1; then
    add_next "Claude Code：终端里运行 claude，按浏览器提示登录 Claude 账号（要 Pro / Max 等订阅，免费版不行）。"
  fi
  want_agent gemini && { install_agy || true; }
  want_agent codex && { install_codex || true; }
  want_agent ollama && { install_ollama || true; }
  say ""
  say "== 装完再查一遍 =="
  detect_agents
fi
# 有没有「完整支持」的 Agent（Claude Code / Gemini / Codex）；只有 ollama 不算
FULL_FOUND=0
if [ ${#FOUND[@]} -gt 0 ]; then
  for p in "${FOUND[@]}"; do
    case "$p" in claude|gemini|codex) FULL_FOUND=1 ;; esac
  done
fi

if [ ${#FOUND[@]} -eq 0 ]; then
  if [ "$DS_MODE" = no ] || { [ "$DS_MODE" = auto ] && { [ "$ASSUME_YES" = 1 ] || [ "$MENU_DONE" = 1 ]; }; }; then
    [ -z "$NEXT_STEPS" ] || { say ""; say "帮你装好的 AI 工具，下一步："; printf '%s' "$NEXT_STEPS"; }
    die "一个 AI Agent 命令行都没找到。请先装好其中一个（比如 Claude Code 的 claude 命令），再运行本脚本。"
  fi
  say ""
  if [ "$GW_URL" = "$DS_URL" ]; then
    say "没找到任何 AI Agent。可以帮你装 Claude Code，用 DeepSeek 的 API 跑（按量付费）。"
    say "（想用别的 API 网关：选 n 退出，再运行 ./install.sh --gateway 网关地址，Key 的填法一样）"
  else
    say "没找到任何 AI Agent。可以帮你装 Claude Code，接 ${GW_NAME}。"
  fi
  if [ "$DS_MODE" = auto ]; then
    a="$(ask '要装吗？[Y/n]' y)"
    case "$a" in
      y|Y|yes) ;;
      *) die "那就先自己装一个 Agent，装好再运行本脚本。" ;;
    esac
  fi
  if setup_deepseek; then
    DS_DONE=1
  else
    die "没接上 DeepSeek。装好 Claude Code 或配好 Key 后再运行本脚本。"
  fi
  FOUND=(claude)
  FULL_FOUND=1
fi

# 只有 ollama、没有 Claude / Gemini / Codex：补一个才能用完整功能
if [ "$DS_DONE" = 0 ] && [ "$DS_MODE" != no ] && [ "$FULL_FOUND" = 0 ]; then
  say ""
  say "本机只有本地模型（ollama）：能开对话，但人设、聊天记录这几块功能用不了。"
  say "可以再装一个 Claude Code 配 ${GW_NAME} 的 API，把功能补齐。"
  if [ "$DS_MODE" = yes ]; then
    setup_deepseek && { DS_DONE=1; FOUND=(claude "${FOUND[@]}"); FULL_FOUND=1; } || true
  elif [ "$ASSUME_YES" = 0 ] && [ "$MENU_DONE" = 0 ]; then
    a="$(ask '要装吗？[Y/n]' y)"
    case "$a" in
      y|Y|yes) setup_deepseek && { DS_DONE=1; FOUND=(claude "${FOUND[@]}"); FULL_FOUND=1; } || true ;;
      *) say "  跳过，继续用本地模型。" ;;
    esac
  fi
fi

# 装了 claude 但没登录订阅：问一句要不要接 DeepSeek（已经登录订阅、或已经配了 Anthropic API Key 的一律不问）
if [ "$DS_DONE" = 0 ] && [ "$DS_MODE" != no ] && command -v claude >/dev/null 2>&1 && ! claude_has_subscription; then
  if [ "$DS_MODE" = yes ]; then
    setup_deepseek && DS_DONE=1 || true
  elif [ "$ASSUME_YES" = 0 ] && [ "$MENU_DONE" = 0 ] && [ -z "$(existing_base_url)" ] && ! claude_has_api_key; then
    say "（想用别的 API，不用 DeepSeek：这里先选 n，装好后跟你的 AI 说「照 ${REPO}/docs/INSTALL.md 帮我接别的 API 网关」，它会问你网关地址，Key 还是像这样由你自己敲、不进聊天）"
    a="$(ask 'claude 装了但还没配 Key。要接 DeepSeek 的 API 吗？[Y/n]' y)"
    case "$a" in
      y|Y|yes) setup_deepseek && DS_DONE=1 || true ;;
      *) say "  跳过。第一次打开对话时会让你登录 Claude 账号。" ;;
    esac
  fi
fi

DEFAULT_PROVIDER="${FOUND[0]}"
say "默认用：${DEFAULT_PROVIDER}"

mkdir -p "${DATA}/bots" "${DATA}/teams"

# 写数据文件：已存在就备份后问要不要覆盖，默认保留；第一个参数是 --force 时不问、直接覆盖（仍先备份）
# write_data [--force] <目标文件> <生成内容的命令...>
write_data() {
  local force=0
  if [ "$1" = "--force" ]; then force=1; shift; fi
  local dst="$1"; shift
  local name; name="$(basename "$dst")"
  if [ -e "$dst" ]; then
    backup_path "$dst" "herdr-quota/$(dirname "${dst#"$DATA"/}")"
    if [ "$force" = 0 ]; then
      local a; a="$(ask "已有 ${name}（已备份到 ${BACKUP}），要用新生成的覆盖吗？[y/N]" n)"
      case "$a" in
        y|Y|yes) ;;
        *) say "  保留原来的 ${name}"; return 0 ;;
      esac
    fi
  fi
  local tmp; tmp="$(mktemp)"
  "$@" > "$tmp"
  mv "$tmp" "$dst"
  say "  写好 ${dst}"
}

gen_models() {
  FOUND_LIST="${FOUND[*]}" DEFAULT_PROVIDER="$DEFAULT_PROVIDER" OLLAMA_MODEL="$OLLAMA_MODEL" \
  python3 - "${REPO}/templates/models.providers.json" <<'PY'
import json, os, sys
tpl = json.load(open(sys.argv[1], encoding="utf-8"))
provs = []
for pid in os.environ["FOUND_LIST"].split():
    p = tpl[pid]
    if pid == "ollama":
        m = os.environ["OLLAMA_MODEL"]
        p = dict(p, defaultModel=m, models=[{"id": m, "label": m}])
    provs.append(p)
print(json.dumps({"defaultProvider": os.environ["DEFAULT_PROVIDER"], "providers": provs}, ensure_ascii=False, indent=1))
PY
}

gen_friends() {
  MODEL="$DEFAULT_PROVIDER" CALL="$CALL_NAME" HOMEDIR="$HOME" OLLAMA_MODEL="$OLLAMA_MODEL" \
  python3 - "${REPO}/templates/friends.example.json" <<'PY'
import json, os, sys
# 项目总控要拆活、选人、验收，默认给它这家最强的模型（用户之后可在好友资料里改）
TOP = {"claude": "opus", "deepseek": "deepseek-v4-pro", "gemini": "gemini-4-neon",
       "ollama": os.environ.get("OLLAMA_MODEL", "")}.get(os.environ["MODEL"], "")
def fill(v):
    if isinstance(v, str):
        return (v.replace("__MODEL__", os.environ["MODEL"])
                 .replace("__CALLNAME__", os.environ["CALL"])
                 .replace("__HOME__", os.environ["HOMEDIR"])
                 .replace("__TOPMODEL__", TOP))
    if isinstance(v, list): return [fill(x) for x in v]
    if isinstance(v, dict): return {k: fill(x) for k, x in v.items()}
    return v
print(json.dumps(fill(json.load(open(sys.argv[1], encoding="utf-8"))), ensure_ascii=False, indent=2))
PY
}

gen_profile() {
  CALL="$CALL_NAME" python3 -c 'import json,os;print(json.dumps({"callName":os.environ["CALL"]},ensure_ascii=False))'
}

# ---------- 2. 称呼 ----------
say ""
say "== 称呼 =="
if [ "$CALL_NAME_SET" = 1 ]; then
  # 明确传了 --call-name：直接写（旧的先备份），不再走「默认保留」
  [ -n "$CALL_NAME" ] || CALL_NAME="你"
  write_data --force "${DATA}/profile.json" gen_profile
  say "  称呼改成：${CALL_NAME}（示例 Bot 人设里的称呼是第一次安装时写进去的，不会跟着改）"
elif [ -e "${DATA}/profile.json" ]; then
  CUR="$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1])).get("callName",""))' "${DATA}/profile.json" 2>/dev/null || true)"
  say "  已有称呼：${CUR:-（空）}，保留不动（想改可用 --call-name 新名字 重新运行）"
  CALL_NAME="${CUR:-你}"
else
  CALL_NAME="$(ask "想让 AI 怎么称呼你？（直接回车 = 你）" "你")"
  [ -n "$CALL_NAME" ] || CALL_NAME="你"
  write_data "${DATA}/profile.json" gen_profile
fi

# ---------- 3. 数据文件 ----------
say ""
say "== 生成配置（已有的不覆盖）=="
write_data "${DATA}/models.json" gen_models
write_data "${DATA}/friends.json" gen_friends
write_data "${DATA}/bots/记忆规矩.md" cat "${REPO}/templates/记忆规矩.md"
write_data "${DATA}/teams/班子记忆规矩.md" cat "${REPO}/templates/班子记忆规矩.md"
[ -e "${DATA}/quick-commands.json" ] || { cp "${REPO}/templates/quick-commands.json" "${DATA}/quick-commands.json"; say "  写好 ${DATA}/quick-commands.json"; }

# ---------- 4. 安装记录（先写，装到一半中断也不会把我们自己的版本当成「原版」） ----------
# 记录格式：「# backup=<第一次安装前的备份>」「# prev_layout=<装之前用的布局>」，后面每行一个装上去的路径
current_layout() {
  python3 -c 'import json,sys
try: print(json.load(open(sys.argv[1], encoding="utf-8")).get("layout") or "")
except Exception: print("")' "$SHARED_FILE"
}
ORIG_BACKUP="$BACKUP"
PREV_LAYOUT=""
OLD_LINES=""
if [ -f "$MANIFEST" ]; then
  ORIG_BACKUP="$(sed -n 's/^# backup=//p' "$MANIFEST" | head -1)"
  PREV_LAYOUT="$(sed -n 's/^# prev_layout=//p' "$MANIFEST" | head -1)"
  OLD_LINES="$(grep -v '^#' "$MANIFEST" || true)"
  [ -n "$ORIG_BACKUP" ] || ORIG_BACKUP="none"
fi
if [ -z "$PREV_LAYOUT" ]; then
  PREV_LAYOUT="$(current_layout)"
  { [ -z "$PREV_LAYOUT" ] || [ "$PREV_LAYOUT" = "$LAYOUT_NAME" ]; } && PREV_LAYOUT="main"
fi
write_manifest() {  # write_manifest <backup 值>
  local tmp="${MANIFEST}.tmp"
  { echo "# backup=$1"; echo "# prev_layout=${PREV_LAYOUT}"
    { [ -z "$OLD_LINES" ] || printf '%s\n' "$OLD_LINES"; grep -v '^#' "$MANIFEST" 2>/dev/null || true; } | sed '/^$/d' | sort -u
  } > "$tmp"
  mv "$tmp" "$MANIFEST"
}
write_manifest "$ORIG_BACKUP"
record() { echo "$1" >> "$MANIFEST"; }
# 覆盖前备份：安装记录里有的是我们以前装的 → 放本次备份；记录里没有的是用户原有的 → 放「原版备份」，卸载时能恢复
backup_before_replace() {  # backup_before_replace <路径> <子目录>
  local p="$1" sub="$2"
  if grep -Fxq -- "$p" "$MANIFEST" 2>/dev/null; then backup_path "$p" "$sub"; return 0; fi
  if [ "$ORIG_BACKUP" = none ]; then ORIG_BACKUP="$BACKUP"; write_manifest "$ORIG_BACKUP"; fi
  if [ -e "${ORIG_BACKUP}/${sub}/$(basename "$p")" ]; then backup_path "$p" "$sub"; return 0; fi  # 原版已备份过，不盖掉
  mkdir -p "${ORIG_BACKUP}/${sub}"
  cp -Rp "$p" "${ORIG_BACKUP}/${sub}/"
}

# ---------- 5. 复制插件和命令 ----------
say ""
say "== 安装插件和命令 =="
mkdir -p "$MODS_DST" "$BIN_DST"
# hualun-* 是本项目的插件；zh-* 和 toast-edited 是照 Herdr 自带插件改的汉化版（Apache-2.0，见 NOTICE.md）
for src in "${REPO}"/mods/hualun-* "${REPO}"/mods/zh-* "${REPO}"/mods/toast-edited; do
  [ -d "$src" ] || continue
  name="$(basename "$src")"
  dst="${MODS_DST}/${name}"
  # 用户自己换的好友头像在 hualun-agents/avatars/custom/，整目录替换前先拿出来，装完放回去
  keep=""
  if [ -d "${dst}/avatars/custom" ] && [ ! -L "$dst" ]; then keep="$(mktemp -d)"; cp -Rp "${dst}/avatars/custom" "${keep}/"; fi
  if [ -e "$dst" ] || [ -L "$dst" ]; then backup_before_replace "$dst" mods; rm -rf "$dst"; fi
  cp -R "$src" "$dst"
  if [ -n "$keep" ]; then mkdir -p "${dst}/avatars" && cp -Rp "${keep}/custom" "${dst}/avatars/" && rm -rf "$keep"; fi
  find "$dst" \( -name .DS_Store -o -name __pycache__ \) -prune -exec rm -rf {} + 2>/dev/null || true
  record "$dst"
  say "  插件 ${name}"
done
for src in "${REPO}"/bin/*; do
  [ -f "$src" ] || continue
  name="$(basename "$src")"
  dst="${BIN_DST}/${name}"
  if [ -e "$dst" ] || [ -L "$dst" ]; then backup_before_replace "$dst" bin; rm -f "$dst"; fi
  cp "$src" "$dst"
  chmod +x "$dst"
  record "$dst"
  say "  命令 ${name}"
done

# Skill：装到 Claude Code 的 skills 目录（总控、子对话、Gemini 子对话、QQ 好友管理），__CALLNAME__ / __HOME__ 安装时替换
# 已有的同名 Skill 目录是软链接（用户自己接的版本）就不碰，免得写穿到别处
SKILL_NAMES="hualun-dispatcher herdr-subchat herdr-gemini hualun-qq-friends"
say ""
say "== 安装 Skill =="
for sk in $SKILL_NAMES; do
  [ -d "${REPO}/skills/${sk}" ] || continue
  SKILL_DST="${CC_DIR}/skills/${sk}"
  if [ -L "$SKILL_DST" ]; then
    warn "${SKILL_DST} 是软链接（你自己接的版本），跳过不装。"
    continue
  fi
  while IFS= read -r src; do
    rel="${src#"${REPO}/skills/${sk}/"}"
    dst="${SKILL_DST}/${rel}"
    mkdir -p "$(dirname "$dst")"
    sub="skills/${sk}"; [ "$(dirname "$rel")" = . ] || sub="${sub}/$(dirname "$rel")"
    if [ -e "$dst" ] || [ -L "$dst" ]; then backup_before_replace "$dst" "$sub"; rm -f "$dst"; fi
    CALL="$CALL_NAME" HOMEDIR="$HOME" python3 - "$src" "$dst" <<'PY2'
import os, shutil, sys
src, dst = sys.argv[1:3]
try:
    text = open(src, encoding="utf-8").read()
except UnicodeDecodeError:
    shutil.copy2(src, dst); sys.exit(0)
with open(dst, "w", encoding="utf-8") as f:
    f.write(text.replace("__CALLNAME__", os.environ["CALL"]).replace("__HOME__", os.environ["HOMEDIR"]).replace("__DISPATCH_DIR__", "~/项目总控/"))
shutil.copymode(src, dst)
PY2
    record "$dst"
    say "  ${sk}/${rel}"
  done < <(find "${REPO}/skills/${sk}" -type f ! -name .DS_Store ! -path '*/__pycache__/*' | sort)
done

# ---------- 5.5 接上 Claude Code：状态栏（额度栏数据）、会话钩子（聊天窗读记录、休眠）、进度条插件、重启后自动接回 ----------
# 只在用了 Claude Code（含 DeepSeek / 网关）时做；--yes 时默认接。你已有的 statusLine 不覆盖。
CC_REC="${DATA}/.herdr-qq-cc-settings.json"
RC_REC="${DATA}/.herdr-qq-shell-rc.json"
AGY_DIR="${HOME}/.gemini/antigravity-cli"
PLUGIN_SRC="${REPO}/claude-plugins/plan-progress"
PLUGIN_DST="${CC_DIR}/mods/plan-progress"
USES_CC=0; HAS_CLAUDE=0
for p in "${FOUND[@]}"; do
  case "$p" in claude|deepseek|gemini) USES_CC=1 ;; esac
  case "$p" in claude|deepseek) HAS_CLAUDE=1 ;; esac
done
if [ "$USES_CC" = 1 ]; then
  say ""
  say "== 接上 Claude Code / Gemini =="
  WANT_HOOKS=0; WANT_PLUGIN=0; WANT_RC=0
  a="$(ask "要把 Agent 接上 Herdr QQ 吗？底部额度栏、上下文占比、聊天窗读 Claude 聊天记录、休眠接着聊要用；会在 Claude Code（${CC_DIR}/settings.json）里加状态栏命令和两个会话钩子，在 agy 的设置里加状态栏命令。你已有的状态栏不覆盖，卸载时撤回。[Y/n]" y)"
  case "$a" in y|Y|yes) WANT_HOOKS=1 ;; *) say "  跳过。底部额度栏没有 Claude 的数据，聊天窗看不到 Claude 的聊天记录（终端视图照常）。之后想接就重新运行本脚本。" ;; esac
  if [ "$HAS_CLAUDE" = 1 ] && [ -d "$PLUGIN_SRC" ]; then
    if { [ -e "$PLUGIN_DST" ] || [ -L "$PLUGIN_DST" ]; } && ! grep -Fxq -- "$PLUGIN_DST" "$MANIFEST" 2>/dev/null; then
      say "  ${PLUGIN_DST} 已经有了（不是本脚本装的），进度条插件不动它。"
    else
      a="$(ask "要装自带的进度条插件 plan-progress 吗？Claude 干多步骤的活时在输入框上方显示进度条，侧栏进度和群顶部「群任务清单」靠它；复制到 ${PLUGIN_DST}，在 settings.json 的 env 里加 CLAUDE_CODE_PLUGIN_DIRS。它用的是 Claude Code 的试验性插件接口，Claude Code 升级后可能失效。卸载时撤回。[Y/n]" y)"
      case "$a" in y|Y|yes) WANT_PLUGIN=1 ;; *) say "  跳过进度条插件。" ;; esac
    fi
  fi
  if [ "$HAS_CLAUDE" = 1 ] && [ "$WANT_HOOKS" = 1 ]; then
    RC_FILES=("${ZDOTDIR:-$HOME}/.zshrc")
    if [ "$(basename "${SHELL:-}")" = bash ]; then
      # macOS 上 Herdr 开的 bash 是登录 shell：只读 .bash_profile、.bash_login、.profile 里先找到的那个，不读 .bashrc
      bf="${HOME}/.bash_profile"
      for f in .bash_profile .bash_login .profile; do [ -f "${HOME}/${f}" ] && { bf="${HOME}/${f}"; break; }; done
      RC_FILES+=("$bf")
    fi
    if grep -q "revive.mjs" "${CC_DIR}/settings.json" 2>/dev/null || python3 "${REPO}/scripts/shell_rc.py" has-revive "${RC_FILES[@]}"; then
      say "  你装了 Revive 插件，重启后自动接回由它做，不再加。"
    else
      a="$(ask "要开「重启后自动接回对话」吗？电脑或 Herdr 重启后，原来开着的 Claude 对话会在原终端里用原会话和原参数自动续上（/exit 退掉的、休眠和归档的不会）。会在 ${RC_FILES[*]} 末尾加一段带起止标记的代码，卸载时整段删掉。[Y/n]" y)"
      case "$a" in y|Y|yes) WANT_RC=1 ;; *) say "  跳过。重启后要接着聊，在聊天窗点一下休眠区里的对话，或自己 claude --resume。" ;; esac
    fi
  fi
  if [ "$WANT_PLUGIN" = 1 ]; then
    if [ -e "$PLUGIN_DST" ] || [ -L "$PLUGIN_DST" ]; then backup_path "$PLUGIN_DST" claude-mods; rm -rf "$PLUGIN_DST"; fi
    mkdir -p "$(dirname "$PLUGIN_DST")"
    cp -R "$PLUGIN_SRC" "$PLUGIN_DST"
    find "$PLUGIN_DST" -name .DS_Store -delete 2>/dev/null || true
    record "$PLUGIN_DST"
    say "  插件 plan-progress → ${PLUGIN_DST}"
  fi
  if [ "$WANT_HOOKS" = 1 ] || [ "$WANT_PLUGIN" = 1 ]; then
    mkdir -p "$CC_DIR"
    for p in "${FOUND[@]}"; do
      sl='"$HOME/.local/bin/herdr-statusline"'; hk='"$HOME/.local/bin/herdr-session-label"'; pl=()
      [ "$WANT_HOOKS" = 1 ] || { sl=-; hk=-; }
      case "$p" in
        claude) d="$CC_DIR"; r="$CC_REC"; [ "$WANT_PLUGIN" = 1 ] && pl=(--plugin-dir "$PLUGIN_DST") ;;
        deepseek) d="$DS_CODE_DIR"; r="${DATA}/.herdr-qq-cc-settings-deepseek.json"; say "  （deepseek-code 用的 ${d}）" ;;
        gemini)
          [ "$WANT_HOOKS" = 1 ] || continue
          # agy 的设置目录还没有（没打开过 agy）就先不接，打开过一次后重新运行本脚本
          [ -d "$AGY_DIR" ] || { say "  （${AGY_DIR} 还没有，agy 的状态栏先不接；打开过一次 agy 后重新运行本脚本）"; continue; }
          say "  （agy 用的 ${AGY_DIR}；agy 不一定经过 shell 跑状态栏命令，所以写完整路径）"
          python3 "${REPO}/scripts/cc_settings.py" install "${AGY_DIR}/settings.json" "${DATA}/.herdr-qq-cc-settings-agy.json" \
            "${BIN_DST}/herdr-statusline" - --agy || warn "接 agy 的状态栏没成功，${AGY_DIR}/settings.json 没动。"
          continue ;;
        *) continue ;;
      esac
      [ "$WANT_HOOKS" = 1 ] || [ ${#pl[@]} -gt 0 ] || continue
      mkdir -p "$d"
      python3 "${REPO}/scripts/cc_settings.py" install "${d}/settings.json" "$r" "$sl" "$hk" ${pl[@]+"${pl[@]}"} \
        || warn "接 Claude Code 没成功，${d}/settings.json 没动。额度栏和聊天窗读记录要等重新运行本脚本。"
    done
  fi
  if [ "$WANT_RC" = 1 ]; then
    python3 "${REPO}/scripts/shell_rc.py" install "$RC_REC" "${RC_FILES[@]}" \
      || warn "加自动接回那段没成功，rc 文件没动。"
  fi
fi

# ---------- 5.6 放开 Agent 权限（在上一步之后做：卸载时倒着撤，设置文件才能逐字还原） ----------
PERM_AGENTS=()
for p in "${FOUND[@]}"; do case "$p" in claude|deepseek|gemini|codex) PERM_AGENTS+=("$p") ;; esac; done
if [ ${#PERM_AGENTS[@]} -gt 0 ]; then
  say ""
  say "== 放开 Agent 权限 =="
  if [ "$OPEN_PERMS" = no ]; then
    say "  跳过（--no-open-permissions）。AI 每做一步要动文件、跑命令时都会先问你。"
  else
    say "  放开后 AI 做事不再一步步问你：Claude Code 用「自动模式」（危险操作仍会拦），Gemini 全部自动同意，"
    say "  Codex 不再要你批准、也不再隔离运行，可能直接改动或删除文件。开对话时还会把要进的那个文件夹标成「信任」。"
    a="$(ask "要放开 ${PERM_AGENTS[*]} 的权限吗？卸载时撤回。[Y/n]" y)"
    case "$a" in
      y|Y|yes) python3 "${REPO}/bin/herdr-trust" --open "${PERM_AGENTS[@]}" || warn "放开权限没成功，相关设置文件没动。" ;;
      *) say "  不放开。AI 动文件、跑命令前会先问你。想放开就重新运行本脚本。" ;;
    esac
  fi
fi

# ---------- 6. 界面：布局、主题、快捷键 ----------
say ""
say "== 安装界面布局、主题和快捷键 =="
LAYOUT_OK=0
if [ -d "$CFG_SRC" ]; then
  copy_cfg() {  # copy_cfg <源目录> <目标目录> <备份子目录>
    local sdir="$1" ddir="$2" sub="$3" f n d
    [ -d "$sdir" ] || return 0
    mkdir -p "$ddir"
    for f in "$sdir"/*; do
      [ -f "$f" ] || continue
      n="$(basename "$f")"; d="${ddir}/${n}"
      if [ -e "$d" ] && ! cmp -s "$f" "$d"; then backup_before_replace "$d" "$sub"; fi
      cp "$f" "$d"
      record "$d"
      say "  ${sub} ${n}"
    done
  }
  copy_cfg "${CFG_SRC}/layouts" "$LAYOUTS_DST" layouts
  copy_cfg "${CFG_SRC}/themes" "$THEMES_DST" themes
  [ -f "${LAYOUTS_DST}/${LAYOUT_NAME}.json" ] && [ -f "${CFG_SRC}/layouts/${LAYOUT_NAME}.json" ] && LAYOUT_OK=1

  if [ -f "${CFG_SRC}/keys.json" ]; then
    if [ -f "$KEYS_FILE" ]; then
      backup_path "$KEYS_FILE" herdr-app
      # 合并：只加用户没有的键；同一个键用户已经绑了别的就不动、提示出来
      python3 - "$KEYS_FILE" "${CFG_SRC}/keys.json" "$KEYS_ADDED" <<'PY' || warn "快捷键合并失败（keys.json 可能格式不对），没改动它。"
import json, os, sys
user_p, ours_p, rec_p = sys.argv[1:4]
user = json.load(open(user_p, encoding="utf-8"))
ours = json.load(open(ours_p, encoding="utf-8"))
try:
    rec = json.load(open(rec_p, encoding="utf-8"))
except Exception:
    rec = {}
old_added = rec.get("added") or {}
old_replaced = rec.get("replaced") or {}
new_sections = set(rec.get("new_sections") or [])
# Herdr 出厂就有的绑定：值还是出厂默认（用户没改过）时由插件接管，记下原值，卸载时还原
HERDR_DEFAULTS = {"global": {"cmd-1": "tab.select:1", "cmd-2": "tab.select:2", "cmd-3": "tab.select:3"}}
added, replaced, conflicts, notes, changed = {}, {}, [], [], False
for sec, binds in ours.items():
    if not isinstance(binds, dict):
        continue
    if sec not in user:
        user[sec] = {}
        new_sections.add(sec)
        changed = True
    if not isinstance(user[sec], dict):
        conflicts.append(f"{sec} 这一节格式不认识，整节没动")
        continue
    for k, v in binds.items():
        cur = user[sec].get(k)
        if cur is None:
            user[sec][k] = v
            added.setdefault(sec, {})[k] = v
            changed = True
        elif cur == v:
            if (old_added.get(sec) or {}).get(k) == v:  # 上次就是我们加的，继续记着，卸载时撤掉
                added.setdefault(sec, {})[k] = v
                if k in (old_replaced.get(sec) or {}):
                    replaced.setdefault(sec, {})[k] = old_replaced[sec][k]
        elif (HERDR_DEFAULTS.get(sec) or {}).get(k) == cur:
            user[sec][k] = v
            added.setdefault(sec, {})[k] = v
            replaced.setdefault(sec, {})[k] = cur
            notes.append(f"{k} 原来是 Herdr 默认的 {cur}，现在改成 {v}（卸载时还原）")
            changed = True
        else:
            conflicts.append(f"{sec} 里的 {k} 你已经绑成了 {json.dumps(cur, ensure_ascii=False)}，没改；插件想用它做 {json.dumps(v, ensure_ascii=False)}")
if changed:
    user_p = os.path.realpath(user_p)
    tmp = user_p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(user, f, ensure_ascii=False, indent=2)
        f.write("\n")
    os.replace(tmp, user_p)
with open(rec_p, "w", encoding="utf-8") as f:
    json.dump({"added": added, "replaced": replaced, "new_sections": sorted(new_sections)}, f, ensure_ascii=False, indent=1)
n = sum(len(x) for x in added.values())
print(f"  快捷键：加了或保留 {n} 个")
for x in notes:
    print("  快捷键：" + x)
for c in conflicts:
    print("⚠️  快捷键冲突：" + c, file=sys.stderr)
PY
    else
      warn "没找到 ${KEYS_FILE}（Herdr 第一次打开时会生成），快捷键没合并；打开过 Herdr 后重新运行本脚本即可。"
    fi
  fi
else
  warn "仓库里缺 herdr-config/ 目录，界面布局、主题和快捷键没装，重启后可能看不到 QQ 界面。"
fi

# 切到 QQ 布局：Herdr 开着就直接切；没开就写进 shared.json，下次打开就是它
switch_layout() {  # switch_layout <布局名>
  local name="$1" ha=""
  ha="$(command -v herdr-app 2>/dev/null || true)"
  [ -n "$ha" ] || { [ -x "${BIN_DST}/herdr-app" ] && ha="${BIN_DST}/herdr-app"; }
  if [ -S "${HERDR_DIR}/herdr-app.sock" ] && [ -n "$ha" ]; then
    if "$ha" do layout.switch "{\"name\":\"${name}\"}" >/dev/null 2>&1; then
      say "  已切到「${name}」布局"; return 0
    fi
  fi
  python3 - "$SHARED_FILE" "$name" <<'PY'
import json, os, sys
p, name = sys.argv[1], sys.argv[2]
try:
    d = json.load(open(p, encoding="utf-8"))
    if not isinstance(d, dict):
        d = {}
except Exception:
    d = {}
d["layout"] = name
p = os.path.realpath(p)
tmp = p + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(d, f, ensure_ascii=False)
os.replace(tmp, p)
PY
  say "  下次打开 Herdr 用「${name}」布局（也可以按 ctrl-shift-l 切换）"
}
if [ "$LAYOUT_OK" = 1 ]; then
  [ -f "$SHARED_FILE" ] && backup_path "$SHARED_FILE" herdr-app
  switch_layout "$LAYOUT_NAME"
fi

# ---------- 7. 收尾 ----------
# 这次是第一次安装、又没有任何要恢复的旧插件/命令/布局/主题/Skill 时，记成 none
if [ "$ORIG_BACKUP" = "$BACKUP" ] && [ ! -d "${BACKUP}/mods" ] && [ ! -d "${BACKUP}/bin" ] \
   && [ ! -d "${BACKUP}/layouts" ] && [ ! -d "${BACKUP}/themes" ] && [ ! -d "${BACKUP}/skills" ]; then
  ORIG_BACKUP="none"
fi
OLD_LINES=""
write_manifest "$ORIG_BACKUP"

PATH_OK=1
case ":${PATH}:" in
  *":${BIN_DST}:"*) ;;
  *) PATH_OK=0 ;;
esac

say ""
[ -d "$BACKUP" ] && say "覆盖前的旧文件已备份到：${BACKUP}"
say "✅ 装好了。还差几步："
step=1
if [ "$PATH_OK" = 0 ]; then
  say "  ${step}. ${BIN_DST} 不在 PATH 里，herdr-new-chat、hc 等命令在终端里找不到。运行："
  say "       echo 'export PATH=\"\$HOME/.local/bin:\$PATH\"' >> ~/.zshrc"
  say "     然后重开终端。"
  step=$((step+1))
fi
say "  ${step}. 想要窗口抖动：打开「系统设置 → 隐私与安全性 → 辅助功能」，给 Herdr 打开权限。"
step=$((step+1))
say "  ${step}. 完全退出并重新打开 Herdr，插件才会生效。"
if [ -n "$NEXT_STEPS" ]; then
  step=$((step+1))
  say "  ${step}. 帮你装好的 AI 工具，登录或填 Key 要你自己来："
  printf '%s' "$NEXT_STEPS"
fi
say "卸载：${REPO}/uninstall.sh（会保留 ${DATA} 里你的数据；帮你装的 Herdr 和 AI 工具不会删）"
