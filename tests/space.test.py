"""运行真实的回环 HTTP 服务，数据和进程仅限本次测试。"""
import http.client
import importlib.util
from pathlib import Path
import subprocess
import sys
import sqlite3
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import urlencode, urlsplit

spec = importlib.util.spec_from_file_location('space', Path(__file__).resolve().parents[1] / 'mods/hualun-agents/bin/space.py')
space = importlib.util.module_from_spec(spec)
spec.loader.exec_module(space)


class SpaceTest(unittest.TestCase):
    def test_portraits(self):
        import base64
        prefix = 'mods/hualun-agents/avatars/'
        fish = (space.AVATARS / 'dafeiyu.png').read_bytes()
        self.assertIn(base64.b64encode(fish).decode(), space.portrait(prefix + 'dafeiyu.png'))
        self.assertEqual(space.portrait('a17'), space.portrait(prefix + 'a17.png'))
        with tempfile.TemporaryDirectory() as tmp, patch.object(space, 'AVATARS', Path(tmp)):
            (Path(tmp) / 'custom').mkdir()
            (Path(tmp) / 'custom/me123.png').write_bytes(fish)
            self.assertNotEqual(space.portrait(prefix + 'custom/me123.png'), space.PLACEHOLDER)
            for key in [prefix + '../private.png', prefix + 'missing.png', str(Path(tmp) / 'custom/me123.png')]:
                self.assertEqual(space.portrait(key), space.PLACEHOLDER)

    def test_lifecycle(self):
        with tempfile.TemporaryDirectory(prefix='我的 空间') as folder:
            data = Path(folder)
            (data / 'me.json').write_text('{"name":"<主人>"}', encoding='utf-8')
            (data / 'friends.json').write_text('{"friends":[{"id":"f1","name":"小葵","avatar":"a3"},{"id":"f2","name":"管家"}]}', encoding='utf-8')
            # 旧版只有 posts，既不删历史，也不把我的旧说说冒充成 Agent 发帖。
            (data / 'space').mkdir()
            old = sqlite3.connect(data / 'space/space.sqlite3')
            old.execute('CREATE TABLE posts (id INTEGER PRIMARY KEY, body TEXT NOT NULL, at TEXT NOT NULL)')
            old.execute("INSERT INTO posts(body,at) VALUES ('旧版动态','2007-01-01')")
            old.commit()
            old.close()
            cli = [sys.executable, space.__file__, '--data', str(data), '--post']
            self.assertNotEqual(subprocess.run(cli + ['unknown', '--text', '不应插入'], capture_output=True).returncode, 0)
            subprocess.run(cli + ['f1', '--text', '<晚安>'], capture_output=True, check=True)
            processes = []
            popen = subprocess.Popen

            def launch(*args, **kwargs):
                child = popen(*args, **kwargs)
                processes.append(child)
                return child

            def request(url, method='GET', suffix='', text='', extra=None):
                u = urlsplit(url + suffix)
                c = http.client.HTTPConnection(u.hostname, u.port, timeout=4)
                try:
                    c.request(method, u.path + ('?' + u.query if u.query else ''),  urlencode({'text': text}) if method == 'POST' else None,
                              {'Content-Type': 'application/x-www-form-urlencoded', 'Origin': 'http://' + u.netloc, **(extra or {})})
                    r = c.getresponse()
                    return r.status, r.read().decode()
                finally:
                    c.close()

            try:
                with patch.object(space.subprocess, 'Popen', side_effect=launch):
                    url = space.ensure(data)
                    self.assertEqual(url, space.ensure(data))
                    self.assertEqual(len(processes), 1)
                    self.assertIn('&lt;主人&gt;', request(url)[1])
                    self.assertEqual(request(url, extra={'Host': 'other.invalid'})[0], 403)
                    self.assertEqual(request(url, 'POST', 'posts', '不该写入')[0], 405)
                    self.assertIn('旧版动态', request(url)[1])
                    self.assertIn('&lt;晚安&gt;', request(url, suffix='?friend=f1')[1])
                    self.assertNotIn('旧版动态', request(url, suffix='?friend=f1')[1])
                    self.assertNotIn('&lt;晚安&gt;', request(url, suffix='?friend=f2')[1])
                    post = 'posts/2/'
                    self.assertEqual(request(url, 'POST', post + 'like', extra={'Origin': 'https://example.org'})[0], 403)
                    self.assertEqual(request(url, 'POST', 'posts/1/like')[0], 404)  # 旧版自己的说说
                    self.assertEqual(request(url, 'POST', post + 'like?friend=f1')[0], 303)
                    self.assertIn('★ 已赞', request(url)[1])
                    self.assertEqual(request(url, 'POST', post + 'comment', '   ')[0], 400)
                    self.assertEqual(request(url, 'POST', post + 'comment', 'a' * 301)[0], 400)
                    self.assertEqual(request(url, 'POST', post + 'comment', '收到 <好梦>')[0], 303)
                    self.assertNotIn('收到', request(url, suffix='?friend=f2')[1])
                    processes[0].terminate()
                    processes[0].wait(timeout=5)
                    new = space.ensure(data)
                    self.assertNotEqual(url, new)
                    page = request(new)[1]
                    self.assertIn('&lt;晚安&gt;', page)
                    self.assertIn('收到 &lt;好梦&gt;', page)
                    self.assertIn('★ 已赞', page)
                    self.assertEqual(request(new, 'POST', post + 'unlike')[0], 303)
                    self.assertNotIn('★ 已赞', request(new)[1])
            finally:
                for child in processes:
                    if child.poll() is None:
                        child.terminate()
                        child.wait(timeout=5)


if __name__ == '__main__':
    unittest.main()
