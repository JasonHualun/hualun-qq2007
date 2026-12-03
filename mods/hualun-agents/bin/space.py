"""启动或复用本机空间，输出可交给浏览器的 URL。仅使用 Python 3.9+ 标准库。"""
import base64
import hashlib
import re
from functools import lru_cache
import html
import http.client
import json
import os
from pathlib import Path
import secrets
import sqlite3
import subprocess
import sys
import time
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, urlsplit

HOST = '127.0.0.1'
IDLE = 3600
TEMPLATE = Path(__file__).with_name('space.html')


def connect(data):
    folder = data / 'space'
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    db = sqlite3.connect(str(folder / 'space.sqlite3'), timeout=5)
    db.execute('CREATE TABLE IF NOT EXISTS posts (id INTEGER PRIMARY KEY, body TEXT NOT NULL, at TEXT NOT NULL)')
    db.execute('CREATE TABLE IF NOT EXISTS instance (id INTEGER PRIMARY KEY, port INTEGER, token TEXT)')
    db.execute('CREATE TABLE IF NOT EXISTS authors (post_id INTEGER PRIMARY KEY, friend_id TEXT NOT NULL, name TEXT NOT NULL, avatar TEXT NOT NULL)')
    db.execute('CREATE TABLE IF NOT EXISTS likes (post_id INTEGER PRIMARY KEY)')
    db.execute('CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY, post_id INTEGER NOT NULL, body TEXT NOT NULL)')
    db.execute('CREATE INDEX IF NOT EXISTS comments_by_post ON comments(post_id, id)')
    return db


def proof(token):
    return hashlib.sha256(('feed-v4:' + token).encode('ascii')).hexdigest()


def active(db):
    row = db.execute('SELECT port, token FROM instance WHERE id=1').fetchone()
    if row:
        port, token = row
        conn = http.client.HTTPConnection(HOST, port, timeout=0.5)
        try:
            conn.request('GET', '/health')
            res = conn.getresponse()
            if res.status == 200 and res.read(65) == proof(token).encode('ascii'):
                return f'http://{HOST}:{port}/s/{token}/'
        except (OSError, http.client.HTTPException):
            pass
        finally:
            conn.close()
    return None


def read_profile(data, filename):
    try:
        obj = json.loads((data / filename).read_text(encoding='utf-8-sig'))
        return obj if isinstance(obj, dict) else {}
    except (OSError, ValueError):
        return {}


def friends(data):
    rows = read_profile(data, 'friends.json').get('friends')
    return {f['id']: f for f in rows if isinstance(f, dict) and isinstance(f.get('id'), str)} if isinstance(rows, list) else {}


def publish(data, fid, text):
    friend = friends(data).get(fid)
    if not friend:
        raise ValueError('好友 ID 不在本机好友列表，未发表。')
    text = text.strip()
    if not 0 < len(text) <= 2000:
        raise ValueError('说说须为 1～2000 字。')
    with closing(connect(data)) as db, db:
        row = db.execute("INSERT INTO posts(body, at) VALUES (?, datetime('now','localtime'))", (text,))
        db.execute('INSERT INTO authors VALUES (?,?,?,?)', (row.lastrowid, fid, str(friend.get('name') or fid), str(friend.get('avatar') or '')))
    return row.lastrowid


AVATARS = Path(__file__).resolve().parents[1] / 'avatars'
PLACEHOLDER = '<span class="avatar placeholder" aria-hidden="true">★</span>'


@lru_cache(maxsize=160)
def _portrait_png(path, mtime_ns):
    with path.open('rb') as f:
        raw = f.read(1024 * 1024 + 1)
    if len(raw) > 1024 * 1024 or not raw.startswith(b'\x89PNG\r\n\x1a\n'):
        return PLACEHOLDER
    return '<img class="avatar" alt="" src="data:image/png;base64,' + base64.b64encode(raw).decode('ascii') + '">'


def portrait(key):
    # 好友列表既用编号，也用 mod 相对路径（大肥鱼和用户导入的头像）。
    key = key.replace('\\', '/')
    if re.fullmatch(r'a[0-9]{1,3}', key):
        rel = key + '.png'
    else:
        match = re.fullmatch(r'mods/hualun-agents/avatars/((?:custom/)?[\w-]+\.png)', key)
        if not match:
            return PLACEHOLDER
        rel = match[1]
    try:
        path = (AVATARS / rel).resolve(strict=True)
        if path.is_relative_to(AVATARS.resolve()) and path.is_file():
            return _portrait_png(path, path.stat().st_mtime_ns)
    except (OSError, RuntimeError):
        pass
    return PLACEHOLDER


def reactions(db, home, pid, liked, selected, owner):
    base = f'{home}posts/{pid}/'
    query = '?friend=' + quote(selected, safe='') if selected else ''
    action = 'unlike' if liked else 'like'
    label = '★ 已赞 · 取消赞' if liked else '☆ 赞一下'
    rows = db.execute('SELECT body FROM comments WHERE post_id=? ORDER BY id DESC LIMIT 20', (pid,)).fetchall()
    replies = ''.join('<li><b>' + html.escape(owner) + '：</b>' + html.escape(body) + '</li>' for body, in reversed(rows))
    return (f'<div class="interact"><form method="post" action="{base}{action}{query}"><button aria-pressed="{str(bool(liked)).lower()}">{label}</button></form>'
            + (f'<ul>{replies}</ul>' if replies else '')
            + f'<form class="comment" method="post" action="{base}comment{query}"><input name="text" required maxlength="300" '
              'aria-label="给这条说说留言" placeholder="给这位好友留句话…"><button>留言</button></form></div>')


def homepage(data, token, selected=''):
    from string import Template
    esc = lambda v: html.escape(str(v))
    me = read_profile(data, 'me.json')
    roster = friends(data)
    home = '/s/' + token + '/'
    with closing(connect(data)) as db:
        rows = db.execute('SELECT p.id,p.body,p.at,a.name,a.avatar,l.post_id FROM posts p LEFT JOIN authors a ON p.id=a.post_id LEFT JOIN likes l ON l.post_id=p.id '
                          'WHERE (? = \'\' OR a.friend_id=?) ORDER BY p.id DESC LIMIT 100', (selected, selected)).fetchall()
        total, voices = db.execute('SELECT COUNT(*), COUNT(DISTINCT friend_id) FROM authors').fetchone()
        owner = str(me.get('name') or '我')
        posts = ''.join(f'<article id="post-{pid}"><header>' + portrait(av or '') + '<div><b>' + esc(name or owner) +
                        '</b><small>' + esc(at) + (' · 好友说说' if name else ' · 我的旧说说') +
                        '</small></div></header><p>' + esc(body) + '</p>' +
                        (reactions(db, home, pid, liked, selected, owner) if name else '') + '</article>'
                        for pid, body, at, name, av, liked in rows)
    people = ''.join('<a class="friend" href="' + home + '?friend=' + quote(fid, safe='') + '#feed">' +
                     portrait(str(f.get('avatar') or '')) + '<span>' + esc(f.get('name') or fid) + '</span></a>' for fid, f in roster.items())
    return Template(TEMPLATE.read_text(encoding='utf-8')).substitute(
        name=esc(me.get('name') or '我'), sig=esc(me.get('sig') or '把好友的小日子，收进这一片星光里。'),
        avatar=portrait(str(me.get('avatar') or 'a1')), home=home,
        title=esc(roster.get(selected, {}).get('name') or selected or '全部动态'), total=total, voices=voices,
        people=people or '<small>还没有配置好友</small>', count=len(roster),
        posts=posts or '<article class="empty">这里还很安静。去和一位 Agent 好友说「发一条空间说说」，然后回来刷新看看。</article>')


class SpaceHandler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # 不记录含本机访问令牌的地址

    def reply(self, status, body='', mime='text/plain; charset=utf-8', location=None):
        payload = body.encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(payload)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'")
        if location:
            self.send_header('Location', location)
        self.end_headers()
        self.wfile.write(payload)

    def valid_host(self):
        return self.headers.get('Host') == f'{HOST}:{self.server.server_port}'

    def do_GET(self):
        if not self.valid_host():
            return self.reply(403)
        if self.path == '/health':
            return self.reply(200, proof(self.server.token))
        target = urlsplit(self.path)
        if target.path != self.server.page:
            return self.reply(404)
        self.server.last_use = time.monotonic()
        self.reply(200, homepage(self.server.data, self.server.token, parse_qs(target.query).get('friend', [''])[0]), 'text/html; charset=utf-8')

    def do_POST(self):
        target = urlsplit(self.path)
        match = re.fullmatch(re.escape(self.server.page) + r'posts/([1-9][0-9]{0,17})/(like|unlike|comment)', target.path)
        if not match:
            return self.reply(405, '空间动态由本机好友命令发表。')
        if not self.valid_host() or self.headers.get('Origin') != f'http://{HOST}:{self.server.server_port}':
            return self.reply(403)
        if self.headers.get_content_type() != 'application/x-www-form-urlencoded':
            return self.reply(415)
        try:
            n = int(self.headers.get('Content-Length', '0'))
            if not 0 <= n <= 8192:
                return self.reply(413)
            fields = parse_qs(self.rfile.read(n).decode('utf-8'), max_num_fields=2)
        except ValueError:
            return self.reply(400)
        pid, action = match.groups()
        body = fields.get('text', [''])[0].strip()
        if action == 'comment' and not 0 < len(body) <= 300:
            return self.reply(400, '留言须为 1～300 字。')
        self.server.last_use = time.monotonic()
        with closing(connect(self.server.data)) as db, db:
            if not db.execute('SELECT 1 FROM authors WHERE post_id=?', (pid,)).fetchone():
                return self.reply(404)
            if action == 'comment':
                db.execute('INSERT INTO comments(post_id,body) VALUES (?,?)', (pid, body))
            elif action == 'like':
                db.execute('INSERT OR IGNORE INTO likes VALUES (?)', (pid,))
            else:
                db.execute('DELETE FROM likes WHERE post_id=?', (pid,))
        friend = parse_qs(target.query).get('friend', [''])[0]
        query = '?friend=' + quote(friend, safe='') if friend else ''
        self.reply(303, location=self.server.page + query + '#post-' + pid)


def serve(data):
    with ThreadingHTTPServer((HOST, 0), SpaceHandler) as server:
        server.data, server.token = data, secrets.token_hex(24)
        server.page = '/s/' + server.token + '/'
        with closing(connect(data)) as db, db:
            # 多个启动器同时点开时，只有一个监听器登记并继续服务。
            db.execute('BEGIN IMMEDIATE')
            if active(db):
                return
            db.execute('INSERT OR REPLACE INTO instance VALUES (1, ?, ?)', (server.server_port, server.token))
        server.last_use = time.monotonic()
        server.timeout = 2
        while time.monotonic() - server.last_use < IDLE:
            server.handle_request()


def ensure(data):
    with closing(connect(data)) as db:
        url = active(db)
        if url:
            return url
        opts = {'creationflags': subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP} if os.name == 'nt' else {'start_new_session': True}
        child = subprocess.Popen([sys.executable, '-I', str(Path(__file__).resolve()), '--serve', str(data)],
                                 stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **opts)
        for _ in range(60):
            time.sleep(.08)
            url = active(db)
            if url:
                return url
            if child.poll() not in (None, 0):
                break
    raise RuntimeError('空间服务启动失败，请确认数据目录可写且允许监听本机端口。')


if __name__ == '__main__':
    if sys.argv[1:2] in (['--post'], ['--data']):
        import argparse
        ap = argparse.ArgumentParser(description='以本机 Agent 好友的身份发表说说（不需要启动网页服务）')
        ap.add_argument('--post', metavar='FRIEND_ID', required=True)
        ap.add_argument('--text', help='说说正文；省略时从标准输入读取')
        ap.add_argument('--data', required=True, type=Path)
        args = ap.parse_args()
        try:
            print('已发表 #' + str(publish(args.data, args.post, args.text if args.text is not None else sys.stdin.read(2001))))
        except ValueError as err:
            ap.exit(1, str(err) + '\n')
        sys.exit(0)
    data = Path(sys.argv[-1]).resolve()
    if sys.argv[1] == '--serve':
        serve(data)
    else:
        print(ensure(data))
