"""每日本机备份：把 Hualun QQ2007 数据文件夹里的个人数据（好友名单、记忆本、人设等）每天复制一份到本机，不上传任何地方。

hualun-agents 每 6 小时调一次；当天已经有就跳过。设置读 <数据文件夹>/personal.json 的 backup 段（都可省）：
  enabled  是否备份，默认 true
  dir      备份放哪，默认 ~/Backups/hualun-qq2007（支持 ~/ 开头；不能是 /、家目录、数据文件夹或它里面）
  keep     留最近几份，默认 30（1–365）
  timezone 按哪个时区算「今天」，比如 Asia/Shanghai；不填用本机时间
只备份白名单里的文件，不碰密钥、安装记录和别的东西；清旧备份只动名字是「年-月-日」的文件夹，移进废纸篓不直接删。
退出码：0 成功或今天已备份或已关闭；2 设置有问题。
"""
import json
import os
import re
import shutil
import subprocess
import sys
from datetime import datetime

FILES = ["friends.json", "models.json", "quick-commands.json", "profile.json", "me.json", "personal.json",
         "sleep.json", "sleep-archive.json"]
DIRS = ["bots", "teams", "personas"]
DAY_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
HOME = os.path.expanduser("~")


def _hq_data():
    """Hualun QQ2007 的数据文件夹：先看指针 ~/.config/herdr-app/hualun-qq2007.json 里的 dataDir，没有就用旧位置 ~/.claude/herdr-quota。"""
    try:
        with open(os.path.join(HOME, ".config", "herdr-app", "hualun-qq2007.json"), encoding="utf-8") as fh:
            d = json.load(fh).get("dataDir")
        if isinstance(d, str) and d.startswith("~/"):
            d = HOME + d[1:]
        if isinstance(d, str) and os.path.isabs(d):
            return os.path.normpath(d)
    except Exception:
        pass
    return os.path.expanduser("~/.claude/herdr-quota")


def load_settings(data):
    try:
        with open(os.path.join(data, "personal.json"), encoding="utf-8") as fh:
            b = json.load(fh).get("backup") or {}
        return b if isinstance(b, dict) else {}
    except Exception:
        return {}


def today(tz):
    if isinstance(tz, str) and tz.strip():
        try:
            from zoneinfo import ZoneInfo
            return datetime.now(ZoneInfo(tz.strip())).strftime("%Y-%m-%d")
        except Exception:
            pass
    return datetime.now().strftime("%Y-%m-%d")


def resolve_dir(raw, data):
    d = raw if isinstance(raw, str) and raw.strip() else "~/Backups/hualun-qq2007"
    d = d.strip()
    if "\n" in d or "\r" in d:
        return None
    if d.startswith("~/"):
        d = HOME + d[1:]
    if not os.path.isabs(d):
        return None
    d = os.path.normpath(d)
    real = os.path.normcase(os.path.realpath(d))
    data_real = os.path.normcase(os.path.realpath(data))
    if real in (os.path.dirname(real), os.path.normcase(os.path.realpath(HOME)), data_real) or real.startswith(data_real + os.sep):
        return None
    return d


def to_trash(path):
    # 环境变量只给测试用：不走系统废纸篓命令，改放 $HOME/.Trash（测试时 HOME 是临时目录）
    if os.access("/usr/bin/trash", os.X_OK) and not os.environ.get("HUALUN_BACKUP_TEST_TRASH"):
        if subprocess.run(["/usr/bin/trash", path], capture_output=True).returncode == 0:
            return
    trash = os.path.join(HOME, ".Trash")
    os.makedirs(trash, exist_ok=True)
    dst = os.path.join(trash, os.path.basename(path))
    if os.path.exists(dst):
        dst += "-" + datetime.now().strftime("%H%M%S%f")
    shutil.move(path, dst)


def main():
    data = _hq_data()
    cfg = load_settings(data)
    if cfg.get("enabled") is False:
        print("每日备份已在个人设置里关掉")
        return 0
    dst_root = resolve_dir(cfg.get("dir"), data)
    if not dst_root:
        print("备份位置设置不对（不能是根目录、家目录、数据文件夹或它里面），这次不备份", file=sys.stderr)
        return 2
    keep = cfg.get("keep", 30)
    keep = keep if isinstance(keep, int) and not isinstance(keep, bool) and 1 <= keep <= 365 else 30
    if not os.path.isdir(data):
        print(f"数据文件夹不存在：{data}，这次不备份")
        return 0
    day = today(cfg.get("timezone"))
    final = os.path.join(dst_root, day)
    if os.path.isdir(final):
        print(f"今天已备份：{final}")
        return 0
    os.makedirs(dst_root, exist_ok=True)
    tmp = f"{final}.tmp-{os.getpid()}"
    os.makedirs(tmp)
    try:
        for f in FILES:
            src = os.path.join(data, f)
            if os.path.isfile(src):
                shutil.copy2(src, os.path.join(tmp, f))
        for d in DIRS:
            src = os.path.join(data, d)
            if os.path.isdir(src):
                shutil.copytree(src, os.path.join(tmp, d), symlinks=True, ignore=shutil.ignore_patterns(".DS_Store"))
        try:
            os.rename(tmp, final)
        except OSError:
            shutil.rmtree(tmp, ignore_errors=True)  # 别的进程同时备好了今天的
            print(f"今天已备份：{final}")
            return 0
    except Exception:
        shutil.rmtree(tmp, ignore_errors=True)
        raise
    days = sorted(x for x in os.listdir(dst_root) if DAY_RE.match(x) and os.path.isdir(os.path.join(dst_root, x)))
    for old in days[:max(0, len(days) - keep)]:
        to_trash(os.path.join(dst_root, old))
    print(f"已备份：{final}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
