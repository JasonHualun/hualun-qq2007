#!/usr/bin/env bash
# Hualun QQ2007 插件一键安装（仅 Apple 芯片的 Mac；没装 Herdr 会问你要不要帮装官方最新版）
# 用法：./install.sh [--yes] [--data-dir 路径] [--install-agents 列表] [--mirror] [--call-name 名字] [--deepseek | --no-deepseek] [--deepseek-key-file 文件] [--gateway 网关地址 [--gateway-name 名字]] [--no-open-permissions]
#   --yes              不提问，全部按默认（已有配置一律保留、不覆盖；数据放默认位置；没装 Herdr 直接帮装；不弹 AI 工具菜单、不帮装、不装 Node）
#   --data-dir         新装时数据文件夹放这里（默认 ~/hualun-qq2007）；已经装过的照旧用原来的位置，不搬
#   --install-agents   不弹菜单，直接帮装这几家（逗号隔开）：claude,deepseek,gemini,codex,pi
#   --mirror           帮装时走国内镜像：npm 用 registry.npmmirror.com、Node.js 用 npmmirror（--yes 时也生效）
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
# 数据文件夹：指针文件记着位置；没有指针、有旧数据 ~/.claude/herdr-quota 的照旧用旧位置（不问、不搬）；
# 都没有就是新装，问一句放哪（默认 ~/hualun-qq2007）。真正的值在下面 choose_data_dir 里定。
POINTER="${HERDR_DIR}/hualun-qq2007.json"
LEGACY_DATA="${HOME}/.claude/herdr-quota"
DEFAULT_DATA="${HOME}/hualun-qq2007"
DATA="$LEGACY_DATA"
BACKUP_ROOT="${HOME}/.herdr-qq-backup"
BACKUP="${BACKUP_ROOT}/${TS}"
# 同一秒跑两次也不能共用一个备份目录（否则后一次会盖掉前一次备份的原版）
_i=1; while [ -e "$BACKUP" ]; do _i=$((_i+1)); BACKUP="${BACKUP_ROOT}/${TS}-${_i}"; done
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
DATA_DIR_ARG=""   # --data-dir 给的路径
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
        case "$_a" in claude|deepseek|gemini|codex|pi) ;;
          ollama) echo "--install-agents 不再帮装 Ollama：自己装好（https://ollama.com ）并 ollama pull 一个模型，重新运行本脚本会自动接上" >&2; exit 2 ;;
          *) echo "--install-agents 不认识：${_a}（只能是 claude,deepseek,gemini,codex,pi）" >&2; exit 2 ;; esac
      done
      [ -n "$INSTALL_AGENTS" ] || { echo "--install-agents 后面的列表是空的" >&2; exit 2; } ;;
    --mirror) USE_MIRROR=1 ;;
    --data-dir)
      [ $# -ge 2 ] || { echo "--data-dir 后面要跟路径" >&2; exit 2; }
      shift; DATA_DIR_ARG="$1"; [ -n "$DATA_DIR_ARG" ] || { echo "--data-dir 后面的路径是空的" >&2; exit 2; } ;;
    -h|--help) sed -n '2,14p' "$0"; exit 0 ;;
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

# ---------- 数据文件夹 ----------
# 指针文件里的 dataDir（必须是绝对路径；没有或不对就输出空）
read_pointer() {
  [ -f "$POINTER" ] || return 0
  local d
  d="$(python3 - "$POINTER" <<'PY' 2>/dev/null || true
import json, sys
try:
    d = json.load(open(sys.argv[1], encoding="utf-8")).get("dataDir")
    if isinstance(d, str) and d.strip() and "\n" not in d:
        print(d.strip())
except Exception:
    pass
PY
)"
  [ -n "$d" ] || return 0
  case "$d" in
    "~/"*) d="${HOME}/${d#\~/}" ;;
    /*) ;;                                            # POSIX 绝对路径
    [A-Za-z]:*) d="$(cygpath -u "$d" 2>/dev/null || printf '%s' "$d")" ;;   # Windows 盘符路径
    *) return 0 ;;
  esac
  printf '%s' "$d"
}
# 用户给的路径 → 绝对路径：认 ~、空格、中文；相对路径按当前文件夹算
abs_path() {
  python3 -c 'import os,sys; print(os.path.normpath(os.path.abspath(os.path.expanduser(sys.argv[1].strip()))))' "$1"
}
# 检查一个候选数据文件夹能不能用：是文件不行；已存在且非空要确认（--yes 或 --data-dir 明说的直接用）。返回 0 = 能用
data_dir_ok() {  # data_dir_ok <绝对路径> <1=不用确认>
  local d="$1" sure="$2" a
  case "$d" in *"
"*) warn "路径里不能有换行。"; return 1 ;; esac
  [ "$d" != "/" ] && [ "$d" != "$HOME" ] || { warn "不能直接用 ${d}，请给一个专门的文件夹。"; return 1; }
  if [ -e "$d" ] && [ ! -d "$d" ]; then warn "${d} 是个文件，不是文件夹。"; return 1; fi
  if [ -d "$d" ] && [ -n "$(ls -A "$d" 2>/dev/null)" ] && [ "$sure" != 1 ] && [ "$ASSUME_YES" = 0 ]; then
    if [ -f "${d}/friends.json" ] || [ -f "${d}/.herdr-qq-installed" ]; then
      a="$(ask "${d} 里已经有 Hualun QQ2007 的数据（像是以前装过的），接着用它吗？[Y/n]" y)"
    else
      a="$(ask "${d} 已经存在而且里面有别的东西，确定放这里吗？（我们只加自己的文件，不动已有的）[y/N]" n)"
    fi
    case "$a" in y|Y|yes) ;; *) return 1 ;; esac
  fi
  mkdir -p "$d" 2>/dev/null || { warn "建不了 ${d}（没权限？）。"; return 1; }
  [ -w "$d" ] || { warn "${d} 不能写。"; return 1; }
  return 0
}
DATA_SRC=""   # pointer | legacy | new
choose_data_dir() {
  local p a tries=0
  p="$(read_pointer)"
  if [ -n "$p" ]; then DATA="$p"; DATA_SRC=pointer
  elif [ -d "$LEGACY_DATA" ]; then DATA="$LEGACY_DATA"; DATA_SRC=legacy
  fi
  if [ -n "$DATA_SRC" ]; then
    if [ -n "$DATA_DIR_ARG" ] && [ "$(abs_path "$DATA_DIR_ARG")" != "$DATA" ]; then
      warn "已经装过，数据在 ${DATA}：照旧用它，--data-dir 不生效，也不会帮你搬数据。真要换位置见 docs/INSTALL.md「数据文件夹」。"
    fi
    mkdir -p "$DATA"
    say "数据文件夹：${DATA}"
    return 0
  fi
  DATA_SRC=new
  say ""
  say "== 数据放哪 =="
  say "好友、记忆本、快捷按钮这些数据会放在一个文件夹里。"
  if [ -n "$DATA_DIR_ARG" ]; then
    DATA="$(abs_path "$DATA_DIR_ARG")"
    data_dir_ok "$DATA" 1 || die "--data-dir 给的 ${DATA} 用不了。"
  elif [ "$ASSUME_YES" = 1 ]; then
    DATA="$DEFAULT_DATA"
    data_dir_ok "$DATA" 1 || die "默认位置 ${DATA} 用不了，请用 --data-dir 指定别的路径。"
  else
    while :; do
      tries=$((tries+1))
      [ "$tries" -le 5 ] || die "试了 5 次都没选好位置，先退出。可以用 --data-dir 路径 直接指定。"
      a="$(ask "数据放 ${DEFAULT_DATA} 可以吗？回车确认，或输入别的路径：" "$DEFAULT_DATA")"
      DATA="$(abs_path "$a")"
      data_dir_ok "$DATA" 0 && break
    done
  fi
  say "  数据文件夹：${DATA}"
}
# 新装时写指针（Herdr 的配置目录这时已经有了）；用旧位置的、已有指针的不写
write_pointer() {
  [ "$DATA_SRC" = new ] || return 0   # 已有指针的不重写（用户手写的 ~/ 写法原样保留）
  mkdir -p "$HERDR_DIR"
  python3 - "$POINTER" "$DATA" <<'PY'
import json, os, sys
p, d = sys.argv[1], sys.argv[2]
tmp = p + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump({"dataDir": d, "note": "Hualun QQ2007 的数据文件夹在哪；插件和命令都先读这里。装了什么见数据文件夹里的 安装清单.md"}, f, ensure_ascii=False, indent=1)
    f.write("\n")
os.replace(tmp, p)
PY
}
set_data_paths() {
  MANIFEST="${DATA}/.herdr-qq-installed"
  KEYS_ADDED="${DATA}/.herdr-qq-keys-added.json"
  HELPED_FILE="${DATA}/.herdr-qq-helped"
  TOOLS_DIR="${DATA}/tools"
  NODE_HOME="${TOOLS_DIR}/node"           # 指向 node-vX-darwin-arm64 的软链接
  NPM_TOOLS="${TOOLS_DIR}/npm-global"     # 用帮装的 Node 装的 npm 包放这
}
set_data_paths

# ---------- Node.js：只有要用 npm 装东西时才管 ----------
# 最低版本以官方为准：Claude Code 的 npm 包要 Node.js 22+（https://code.claude.com/docs/en/setup 「Install with npm」）；
# Codex 的 npm 包 engines 写 node >=16（https://github.com/openai/codex/blob/main/codex-cli/package.json）
NODE_LINE="22"   # 帮装时装 Node.js 22 的最新版（LTS），两家都够
node_major() {  # node_major <node 可执行文件> → 主版本号（拿不到输出 0）
  local v
  v="$("$1" -v 2>/dev/null || true)"; v="${v#v}"; v="${v%%.*}"
  case "$v" in ''|*[!0-9]*) echo 0 ;; *) echo "$v" ;; esac
}
NPM_CMD=""; NPM_PREFIX=""; OWN_NODE=0
# 下载并校验官方 Node.js（darwin-arm64），装进 数据文件夹/tools；不动系统、不要密码、不覆盖你原有的 Node
install_node() {
  local base off sums line sum file ver tmp got
  off="https://nodejs.org/dist"
  if [ "$USE_MIRROR" = 1 ]; then base="https://cdn.npmmirror.com/binaries/node"; else base="$off"; fi
  say "  查 Node.js ${NODE_LINE} 的最新版：${base}/latest-v${NODE_LINE}.x/"
  sums="$(curl -fsSL --connect-timeout 20 --max-time 60 "${base}/latest-v${NODE_LINE}.x/SHASUMS256.txt" 2>/dev/null || true)"
  line="$(printf '%s\n' "$sums" | grep -E "  node-v${NODE_LINE}\.[0-9]+\.[0-9]+-darwin-arm64\.tar\.gz\$" | head -1)"
  [ -n "$line" ] || { warn "拿不到 Node.js 的版本列表（网络连不上 ${base}）。"; [ "$USE_MIRROR" = 1 ] || warn "在国内网络可以加 --mirror 重跑。"; return 1; }
  sum="${line%% *}"; file="${line##* }"; ver="${file#node-}"; ver="${ver%-darwin-arm64.tar.gz}"
  if [ "$USE_MIRROR" = 1 ]; then
    # 镜像下载，校验值尽量用官方的；官方连不上才用镜像给的（会说明）
    got="$(curl -fsSL --connect-timeout 10 --max-time 30 "${off}/${ver}/SHASUMS256.txt" 2>/dev/null | grep -E "  ${file}\$" | head -1 || true)"
    if [ -n "$got" ]; then sum="${got%% *}"; say "  校验值用 nodejs.org 官方的"; else say "  连不上 nodejs.org，校验值用镜像给的"; fi
  fi
  tmp="$(mktemp -d)"
  say "  下载 ${file}（约 50MB）..."
  if ! curl -fSL --connect-timeout 20 --max-time 900 "${base}/${ver}/${file}" -o "${tmp}/${file}"; then
    rm -rf "$tmp"; warn "下载 Node.js 失败（网络连不上或超时）。"; return 1
  fi
  if [ "$(shasum -a 256 "${tmp}/${file}" | awk '{print $1}')" != "$sum" ]; then
    rm -rf "$tmp"; warn "Node.js 安装包校验不对（SHA256 对不上），没装。"; return 1
  fi
  say "  ✅ SHA256 校验通过"
  mkdir -p "$TOOLS_DIR"
  rm -rf "${TOOLS_DIR}/node-${ver}-darwin-arm64"
  tar -xzf "${tmp}/${file}" -C "$TOOLS_DIR" || { rm -rf "$tmp"; warn "解压 Node.js 失败。"; return 1; }
  rm -rf "$tmp"
  ln -sfn "node-${ver}-darwin-arm64" "$NODE_HOME"
  [ "$(node_major "${NODE_HOME}/bin/node")" -ge "$NODE_LINE" ] || { warn "装好的 Node.js 跑不起来。"; return 1; }
  note_helped node:tools
  say "  ✅ Node.js ${ver} 装好了：${NODE_HOME}（只给本插件帮装的 AI 工具用，没改 PATH）"
}
# 要用 npm 装某个包前调用：本机 node/npm 够新就直接用（不装、不提示）；不够就说明并问要不要帮装
# 成功时设好 NPM_CMD / NPM_PREFIX / OWN_NODE
ensure_npm() {  # ensure_npm <最低主版本> <给谁装>
  local min="$1" who="$2" have=0 a
  if command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1; then
    have="$(node_major node)"
    if [ "$have" -ge "$min" ]; then NPM_CMD=npm; NPM_PREFIX="${HOME}/.local"; OWN_NODE=0; return 0; fi
  fi
  if [ -x "${NODE_HOME}/bin/node" ] && [ "$(node_major "${NODE_HOME}/bin/node")" -ge "$min" ]; then
    NPM_CMD="${NODE_HOME}/bin/npm"; NPM_PREFIX="$NPM_TOOLS"; OWN_NODE=1; return 0
  fi
  if [ "$have" = 0 ]; then say "  用 npm 装 ${who} 要 Node.js ${min} 或更新，这台电脑没有 Node.js。"
  else say "  用 npm 装 ${who} 要 Node.js ${min} 或更新，这台电脑的是 $(node -v 2>/dev/null)，太旧了。"; fi
  if [ "$ASSUME_YES" = 1 ]; then
    warn "--yes 模式不帮装 Node.js。要的话去掉 --yes 重跑，或自己装好 Node.js ${min}+（https://nodejs.org ）。"
    return 1
  fi
  say "  可以帮你装一份官方 Node.js ${NODE_LINE}：放在 ${TOOLS_DIR}，不动系统、不要管理员密码、不影响你原有的 Node。"
  a="$(ask "要帮你装 Node.js 吗？[Y/n]" y)"
  case "$a" in y|Y|yes) ;; *) say "  不装 Node.js。"; return 1 ;; esac
  install_node || return 1
  NPM_CMD="${NODE_HOME}/bin/npm"; NPM_PREFIX="$NPM_TOOLS"; OWN_NODE=1
}
# 用帮装的 Node 装的命令：在 ~/.local/bin 放一个小启动脚本，直接用那份 Node 跑它；不改 PATH，你自己的 node 照旧
make_tool_wrapper() {  # make_tool_wrapper <命令名>
  local name="$1" target="${NPM_TOOLS}/bin/${1}" dst="${BIN_DST}/${1}"
  [ -e "$target" ] || return 1
  if [ -e "$dst" ] || [ -L "$dst" ]; then warn "${dst} 已经有了，没覆盖。"; return 1; fi
  mkdir -p "$BIN_DST"
  python3 - "$dst" "$target" "${NODE_HOME}/bin/node" <<'PY'
import os, shlex, sys
dst, target, node = sys.argv[1:4]
real = os.path.realpath(target)
try:
    first = open(real, "rb").readline().decode("utf-8", "replace")
except Exception:
    first = ""
run = f"exec {shlex.quote(node)} {shlex.quote(target)} \"$@\"" if (first.startswith("#!") and "node" in first) else f"exec {shlex.quote(target)} \"$@\""
with open(dst, "w", encoding="utf-8") as f:
    f.write("#!/bin/sh\n# Hualun QQ2007 帮装：用数据文件夹里的 Node.js 跑这个命令（不改 PATH，不影响你自己的 node）\n"
            f"{run}\n")
os.chmod(dst, 0o755)
PY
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
# HELPED_FILE（数据文件夹/.herdr-qq-helped）记下帮装了什么，卸载时提示怎么删（卸载本身不删这些软件）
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
# 用 npm 装一个包（不用管理员密码）：本机 Node 够新就装到 ~/.local；用帮装的 Node 就装到 数据文件夹/tools/npm-global，
# 再在 ~/.local/bin 放启动脚本。下载失败时问要不要换国内镜像重试，不偷偷换源
npm_install_user() {  # npm_install_user <包名> <最低 Node 主版本> <命令名>
  local pkg="$1" min="$2" cmd="$3" a rc=0 reg=()
  ensure_npm "$min" "$pkg" || return 1
  [ "$USE_MIRROR" = 1 ] && reg=(--registry="$NPM_MIRROR")
  _npm() {  # 用帮装的 Node 时，npm 自己也要用那份 node 跑（它的开头是 #!/usr/bin/env node），只在这条命令里生效
    if [ "$OWN_NODE" = 1 ]; then PATH="${NODE_HOME}/bin:${PATH}" "$NPM_CMD" "$@"; else "$NPM_CMD" "$@"; fi
  }
  say "  用 npm 装官方的 ${pkg}（装到 $(printf '%s' "$NPM_PREFIX" | sed "s#^${HOME}#~#")，不需要管理员密码$([ "$USE_MIRROR" = 1 ] && printf '；--mirror：走国内镜像 %s' "$NPM_MIRROR")；下面是安装过程）..."
  _npm install -g --prefix "$NPM_PREFIX" "$pkg" ${reg[@]+"${reg[@]}"} || rc=$?
  if [ "$rc" != 0 ] && [ "$USE_MIRROR" = 0 ]; then
    warn "npm 装 ${pkg} 失败（多半是连不上 npm 官方源或超时）。"
    a="$(ask "要改用国内镜像 ${NPM_MIRROR} 重试吗？[y/N]" n)"
    case "$a" in y|Y|yes) ;; *) return 1 ;; esac
    say "  改用国内镜像重试（只这一次，不改你的 npm 设置）..."
    rc=0; _npm install -g --prefix "$NPM_PREFIX" "$pkg" --registry="$NPM_MIRROR" || rc=$?
  fi
  [ "$rc" = 0 ] || return 1
  if [ "$OWN_NODE" = 1 ]; then make_tool_wrapper "$cmd" || return 1; fi
  return 0
}
# 记下这次 npm 是怎么装的（卸载时说怎么删）
npm_how() { if [ "$OWN_NODE" = 1 ]; then echo npm-tools; else echo npm; fi; }

# 装 Claude Code：优先官方原生安装器（不需要 Node）；不行再用 npm（要 Node.js 22+）。
# --mirror 时反过来：先走 npm 国内镜像（原生安装器要连 claude.ai，国内常连不上）
# 来源：https://code.claude.com/docs/en/setup
install_claude_code() {
  if command -v claude >/dev/null 2>&1; then say "  已经有 claude 命令，跳过安装。"; return 0; fi
  say "正在安装 Claude Code（装到你的用户目录，不需要管理员密码）..."
  _cc_native() {
    say "  用 Anthropic 官方安装器 https://claude.ai/install.sh（不需要 Node.js）..."
    run_official_script "Claude Code" https://claude.ai/install.sh bash || true
    use_local_bin; command -v claude >/dev/null 2>&1 && note_helped claude:native
  }
  _cc_npm() {
    npm_install_user @anthropic-ai/claude-code 22 claude || true
    use_local_bin; command -v claude >/dev/null 2>&1 && note_helped "claude:$(npm_how)"
  }
  if [ "$USE_MIRROR" = 1 ]; then _cc_npm; command -v claude >/dev/null 2>&1 || _cc_native
  else _cc_native; command -v claude >/dev/null 2>&1 || _cc_npm; fi
  if command -v claude >/dev/null 2>&1; then
    say "  ✅ Claude Code 装好了"
    return 0
  fi
  warn "Claude Code 没装上。可以自己装（见 https://code.claude.com/docs/en/setup ），装好后再运行本脚本。"
  warn "在国内网络可以加 --mirror 重跑（走 npm 国内镜像，没有 Node.js 会问你要不要帮装）。"
  return 1
}

# 装 Codex（OpenAI）：优先官方原生安装器（装到 ~/.local/bin，不需要 Node）；不行再用 npm（要 Node.js 16+）。--mirror 时先走 npm 镜像
# 来源：https://github.com/openai/codex
install_codex() {
  if command -v codex >/dev/null 2>&1; then say "  已经有 codex 命令，跳过安装。"; return 0; fi
  say "正在安装 Codex..."
  _cx_native() {
    run_official_script Codex https://chatgpt.com/codex/install.sh sh || true
    use_local_bin; command -v codex >/dev/null 2>&1 && note_helped codex:native
  }
  _cx_npm() {
    npm_install_user @openai/codex 16 codex || true
    use_local_bin; command -v codex >/dev/null 2>&1 && note_helped "codex:$(npm_how)"
  }
  if [ "$USE_MIRROR" = 1 ]; then _cx_npm; command -v codex >/dev/null 2>&1 || _cx_native
  else _cx_native; command -v codex >/dev/null 2>&1 || _cx_npm; fi
  if command -v codex >/dev/null 2>&1; then
    say "  ✅ Codex 装好了"
    add_next "Codex：终端里运行 codex，选「Sign in with ChatGPT」用 ChatGPT 账号登录（Plus 及以上）。"
    return 0
  fi
  warn "Codex 没装上。手动装法见 https://github.com/openai/codex （国内网络可以加 --mirror 重跑）"
  return 1
}

# 装 Pi（pi-coding-agent，MIT）：只有 npm 一条路（要 Node.js 22.19+），npmmirror 上有，国内走镜像装得上。
# 来源：https://www.npmjs.com/package/@earendil-works/pi-coding-agent
install_pi() {
  if command -v pi >/dev/null 2>&1; then say "  已经有 pi 命令，跳过安装。"; return 0; fi
  say "正在安装 Pi..."
  npm_install_user @earendil-works/pi-coding-agent 22 pi || true
  use_local_bin; command -v pi >/dev/null 2>&1 && note_helped "pi:$(npm_how)"
  if command -v pi >/dev/null 2>&1; then
    say "  ✅ Pi 装好了"
    add_next "Pi：终端里运行 pi，输入 /login 选一家（DeepSeek、Kimi、智谱、通义等）填 API Key；第一次启动它会自己下载 fd 和 ripgrep 两个搜索小工具。"
    return 0
  fi
  warn "Pi 没装上。手动装法：npm install -g @earendil-works/pi-coding-agent（国内网络加 --registry=https://registry.npmmirror.com）"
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
# Ollama 不在帮装菜单里：已装好、有模型的照样自动接入（见 detect_agents）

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
# Python 的标准输出在 Windows 上默认是 GBK：中文会被写成 GBK 字节，插件（Node）按 UTF-8 读就是乱码。统一走 UTF-8。
export PYTHONIOENCODING=utf-8
export PYTHONUTF8=1
# macOS（Apple 芯片）和 Windows 都支持：Herdr 两边都有官方版，配置目录（~/.config/herdr-app）也一样
IS_MAC=0; IS_WIN=0
case "$(uname -s)" in
  Darwin) IS_MAC=1 ;;
  MINGW*|MSYS*|CYGWIN*|Windows_NT) IS_WIN=1 ;;
esac
[ "$IS_MAC" = 1 ] || [ "$IS_WIN" = 1 ] || die "只支持 macOS 和 Windows。"
# Herdr 官网写明 macOS 版只支持 Apple 芯片。用 Rosetta 跑的终端 uname -m 会报 x86_64，再看一眼 proc_translated
if [ "$IS_MAC" = 1 ] && [ "$(uname -m)" != arm64 ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)" != 1 ]; then
  die "这台 Mac 是 Intel 芯片（$(uname -m)）。Herdr 的 macOS 版只支持 Apple 芯片（M1 及以后，见 https://herdr.dev ），所以本插件也装不了。"
fi
# Windows 上 Git Bash 一般只有 python / python3.11，没有 python3：找一个真的解释器，再补一个 python3 垫片
WIN_PY=""
_real_py=""
for _c in python3 python python3.13 python3.12 python3.11; do
  _p="$(command -v "$_c" 2>/dev/null || true)"
  [ -n "$_p" ] || continue
  [ "$_p" = "${BIN_DST}/python3" ] && continue   # 自己上次建的垫片不算真的解释器
  [ -f "$_p" ] || [ ! -f "${_p}.exe" ] || _p="${_p}.exe"
  _real_py="$_p"; break
done
command -v python3 >/dev/null 2>&1 || [ -n "$_real_py" ] \
  || die "找不到 python3（插件的命令行工具需要它），请先装 Python 3.9 或更新版本。"
python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)' 2>/dev/null \
  || "${_real_py:-python}" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)' \
  || die "python3 版本太旧（需要 3.9 或更新）。"
HERDR_INSTALL_URL="https://releases.herdr.dev/app/install.sh"
if [ "$IS_WIN" = 1 ]; then
  HERDR_INSTALL_URL="https://releases.herdr.dev/app/install.ps1"
  # Windows 版官方装在 %LOCALAPPDATA%\Programs 下；WIN_LOCALAPPDATA 是它对应的 POSIX 路径
  WIN_LOCALAPPDATA="$(cygpath -u "${LOCALAPPDATA:-}" 2>/dev/null || printf '%s' "${LOCALAPPDATA:-}")"
  WIN_BIN_DST="$(cygpath -m "$BIN_DST" 2>/dev/null || printf '%s' "$BIN_DST")"
  [ -n "$_real_py" ] || die "找不到 python3（插件的命令行工具需要它），请先装 Python 3.9 或更新版本。"
  # .cmd 包装里要写死 python 的绝对路径，cmd 不一定认 PATH 里的 python
  WIN_PY="$(cygpath -m "$_real_py" 2>/dev/null || printf '%s' "$_real_py")"
  # 垫片：Git Bash 里叫 python3、cmd 里叫 python3.cmd，两个都指向真的解释器，并统一 UTF-8 输出
  mkdir -p "$BIN_DST"
  printf '#!/bin/sh\nexport PYTHONIOENCODING=utf-8\nexport PYTHONUTF8=1\nexec "%s" "$@"\n' "$_real_py" > "${BIN_DST}/python3"
  chmod +x "${BIN_DST}/python3"
  printf '@echo off\r\nset PYTHONIOENCODING=utf-8\r\nset PYTHONUTF8=1\r\n"%s" %%*\r\n' "$WIN_PY" > "${BIN_DST}/python3.cmd"
  export PATH="${BIN_DST}:${PATH}"
fi
# hc 是 Herdr 自带的命令，装在 ~/.local/bin；这个目录不在 PATH 里也能继续，最后会提示怎么加
has_hc() {
  command -v hc >/dev/null 2>&1 && return 0
  [ -x "${BIN_DST}/hc" ] && return 0
  if [ "$IS_WIN" = 1 ] && [ -x "${WIN_LOCALAPPDATA}/Programs/herdr-core/hc.exe" ]; then return 0; fi
  return 1
}
herdr_app_path() {
  local p
  if [ "$IS_WIN" = 1 ]; then
    p="${WIN_LOCALAPPDATA}/Programs/herdr-app/herdr-app.exe"
    [ -f "$p" ] && { printf '%s' "$p"; return 0; }
    return 0
  fi
  # HERDR_QQ_APP_DIRS 仅测试用（只认这一个目录）：在假 HOME 里测试时不让它看到真机 /Applications 里的 Herdr
  if [ -n "${HERDR_QQ_APP_DIRS:-}" ]; then set -- "$HERDR_QQ_APP_DIRS"; else set -- "${HOME}/Applications" /Applications; fi
  for p in "$@"; do
    p="${p}/Herdr.app"
    [ -d "$p" ] && { printf '%s' "$p"; return 0; }
  done
  return 0
}
# 打开应用：macOS 用 open，Windows 用 PowerShell 的 Start-Process
open_app() {
  local target="$1"
  [ -n "$target" ] || return 0
  if [ "$IS_WIN" = 1 ]; then
    powershell -NoProfile -Command "Start-Process -FilePath '$(cygpath -w "$target" 2>/dev/null || printf '%s' "$target")'" >/dev/null 2>&1 || true
  else
    open "$target" >/dev/null 2>&1 || true
  fi
}
# 没装 Herdr：问一句，用官方命令装最新版；装好（或早就装了但没打开过）就打开一次，等配置目录和 hc 出现
# 官方安装脚本把 Herdr.app 放进 ~/Applications、herdr-app / herdr-core / hc 放进 ~/.local/bin，不用 sudo
ensure_herdr() {
  local app a waited=0 limit="${HERDR_QQ_WAIT_SECS:-180}"
  app="$(herdr_app_path)"
  if [ -z "$app" ] && ! command -v herdr-app >/dev/null 2>&1 && [ ! -x "${BIN_DST}/herdr-app" ]; then
    say "== 安装 Herdr =="
    say "没找到 Herdr（本插件是装在 Herdr 里的）。可以帮你装官方最新版："
    if [ "$IS_WIN" = 1 ]; then
      say "  官方命令：powershell -c \"irm ${HERDR_INSTALL_URL} | iex\""
      say "  装到 %LOCALAPPDATA%\\Programs\\herdr-app，命令放在 %LOCALAPPDATA%\\Programs\\herdr-core，不需要管理员密码。"
      die "Windows 上不自动装 Herdr。先自己跑上面的官方命令装好、打开一次，再运行本脚本。"
    fi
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
  if [ -n "$app" ]; then
    open_app "$app"
  elif [ "$IS_WIN" = 1 ]; then
    powershell -NoProfile -Command "Start-Process -FilePath 'herdr-app'" >/dev/null 2>&1 || true
  else
    open -a Herdr >/dev/null 2>&1 || true
  fi
  while [ ! -d "$HERDR_DIR" ] || ! has_hc; do
    if [ "$waited" -ge "$limit" ]; then
      die "等了 ${limit} 秒还没看到 ${HERDR_DIR} 和 hc 命令。请手动打开一次 Herdr，等窗口出来后再运行本脚本。"
    fi
    sleep 2; waited=$((waited+2))
  done
  say "  ✅ Herdr 已就绪"
}
choose_data_dir
set_data_paths
if [ ! -d "$HERDR_DIR" ] || ! has_hc; then ensure_herdr; fi
write_pointer
# 界面汉化插件（zh-*）是照 Herdr 0.1.18 自带插件改的；版本不一样不拦，只提醒
HERDR_TESTED="0.1.18"
_ha="$(command -v herdr-app 2>/dev/null || true)"
if [ -z "$_ha" ]; then
  if [ -x "${BIN_DST}/herdr-app" ]; then _ha="${BIN_DST}/herdr-app"; fi
  if [ -z "$_ha" ] && [ "$IS_WIN" = 1 ] && [ -x "${WIN_LOCALAPPDATA}/Programs/herdr-app/herdr-app.exe" ]; then
    _ha="${WIN_LOCALAPPDATA}/Programs/herdr-app/herdr-app.exe"
  fi
fi
HERDR_VER="$([ -n "$_ha" ] && "$_ha" --version 2>/dev/null | awk '{print $NF}' || true)"
if [ -n "$HERDR_VER" ] && [ "$HERDR_VER" != "$HERDR_TESTED" ]; then
  warn "你的 Herdr 是 ${HERDR_VER}，本插件是照 ${HERDR_TESTED} 做的：大部分功能照常，个别汉化过的标签栏、面板可能对不上或显示英文。遇到了请回报 Issue。"
fi
command -v ffmpeg >/dev/null 2>&1 || say "（提示：没装 ffmpeg，聊天窗里的视频不会显示缩略图，其他功能不受影响）"
if [ "$IS_WIN" = 1 ]; then
  if [ ! -f "/c/Program Files/Google/Chrome/Application/chrome.exe" ] && [ ! -f "/c/Program Files (x86)/Google/Chrome/Application/chrome.exe" ] && [ ! -f "${WIN_LOCALAPPDATA}/Google/Chrome/Application/chrome.exe" ]; then
    say "（提示：没装 Google Chrome，抽屉里的网页预览和贴边小窗用不了，其他功能不受影响）"
  fi
else
  [ -d "/Applications/Google Chrome.app" ] || say "（提示：没装 Google Chrome，抽屉里的网页预览和贴边小窗用不了，其他功能不受影响）"
fi
if ! command -v zstd >/dev/null 2>&1 \
   && ! python3 -c 'from compression import zstd' >/dev/null 2>&1 \
   && ! python3 -c 'import zstandard' >/dev/null 2>&1; then
  say "（提示：没装 zstd，Codex 对话的聊天记录读不了、只能看终端；brew install zstd 后就行，其他功能不受影响）"
fi

# 命令 → 插件里的 provider id（顺序即默认优先级：claude > agy > codex > pi > ollama）
CMDS=(claude agy codex pi ollama)
PIDS=(claude gemini codex pi ollama)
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
  # 编号固定：1 Claude Code  2 DeepSeek  3 Gemini  4 Codex；只列没装的（Ollama 不帮装，自己装好有模型就自动接入）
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
  if ! command -v pi >/dev/null 2>&1; then
    say "  5) Pi —— 开源的通用外壳，能接 DeepSeek、Kimi、智谱、MiniMax、通义千问等各家 API Key；国内也装得上"
    MENU_IDS="${MENU_IDS} 5"
  fi
  if [ -n "$MENU_IDS" ]; then
    MENU_DONE=1
    a="$(ask "输入编号（多个用空格或逗号隔开，直接回车跳过）：" "")"
    for n in $(printf '%s' "$a" | sed 's/，/ /g; s/,/ /g'); do
      case " ${MENU_IDS} " in *" ${n} "*) ;; *) warn "没有 ${n} 这个选项，忽略。"; continue ;; esac
      case "$n" in 1) AGENT_PICK="${AGENT_PICK} claude" ;; 2) AGENT_PICK="${AGENT_PICK} deepseek" ;;
                   3) AGENT_PICK="${AGENT_PICK} gemini" ;; 4) AGENT_PICK="${AGENT_PICK} codex" ;;
                   5) AGENT_PICK="${AGENT_PICK} pi" ;; esac
    done
    [ -n "$AGENT_PICK" ] || say "  跳过，不帮装。"
  else
    say "  这几家都装了，不用再装。"
  fi
fi
DS_DONE=0
if [ -n "$AGENT_PICK" ]; then
  say ""
  say "== 帮你装选中的 AI 工具（登录、填 Key 由你自己来）=="
  # 国内用户不用懂 --mirror：选了 DeepSeek，或者官方下载地址 5 秒内连不上，就自动走国内镜像（只管 Node.js 和 npm 这两样）
  if [ "$USE_MIRROR" = 0 ]; then
    if want_agent deepseek; then
      USE_MIRROR=1; say "  选了 DeepSeek：Node.js 和 npm 改走国内镜像（npmmirror），国内网络也装得上。"
    elif want_agent claude || want_agent codex || want_agent pi; then
      if ! curl -fsS -o /dev/null --connect-timeout 5 -m 8 -I https://nodejs.org/dist/ 2>/dev/null \
         || ! curl -fsS -o /dev/null --connect-timeout 5 -m 8 -I https://registry.npmjs.org/ 2>/dev/null \
         || { want_agent claude && ! curl -fsS -o /dev/null --connect-timeout 5 -m 8 -I https://claude.ai/install.sh 2>/dev/null; }; then
        USE_MIRROR=1; say "  官方下载地址 5 秒内连不上：Node.js 和 npm 自动改走国内镜像（npmmirror）。"
      fi
    fi
  fi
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
  want_agent pi && { install_pi || true; }
  say ""
  say "== 装完再查一遍 =="
  detect_agents
fi
# 有没有「完整支持」的 Agent（Claude Code / Gemini / Codex）；只有 ollama 不算
FULL_FOUND=0
if [ ${#FOUND[@]} -gt 0 ]; then
  for p in "${FOUND[@]}"; do
    case "$p" in claude|gemini|codex|pi) FULL_FOUND=1 ;; esac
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
    backup_path "$dst" "data/$(dirname "${dst#"$DATA"/}")"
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

fill_data() {  # 模板里的 __DATA__ 换成数据文件夹的实际路径
  DATADIR="$DATA" python3 -c 'import os,sys; sys.stdout.write(open(sys.argv[1], encoding="utf-8").read().replace("__DATA__", os.environ["DATADIR"]))' "$1"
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
write_data "${DATA}/teams/班子记忆规矩.md" fill_data "${REPO}/templates/班子记忆规矩.md"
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

# 插件目录里用户的运行时资产：重装整目录替换时先拿出来、装完原样放回去，不让 rm -rf 误清。
#   hualun-agents/avatars/custom/（自己换的好友头像）、hualun-chat/paste/ 和 thumbs/（聊天窗粘贴的图片和缩略图）、
#   hualun-drawer/preview.png（网页预览截图，可能是软链接）、各插件的 gpui-kit.d.ts（Herdr 的编辑器类型提示，以本机的为准），
#   以及仓库里没有的其他文件（以后新冒出来的运行时文件也不误删）。.DS_Store、__pycache__ 不留。软链接按原样保留，不跟进去。
# mod_assets save <插件目录> <仓库里的插件> <暂存目录>   /   mod_assets restore <插件目录> <仓库里的插件> <暂存目录>
mod_assets() {
  python3 - "$@" <<'PYASSET'
import fnmatch, os, shutil, sys
mode, dst, src, keep = sys.argv[1:5]
name = os.path.basename(dst.rstrip("/"))
PROTECT = {"hualun-agents": ["avatars/custom/*"], "hualun-chat": ["paste/*", "thumbs/*"], "hualun-drawer": ["preview.png"]}
pats = PROTECT.get(name, []) + ["gpui-kit.d.ts"]
def entries(root):
    for d, dirs, files in os.walk(root):
        dirs[:] = [x for x in dirs if x != "__pycache__"]
        for x in list(dirs):  # 指向目录的软链接当成一个条目，不跟进去
            if os.path.islink(os.path.join(d, x)):
                dirs.remove(x); files.append(x)
        for f in files:
            if f == ".DS_Store":
                continue
            yield os.path.relpath(os.path.join(d, f), root)
def put(a, b):
    os.makedirs(os.path.dirname(b), exist_ok=True)
    if os.path.lexists(b):
        if os.path.isdir(b) and not os.path.islink(b):
            shutil.rmtree(b)
        else:
            os.remove(b)
    if os.path.islink(a):
        os.symlink(os.readlink(a), b)
    else:
        shutil.copy2(a, b)
if mode == "save":
    n = 0
    for rel in entries(dst):
        if any(fnmatch.fnmatch(rel, p) for p in pats) or not os.path.lexists(os.path.join(src, rel)):
            put(os.path.join(dst, rel), os.path.join(keep, rel)); n += 1
    open(os.path.join(keep, ".herdr-qq-kept"), "w").write(str(n))
elif mode == "restore":
    want = int(open(os.path.join(keep, ".herdr-qq-kept")).read() or 0)
    got = 0
    for rel in entries(keep):
        if rel == ".herdr-qq-kept":
            continue
        put(os.path.join(keep, rel), os.path.join(dst, rel)); got += 1
    if got != want:
        sys.exit(f"放回 {got} 个，应该 {want} 个")
else:
    sys.exit("mod_assets: 用法不对")
PYASSET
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
  # 整目录替换前，先把用户的运行时资产拿出来，装完原样放回去（见 mod_assets）
  keep=""
  if [ -d "$dst" ] && [ ! -L "$dst" ]; then
    keep="$(mktemp -d)"
    mod_assets save "$dst" "$src" "$keep" || { rm -rf "$keep"; die "没能先保存 ${name} 里的个人文件，为了不丢东西，这次先不装。"; }
  fi
  if [ -e "$dst" ] || [ -L "$dst" ]; then backup_before_replace "$dst" mods; rm -rf "$dst"; fi
  cp -R "$src" "$dst"
  if [ -n "$keep" ]; then
    mod_assets restore "$dst" "$src" "$keep" || die "${name} 里的个人文件没能放回去：原样还在 ${keep}，整个插件也备份在 ${BACKUP}/mods/ 或原版备份里。"
    rm -rf "$keep"
  fi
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
  # Windows 上 cmd.exe 只认带扩展名的文件：再放一个 .cmd 包装，AI 在 cmd 里也能调这些命令
  if [ "$IS_WIN" = 1 ]; then
    wrap="${BIN_DST}/${name}.cmd"
    if head -1 "$src" | grep -q "python"; then
      printf '@echo off\r\nset PYTHONIOENCODING=utf-8\r\nset PYTHONUTF8=1\r\n"%s" "%s" %%*\r\n' "$WIN_PY" "$(cygpath -m "$dst")" > "$wrap"
    else
      printf '@echo off\r\n"%s" "%s" %%*\r\n' "$(cygpath -m "$(command -v bash)")" "$(cygpath -m "$dst")" > "$wrap"
    fi
    record "$wrap"
    say "  命令 ${name}.cmd"
  fi
done

# Skill：装到 Claude Code 的 skills 目录（总控、子对话、Gemini 子对话、QQ 好友管理、参谋智囊团的三个视角），__CALLNAME__ / __HOME__ / __DATA__（数据文件夹）安装时替换
# 已有的同名 Skill 目录是软链接（用户自己接的版本）就不碰，免得写穿到别处
SKILL_NAMES="hualun-dispatcher herdr-subchat herdr-gemini hualun-qq-friends mrbeast-perspective munger-perspective hualun-run-perspective"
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
    CALL="$CALL_NAME" HOMEDIR="$HOME" DATADIR="$DATA" python3 - "$src" "$dst" <<'PY2'
import os, shutil, sys
src, dst = sys.argv[1:3]
try:
    text = open(src, encoding="utf-8").read()
except UnicodeDecodeError:
    shutil.copy2(src, dst); sys.exit(0)
with open(dst, "w", encoding="utf-8") as f:
    f.write(text.replace("__CALLNAME__", os.environ["CALL"]).replace("__HOME__", os.environ["HOMEDIR"]).replace("__DATA__", os.environ["DATADIR"]).replace("__DISPATCH_DIR__", "~/项目总控/"))
shutil.copymode(src, dst)
PY2
    record "$dst"
    say "  ${sk}/${rel}"
  done < <(find "${REPO}/skills/${sk}" -type f ! -name .DS_Store ! -path '*/__pycache__/*' | sort)
done

# ---------- 5.4 Flow 出图出视频技能 hualun-flow（只在用 Gemini 时装：勾了 Gemini，或本机已有 agy） ----------
# 程序从公开仓库 JasonHualun/hualun-hajimi-flow 下载固定提交（MIT，见 NOTICE.md），放数据文件夹的 flow-app/；
# 队列和生成的文件放 flow/（卸载不删）；Skill 装进 agy 的全局 Skill 目录 ~/.gemini/config/skills/。拉取失败只提示，不影响整体安装。
FLOW_COMMIT="b84d24843f41d18c4808125d8fc7cea5be83c47d"
FLOW_TARBALL="${HUALUN_FLOW_TARBALL:-https://codeload.github.com/JasonHualun/hualun-hajimi-flow/tar.gz/${FLOW_COMMIT}}"   # 环境变量只给测试用
FLOW_APP="${DATA}/flow-app"
FLOW_DATA="${DATA}/flow"
AGY_SKILLS="${HOME}/.gemini/config/skills"
install_flow() {
  local tmp top dst="${AGY_SKILLS}/hualun-flow"
  say ""
  say "== 安装 Flow 出图出视频技能（hualun-flow，给 Gemini 用）=="
  tmp="$(mktemp -d)"
  if ! curl -fsSL --connect-timeout 15 --max-time 120 "$FLOW_TARBALL" -o "${tmp}/flow.tgz" \
     || ! tar -xzf "${tmp}/flow.tgz" -C "$tmp" 2>/dev/null; then
    rm -rf "$tmp"
    warn "Flow 程序没下载下来（要能连上 GitHub），跳过 hualun-flow，其他照常装。网络好了重新运行本脚本即可。"
    return 0
  fi
  top="$(find "$tmp" -mindepth 1 -maxdepth 1 -type d | head -1)"
  if [ -z "$top" ] || [ ! -f "${top}/hualun-flow" ]; then
    rm -rf "$tmp"; warn "下载的 Flow 程序不完整，跳过 hualun-flow。"; return 0
  fi
  [ -e "$FLOW_APP" ] && rm -rf "$FLOW_APP"
  mv "$top" "$FLOW_APP"; rm -rf "$tmp"
  printf '%s\n' "$FLOW_COMMIT" > "${FLOW_APP}/.flow-commit"
  chmod +x "${FLOW_APP}/hualun-flow"
  # 程序把生成的文件写在自己目录的 outputs/：指到数据文件夹，卸载删程序时不丢作品
  mkdir -p "${FLOW_DATA}/state" "${FLOW_DATA}/outputs"
  rm -rf "${FLOW_APP}/outputs"; ln -s "${FLOW_DATA}/outputs" "${FLOW_APP}/outputs"
  record "$FLOW_APP"
  say "  程序 ${FLOW_APP}（固定提交 ${FLOW_COMMIT:0:7}）"
  local cmd="${BIN_DST}/hualun-flow"
  if [ -e "$cmd" ] || [ -L "$cmd" ]; then backup_before_replace "$cmd" bin; rm -f "$cmd"; fi
  cat > "$cmd" <<SH
#!/bin/sh
# hualun-flow 入口（Hualun QQ2007 安装脚本生成）：程序在 ${FLOW_APP}，队列和锁在 ${FLOW_DATA}/state
export HUALUN_FLOW_STATE="\${HUALUN_FLOW_STATE:-${FLOW_DATA}/state}"
for py in python3.13 python3.12 python3.11 python3.10 python3; do
  command -v "\$py" >/dev/null 2>&1 && exec "\$py" "${FLOW_APP}/hualun-flow" "\$@"
done
echo "hualun-flow 要 python3，没找到" >&2; exit 1
SH
  chmod +x "$cmd"
  record "$cmd"
  say "  命令 hualun-flow"
  if [ -L "$dst" ]; then
    warn "${dst} 是软链接（你自己接的版本），Skill 跳过不装。"
  else
    if [ -e "$dst" ]; then backup_before_replace "$dst" agy-skills; rm -rf "$dst"; fi
    mkdir -p "$AGY_SKILLS"
    cp -R "${REPO}/skills/hualun-flow" "$dst"
    find "$dst" -name .DS_Store -delete 2>/dev/null || true
    find "$dst" -type f -name '*.md' | while IFS= read -r f; do
      CALL="$CALL_NAME" DATADIR="$DATA" python3 - "$f" <<'PY3'
import os, sys
p = sys.argv[1]
t = open(p, encoding="utf-8").read()
open(p, "w", encoding="utf-8").write(t.replace("__CALLNAME__", os.environ["CALL"]).replace("__DATA__", os.environ["DATADIR"]))
PY3
    done
    record "$dst"
    say "  Skill ${dst}"
  fi
  add_next "Flow 出图出视频（hualun-flow）：自己装 Ego 浏览器（https://lite.ego.app/ ），在 Ego 里登录你登 Gemini 用的那个 Google 账号（有 Google AI 会员订阅的，Flow 每月约有 1000 点；没订阅的新号点数很少，不够用），再打开 Google Flow（https://flow.google.com/ ）；国内网络要能连上 Google。"
}
if [ -d "${REPO}/skills/hualun-flow" ] && { want_agent gemini || command -v agy >/dev/null 2>&1; }; then
  install_flow || warn "hualun-flow 没装好，其他照常。"
fi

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
  # Windows 上不接「重启后自动接回」：那段是 macOS 登录 shell（zshrc / bash_profile）的约定
  if [ "$HAS_CLAUDE" = 1 ] && [ "$WANT_HOOKS" = 1 ] && [ "$IS_WIN" != 1 ]; then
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
      if [ "$IS_WIN" = 1 ]; then
        # Windows 上 Claude Code 用 cmd 跑状态栏/钩子：指向 .cmd 包装（里面写死了 python 的绝对路径）
        sl="\"${WIN_BIN_DST}/herdr-statusline.cmd\""; hk="\"${WIN_BIN_DST}/herdr-session-label.cmd\""; pl=()
      else
        sl='"$HOME/.local/bin/herdr-statusline"'; hk='"$HOME/.local/bin/herdr-session-label"'; pl=()
      fi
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
  if [ -z "$ha" ]; then
    if [ -x "${BIN_DST}/herdr-app" ]; then ha="${BIN_DST}/herdr-app"; fi
    if [ -z "$ha" ] && [ "$IS_WIN" = 1 ] && [ -x "${WIN_LOCALAPPDATA}/Programs/herdr-app/herdr-app.exe" ]; then
      ha="${WIN_LOCALAPPDATA}/Programs/herdr-app/herdr-app.exe"
    fi
  fi
  # Windows 上 herdr-app.sock 不是真正的 unix socket，-S 判不出来；Herdr 开着就试一次，失败再写 shared.json
  if { [ -S "${HERDR_DIR}/herdr-app.sock" ] || [ "$IS_WIN" = 1 ]; } && [ -n "$ha" ]; then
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
say ""
say "== 安装清单 =="
python3 "${REPO}/scripts/install_manifest.py" write "$DATA" "$REPO" "$POINTER" || warn "安装清单没写成，不影响使用。"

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
say "装了什么、放在哪、怎么删：${DATA}/安装清单.md"
say "卸载：${REPO}/uninstall.sh（会保留 ${DATA} 里你的数据；帮你装的 Herdr、AI 工具和 Node.js 不会删）"
