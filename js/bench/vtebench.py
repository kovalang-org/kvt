#!/usr/bin/env python3
"""Races this package and the other headless terminals on npm on the 12 benchmarks of vtebench, by race.mjs.
   vtebench.py setup     fetches vtebench, writes its output for 80x24, builds this package and installs the others
   vtebench.py run       measures -> work/results, then prints the tables
   vtebench.py report    prints them again
Everything goes to js/bench/work, or to BENCH_DIR."""
import fcntl, json, math, os, platform, pty, statistics, struct, subprocess, sys, tempfile, termios
from pathlib import Path

HERE = Path(__file__).resolve().parent
JS = HERE.parent
WORK = Path(os.environ.get('BENCH_DIR', HERE / 'work')).resolve()
SRC, IN, RESULTS = WORK / 'vtebench', WORK / 'inputs', WORK / 'results'
REVISION = 'ead80032e57dee2e75f0b51f2ea67528647d9944'
INPUTS = '''cursor_motion dense_cells light_cells medium_cells scrolling scrolling_bottom_region scrolling_bottom_small_region
    scrolling_fullscreen scrolling_top_region scrolling_top_small_region sync_medium_cells unicode'''.split()
NAMES = {'kvt': '@kovalang/kvt-headless', 'xterm': '@xterm/headless', 'vtjs': '@gkoreli/ghostty-vt-js', 'wongtty': 'wongtty', 'wterm': '@wterm/core',
         'coder': '@coder/libghostty-vt-node', 'kitty': 'kitty-vt-wasm', 'wtghost': '@wterm/ghostty'}
STAGES = {
    'speed-1000': dict(MODE='sustained', SCROLLBACK='1000'),
    'speed-10000': dict(MODE='sustained', SCROLLBACK='10000'),
    'peak': dict(MODE='peak', SCROLLBACK='1000', RUNS='3'),
    'operations': dict(MODE='operations', SCROLLBACK='10000'),
}
OPERATIONS = {'line': 'write and read a line, us', 'screen': 'redraw and read the screen, us', 'history': 'write to and read 10,000 lines, us', 'resize': 'narrow 10,000 lines, us',
              'new': 'create a terminal, us', 'first': 'import to the first line, ms', 'idle': 'idle terminal, KB', 'full': 'terminal with 10,000 lines, KB'}

def run(*args, **options): subprocess.run([str(a) for a in args], check=True, **options)

def output(script):
    """The script asks its tty for the size and writes to a pipe, as vtebench runs it. Every \\n is \\r\\n, as the tty sends it."""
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
        return Path(out.name).read_bytes().replace(b'\n', b'\r\n')

def setup():
    IN.mkdir(parents=True, exist_ok=True)
    if not SRC.exists(): run('git', 'clone', '-q', 'https://github.com/alacritty/vtebench', SRC)
    run('git', '-C', SRC, 'checkout', '-q', REVISION)
    dropped = {int(x, 16) for x in (HERE / 'unicode-dropped.txt').read_text().split()}
    for name in INPUTS:
        folder = SRC / 'benchmarks' / name
        body = output(folder / 'benchmark')
        if name == 'unicode': body = ''.join(c for c in body.decode() if ord(c) not in dropped).encode()
        first = output(folder / 'setup') if (folder / 'setup').exists() else b''
        (IN / f'{name}.bin').write_bytes(first + body * max(1, ((4 << 20) - len(first)) // len(body)))
    run('npm', 'ci', cwd=JS)
    run('npm', 'run', 'build', cwd=JS)
    run('node', 'bench/race.mjs', '--install', cwd=JS, env={**os.environ, 'RACE_DIR': str(WORK / 'npm')})

def measure():
    RESULTS.mkdir(parents=True, exist_ok=True)
    cpu = next((l.split(':', 1)[1].strip() for l in open('/proc/cpuinfo') if l.startswith('model name')), platform.machine())
    git = lambda *args: subprocess.run(['git', *args], cwd=HERE, stdout=subprocess.PIPE, text=True).stdout.strip()
    (RESULTS / 'machine.json').write_text(json.dumps(dict(cpu=cpu, system=platform.platform(), kova=(JS.parent / 'kova-version').read_text().strip(),
        kvt=git('rev-parse', '--short', 'HEAD') + ('+changes' if git('status', '--porcelain', '--untracked-files=no') else ''))))
    for stage, options in STAGES.items():
        print(f'== {stage}', flush=True)
        env = {**options, **os.environ, 'RACE_DIR': str(WORK / 'npm'), 'OUT': str(RESULTS / f'{stage}.json')}
        with open(WORK / f'{stage}.log', 'w') as log:  # which screens differ, and what the engines complain of
            run('node', 'bench/race.mjs', IN, cwd=JS, env=env, stderr=log)

def mean(values): return math.exp(statistics.mean(map(math.log, values)))

def number(v): return f'{v:,.0f}' if v >= 10 else f'{v:.2g}'

def table(head, rows):
    for line in head, ['---', *['---:'] * (len(head) - 1)], *rows: print('| ' + ' | '.join(line) + ' |')
    print()

def load(stage):
    """The result, the medians by row and engine, and the engines."""
    result = json.loads((RESULTS / f'{stage}.json').read_text())
    values = {row: {p: statistics.median(v) for p, v in engines.items()} for row, engines in result['values'].items()}
    return result, values, [p for p in NAMES if p in next(iter(values.values()))]

def report():
    print(', '.join(f'{k} {v}' for k, v in json.loads((RESULTS / 'machine.json').read_text()).items()), '\n')
    for lines in 1000, 10000:
        result, speeds, engines = load(f'speed-{lines}')
        times = {n: {p: 4000 / v for p, v in row.items()} for n, row in speeds.items()}  # race.mjs gives MiB/s
        print(f"ms for 4 MiB with {lines:,} lines of scrollback, Node.js {result['node']}, less is better\n")
        table(['Input', *(NAMES[p] for p in engines)], [
            *([f'`{n}`', *(number(times[n][p]) for p in engines)] for n in times),
            ['mean', *(number(mean([row[p] for row in times.values()])) for p in engines)],
            ['times slower', *(f'{mean([row[p] / row["kvt"] for row in times.values()]):.1f}x' for p in engines)]])
        print('Other screens than xterm.js:', '; '.join(f'{n}: {", ".join(d)}' for n, d in result['differs'].items() if d) or 'none', '\n')
    _, peaks, engines = load('peak')
    print('Peak memory of a process with one terminal and 1,000 lines in MB, less is better. Node.js alone reads the same input into nothing\n')
    table(['', 'mean', 'most'], [[name, *(number(f([row[p] / 1024 for row in peaks.values()])) for f in (mean, max))]
        for p, name in [('node', 'Node.js alone'), *((p, NAMES[p]) for p in engines)]])
    _, values, engines = load('operations')
    print('Less is better\n')
    table(['', *(NAMES[p] for p in engines)], [[OPERATIONS[n], *(number(values[n][p]) for p in engines)] for n in values])

if __name__ == '__main__':
    if sys.argv[1:] == ['setup']: setup()
    elif sys.argv[1:] == ['run']: measure(); report()
    elif sys.argv[1:] == ['report']: report()
    else: raise SystemExit(__doc__)
