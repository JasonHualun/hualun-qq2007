import json
import runpy
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
api = runpy.run_path(str(ROOT/"bin/herdr_armory_mcp.py"))
Registry, Error = api["Registry"],api["ConfigError"]


class TestArmory(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name)
        self.write(".claude.json", '{"projects":{"x":{}},"mcpServers":{"demo":{"command":"example","args":["a b"]}}}')
        self.write(".gemini/config/mcp_config.json",'{"mcpServers":{"demo":{"command":"example","disabled":true}}}')
        self.write(".codex/config.toml",'# heading\nmodel="test"\n[mcp_servers."demo"]\ncommand="example"\n[mcp_servers."demo".env]\nTEST="ok"\n[mcp_servers.demo2]\ncommand="other"\n')
        self.write(".workbuddy/mcp.json",'{"mcpServers":{}}')
        self.write(".hermes/config.yaml","# header\nother: true\nmcp_servers:\n  unrelated:\n    command: example\nrest: 7\n")
        self.write(".dsh/profiles/headless/cordis.patch.yml","# note\n- id: local\n  config:\n    cwd: !!js process.cwd()\n")

    def write(self,path,text):
        p=self.home/path
        p.parent.mkdir(exist_ok=True,parents=True)
        p.write_text(text)
        return p

    def read(self):
        r=Registry(self.home,True)
        self.assertEqual(r.errors,[])
        return r

    def change(self,agent=None,on=None,src=None):
        r=self.read()
        r.apply("demo",r.describe("demo")["revision"],agent,on,src)
        return self.read()

    def test_cache_and_disabled(self):
        self.write(".gemini/antigravity-cli/mcp/ghost/old.md","old")
        r=self.read()
        self.assertNotIn("ghost",r.names)
        self.assertEqual(r.describe("demo")["agents"],["Claude","Codex"])
        self.assertIn("Gemini",r.describe("demo")["configuredAgents"])

    def test_toggle_all_and_delete(self):
        agents=["Claude","Codex","Gemini","Hermes","WorkBuddy","dsh"]
        for a in agents[2:]:
            self.assertIn(a,self.change(a,True,"Claude").describe("demo")["agents"])
        for a in agents:
            r=self.change(a,False)
            self.assertNotIn(a,r.describe("demo")["agents"])
            self.assertIn("demo",r.names)
        for a in agents:
            self.assertIn(a,self.change(a,True).describe("demo")["agents"])
        self.assertEqual(len(self.read().describe("demo")["agents"]),6)
        self.change("Gemini",False)
        r=self.change()
        self.assertNotIn("demo",r.names)
        self.assertIn("demo2",r.names)
        self.assertIn("unrelated",r.names)
        self.assertIn("rest: 7",(self.home/".hermes/config.yaml").read_text())
        self.assertIn("!!js process.cwd()",(self.home/".dsh/profiles/headless/cordis.patch.yml").read_text())
        self.assertIn("x",json.loads((self.home/".claude.json").read_text())["projects"])

    def test_delete_single_parked(self):
        self.change("Claude",False)
        self.assertNotIn("demo",self.change().names)

    def test_concurrent_change(self):
        r=self.read()
        rev=r.describe("demo")["revision"]
        self.change("Claude",False)
        with self.assertRaises(Error):
            self.read().apply("demo",rev)
        self.assertIn("demo",self.read().names)

    def test_malformed_or_hidden(self):
        r=Registry(self.home,False)
        with self.assertRaises(Error):
            r.apply("demo",r.describe("demo")["revision"])
        self.write(".gemini/config/mcp_config.json","{")
        r=Registry(self.home,True)
        self.assertTrue(r.errors)
        with self.assertRaises(Error):
            r.apply("demo",r.describe("demo")["revision"])

    def test_copy_and_secrets(self):
        self.write(".claude.json",'{"mcpServers":{"demo":{"command":"example","env":{"API_KEY":"example"}}}}')
        self.assertNotIn("API_KEY",json.dumps(self.read().describe("demo")))
        with self.assertRaises(Error):
            self.change("Hermes",True,"Claude")
        self.assertNotIn("Hermes",self.read().describe("demo")["configuredAgents"])

    def test_transaction(self):
        r=self.read()
        replace=api["replace"]
        def fail_third(path, value):
            if path.name=="config.toml":
                raise OSError
            replace(path,value)
        with patch.dict(api["commit"].__globals__,replace=fail_third):
            with self.assertRaises(Error):
                r.apply("demo",r.describe("demo")["revision"])
        self.assertTrue(all(api["same"](f.path,f.raw) for f in r.files))

    def test_bare_workbuddy_and_single_toml(self):
        self.write(".workbuddy/mcp.json",'{"demo":{"command":"example","disabled":true}}')
        self.write(".codex/config.toml",'[mcp_servers.demo]\ncommand="cmd"\n')
        self.assertIn("WorkBuddy",self.change("WorkBuddy",True).describe("demo")["agents"])
        self.assertNotIn("demo",self.change().names)

    def test_http_and_unsafe_conversion(self):
        a=api["translated"]({"serverUrl":"https://example.org/mcp"},"Codex")
        self.assertEqual(a,{"url":"https://example.org/mcp"})
        with self.assertRaises(Error):
            api["translated"]({"command":"cmd","allowedTools":["read"]},"Gemini")


if __name__=="__main__":
    unittest.main()

