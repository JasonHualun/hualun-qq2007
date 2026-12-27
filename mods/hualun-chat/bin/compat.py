"""Herdr 版本检查与本机兼容维护。只记录版本、任务状态和执行者。"""
import fcntl
import time
from datetime import datetime
from pathlib import Path
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys

sys.dont_write_bytecode = True
import talk


def output(*args):
    result = subprocess.run(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, text=True, timeout=5, cwd=os.path.expanduser("~"))
    if result.returncode:
        raise ValueError("command failed")
    return result.stdout


def probe(name, binary):
    issues = []
    help_text = output(binary, "--help")
    def require(label, *flags):
        if not all(re.search(r"(?<![\w-])" + re.escape(flag) + r"(?![\w-])", help_text) for flag in flags):
            issues.append(label)

    require("启动模型", "--model")
    if name == "Codex":
        require("授权选项", "--ask-for-approval")
        if "[SESSION_ID]" not in output(binary, "resume", "--help"):
            issues.append("恢复会话")
        sample = dict(call_id="check", arguments=json.dumps({"questions":[{"title":"Q","options":["a","b"]}]}))
        if not talk.codex_question(sample):
            issues.append("拍板解析")
        menu = "Archive this session?\nThis will remove it from Side chats.\n1. No, don't archive\n› 2. Yes, archive\nenter select · esc back"
        if talk.codex_side_screen(menu) != "archive-yes":
            issues.append("旁问归档解析")
    elif name == "Claude":
        require("恢复会话", "--resume", "--session-id")
        require("权限确认", "--permission-mode")
    else:
        require("恢复会话", "--resume", "--conversation")
        require("权限确认", "--mode")
        if os.path.isfile(talk.agy_db_path()):
            db = sqlite3.connect(f"file:{talk.agy_db_path()}?mode=ro", uri=True, timeout=2)
            try:
                cols = {r[1] for r in db.execute("pragma table_info(conversation_summaries)")}
                if not {"conversation_id","parent_conversation_id","title"} <= cols:
                    issues.append("聊天记录索引")
            finally:
                db.close()
    return issues


def check(previous, observed=None, paused=()):
    versions, notices = {}, []
    for name, cli in (("Codex","codex"),("Claude","claude"),("Gemini","agy")):
        old = previous.get(name)
        if cli in paused:
            if old:
                versions[name] = old
            continue
        binary = shutil.which(cli)
        if not binary and not old:
            continue
        if name == "Claude" and binary and os.path.isfile(binary + "-real"):
            binary += "-real"
        try:
            if not binary:
                raise ValueError()
            match = re.search(r"\b\d+\.\d+\.\d+(?:[-+][\w.-]+)?", output(binary, "--version"))
            if not match:
                raise ValueError()
            version = match[0]
            versions[name] = version
            if observed is not None:
                observed[name] = version
            if old == version:
                continue
            issues = probe(name, binary)
            if not all(option in output("hc", cmd, "--help") for cmd, option in
                       (("send","--if"),("read","--json"),("get","--json"))):
                issues.append("Herdr 消息收发")
            if issues:
                notices.append(f"{name} {version} 需检查{'、'.join(issues)}")
                versions[name] = old or ""
            elif old:
                notices.append(f"{name} {old} → {version}，基础检查通过，实际对话交互待验证")
        except (OSError, ValueError, sqlite3.Error, subprocess.SubprocessError):
            versions[name] = old or ""
            notices.append(f"{name} 版本或兼容检查未完成")
    return {"versions":versions, "notices":notices}


ROOT = Path(talk.HQ_DATA)
STATE = ROOT / "client-compat.json"
BIN = Path.home()/".local/bin"
SWITCH = str(BIN/"herdr-model-switch")
CLIENTS = {"codex":"codex","claude":"claude","gemini":"agy"}
RESULT = {"ok":"核验通过，无需修改","fixed":"已适配并验证","blocked":"适配受阻，请查看任务对话"}


def save(state):
    tmp = STATE.with_suffix(".tmp."+str(os.getpid()))
    with tmp.open("x",encoding="utf8") as f:
        json.dump(state,f,ensure_ascii=False)
    os.replace(tmp,STATE)


def stamp():
    return datetime.now(talk.BJ).strftime("%m-%d %H:%M")


def event(state, text):
    state["last"] = stamp()+" "+text
    state["history"] = (state.get("history",[])+[state["last"]])[-15:]


def route(source):
    target = output(SWITCH,"resolve",source).strip()
    if target not in CLIENTS or not shutil.which(CLIENTS[target]):
        raise ValueError("没有可用的兼容维护 Agent")
    return target


def launch(state, changes):
    source = state["agent"]
    target = route(source)
    repo = (BIN/"herdr-bg").resolve().parent.parent
    if not (repo/"mods/hualun-chat/bin/talk.py").is_file() or not (repo/".git").exists():
        raise ValueError("未定位维护源码")
    tag = str(time.time_ns())
    prompt = (
        f"Herdr 管家自动维护任务 {tag}。客户端变化：{changes}。用户已授权本机 Herdr 兼容检查、必要修复和验证。"
        "先读 README 和相关代码，查版本变化对收发、记录归属、恢复、拍板和追问的影响，检查相关命令与现有测试。"
        "只在有证据时修改本仓库相关适配及测试，保留其他未提交改动。通过针对性验证后仅同步这次修复到本机对应插件，"
        "核验生效，不覆盖本机独有修改。无问题不改。禁止操作真实聊天、发送测试消息、安装、付费、改权限或规则、"
        "推送、重启应用或再派活。受阻就报告。最后在本对话用中文说明变化、验证与限制，并执行以下命令回报管家，"
        "无需修改用 ok，已修复并验证用 fixed，受阻用 blocked。用其中一个值替换 RESULT："
        f"python3 -B ~/.config/herdr-app/mods/hualun-chat/bin/compat.py finish {tag} RESULT"
    )
    args = [SWITCH,"run","--bg","--json","--no-parent","--no-notify","--cwd",str(repo),
            "--name","compat-"+tag,"--label","qq.nick=客户端升级适配","--label","compat.run="+tag,
            "--",CLIENTS[source],"-i" if source=="gemini" else "--",prompt]
    # 先落盘再派活，进程中断或回执丢失时不重复派发。
    state["active"] = dict(tag=tag, started=time.time(), agent=target, changes=changes)
    state["pending"] = {}
    event(state, f"{target} 正在核验 {changes}")
    save(state)
    try:
        result = subprocess.run(args,capture_output=True,text=True,timeout=18)
        data = json.loads(result.stdout)
        addr = data.get("address","")
        if result.returncode or not re.fullmatch("t[a-z0-9]+",addr):
            raise ValueError()
        state["active"]["addr"] = addr
    except (OSError,ValueError,AttributeError,subprocess.SubprocessError):
        event(state,"派活回执未确认，请核对客户端升级适配对话，未重复派发")
    save(state)


def tick(state):
    if state.get("active"):
        run = state["active"]
        if time.time()-run["started"]>3600:
            terminals = json.loads(output("hc","ls","--json"))["terminals"]
            if run.get("addr") and not any(t["address"] == run["addr"] and t["state"] == "live" for t in terminals):
                event(state,run["agent"]+" 任务已退出，未收到验证结果")
                state.pop("active")
                return
        if time.time()-run["started"]>3600 and not run.get("warned"):
            run["warned"] = True
            event(state,"适配超过一小时未回报，请核对任务对话")
        return
    observed = {}
    routes = json.loads(output(SWITCH,"status"))["routes"]
    result = check(state.get("versions",{}),observed,[CLIENTS[k] for k in routes if k in CLIENTS])
    prior = state.setdefault("observed",{})
    pending = state.setdefault("pending",{})
    for name, version in observed.items():
        old = prior.get(name)
        if old and old != version:
            pending[name] = f"{name} {old} → {version}"
        prior[name] = version
    state["versions"] = result["versions"]
    state["checked"] = stamp()
    state["issues"] = [n for n in result["notices"] if "基础检查通过" not in n]
    if not state["enabled"]:
        return
    if pending:
        try:
            launch(state, "、".join(pending.values()))
        except (OSError,ValueError,subprocess.SubprocessError):
            event(state,"无法启动维护 Agent，请核对管家选择和源码目录")
    elif not state.get("last"):
        event(state,"已建立版本基线")


def main(args):
    with (ROOT/".client-compat.lock").open("a") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        state = json.loads(STATE.read_text()) if STATE.exists() else dict(agent="codex",enabled=False)
        if args == ["tick"]:
            if state["enabled"] or state.get("active") or not state.get("checked"):
                tick(state)
        elif len(args)==2 and args[0]=="select" and args[1] in CLIENTS:
            route(args[1])
            state["agent"] = args[1]
        elif args in (["pause"],["resume"]):
            state["enabled"] = args==["resume"]
        elif len(args)==3 and args[0]=="finish" and args[2] in RESULT:
            run = state.get("active") or {}
            addr = os.environ.get("HC_TERMINAL_ID","")
            if not addr or run.get("tag")!=args[1] or (run.get("addr") and run["addr"]!=addr):
                raise ValueError("回报不属于当前任务")
            if json.loads(output("hc","get",addr,"--json"))["labels"].get("compat.run")!=args[1]:
                raise ValueError("任务标记已变化")
            event(state,run["agent"]+" "+run["changes"]+" "+RESULT[args[2]])
            state.pop("active")
        else:
            raise ValueError("未知操作")
        save(state)
        return state


if __name__ == "__main__":
    args = sys.argv[1:]
    if not args or args[0].startswith("{"):
        print(json.dumps(check(json.loads(args[0]) if args else {}),ensure_ascii=False))
    else:
        print(json.dumps(main(args),ensure_ascii=False))
