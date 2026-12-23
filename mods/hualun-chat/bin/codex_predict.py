"""按需使用 Codex 的预测配置与 thread/sample。只返回建议，不启动新一轮。"""
import json
import os
from pathlib import Path
import random
import select
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request

import talk

HOME = Path.home()
CODEX = HOME / ".codex"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def official_config(owner):
    # 仅复用本机文件登录态。固定 HTTPS 目标，不跟随跳转，不打印或落盘响应。
    auth = json.loads((CODEX / "auth.json").read_bytes()).get("tokens") or {}
    if not owner or owner != auth.get("account_id"):
        raise ValueError()
    req = urllib.request.Request("https://chatgpt.com/backend-api/wham/predictions/config",
        headers={"Authorization": "Bearer " + auth["access_token"],
                 "ChatGPT-Account-ID": auth.get("account_id", ""), "Accept": "application/json"})
    with urllib.request.build_opener(NoRedirect).open(req, timeout=7) as res:
        if res.status != 200 or res.headers.get_content_type() != "application/json":
            raise ValueError()
        return json.load(res)


def prediction_prompt(config):
    schema_prompt = (config.get("prompt_with_schema") or "").strip()
    if schema_prompt:
        return schema_prompt
    schema = {"type": "object", "properties": {"suggestion": {"anyOf": [
        {"type": "string"}, {"type": "null"}]}}, "required": ["suggestion"], "additionalProperties": False}
    if not config.get("prompt"):
        raise ValueError()
    return config["prompt"] + "\n\nReturn only JSON matching this schema: " + json.dumps(schema, separators=(",", ":")) + "."


def rpc(proc, deadline, number, method, **params):
    message = {"method": method, "params": params}
    if number:
        message["id"] = number
    proc.stdin.write((json.dumps(message) + "\n").encode())
    proc.stdin.flush()
    if not number:
        return
    while time.monotonic() < deadline:
        if not select.select([proc.stdout], [], [], max(0, deadline - time.monotonic()))[0]:
            break
        line = proc.stdout.readline()
        if not line:
            break
        obj = json.loads(line)
        if obj.get("id") == number and "method" not in obj:
            return obj["result"]
    raise TimeoutError()


def sample(proc, snapshot, sid, tid, model, config, current, trigger="catch_up"):
    end = time.monotonic() + 35
    rpc(proc, end, 1, "initialize", clientInfo={"name": "herdr_chat", "version": "1"},
        capabilities={"experimentalApi": True})
    rpc(proc, end, None, "initialized")
    res = rpc(proc, end, 2, "thread/resume", threadId=sid, path=str(snapshot),
              model=model, sandbox="read-only", approvalPolicy="never", cwd=str(snapshot.parent))
    thread = res["thread"]
    last = thread["turns"][-1]
    if (thread["id"] != sid or last["id"] != tid or last["status"] != "completed"
            or res["modelProvider"] != "openai" or res["model"] != model or not current()):
        return None
    args = dict(threadId=sid, expectedTurnId=tid, prompt=prediction_prompt(config),
                threadSource="composer_predictions", turnTrigger="composer_predictions", disableMcp=True,
                responsesapiClientMetadata={"prediction_source_thread_id": sid,
                    "prediction_source_turn_id": tid, "prediction_trigger": trigger})
    if config.get("prediction_model"):
        args["model"] = config["prediction_model"]
    if config.get("prediction_reasoning_effort"):
        args["effort"] = config["prediction_reasoning_effort"]
    out = rpc(proc, end, 3, "thread/sample", **args)
    if out.get("sourceTurnId") != tid or not current() or not out.get("text"):
        return None
    suggestion = json.loads(out["text"]).get("suggestion")
    if not isinstance(suggestion, str):
        return None
    suggestion = suggestion.strip()
    if not suggestion or len(suggestion) > 500 or suggestion.startswith(("/", "@")) or not suggestion.isprintable():
        return None
    return suggestion


def isolated_sample(source, sid, tid, model, config, current, trigger):
    exe = HOME / ".local/bin/codex"
    if not exe.is_file():
        exe = next(path for path in (Path("/opt/homebrew/bin/codex"), Path("/usr/local/bin/codex")) if path.is_file())
    # 在独立目录恢复只读快照，原会话仍由 Herdr 的 CLI 管理。
    with tempfile.TemporaryDirectory(prefix="herdr-predict-") as tmp:
        root = Path(tmp)
        (root / "auth.json").symlink_to(CODEX / "auth.json")
        if (CODEX / "models_cache.json").is_file():
            shutil.copyfile(CODEX / "models_cache.json", root / "models_cache.json")
        snapshot = root / source.relative_to(CODEX)
        snapshot.parent.mkdir(parents=True)
        shutil.copyfile(source, snapshot)
        if not current():
            return None
        env = {"PATH": os.environ["PATH"], "HOME": tmp, "CODEX_HOME": tmp}
        with subprocess.Popen([str(exe), "app-server", "--listen", "stdio://"], env=env, cwd=tmp,
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=0) as proc:
            try:
                return sample(proc, snapshot, sid, tid, model, config, current, trigger)
            finally:
                proc.stdin.close()
                try:
                    proc.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    proc.kill()


def predict(pid, sid, tid, tagged_pid, trigger):
    if trigger not in ("live", "catch_up"):
        return {}
    if not pid.isdigit() or not all(talk.UUID_RE.fullmatch(x) for x in (sid, tid)):
        return {}
    source = Path(talk.codex_file_by_id(sid))
    if (not source.is_file() or source.suffix != ".jsonl" or source.resolve() != source or
            not str(source).startswith(str(CODEX / "sessions") + "/")):
        return {}
    stamp = source.stat().st_mtime_ns
    account_stamp = (CODEX / "auth.json").stat().st_mtime_ns

    def current():
        return (source.stat().st_mtime_ns == stamp and (CODEX / "auth.json").stat().st_mtime_ns == account_stamp and
                talk.codex_target(pid, sid=sid, tagged_pid=tagged_pid).get("ready"))

    if not current():
        return {}
    data = talk.run_codex(0, "", exact_file=str(source))
    if data.get("predictionSource") != [sid, tid]:
        return {}
    model = data["model"]
    meta = talk._codex_meta(str(source))
    config = official_config(meta.get("creator_account_id"))
    if (config.get("is_enabled") is not True or model in config.get("unsupported_models", [])
            or random.random() >= config.get(trigger + "_sample_rate", 1)):
        return {"text": None}
    return {"text": isolated_sample(source, sid, tid, model, config, current, trigger)}


if __name__ == "__main__":
    try:
        print(json.dumps(predict(*sys.argv[1:]), ensure_ascii=False))
    except Exception:
        print("{}")
