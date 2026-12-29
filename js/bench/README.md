# Headless races

[vtebench.py](vtebench.py) races this package and seven others on npm on the 12 benchmarks of [vtebench](https://github.com/alacritty/vtebench), at 80 × 24. On Linux with Python 3.12 and Node.js 24, on a machine that does nothing else:

```sh
js/bench/vtebench.py setup   # once: the inputs, this package and the others
js/bench/vtebench.py run     # prints the tables; `report` prints them again
```

vtebench's own runner isn't used: each terminal gets the output of its scripts directly. `unicode` leaves out the 316 characters in [unicode-dropped.txt](unicode-dropped.txt), whose width or joining terminals disagree on, since each shifts all text after it. This package doesn't process output that has scrolled out of the scrollback before anything reads the terminal. In five of the scrolling benchmarks that is most of it. `ghostty-opentui` isn't here: it keeps all output, with no limit to set, and took over 7 GB on the scrolling benchmarks. The native cores are raced in the [Kova repository](https://github.com/kovalang-org/kova/tree/main/bench/build_vs_run).

It runs [race.mjs](race.mjs), from `js/` by itself, with `INPUTS` the `inputs` directory that the setup made:

```sh
MODE=sustained node bench/race.mjs "$INPUTS"           # one live terminal per input
MODE=operations node bench/race.mjs "$INPUTS"          # single operations, start and memory; needs no files
MODE=peak node bench/race.mjs "$INPUTS"                # peak memory of a new process, in KB
node bench/race.mjs "$INPUTS"                          # fresh terminals, and the operations
COUNTS=1 MODE=sustained node bench/race.mjs "$INPUTS"  # Linux perf stat
```

`ONLY='^unicode$'` picks rows, `ENGINES=xterm,kvt` engines, `SCROLLBACK=1000` the history, `OUT=file.json` also stores all samples. Each command installs the pinned rivals in a new temporary directory; set `RACE_DIR` to use one again. None is installed into this project. `npm run build -- --no-wasm-opt` first compares unoptimized compiler output.

- `median[min-max]`, five samples after two warmups (`RUNS`, `WARM`). Engines rotate first place each round. Each JS engine has a persistent child process; time is measured there, with normal GC and without IPC. Only RSS tests force GC. `ONLY` filters row names by regex. Throughput is **write + read screen / write alone** in MiB/s. Count runs instead print **instructions / cycles per byte** for write + read. Run separately from timing: `perf stat` attaches to the Node process, including its worker threads, with counters disabled until the write. Control messages and concurrent JIT/GC are included. For short inputs especially, check the ranges.
- Same 64 KiB chunks up to 4 MiB per file. Fresh excludes construction but pays for first use of a new terminal's memory. Sustained repeats the bytes without resetting. All engines get at least six passes and 12 MiB warmup, then up to ten extra passes together until adjacent three-pass medians differ by under 15% for each engine. Unsteady rows are reported. Don't compare sustained to fresh as if the screens or allocation work were identical.
- 80×24, 10,000 history rows unless `SCROLLBACK` says otherwise; `history` and `resize` run only with that many. Ghostty drops pages, not single lines. The coder addon accepts a byte budget, **not** rows: 16 MiB for 10,000 lines, and in proportion, holds the workload but can keep more in a long run. `kitty` and `wtghost` (`@wterm/ghostty`) log unknown sequences, which costs them some time. Coder's is the npm prebuild. For coder, redraw can use `formatPlain` because there is no history; the throughput check uses `getVisibleText`. `vtjs` uses `loadEngine` once and `format`; wongtty uses bulk `textRows`; wterm exposes only cell reads. The xterm-compatible pair await the last write callback, not an extra empty write. Synchronous engines don't pay a timer.
- After each pass compare plain screen text against xterm.js. Ignore trailing spaces per row and blank rows at the end. Report first differing row per engine and input on stderr; a disagreement isn't a speed win. No style, cursor or scrollback equivalence is implied. `unicode` exposes different column widths and grapheme grouping (xterm.js and JS kvt default to Unicode 6). Look at the actual mismatches if changing versions or inputs.
- Microseconds: `line` writes and reads one line; `screen` redraws and reads all 24 rows, both medians of 500 awaited operations per sample. `history` appends to 10,000 lines then reads everything, `resize` narrows 80→60 after the same fill. Text results and the entire fill are checked outside timing. `new` creates an instance from a loaded engine. `first` is **milliseconds** from import through construction, write and line read in a fresh process, excluding Node startup. `idle` and `full` are **KiB** of incremental process RSS per retained terminal after GC, 100 with a short prompt or eight with 10,000 lines, after three baseline terminals. Repeat these rows in fresh processes, without extra warmup.
