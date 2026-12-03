// Herdr 的 Windows 子进程不一定能执行 Git Bash 的 python3 垫片。
import { exec } from "herdr";

export function readWindowsTranscript(script, args) {
  return exec("python", ["-X", "utf8", script, ...args]);
}
