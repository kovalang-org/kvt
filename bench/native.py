#!/usr/bin/env python3
"""Races the native terminal cores: 80x24, 10,000 lines of scrollback.
   native.py run [INPUT...]    measures (RUNS=5) -> results/native.json
   native.py report            prints the tables"""
import json, os, statistics, subprocess, sys
from collections import Counter
from inputs import ALL, IN, WORK
from report import GROUPS, RESULTS, machine, mean, number, table

BIN, FILE = WORK / 'bin', RESULTS / 'native.json'
PROGRAMS = ['kvt', 'ghostty', 'blood', 'foot', 'alacritty', 'cvt']
SIZE = int(os.environ.get('SIZE', 64 << 20))
# Joined emoji are one character or several, by two standards. So another screen isn't wrong there.
UNDECIDED = {'emoji'}

def run(names):
    programs = [p for p in PROGRAMS if (BIN / p).exists()]
    result = dict(machine=machine(), size=SIZE, runs={}, differs={})
    file, out = WORK / 'native.bin', WORK / 'native.out'
    RESULTS.mkdir(exist_ok=True)
    for i, name in enumerate(names):
        setup, body = (IN / f'{name}.setup').read_bytes(), (IN / f'{name}.body').read_bytes()
        file.write_bytes(setup + body * max(1, SIZE // len(body)))
        megabytes = file.stat().st_size / (1 << 20)
        runs, screens = {p: [] for p in programs}, {}
        for k in range(int(os.environ.get('RUNS', 5)) + 1):
            for j in range(len(programs)):
                p = programs[(i + j + k) % len(programs)]
                # The screen is read and printed: a core that puts work off has to do it.
                with open(WORK / 'native.screen', 'wb') as screen:
                    subprocess.run([BIN / 'measure', out, BIN / p, '80', '24', file], stdout=screen, check=True)
                screens[p] = (WORK / 'native.screen').read_text(errors='replace')
                wall, cpu, kilobytes = map(float, out.read_text().split())
                if k: runs[p].append([megabytes / wall, megabytes / cpu, kilobytes / 1024])  # the first run warms the files up
        most = Counter(screens.values()).most_common(1)[0][0]
        result['runs'][name] = runs
        result['differs'][name] = [p for p in programs if screens[p] != most]
        print(name, *(f'{p} {number(statistics.median(r[0] for r in runs[p]))}' for p in programs), 'differs:', result['differs'][name], flush=True)
        FILE.write_text(json.dumps(result))
    file.unlink(); out.unlink(); (WORK / 'native.screen').unlink()

def report():
    result = json.loads(FILE.read_text())
    runs = result['runs']
    programs = list(next(iter(runs.values())))
    value = lambda name, p, k: statistics.median(r[k] for r in runs[name][p])
    wrong = lambda name, p: name not in UNDECIDED and p in result['differs'][name]
    def speed(name, p):
        """A wrong screen is worth no more than the slowest right one."""
        own = value(name, p, 0)
        return min(own, *(value(name, q, 0) for q in programs if not wrong(name, q))) if wrong(name, p) else own
    print(', '.join(f'{k} {v}' for k, v in result['machine'].items()), '\n')
    print('MiB/s, more is better\n')
    rows = []
    for title, group in GROUPS:
        group = [n for n in group if n in runs]
        if not group: continue
        rows += [[f'`{n}`', *(number(value(n, p, 0)) + (' (wrong screen)' if wrong(n, p) else '') for p in programs)] for n in group]
        rows.append([f'**{title}**, mean', *(f'**{number(mean(speed(n, p) for n in group))}**' for p in programs)])
        rows.append([f'**{title}**, kvt is faster by', *('' if p == 'kvt' else f'**{mean(speed(n, "kvt") / speed(n, p) for n in group):.1f}x**' for p in programs)])
    print(table(['Input', *programs], rows), '\n')
    print('Peak memory of the process in MB, less is better\n')
    print(table(['', *programs], [
        ['mean', *(number(mean(value(n, p, 2) for n in runs)) for p in programs)],
        ['most', *(number(max(value(n, p, 2) for n in runs)) for p in programs)]]))

if __name__ == '__main__':
    if sys.argv[1:2] == ['run']: run(sys.argv[2:] or ALL)
    elif sys.argv[1:] != ['report']: raise SystemExit(__doc__)
    report()
