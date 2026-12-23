"""One independent job on the requested CLI. Read task on stdin; only the manager may redirect it."""
import argparse
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile


def resolve(target):
    switch = Path.home() / ".local/bin/herdr-model-switch"
    try:
        result = subprocess.run([str(switch), "resolve", target], text=True,
                                capture_output=True, timeout=8, check=True)
    except (OSError, ValueError, subprocess.SubprocessError):
        raise SystemExit("无法核实管家模型开关，未派发") from None
    provider = result.stdout.strip()
    if provider not in ("claude", "codex", "gemini"):
        raise SystemExit("管家接替目标不支持极简模式，未派发")
    return provider


def dispatch(target, task, model="", read=False):
    source = "gemini" if target == "agy" else target
    if source not in ("claude", "codex", "gemini") or (read and source != "claude"):
        raise SystemExit("无法满足极简任务的模型或只读要求，未派发")
    target = resolve(source)
    if source != target:
        if read:
            raise SystemExit("原模型暂停，接替模型无法保留只读文件工具，未派发")
        print(f"管家已暂停 {source}，由 {target} 接替", file=sys.stderr)
        model = ""

    if target == "codex":
        # The nested CLI needs both a writable temporary directory and network.
        # Refuse before submitting so a permitted fallback cannot duplicate a job.
        if os.getenv("CODEX_SANDBOX_NETWORK_DISABLED") == "1":
            raise SystemExit("主对话沙箱禁网，Codex 极简任务未派发。请保留原权限，按 Skill 选择普通模式")
        try:
            tempfile.gettempdir()
        except OSError:
            raise SystemExit("主对话没有可写临时目录，Codex 极简任务未派发。请保留原权限，按 Skill 选择普通模式")
        # Reuse the chat's isolated, read-only invocation, without passing task text in argv.
        talk = Path.home() / ".config/herdr-app/mods/hualun-chat/bin/talk.py"
        ask = runpy.run_path(str(talk)).get("lite_codex")
        if not ask:
            raise SystemExit("请先更新 Herdr 聊天插件，未派发")
        result = ask(model, task)
        if not result.get("ok"):
            raise SystemExit(result.get("error", "Codex 执行失败"))
        return result["text"]

    env = {k:v for k,v in os.environ.items() if not k.startswith(("HC_", "CODEX_THREAD", "CODEX_SESSION", "CODEX_TOOL_CALL"))}
    with tempfile.TemporaryDirectory(prefix="herdr-job-") as tmp:
        cwd = tmp
        if target == "claude":
            tools = "Read,Grep,Glob" if read else ""
            args = ["claude", "-p", "--no-session-persistence", "--setting-sources", "",
                    "--strict-mcp-config", "--disable-slash-commands", "--tools", tools,
                    "--system-prompt", "只完成给定任务，简短回复结果，不再派活。"]
            if read:
                cwd = os.getcwd()
                args += ["--allowedTools", tools]
            if model:
                args += ["--model", model]
        else:
            agent = Path(tmp) / ".agents/agents/herdr-lite.md"
            agent.parent.mkdir(parents=True)
            agent.write_text("---\nname: herdr-lite\ndescription: One text task\ntools: []\nskills: []\n---\n只完成给定文字任务，不使用工具，不再派活。\n", encoding="utf-8")
            args = ["agy", "--agent", "herdr-lite", "--disable-slash-commands",
                    "--print-timeout", "100s", "--output-format", "json", "-p", task]
            if model:
                args += ["--model", model]
        proc = subprocess.run(args, cwd=cwd, env=env, input=task if target == "claude" else "", text=True,
                              capture_output=True, timeout=120)
        if proc.returncode:
            raise SystemExit(target + " 调用失败，请检查登录、额度和版本。未重试")
        if target == "gemini":
            data = json.loads(proc.stdout)
            return data.get("response", "") if str(data.get("status")).lower() in ("success", "completed", "ok") else ""
        return proc.stdout.strip()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("target", choices=["claude", "codex", "gemini", "agy"])
    parser.add_argument("--model", default="")
    parser.add_argument("--read", action="store_true", help="Claude only: Read, Grep, Glob")
    args = parser.parse_args()
    if args.read and args.target != "claude":
        parser.error("--read 仅适用于 Claude")
    task = sys.stdin.read().strip()
    if not task:
        parser.error("任务不能为空")
    try:
        answer = dispatch(args.target, task, args.model, args.read)
    except (OSError, ValueError, subprocess.TimeoutExpired):
        sys.exit(args.target + " 未完成，请检查本机命令、插件和返回格式。未重试")
    if not answer:
        sys.exit(args.target + " 未返回有效结果。未重试")
    print(answer)
