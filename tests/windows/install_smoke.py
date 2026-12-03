"""Run on native Windows with Git Bash, Herdr and at least one supported agent installed.
Uses a new TEMP profile, not the logged-in user's friends/settings or API keys.
Leaves the profile and logs in TEMP for inspection. Does not send model requests.
"""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]


def main():
    if sys.platform != 'win32':
        raise SystemExit('requires native Windows Python')
    real = Path(os.environ['LOCALAPPDATA']) / 'Programs'
    app = real / 'herdr-app/herdr-app.exe'
    hc = real / 'herdr-core/hc.exe'
    git = Path(shutil.which('git.exe')).resolve()
    bash = next(p / 'bin/bash.exe' for p in git.parents if (p / 'bin/bash.exe').is_file())
    profile = Path(tempfile.mkdtemp(prefix='herdr-pr4-'))
    home = profile / '测试 user'
    cfg = home / '.config/herdr-app'
    data = profile / '好友 data'
    home.mkdir()
    print('Test profile:', profile, flush=True)
    env = {k: v for k, v in os.environ.items() if k.upper() in {
        'SYSTEMROOT', 'WINDIR', 'SYSTEMDRIVE', 'COMSPEC', 'PATHEXT', 'TEMP', 'TMP', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'LANG'}}
    # Expose installed executables but do not reuse the existing user's Python shim or agent state.
    bins = [str(app.parent), str(hc.parent), str(Path(sys.executable).parent), str(bash.parent),
            str(Path(os.environ['WINDIR'])/'System32'), str(Path(os.environ['WINDIR'])/'System32/WindowsPowerShell/v1.0')]
    for name in ('node.exe', 'pi.cmd', 'claude.exe', 'codex.cmd'):
        exe = shutil.which(name)
        if exe:
            bins.append(str(Path(exe).parent))
    env.update(HOME=str(home), USERPROFILE=str(home), APPDATA=str(home/'AppData/Roaming'),
               LOCALAPPDATA=str(home/'AppData/Local'), HERDR_APP_HOME=str(cfg), HC_SESSION=profile.name,
               USERNAME=profile.name, PATH=os.pathsep.join(bins),
               PYTHONIOENCODING='utf-8', PYTHONUTF8='1', PYTHONDONTWRITEBYTECODE='1', HERDR_QQ_TEST_STDIN='1')
    for name in ('APPDATA', 'LOCALAPPDATA'):
        Path(env[name]).mkdir(parents=True)

    def run(args, log, timeout=120):
        with (profile/log).open('wb') as out:
            r = subprocess.run(args, cwd=ROOT, env=env, stdout=out, stderr=subprocess.STDOUT, timeout=timeout)
        if r.returncode:
            raise RuntimeError(f'{log}: exit {r.returncode}; see {profile/log}')
        return (profile/log).read_text(encoding='utf-8-sig', errors='replace')

    def boot():
        return subprocess.Popen([app], cwd=home, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def stop(p):
        if p.poll() is None:
            p.terminate()  # Only the GUI process this test created, never a PID from a global process search.
            p.wait(timeout=10)

    p = boot()
    try:
        for _ in range(100):
            if (cfg/'installed.json').is_file() and (cfg/'herdr-app.sock').exists():
                break
            time.sleep(.2)
        assert (cfg/'installed.json').is_file(), 'isolated Herdr did not initialize'
    finally:
        stop(p)
    # Do not ask the live desktop to change layout during an offline install.
    (cfg/'herdr-app.sock').unlink(missing_ok=True)
    install = [bash, 'install.sh', '--yes', '--no-deepseek', '--no-open-permissions', '--data-dir', data.as_posix()]
    def verify_install():
        assert Path(json.loads((cfg/'hualun-qq2007.json').read_text(encoding='utf8'))['dataDir']).resolve() == data.resolve()
        assert (data/'安装清单.md').is_file() and (cfg/'layouts/hualun.json').is_file()
        for mod in ('hualun-agents','hualun-chat'):
            assert (cfg/'mods'/mod/'windows.js').is_file()
        assert json.loads((cfg/'shared.json').read_text(encoding='utf8'))['layout'] == 'hualun'
        assert json.loads((data/'friends.json').read_text(encoding='utf8'))['friends']
        assert (home/'.local/bin/herdr_qqmusic_windows.py').is_file()
        wrapper = home/'.local/bin/herdr-martian.cmd'
        result = run([os.environ['ComSpec'], '/d', '/c', 'call', str(wrapper), '--where'], 'wrapper.log')
        assert Path(result.strip()).resolve() == (data/'me.json').resolve(), result

    run(install, 'install.log'); verify_install()
    assert (cfg/'keys.json').is_file() and json.loads((cfg/'keys.json').read_text(encoding='utf8'))
    assert json.loads((data/'models.json').read_text(encoding='utf8'))['providers']
    original = (data/'friends.json').read_bytes()
    run(install, 'reinstall.log'); verify_install()
    assert original == (data/'friends.json').read_bytes()
    for mod in ('hualun-chat', 'hualun-agents', 'hualun-friend'):
        run([app, 'check', cfg/'mods'/mod], mod+'.log', 30)
    p = boot()
    try:
        for _ in range(100):
            if (cfg/'herdr-app.sock').exists():
                break
            time.sleep(.2)
        assert p.poll() is None and (cfg/'herdr-app.sock').exists(), 'isolated desktop not running'
        # The IPC marker is created before the window and its mods have finished initializing.
        for attempt in range(10):
            try:
                status = json.loads(run([app, 'status'], 'status.log', 15))
                assert status.get('layout') == 'hualun' and not status.get('errors'), status.get('errors')
                break
            except RuntimeError:
                if attempt == 9 or p.poll() is not None:
                    raise
                time.sleep(.75)
        run([app, 'shot', profile/'installed.png'], 'shot.log', 15)
    finally:
        stop(p)
    run([bash, 'uninstall.sh', '--yes'], 'uninstall.log')
    assert not (cfg/'mods/hualun-chat').exists() and not (home/'.local/bin/herdr-martian.cmd').exists()
    assert original == (data/'friends.json').read_bytes()
    run([hc, 'server', 'stop'], 'core-stop.log')  # dedicated HC_SESSION
    print('PASS: clean install, cmd wrapper, reinstall, mod load, desktop restart, screenshot, uninstall; friends preserved.')


if __name__ == '__main__':
    main()
