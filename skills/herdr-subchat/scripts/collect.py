"""在主对话等一次，只取直属子对话中带有本轮标记的答复。"""
import argparse
import json
import os
import re
import subprocess


def hc(*args):
    proc = subprocess.run(["hc", *args, "--json"], capture_output=True,
                          timeout=135 if args[0] == "wait" else 12, check=True)
    data = json.loads(proc.stdout)
    if not isinstance(data, dict) or "error" in data:
        raise ValueError("hc")
    return data


def extract(text, tag):
    # 提示词中的内联示例不算结果。缺头尾或有多份同标记时交给主对话核对。
    lines = text.splitlines()
    def positions(prefix):
        pattern = re.compile(r"\s*[•●◦·✦⏺▸]?\s*" + prefix + re.escape(tag) + r"\s*")
        return [i for i, line in enumerate(lines) if pattern.fullmatch(line)]
    start, end = positions("回报-"), positions("完毕-")
    if len(start) != 1 or len(end) != 1 or end[0] <= start[0]:
        return ""
    return "\n".join(lines[start[0]+1:end[0]]).strip()


def collect(parent, addr, tag, run=hc):
    if (not re.fullmatch(r"t[A-Za-z0-9]+", addr) or not parent or parent == addr
            or not re.fullmatch(r"[A-Za-z0-9_-]{4,32}", tag)):
        return {"state": "mismatch"}

    def child():
        item = run("get", addr)
        if item.get("address") != addr or item.get("parent") != parent or not item.get("created_ms"):
            return None
        return item

    before = child()
    if not before:
        return {"state": "mismatch"}
    event = run("wait", addr, "--timeout", "120")
    if event.get("reason") in ("message", "timeout"):
        return {"state": event["reason"]}
    if event.get("terminal") != addr:
        return {"state": "mismatch"}
    if event.get("status") in ("blocked", "error"):
        return {"state": event["status"]}
    if event.get("reason") == "exit" or event.get("exit_code") is not None:
        return {"state": "exited"}
    turn = event.get("turn")
    if not event.get("ended") or event.get("status") not in ("done", "idle") or not turn:
        return {"state": "check"}

    def same_turn(item):
        return (item and item["created_ms"] == before["created_ms"]
                and item.get("state") == "live" and item.get("turn") == turn
                and (item.get("status") or {}).get("state") in ("idle", "done"))

    if not same_turn(child()):
        return {"state": "mismatch"}
    screen = run("read", addr, "--lines", "80")
    if not same_turn(child()):
        return {"state": "mismatch"}
    body = extract(screen.get("text") or "", tag)
    if not body or screen.get("complete") is not True:
        return {"state": "check"}
    return {"state": "result", "terminal": addr, "turn": turn, "tag": tag, "body": body}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("terminal")
    parser.add_argument("tag")
    args = parser.parse_args()
    try:
        result = collect(os.environ.get("HC_TERMINAL_ID"), args.terminal, args.tag)
    except (OSError, subprocess.SubprocessError, ValueError, TypeError, AttributeError):
        result = {"state": "unavailable"}
    print(json.dumps(result, ensure_ascii=False))
