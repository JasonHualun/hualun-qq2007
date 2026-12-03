#!/usr/bin/env bash
# Hualun QQ2007 插件卸载：移除装上去的插件（含汉化版 zh-* 和 toast-edited）、命令、布局、主题、快捷键、Skill（总控、子对话、Gemini 子对话、QQ 好友管理、三个参谋视角；选了 Gemini 时的 hualun-flow 和它拉下来的 Flow 程序）、
# 接进 Claude Code 的状态栏、会话钩子和进度条插件 plan-progress、放开的 Agent 权限和自动信任的文件夹、rc 文件里的「重启后自动接回」那段、API 网关配置，保留数据文件夹和指针文件（新装默认 ~/hualun-qq2007，老用户 ~/.claude/herdr-quota）里的数据
# 用法：./uninstall.sh [--yes] [--restore]
#   --yes      不提问（默认不恢复旧版本）
#   --restore  卸载后从「第一次安装前」的备份恢复原来的同名插件/命令/布局/主题/Skill
set -euo pipefail
# macOS 自带 bash 3.2 在 UTF-8 下会把紧跟 $变量 的中文标点当成变量名的一部分，变量一律写成 ${变量}。

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TS="$(date +%Y%m%d-%H%M%S)"
HERDR_DIR="${HOME}/.config/herdr-app"
MODS_DST="${HERDR_DIR}/mods"
LAYOUTS_DST="${HERDR_DIR}/layouts"
THEMES_DST="${HERDR_DIR}/themes"
KEYS_FILE="${HERDR_DIR}/keys.json"
SHARED_FILE="${HERDR_DIR}/shared.json"
BIN_DST="${HOME}/.local/bin"
SKILLS_ROOT="${HOME}/.claude/skills"
PLUGIN_DST="${HOME}/.claude/mods/plan-progress"   # 自带的进度条插件装在这
SKILL_NAMES="hualun-dispatcher herdr-subchat herdr-gemini hualun-qq-friends mrbeast-perspective munger-perspective hualun-run-perspective"
CC_SETTINGS="${HOME}/.claude/settings.json"
AGY_SKILLS="${HOME}/.gemini/config/skills"   # Gemini（agy）的全局 Skill 目录，hualun-flow 装在这
# 数据文件夹：先看指针（~/.config/herdr-app/hualun-qq2007.json 的 dataDir），没有就用旧位置
POINTER="${HERDR_DIR}/hualun-qq2007.json"
IS_WIN=0
case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*|Windows_NT)
  IS_WIN=1
  . "${REPO}/platform/windows/install.sh"
  win_prepare_uninstall || exit 1
;; esac
DATA="$(python3 - "$POINTER" <<'PY' 2>/dev/null || true
import json, sys
try:
    d = json.load(open(sys.argv[1], encoding="utf-8")).get("dataDir")
    if isinstance(d, str) and d.startswith("~/"):
        import os; d = os.path.expanduser("~") + d[1:]
    import os
    if isinstance(d, str) and os.path.isabs(d) and "\n" not in d:
        sys.stdout.write(os.path.normpath(d))
except Exception:
    pass
PY
)"
if [ "$IS_WIN" = 1 ] && [ -n "$DATA" ]; then DATA="$(win_shell_path "$DATA")"; fi
[ -n "$DATA" ] || DATA="${HOME}/.claude/herdr-quota"
MANIFEST="${DATA}/.herdr-qq-installed"
FLOW_APP="${DATA}/flow-app"   # 拉下来的 Flow 程序；它的队列和作品在 ${DATA}/flow，不删
KEYS_ADDED="${DATA}/.herdr-qq-keys-added.json"
REMOVED="${HOME}/.herdr-qq-backup/${TS}-uninstalled"
_i=1; while [ -e "$REMOVED" ]; do _i=$((_i+1)); REMOVED="${HOME}/.herdr-qq-backup/${TS}-${_i}-uninstalled"; done
CFG_SRC="${REPO}/herdr-config"
LAYOUT_NAME="hualun"

ASSUME_YES=0; RESTORE=0
while [ $# -gt 0 ]; do
  case "$1" in
    -y|--yes) ASSUME_YES=1 ;;
    --restore) RESTORE=1 ;;
    -h|--help) sed -n '2,6p' "$0"; exit 0 ;;
    *) echo "不认识的参数：${1}" >&2; exit 2 ;;
  esac
  shift
done
say()  { printf '%s\n' "$*"; }
warn() { printf '⚠️  %s\n' "$*" >&2; }

# 仓库里的汉化插件（zh-* 和 toast-edited）：只认仓库里现有的这几个名字，用户自己别的 zh-* 不碰
EXTRA_MODS=" "
for src in "${REPO}"/mods/zh-* "${REPO}"/mods/toast-edited; do [ -d "$src" ] && EXTRA_MODS="${EXTRA_MODS}$(basename "$src") "; done
# 仓库里现有的命令、布局、主题文件名（只允许移除这些名字，防止记录被改坏后挪走别的东西）
BIN_NAMES=" herdr-ctx-line hualun-flow "   # 旧版本装过、现在仓库里已删掉的命令也认
for src in "${REPO}"/bin/*; do [ -f "$src" ] && BIN_NAMES="${BIN_NAMES}$(basename "$src") "; done
LAYOUT_NAMES=" "
for src in "${CFG_SRC}"/layouts/*; do [ -f "$src" ] && LAYOUT_NAMES="${LAYOUT_NAMES}$(basename "$src") "; done
THEME_NAMES=" "
for src in "${CFG_SRC}"/themes/*; do [ -f "$src" ] && THEME_NAMES="${THEME_NAMES}$(basename "$src") "; done
# Skill 里的文件（相对 skills 目录，如 hualun-qq-friends/scripts/check_bots.py）；旧版总控装过的也认
SKILL_FILES=" hualun-dispatcher/SKILL.md hualun-dispatcher/方法库.md hualun-dispatcher/提示词模板.md "
for sk in $SKILL_NAMES; do
  [ -d "${REPO}/skills/${sk}" ] || continue
  while IFS= read -r src; do SKILL_FILES="${SKILL_FILES}${src#"${REPO}/skills/"} "; done \
    < <(find "${REPO}/skills/${sk}" -type f ! -name .DS_Store ! -path '*/__pycache__/*')
done

# 严格检查：上一级目录必须正好是这几个安装目录之一，名字必须是我们的
# （按字符串比 dirname，带 .. 或多级的路径都对不上；名字里不能有空格以外的怪字符）
allowed() {
  local t="$1" d b
  d="$(dirname "$t")"; b="$(basename "$t")"
  case "$b" in ''|.|..|*/*) return 1 ;; esac
  case "$t" in *"/../"*|*"/./"*|*/..|*/.) return 1 ;; esac
  if [ "$d" = "$MODS_DST" ]; then
    case "$b" in hualun-*) return 0 ;; esac
    case "$EXTRA_MODS" in *" ${b} "*) return 0 ;; esac
  elif [ "$d" = "$BIN_DST" ]; then
    case "$BIN_NAMES" in *" ${b} "*) return 0 ;; esac
    if [ "$IS_WIN" = 1 ]; then win_allow_installed_command "$b"; return; fi
  elif [ "$d" = "$LAYOUTS_DST" ]; then
    case "$LAYOUT_NAMES" in *" ${b} "*) return 0 ;; esac
  elif [ "$d" = "$THEMES_DST" ]; then
    case "$THEME_NAMES" in *" ${b} "*) return 0 ;; esac
  elif [ "$t" = "$PLUGIN_DST" ] || [ "$t" = "$FLOW_APP" ]; then
    return 0
  elif [ "$t" = "${AGY_SKILLS}/hualun-flow" ]; then
    [ -L "$t" ] && return 1            # 软链接是用户自己接的版本，不碰
    return 0
  else
    case "$t" in "${SKILLS_ROOT}/"*) ;; *) return 1 ;; esac
    [ -L "$d" ] && return 1            # Skill 目录是软链接（用户自己接的版本），不碰
    [ "$(dirname "$d")" != "$SKILLS_ROOT" ] && [ -L "$(dirname "$d")" ] && return 1
    case "$SKILL_FILES" in *" ${t#"${SKILLS_ROOT}/"} "*) return 0 ;; esac
  fi
  return 1
}

# 要移除的路径：安装记录 + 仓库里现有的名字（两者取并集，记录丢了也能卸）
TARGETS=()
if [ -f "$MANIFEST" ]; then
  while IFS= read -r line; do
    case "$line" in ''|'#'*) continue ;; esac
    TARGETS+=("$line")
  done < "$MANIFEST"
fi
for src in "${REPO}"/mods/hualun-*; do [ -d "$src" ] && TARGETS+=("${MODS_DST}/$(basename "$src")"); done
for b in $EXTRA_MODS;   do TARGETS+=("${MODS_DST}/${b}"); done
for b in $BIN_NAMES;    do TARGETS+=("${BIN_DST}/${b}"); done
for b in $LAYOUT_NAMES; do TARGETS+=("${LAYOUTS_DST}/${b}"); done
for b in $THEME_NAMES;  do TARGETS+=("${THEMES_DST}/${b}"); done
TARGETS+=("${AGY_SKILLS}/hualun-flow" "$FLOW_APP")
# 进度条插件只在安装记录里有时才挪（同一个位置也可能是你自己装的 plan-progress）

ORIG_BACKUP="none"; PREV_LAYOUT=""
if [ -f "$MANIFEST" ]; then
  ORIG_BACKUP="$(sed -n 's/^# backup=//p' "$MANIFEST" | head -1)"
  PREV_LAYOUT="$(sed -n 's/^# prev_layout=//p' "$MANIFEST" | head -1)"
fi
[ -n "$ORIG_BACKUP" ] || ORIG_BACKUP="none"
{ [ -z "$PREV_LAYOUT" ] || [ "$PREV_LAYOUT" = "$LAYOUT_NAME" ]; } && PREV_LAYOUT="main"
# 恢复用的备份目录也要在 ~/.herdr-qq-backup 下面，记录被改坏时不从别处拷东西
case "$ORIG_BACKUP" in "${HOME}/.herdr-qq-backup/"*) ;; *) ORIG_BACKUP="none" ;; esac

# ---------- 1. 先切回原来的布局，再挪走布局文件 ----------
switch_layout() {  # switch_layout <布局名>
  local name="$1" ha=""
  ha="$(command -v herdr-app 2>/dev/null || true)"
  [ -n "$ha" ] || { [ -x "${BIN_DST}/herdr-app" ] && ha="${BIN_DST}/herdr-app"; }
  if [ -S "${HERDR_DIR}/herdr-app.sock" ] && [ -n "$ha" ]; then
    if "$ha" do layout.switch "{\"name\":\"${name}\"}" >/dev/null 2>&1; then
      say "  已切回「${name}」布局"; return 0
    fi
  fi
  [ -f "$SHARED_FILE" ] || return 0
  python3 - "$SHARED_FILE" "$name" "$LAYOUT_NAME" <<'PY' || true
import json, os, sys
p, name, ours = sys.argv[1:4]
try:
    d = json.load(open(p, encoding="utf-8"))
except Exception:
    sys.exit(0)
if isinstance(d, dict) and d.get("layout") == ours:
    d["layout"] = name
    p = os.path.realpath(p)
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False)
    os.replace(tmp, p)
    print(f"  下次打开 Herdr 用「{name}」布局")
PY
}
say "== 切回原来的布局 =="
PREV_FILE_OK=1
[ "$PREV_LAYOUT" = "main" ] || [ -f "${LAYOUTS_DST}/${PREV_LAYOUT}.json" ] || PREV_FILE_OK=0
[ "$PREV_FILE_OK" = 1 ] || PREV_LAYOUT="main"
switch_layout "$PREV_LAYOUT"

# ---------- 2. 移除插件、命令、布局、主题 ----------
say "== 移除插件、命令和界面文件（挪到 ${REMOVED}，不直接删）=="
n=0
while IFS= read -r t; do
  [ -n "$t" ] || continue
  allowed "$t" || { case "$t" in "${HERDR_DIR}"/*|"${BIN_DST}"/*|"${SKILLS_ROOT}"/*|"${AGY_SKILLS}"/*) warn "安装记录里有一行不在允许范围，跳过：${t}" ;; esac; continue; }
  [ -e "$t" ] || [ -L "$t" ] || continue
  sub="$(basename "$(dirname "$t")")"   # mods / bin / layouts / themes
  case "$t" in "${SKILLS_ROOT}/"*) sub="skills/$(dirname "${t#"${SKILLS_ROOT}/"}")" ;; "$PLUGIN_DST") sub="claude-mods" ;; "${AGY_SKILLS}/"*) sub="agy-skills" ;; "$FLOW_APP") sub="data" ;; esac
  mkdir -p "${REMOVED}/${sub}"
  mv "$t" "${REMOVED}/${sub}/"
  say "  移除 ${t}"
  n=$((n+1))
done < <(printf '%s\n' "${TARGETS[@]}" | sort -u)
[ "$n" -gt 0 ] || say "  没找到已安装的文件"
rmdir "${HOME}/.claude/mods" 2>/dev/null || true   # 装插件时建的空目录收掉（里面还有别的就不动）

# ---------- 3. 撤回合并进 keys.json 的快捷键（只撤值没被改过的） ----------
if [ -f "$KEYS_ADDED" ] && [ -f "$KEYS_FILE" ]; then
  mkdir -p "${REMOVED}/herdr-app"
  cp -p "$KEYS_FILE" "${REMOVED}/herdr-app/keys.json"
  python3 - "$KEYS_FILE" "$KEYS_ADDED" <<'PY' || warn "快捷键撤回失败（keys.json 可能格式不对），没改动它。"
import json, os, sys
kp, rp = sys.argv[1:3]
keys = json.load(open(kp, encoding="utf-8"))
rec = json.load(open(rp, encoding="utf-8"))
n = 0
replaced = rec.get("replaced") or {}
for sec, binds in (rec.get("added") or {}).items():
    cur = keys.get(sec)
    if not isinstance(cur, dict):
        continue
    for k, v in binds.items():
        if cur.get(k) == v:
            old = (replaced.get(sec) or {}).get(k)
            if old is not None:
                cur[k] = old  # 还原成安装前的 Herdr 默认绑定
            else:
                del cur[k]
            n += 1
for sec in rec.get("new_sections") or []:
    if keys.get(sec) == {}:
        del keys[sec]
kp = os.path.realpath(kp)  # 软链接写到真文件上
tmp = kp + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(keys, f, ensure_ascii=False, indent=2)
    f.write("\n")
os.replace(tmp, kp)
print(f"  撤回快捷键 {n} 个")
PY
fi
rm -f "$KEYS_ADDED" "$MANIFEST"

# ---------- 3.3 删掉 rc 文件（~/.zshrc 等）里「重启后自动接回」那一段，文件其余部分逐字不动 ----------
if [ -f "${DATA}/.herdr-qq-shell-rc.json" ]; then
  python3 "${REPO}/scripts/shell_rc.py" uninstall "${DATA}/.herdr-qq-shell-rc.json" \
    || warn "删 rc 文件里自动接回那段没成功；可以自己打开 ~/.zshrc，删掉「# >>> herdr-qq auto-resume >>>」到「# <<< herdr-qq auto-resume <<<」之间（含这两行）。"
fi

# ---------- 3.35 撤回放开的 Agent 权限和自动信任的文件夹（比状态栏那步先撤：安装时它后做） ----------
if [ -f "${DATA}/.herdr-qq-perms.json" ]; then
  python3 "${REPO}/bin/herdr-trust" --undo || warn "撤回 Agent 权限没成功（记录留着，修好设置文件后再卸一次）。"
fi

# ---------- 3.4 撤回接进 Claude Code 的状态栏、会话钩子和进度条插件（只撤安装时加的；和安装前一样就逐字放回原文件） ----------
# 先于下面撤网关：安装前抄的原文件里可能已经有网关配置，要先比对再动网关
for pair in "${HOME}/.claude|${DATA}/.herdr-qq-cc-settings.json" "${HOME}/.claude-deepseek|${DATA}/.herdr-qq-cc-settings-deepseek.json" \
            "${HOME}/.gemini/antigravity-cli|${DATA}/.herdr-qq-cc-settings-agy.json"; do
  d="${pair%%|*}"; r="${pair#*|}"
  [ -f "$r" ] || continue
  python3 "${REPO}/scripts/cc_settings.py" uninstall "${d}/settings.json" "$r" \
    || warn "撤回 ${d}/settings.json 里的状态栏和会话钩子没成功，没改动它（记录留着，修好后再卸一次）。"
done

# ---------- 3.5 撤回写进 Claude Code 的 API 网关配置（DeepSeek 或 --gateway 接的） ----------
# 只撤安装脚本写的那两个键；用户自己配的别的网关一律不碰
if [ -f "$CC_SETTINGS" ] && [ -f "${DATA}/.herdr-qq-gateway" ]; then
  mkdir -p "${REMOVED}/claude"
  cp -p "$CC_SETTINGS" "${REMOVED}/claude/settings.json"
  python3 - "$CC_SETTINGS" "${DATA}/.herdr-qq-gateway" <<'PY' || { GW_FAIL=1; warn "撤回 API 网关配置失败，没改动它（记录留着，修好文件后再卸一次就行）。"; }
import json, os, sys
p = sys.argv[1]
try:
    d = json.load(open(p, encoding="utf-8"))
except Exception:
    sys.exit(1)
env = d.get("env") if isinstance(d, dict) else None
# 只认安装脚本记下的那个网关：没有这份记录，说明 Key 是用户自己配的（哪怕也是 DeepSeek），一律不碰
try:
    mine = {open(sys.argv[2], encoding="utf-8").read().strip()} - {""}
except Exception:
    sys.exit(0)
if not mine:
    sys.exit(0)
if not isinstance(env, dict) or env.get("ANTHROPIC_BASE_URL") not in mine:
    sys.exit(0)          # 不是安装脚本写的，不动
env.pop("ANTHROPIC_BASE_URL", None)
env.pop("ANTHROPIC_AUTH_TOKEN", None)
if not env:
    d.pop("env", None)
if not d:
    os.remove(p)         # 这个文件本来就是安装脚本建的，删空了就整个删掉
    print("  已撤回 API 网关配置（文件是安装时新建的，已删除）")
    sys.exit(0)
p = os.path.realpath(p)  # 软链接写到真文件上
tmp = p + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(d, f, ensure_ascii=False, indent=2)
    f.write("\n")
os.chmod(tmp, os.stat(p).st_mode & 0o777)   # 保持原来的权限（原来是 600 就还是 600）
os.replace(tmp, p)
print("  已撤回 API 网关配置")
PY
fi
[ "${GW_FAIL:-0}" = 1 ] || rm -f "${DATA}/.herdr-qq-gateway" "${DATA}/.herdr-qq-gateway-name"
for sk in $SKILL_NAMES; do   # 挪空了的 Skill 目录收掉（软链接和还有别的文件的不动）
  [ -L "${SKILLS_ROOT}/${sk}" ] && continue
  # 跑脚本时 Python 可能留下 __pycache__，不挪走目录就删不掉；一样挪进备份，不直接删
  if [ -d "${SKILLS_ROOT}/${sk}" ]; then
    while IFS= read -r pc; do
      [ -n "$pc" ] || continue
      rel="${pc#"${SKILLS_ROOT}/"}"
      mkdir -p "${REMOVED}/skills/$(dirname "$rel")"
      mv "$pc" "${REMOVED}/skills/$(dirname "$rel")/" && say "  移除 ${pc}"
    done < <(find "${SKILLS_ROOT}/${sk}" -type d -name __pycache__ -prune 2>/dev/null)
    find "${SKILLS_ROOT}/${sk}" -name .DS_Store -type f -delete 2>/dev/null || true
  fi
  for sub in scripts references; do [ -d "${SKILLS_ROOT}/${sk}/${sub}" ] && rmdir "${SKILLS_ROOT}/${sk}/${sub}" 2>/dev/null || true; done
  [ -d "${SKILLS_ROOT}/${sk}" ] && rmdir "${SKILLS_ROOT}/${sk}" 2>/dev/null || true
done

# ---------- 4. 恢复安装前的旧版本 ----------
if [ "$ORIG_BACKUP" != "none" ] && [ -d "$ORIG_BACKUP" ]; then
  HAS_OLD=0
  for s in mods bin layouts themes skills agy-skills; do [ -d "${ORIG_BACKUP}/${s}" ] && HAS_OLD=1; done
  if [ "$HAS_OLD" = 1 ] && [ "$RESTORE" = 0 ] && [ "$ASSUME_YES" = 0 ]; then
    printf '发现安装前的旧版本备份（%s），要恢复吗？[y/N] ' "$ORIG_BACKUP"
    IFS= read -r a || a=""
    case "$a" in y|Y|yes) RESTORE=1 ;; esac
  fi
  if [ "$RESTORE" = 1 ]; then
    [ -d "${ORIG_BACKUP}/mods" ]    && { mkdir -p "$MODS_DST";    cp -Rp "${ORIG_BACKUP}/mods/."    "${MODS_DST}/";    say "  已恢复旧插件"; }
    [ -d "${ORIG_BACKUP}/bin" ]     && { mkdir -p "$BIN_DST";     cp -Rp "${ORIG_BACKUP}/bin/."     "${BIN_DST}/";     say "  已恢复旧命令"; }
    [ -d "${ORIG_BACKUP}/layouts" ] && { mkdir -p "$LAYOUTS_DST"; cp -Rp "${ORIG_BACKUP}/layouts/." "${LAYOUTS_DST}/"; say "  已恢复旧布局"; }
    [ -d "${ORIG_BACKUP}/themes" ]  && { mkdir -p "$THEMES_DST";  cp -Rp "${ORIG_BACKUP}/themes/."  "${THEMES_DST}/";  say "  已恢复旧主题"; }
    [ -d "${ORIG_BACKUP}/skills" ]  && { mkdir -p "$SKILLS_ROOT";  cp -Rp "${ORIG_BACKUP}/skills/."  "${SKILLS_ROOT}/";  say "  已恢复你原来的同名 Skill"; }
    [ -d "${ORIG_BACKUP}/agy-skills" ] && { mkdir -p "$AGY_SKILLS"; cp -Rp "${ORIG_BACKUP}/agy-skills/." "${AGY_SKILLS}/"; say "  已恢复你原来的同名 Gemini Skill"; }
    [ "$HAS_OLD" = 1 ] || say "  备份里没有旧插件/命令/布局/Skill，不用恢复"
  elif [ "$HAS_OLD" = 1 ]; then
    say "  你装之前原有的同名插件/命令/Skill 备份在 ${ORIG_BACKUP}，想拿回来就运行 ./uninstall.sh --restore"
  fi
elif [ "$RESTORE" = 1 ]; then
  say "  没有安装前的备份可恢复"
fi

# ---------- 4.5 安装脚本写的 deepseek-code Key（并存模式）：挪进备份，不直接删 ----------
if [ -f "${DATA}/.herdr-qq-dskey" ]; then
  if [ -f "${HOME}/.claude-deepseek/deepseek-key" ]; then
    mkdir -p "${REMOVED}/claude-deepseek"
    mv "${HOME}/.claude-deepseek/deepseek-key" "${REMOVED}/claude-deepseek/" && chmod 600 "${REMOVED}/claude-deepseek/deepseek-key"
    say "  撤掉安装时写的 DeepSeek Key（~/.claude-deepseek/deepseek-key，挪到 ${REMOVED}/claude-deepseek/，权限 600）"
  fi
  rm -f "${DATA}/.herdr-qq-dskey"
fi

# ---------- 5. 安装时帮装的软件：不删（已经是你的软件了），只告诉你怎么删 ----------
HELPED_FILE="${DATA}/.herdr-qq-helped"
if [ -s "$HELPED_FILE" ]; then
  say ""
  say "== 这些是安装时帮你装的，没有删（已经是你自己的软件了）。要删的话这样删 =="
  python3 "${REPO}/scripts/install_manifest.py" helped "$DATA" || cat "$HELPED_FILE"
  rm -f "$HELPED_FILE"
fi

# ---------- 6. 安装清单挪进备份；指针文件和数据文件夹一样留着（重装自动用回这个位置） ----------
if [ -f "${DATA}/安装清单.md" ]; then
  mkdir -p "${REMOVED}/data"
  mv "${DATA}/安装清单.md" "${REMOVED}/data/"
fi

say ""
say "✅ 卸载完成。你的数据（好友、模型、记忆本）还在 ${DATA}，没动；彻底不要了再自己删。"
if [ -f "$POINTER" ]; then
  say "数据和指针都留着，重装会自动用回这个位置；想彻底删就删掉 ${DATA} 和 ${POINTER}"
fi
[ ! -d "${DATA}/flow" ] || say "Flow 出图出视频的队列和作品在 ${DATA}/flow（outputs/ 里是生成的图片视频），没删。"
[ ! -d "${DATA}/tools" ] || say "帮你装的 Node.js 和用它装的 AI 工具在 ${DATA}/tools，也没删（删法见上面）。"
[ -d "$REMOVED" ] && say "移除的文件在 ${REMOVED}，确认不要了可以自己删掉。"
say "完全退出并重新打开 Herdr 生效。"
