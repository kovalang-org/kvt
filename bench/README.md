# Benchmarks

How fast terminal cores read output, and how much memory that takes. Nothing is drawn. There are two races, never to be mixed in one table:

- **Native:** kvt, [libghostty-vt](https://github.com/ghostty-org/ghostty) 1.1.0 (Zig), [Blood's vt](https://github.com/anomalyco/blood/tree/v0.0.26/pkg/vt) 0.0.26, [foot](https://codeberg.org/dnkl/foot) 1.29.0 (C), [alacritty_terminal](https://github.com/alacritty/alacritty) 0.26.0 (Rust) and [cvt](https://github.com/charmbracelet/cvt) 1.1.0 (Go).
- **Node.js:** [@kovalang/kvt-headless](../js), `@xterm/headless` and the other headless terminals on npm that we know of. The versions are in [js/bench/race.mjs](../js/bench/race.mjs).

## Run

On Linux, with Python 3.12, Node.js 24, git, gcc, and Kova as in the [main README](../README.md):

```sh
bench/setup.py           # sources, inputs, builds and npm packages, once; or one of: inputs native node
bench/native.py run      # prints the tables; `report` prints them again
bench/node.py run
```

The native rivals also need zig 0.17, cargo, go and blood 0.0.26 on the `PATH`, and foot needs meson, ninja, wayland-scanner, pixman, wayland, xkbcommon, fontconfig and harfbuzz. One that can't be built is reported and left out. Everything fetched is pinned by commit or SHA-256 and goes to `bench/work`, or to `BENCH_DIR`. The measurements are written to `bench/results`.

Restart the machine, close everything else and don't touch it during a run.

## Inputs

All at 80 × 24. The two groups have separate means.

**vtebench:** all 12 benchmarks of [vtebench](https://github.com/alacritty/vtebench), Alacritty's suite, at `ead8003`. `unicode` isn't quite as published: it leaves out the 316 characters in [unicode-dropped.txt](unicode-dropped.txt), whose width or joining terminals disagree on, since each shifts all text after it.

**Real programs:** ours.

| Input | What |
| --- | --- |
| `vim`, `nvim` | the same editing session in a C file: scrolling, searching, typing, split windows |
| `htop` | 40 processes, scrolled and sorted |
| `build` | cargo with its progress bar, then gcc with coloured warnings |
| `less` | a man page: paging, searching |
| `tmux` | panes, windows, copy mode, `git log`, `ls` |
| `ls` | `ls -goR --color` of a source tree |
| `gitlog` | `git log -p --color`, 150 commits of Alacritty |
| `cat` | C source, no colours |
| `cjk` | the Chinese, Japanese and Korean text of Pro Git |
| `emoji` | Unicode's `emoji-test.txt` |
| `agent` | made up: what a coding agent's terminal might show (`js/bench/log.mjs`). Node.js race only |

The first seven were recorded once and are in [recordings](recordings). The others are made again from pinned sources.

## Rules

- Each core gets the same bytes in pieces of 64 KiB, and its screen is read and compared with the others'. So a core that puts work off has to do it within the measured time.
- **Native:** a process reads 64 MB (`SIZE`) from a file and prints the screen. Wall time, start to exit, median of five after one run that doesn't count. 10,000 lines of scrollback. Peak memory is the process's largest resident set. The builds are releases with each project's own flags. Zig builds for the CPU at hand, so Ghostty may use instructions that the others don't.
- **Node.js:** one terminal per input, warmed up, then median of five passes over up to 4 MB, from the first write until the screen has been read. At 1,000 lines of scrollback, the default of xterm.js, and at 10,000. Peak memory is that of a new process that sends 32 MB through one terminal; Node.js alone is a row of its own. [js/bench/README.md](../js/bench/README.md) says more, also about the single operations.
- A native core whose final screen isn't what most show is marked, and counts no faster than the slowest right one. Not for `emoji`: two standards disagree there on what one character is. In Node.js, the screens that differ from xterm.js's are listed: with `emoji` and `unicode` that is because xterm.js and this package use the widths of Unicode 6 by default.
- kvt runs as its command does, with output that waits until the screen is read (`kvt::Deferred`), as in the C library and the npm package.
