import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ARMORY = ROOT / "bin/herdr-armory"

# 假的 skill_share.sh：只在临时 HOME 里建 / 删链接，记下 SKILL_SHARE_AGENT，sync 什么都不做。
FAKE_SHARE = r'''#!/bin/bash
HERE="$(cd "$(dirname "$0")/.." && pwd)"; SHARED="$(cd "$HERE/.." && pwd)"
echo "$* agent=${SKILL_SHARE_AGENT:-}" >> "$HERE/calls.log"
case "$1" in
sync) exit 0 ;;
link) ln -s "$SHARED/$3" "$2/$3" ;;
unlink) rm "$2/$3" ;;
esac
'''


class ArmorySkills(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.shared = self.home / "Documents/Obsidian Vault/LLM Wiki/shared/skills"
        share = self.shared / "skill-share"
        (share / "scripts").mkdir(parents=True)
        (share / "SKILL.md").write_text("---\nname: skill-share\n---\n")
        (share / "scripts/skill_share.sh").write_text(FAKE_SHARE)
        (share / "agents.txt").write_text("Claude ~/.claude/skills\nCodex ~/.codex/skills\nHermes ~/.hermes/skills\n")
        for name in ("alpha", "beta"):
            (self.shared / name).mkdir()
            (self.shared / name / "SKILL.md").write_text(f"---\nname: {name}\ndescription: {name} desc\n---\n")
        self.dirs = {a: self.home / p for a, p in
                     (("Claude", ".claude/skills"), ("Codex", ".codex/skills"), ("Hermes", ".hermes/skills"))}
        for d in self.dirs.values():
            d.mkdir(parents=True)
        for a in ("Claude", "Codex"):
            (self.dirs[a] / "alpha").symlink_to(self.shared / "alpha")
        # Hermes：一个自有 Skill、一个指向别处的链接（也算它自己的）
        own = self.dirs["Hermes"] / "hermes-own"
        own.mkdir()
        (own / "SKILL.md").write_text("---\nname: hermes-own\n---\n")
        elsewhere = self.home / ".agents/skills/lark-x"
        elsewhere.mkdir(parents=True)
        (elsewhere / "SKILL.md").write_text("---\nname: lark-x\n---\n")
        (self.dirs["Hermes"] / "lark-x").symlink_to(elsewhere)
        # Codex 和 Claude 各有一份同名自有 Skill
        for a in ("Claude", "Codex"):
            p = self.dirs[a] / "dup"
            p.mkdir()
            (p / "SKILL.md").write_text("---\nname: dup\n---\n")

    def run_armory(self, *args):
        env = {k: v for k, v in os.environ.items() if k != "SKILL_SHARE_AGENT"}
        env["HOME"] = str(self.home)
        # 不带 --include-workbuddy：测试不碰 WorkBuddy。
        r = subprocess.run(["python3", str(ARMORY), *args], capture_output=True, text=True, env=env, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr + r.stdout)
        return json.loads(r.stdout)

    def test_hermes_is_listed_with_its_own_and_linked_skills(self):
        data = self.run_armory("scan")
        self.assertEqual(data["agents"], ["Claude", "Codex", "Hermes"])
        skills = {s["name"]: s for s in data["skills"]}
        self.assertEqual(skills["hermes-own"]["exclusiveAgents"], ["Hermes"])
        self.assertEqual(skills["lark-x"]["exclusiveAgents"], ["Hermes"])
        self.assertEqual(skills["alpha"]["scope"], "partial_shared")
        self.assertIn("Hermes", skills["alpha"]["missingAgents"])
        self.assertEqual(sorted(skills["dup"]["exclusiveAgents"]), ["Claude", "Codex"])

    def test_hermes_toggle_links_and_unlinks_one_shared_skill_only(self):
        self.run_armory("skill-toggle", "--name", "alpha", "--agent", "Hermes", "--enable", "true")
        link = self.dirs["Hermes"] / "alpha"
        self.assertTrue(link.is_symlink())
        self.assertFalse((self.dirs["Hermes"] / "beta").exists())  # 只接这一个，不批量
        calls = (self.shared / "skill-share/calls.log").read_text()
        self.assertIn(f"link {self.dirs['Hermes']} alpha agent=hermes", calls)
        skills = {s["name"]: s for s in self.run_armory("scan")["skills"]}
        self.assertIn("Hermes", skills["alpha"]["linkedAgents"])
        self.run_armory("skill-toggle", "--name", "alpha", "--agent", "Hermes", "--enable", "false")
        self.assertFalse(link.is_symlink())
        self.assertTrue((self.shared / "alpha/SKILL.md").exists())

    def test_hermes_registered_in_agents_txt_is_not_listed_twice(self):
        (self.shared / "skill-share/agents.txt").write_text(
            "Claude ~/.claude/skills\nCodex ~/.codex/skills\nHermes ~/.hermes/skills\n")
        self.assertEqual(self.run_armory("scan")["agents"], ["Claude", "Codex", "Hermes"])



if __name__ == "__main__":
    unittest.main()
