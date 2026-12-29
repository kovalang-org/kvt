"""What native.py and node.py share: the groups, the mean and the machine."""
import math, platform, statistics, subprocess
from inputs import HERE, PROGRAMS, VTEBENCH

RESULTS = HERE / 'results'
GROUPS = [('vtebench', VTEBENCH), ('real programs', ['agent', *PROGRAMS])]

def mean(values):
    values = list(values)
    return math.exp(statistics.mean(map(math.log, values))) if values else float('nan')

def table(head, rows):
    lines = [head, ['---', *['---:'] * (len(head) - 1)], *rows]
    return '\n'.join('| ' + ' | '.join(map(str, line)) + ' |' for line in lines)

def number(v):
    return f'{v:,.0f}' if v >= 10 else f'{v:.2g}'

def machine():
    cpu = next((l.split(':', 1)[1].strip() for l in open('/proc/cpuinfo') if l.startswith('model name')), platform.machine())
    git = lambda *args: subprocess.run(['git', *args], cwd=HERE, stdout=subprocess.PIPE, text=True).stdout.strip()
    return dict(cpu=cpu, system=platform.platform(), kova=(HERE.parent / 'kova-version').read_text().strip(), kvt=git('rev-parse', '--short', 'HEAD') + ('+changes' if git('status', '--porcelain', '--untracked-files=no') else ''))
