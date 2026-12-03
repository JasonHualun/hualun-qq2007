"""回归：Windows 的 Pi/Node 前台参数、同目录并行会话和带 emoji 的 JSON 管道。"""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import uuid

TALK = Path(__file__).resolve().parents[1] / 'mods/hualun-chat/bin/talk.py'


class PiChat(unittest.TestCase):
    def test_windows_session_and_encoding(self):
        with tempfile.TemporaryDirectory() as root:
            folder = Path(root) / 'project'
            folder.mkdir()
            def seed(stamp, text):
                sid = str(uuid.uuid4())
                events = [{'type': 'session', 'id': sid, 'cwd': root, 'timestamp': stamp},
                          {'type': 'message', 'timestamp': stamp, 'message': {'role': 'user', 'content': '你好'}},
                          {'type': 'message', 'timestamp': stamp, 'message': {'role': 'assistant', 'content': text}}]
                (folder / f'{stamp[:10]}_{sid}.jsonl').write_text('\n'.join(map(json.dumps, events)), encoding='utf8')
                return sid
            wanted = seed('2026-01-01T00:00:00Z', '收到 🐳')
            seed('2026-01-02T00:00:00Z', '别的对话')
            def messages(sid):
                argv = [[r'C:\node\node.exe', r'C:\node_modules\@earendil-works\pi-coding-agent\dist\bundle\cli.js', '--session-id', sid]]
                raw = subprocess.check_output([sys.executable, str(TALK), 'pi', '', root, '0', json.dumps(argv), ''],
                                              env=dict(os.environ, PI_CODING_AGENT_SESSION_DIR=root, PYTHONIOENCODING='gbk'))
                return json.loads(raw.decode('utf8'))['msgs']
            self.assertEqual(messages(wanted)[-1]['text'], '收到 🐳')
            self.assertEqual(messages(str(uuid.uuid4())), [])
            # 群主与成员在同一目录：按显式 ID 读，刚启动的成员不能把群主回复再显示一次。
            members = [{'addr': 'host', 'name': '群主', 'isParent': True, 'isPi': True, 'cwd': root,
                        'piArgs': [['pi', '--session-id', wanted]]},
                       {'addr': 'kid', 'name': '成员', 'isPi': True, 'cwd': root,
                        'piHint': str(uuid.uuid4())}]
            raw = subprocess.check_output([sys.executable, str(TALK), 'group', json.dumps(members)],
                                         env=dict(os.environ, PI_CODING_AGENT_SESSION_DIR=root, PYTHONIOENCODING='gbk'))
            replies = [(m['sender'], m['text']) for m in json.loads(raw)['msgs'] if m['who'] == 'ai']
            self.assertEqual(replies, [('群主', '收到 🐳')])


if __name__ == '__main__':
    unittest.main()
