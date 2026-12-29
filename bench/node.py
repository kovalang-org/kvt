#!/usr/bin/env python3
"""Races this repository's npm package and others in Node.js, by js/bench/race.mjs.
   node.py run       measures -> results/node-*.json
   node.py report    prints the tables"""
import json, os, statistics, subprocess, sys
from inputs import HERE, IN, WORK
from report import GROUPS, RESULTS, machine, mean, number, table

NAMES = {'kvt': '@kovalang/kvt-headless', 'xterm': '@xterm/headless', 'vtjs': '@gkoreli/ghostty-vt-js', 'wongtty': 'wongtty', 'wterm': '@wterm/core',
         'coder': '@coder/libghostty-vt-node', 'kitty': 'kitty-vt-wasm', 'wtghost': '@wterm/ghostty', 'opentui': 'ghostty-opentui'}
STAGES = {
    'speed-1000': dict(MODE='sustained', SCROLLBACK='1000'),
    'speed-10000': dict(MODE='sustained', SCROLLBACK='10000'),
    'peak': dict(MODE='peak', SCROLLBACK='1000', RUNS='3'),
    'operations': dict(MODE='operations', SCROLLBACK='10000'),
}
OPERATIONS = {'line': 'write and read a line, us', 'screen': 'redraw and read the screen, us', 'history': 'write to and read 10,000 lines, us', 'resize': 'narrow 10,000 lines, us',
              'new': 'create a terminal, us', 'first': 'import to the first line, ms', 'idle': 'idle terminal, KB', 'full': 'terminal with 10,000 lines, KB'}

def run():
    RESULTS.mkdir(exist_ok=True)
    (RESULTS / 'node-machine.json').write_text(json.dumps(machine()))
    for stage, options in STAGES.items():
        print(f'== {stage}', flush=True)
        env = {**options, **os.environ, 'RACE_DIR': str(WORK / 'npm'), 'OUT': str(RESULTS / f'node-{stage}.json')}
        with open(WORK / f'node-{stage}.log', 'w') as log:  # which screens differ, and what the engines complain of
            subprocess.run(['node', 'bench/race.mjs', IN], cwd=HERE.parent / 'js', env=env, stderr=log, check=True)

def load(stage):
    file = RESULTS / f'node-{stage}.json'
    if not file.exists(): return None, {}
    result = json.loads(file.read_text())
    return result, {row: {p: statistics.median(v) for p, v in values.items()} for row, values in result['values'].items()}

def report():
    print(', '.join(f'{k} {v}' for k, v in json.loads((RESULTS / 'node-machine.json').read_text()).items()), '\n')
    for lines in ('1000', '10000'):
        result, speeds = load(f'speed-{lines}')
        if not result: continue
        programs = [p for p in NAMES if p in next(iter(speeds.values()))]
        print(f"MiB/s with {int(lines):,} lines of scrollback, Node.js {result['node']}, more is better\n")
        rows = []
        for title, group in GROUPS:
            group = [n for n in group if n in speeds]
            if not group: continue
            rows += [[f'`{n}`', *(number(speeds[n][p]) for p in programs)] for n in group]
            rows.append([f'**{title}**, mean', *(f'**{number(mean(speeds[n][p] for n in group))}**' for p in programs)])
            rows.append([f'**{title}**, kvt is faster by', *('' if p == 'kvt' else f'**{mean(speeds[n]["kvt"] / speeds[n][p] for n in group):.1f}x**' for p in programs)])
        print(table(['Input', *(NAMES[p] for p in programs)], rows), '\n')
        print('Other screens than xterm.js:', '; '.join(f'{n}: {", ".join(d)}' for n, d in result['differs'].items() if d) or 'none', '\n')
    result, peaks = load('peak')
    if result:
        programs = [p for p in NAMES if p in next(iter(peaks.values()))]
        print('Peak memory of a process with one terminal and 1,000 lines in MB, less is better. Node.js alone reads the same input into nothing\n')
        rows = [['Node.js alone', *(number(f(peaks[n]['node'] / 1024 for n in peaks)) for f in (mean, max))]]
        rows += [[NAMES[p], *(number(f(peaks[n][p] / 1024 for n in peaks)) for f in (mean, max))] for p in programs]
        print(table(['', 'mean', 'most'], rows), '\n')
    result, values = load('operations')
    if result:
        programs = [p for p in NAMES if p in next(iter(values.values()))]
        print('Less is better\n')
        print(table(['', *(NAMES[p] for p in programs)], [[OPERATIONS[n], *(number(values[n][p]) for p in programs)] for n in values]))

if __name__ == '__main__':
    if sys.argv[1:] == ['run']: run()
    elif sys.argv[1:] != ['report']: raise SystemExit(__doc__)
    report()
