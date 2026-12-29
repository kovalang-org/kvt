#!/usr/bin/env python3
"""Fetches everything the benchmarks read or run against, each pinned, into the work directory (bench/work, or BENCH_DIR).
   setup.py inputs    the inputs
   setup.py native    kvt and the native rivals: needs zig 0.17, cargo, go, gcc and blood 0.0.19; for foot also meson, ninja and its libraries
   setup.py node      this package and the npm rivals
A rival that can't be built is reported and left out of the race."""
import hashlib, os, shutil, subprocess, sys, tarfile, urllib.request
from pathlib import Path
from inputs import HERE, SRC, WORK, make

FILES = {
    'libvterm-0.3.3.tar.gz': ('https://www.leonerd.org.uk/code/libvterm/', '09156f43dd2128bd347cbeebe50d9a571d32c64e0cf18d211197946aff7226e0'),
    'emoji-test.txt': ('https://www.unicode.org/Public/17.0.0/emoji/', '1d8a944f88d7952f7ef7c5167fef3c67995bcae24543949710231b03a201acda'),
    'libghostty-vt-1.1.0.tar.gz': ('https://release.files.ghostty.org/libghostty-vt/1.1.0/', 'e6bc7f1299b57c74c61fbf8d8a05cc102974d0a848731dae568bb7a362eee570'),
    'libghostty-vt-1.1.0-deps.tar.gz': ('https://release.files.ghostty.org/libghostty-vt/1.1.0/', 'a4165a3ad16193a0740eb77d1b1379d43cfd90f42d42a89bf74ce21794eb5ac8'),
    'utf8proc-2.12.0.tar.gz': ('https://github.com/JuliaStrings/utf8proc/releases/download/v2.12.0/', 'a393fbef160835fb315bc3e91ba8d86f7a73a7cec9e6198b6c60b848b498bfeb'),
}
REPOS = {
    'vtebench': ('https://github.com/alacritty/vtebench', 'ead80032e57dee2e75f0b51f2ea67528647d9944'),
    'alacritty': ('https://github.com/alacritty/alacritty', 'alacritty_terminal_v0.26.0'),
    'progit': ('https://github.com/progit/progit', '61833a527c6ac0c44cc40793c034b81599c25efc'),
    'blood': ('https://github.com/anomalyco/blood', 'v0.0.19'),
    'foot': ('https://codeberg.org/dnkl/foot', '1.29.0'),
    'fcft': ('https://codeberg.org/dnkl/fcft', '4f62c34b029383358d3b68058c1000113704037e'),
    'tllist': ('https://codeberg.org/dnkl/tllist', '16aed7d90b74777c9e20c4eb5c675dfd2b52455c'),
    'wayland-protocols': ('https://gitlab.freedesktop.org/wayland/wayland-protocols', '1.50'),
}

def run(*args, **options): subprocess.run([str(a) for a in args], check=True, **options)

def fetch(*names):
    SRC.mkdir(parents=True, exist_ok=True)
    for name in names:
        if name in REPOS:
            url, revision = REPOS[name]
            if not (SRC / name).exists(): run('git', 'clone', '-q', url, SRC / name)
            run('git', '-C', SRC / name, 'checkout', '-q', revision)
            continue
        file = SRC / name
        url, digest = FILES[name]
        if not file.exists(): urllib.request.urlretrieve(url + name, file)
        if hashlib.sha256(file.read_bytes()).hexdigest() != digest: raise SystemExit(f'{file}: not the file expected; delete it and try again')
        if name.endswith('.tar.gz') and not (SRC / name[:-7]).exists():
            with tarfile.open(file) as tar: tar.extractall(SRC, filter='tar')

def foot():
    deps = WORK / 'foot-deps'
    paths = ':'.join(str(deps / p) for p in ('lib64/pkgconfig', 'lib/pkgconfig', 'share/pkgconfig'))
    env = {**os.environ, 'FOOT_DEPS': str(deps), 'PKG_CONFIG_PATH': paths}
    if not deps.exists():
        run('make', '-s', '-C', SRC / 'utf8proc-2.12.0', 'install', f'prefix={deps}', 'CFLAGS=-O2 -fPIC')
        for name in ('tllist', 'wayland-protocols', 'fcft'):
            tests = ['-Dtests=false'] if name == 'wayland-protocols' else []
            run('meson', 'setup', '--buildtype=release', f'--prefix={deps}', *tests, WORK / f'build-{name}', SRC / name, env=env)
            run('ninja', '-C', WORK / f'build-{name}', 'install', env=env)
    run('sh', 'build.sh', 'release', cwd=WORK / 'build/foot', env=env)

# Release builds with each project's own flags: what it needs, how it is built, where the program is.
RIVALS = {
    'ghostty': (['libghostty-vt-1.1.0.tar.gz', 'libghostty-vt-1.1.0-deps.tar.gz'], 'libghostty-vt-1.1.0',
        ['zig', 'build', '--system', SRC / 'libghostty-vt-1.1.0-deps', '-Doptimize=ReleaseFast'], 'zig-out/bin/vt'),
    'blood': (['blood'], 'blood', None, 'vt'),
    'foot': (['foot', 'fcft', 'tllist', 'wayland-protocols', 'utf8proc-2.12.0.tar.gz'], 'foot', foot, 'vt'),
    'alacritty': (['alacritty'], 'alacritty', ['cargo', 'build', '-q', '--release', '--locked'], 'target/release/vt'),
    'cvt': ([], None, ['go', 'build', '-buildvcs=false', '-o', 'vt', '.'], 'vt'),
}

def native(names):
    (WORK / 'bin').mkdir(parents=True, exist_ok=True)
    root = HERE.parent
    run('gcc', '-O2', HERE / 'measure.c', '-o', WORK / 'bin/measure')
    run(root / 'tools/kova', 'build', '--release', 'cmd/kvt', cwd=root)
    shutil.copy2(root / 'kova-out/release/kvt', WORK / 'bin/kvt')
    for name in names or RIVALS:
        needs, source, command, program = RIVALS[name]
        build = WORK / 'build' / name
        (WORK / 'bin' / name).unlink(missing_ok=True)
        try:
            fetch(*needs)
            shutil.copytree(HERE / 'rivals' / name, build, dirs_exist_ok=True)
            if name == 'blood':
                shutil.copytree(build, SRC / 'blood/apps/vtdump', dirs_exist_ok=True)
                run('blood', 'build', '--release', 'vtdump.main', '-o', build / 'vt', cwd=SRC / 'blood')
            else:
                # The build files look for the source beside them.
                link = build / 'foot' if name == 'foot' else build.parent / source if source and source != name else None
                if link and not link.exists(): link.symlink_to(SRC / source)
                command() if callable(command) else run(*command, cwd=build)
            shutil.copy2(build / program, WORK / 'bin' / name)
        except (OSError, subprocess.CalledProcessError) as error:
            print(f'{name} left out: {error}', file=sys.stderr)

def node():
    js = HERE.parent / 'js'
    run('npm', 'ci', cwd=js)
    run('npm', 'run', 'build', cwd=js)
    run('node', 'bench/race.mjs', '--install', cwd=js, env={**os.environ, 'RACE_DIR': str(WORK / 'npm')})

if __name__ == '__main__':
    what = sys.argv[1:] or ['inputs', 'native', 'node']
    if 'inputs' in what:
        fetch('vtebench', 'alacritty', 'progit', 'libvterm-0.3.3.tar.gz', 'emoji-test.txt')
        make()
    if 'native' in what: native([n for n in what if n in RIVALS])
    if 'node' in what: node()
