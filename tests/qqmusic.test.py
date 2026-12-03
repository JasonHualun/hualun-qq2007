"""Windows 歌单入口：不依赖真实浏览器、网络或已安装的客户端。"""
import contextlib
import io
import runpy
import sys
import unittest
from pathlib import Path
from unittest.mock import Mock, patch


class WindowsPlaylist(unittest.TestCase):
    def setUp(self):
        self.main = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'bin/herdr-qqmusic'))['main']
        self.os = Mock(name='windows_os')
        self.os.name = 'nt'

    def run_music(self, args):
        with patch.object(sys, 'path', [str(Path(__file__).resolve().parents[1] / 'bin'), *sys.path]), patch.dict(self.main.__globals__, os=self.os), contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            return self.main(args)

    def test_default_and_custom_playlist(self):
        for args, ident in [([], '7709787690'), (['42', '3'], '42')]:
            self.assertEqual(self.run_music(args), 0)
            self.os.startfile.assert_called_with('https://y.qq.com/n/ryqq/playlist/' + ident)

    def test_bad_id_or_missing_browser(self):
        self.assertEqual(self.run_music(['42/other']), 1)
        self.os.startfile.assert_not_called()
        self.os.startfile.side_effect = OSError('no browser')
        self.assertEqual(self.run_music(['42']), 1)


if __name__ == '__main__':
    unittest.main()
