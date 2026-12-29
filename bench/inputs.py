#!/usr/bin/env python3
"""What the terminals read, at 80x24. Every \\n of a program's output is \\r\\n, as the tty sends it.
   inputs.py    writes NAME.setup, NAME.body and NAME.bin (the setup and whole bodies, up to 4 MiB) to inputs/ in the work directory"""
import fcntl, lzma, os, pty, struct, subprocess, tempfile, termios
from pathlib import Path

HERE = Path(__file__).resolve().parent
WORK = Path(os.environ.get('BENCH_DIR', HERE / 'work')).resolve()
SRC, IN = WORK / 'src', WORK / 'inputs'
VTEBENCH = '''cursor_motion dense_cells light_cells medium_cells scrolling scrolling_bottom_region scrolling_bottom_small_region
    scrolling_fullscreen scrolling_top_region scrolling_top_small_region sync_medium_cells unicode'''.split()
RECORDED = 'vim nvim htop build less tmux ls'.split()
TEXT = 'gitlog cat cjk emoji'.split()
PROGRAMS = RECORDED + TEXT
ALL = VTEBENCH + PROGRAMS

def crlf(b): return b.replace(b'\n', b'\r\n')

def vtebench(script):
    """The script asks its tty for the size and writes to a pipe, as vtebench runs it."""
    with tempfile.NamedTemporaryFile() as out:
        pid, fd = pty.fork()
        if pid == 0:
            fcntl.ioctl(0, termios.TIOCSWINSZ, struct.pack('HHHH', 24, 80, 0, 0))
            os.environ.update(TERM='xterm-256color', LC_ALL='C.UTF-8')
            os.execvp('sh', ['sh', '-c', 'exec "$0" > "$1"', str(script), out.name])
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 24, 80, 0, 0))
        try:
            while os.read(fd, 65536): pass
        except OSError: pass
        if os.waitpid(pid, 0)[1]: raise SystemExit(f'{script} failed')
        return crlf(Path(out.name).read_bytes())

def text(name):
    if name == 'gitlog':
        env = {**os.environ, 'GIT_CONFIG_GLOBAL': '/dev/null', 'GIT_CONFIG_SYSTEM': '/dev/null', 'LC_ALL': 'C.UTF-8', 'TZ': 'UTC'}
        return subprocess.run(['git', '-C', SRC / 'alacritty', '--no-pager', 'log', '-p', '--no-ext-diff', '--color=always', '--no-decorate', '-150', 'v0.17.0'],
            env=env, check=True, stdout=subprocess.PIPE).stdout
    files = {'cat': [(SRC / 'libvterm-0.3.3/src').glob('*.c')], 'emoji': [[SRC / 'emoji-test.txt']],
             'cjk': [(SRC / 'progit' / l).rglob('*.markdown') for l in ('zh', 'ja', 'ko')]}[name]
    return b''.join(p.read_bytes() for group in files for p in sorted(group))

def unit(name):
    if name in RECORDED: return b'', lzma.decompress((HERE / f'recordings/{name}.xz').read_bytes())
    if name in TEXT: return b'', crlf(text(name))
    d = SRC / 'vtebench/benchmarks' / name
    body = vtebench(d / 'benchmark')
    if name == 'unicode':
        dropped = {int(x, 16) for x in (HERE / 'unicode-dropped.txt').read_text().split()}
        body = ''.join(c for c in body.decode() if ord(c) not in dropped).encode()
    return vtebench(d / 'setup') if (d / 'setup').exists() else b'', body

def make():
    IN.mkdir(parents=True, exist_ok=True)
    for name in ALL:
        setup, body = unit(name)
        (IN / f'{name}.setup').write_bytes(setup)
        (IN / f'{name}.body').write_bytes(body)
        (IN / f'{name}.bin').write_bytes(setup + body * max(1, ((4 << 20) - len(setup)) // len(body)))

if __name__ == '__main__': make()
