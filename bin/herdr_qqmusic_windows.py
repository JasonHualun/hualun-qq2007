"""仅 Windows：用系统默认浏览器打开歌单。"""
import sys


def open_playlist(disstid, open_url):
    # qqmusicmac:// 是 macOS 客户端协议；Windows 打开歌单页，由用户选择播放。
    if not disstid.isascii() or not disstid.isdigit():
        print("歌单 ID 应为数字", file=sys.stderr)
        return 1
    url = f"https://y.qq.com/n/ryqq/playlist/{disstid}"
    try:
        open_url(url)
    except OSError:
        print(f"无法启动默认浏览器，请手动打开：{url}", file=sys.stderr)
        return 1
    print("已打开 QQ音乐歌单页，点「播放」开始听歌（Windows 网页版不限制曲数）")
    return 0
