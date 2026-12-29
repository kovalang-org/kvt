# Benchmarks

How the numbers in the [root README](../../README.md#benchmarks) were measured, and the results of each workload. All of them use the 12 benchmarks of [vtebench](https://github.com/alacritty/vtebench) on an AMD Ryzen 5 8600G running Linux, with a screen of 80 × 24 and input in 64 KiB chunks.

- **Skipped output.** kvt never processes what has scrolled out of the scrollback before the screen is read. In five of the scrolling benchmarks that is most of the output. The final screens are the same.
- **Dropped characters.** `unicode` leaves out the 316 characters in [unicode-dropped.txt](unicode-dropped.txt), whose width or joining terminals disagree on, since each shifts all text after it.

## Native cores

We measured kvt 0.2.2 with Kova 0.3.3 and blood-vt with Blood 0.0.26 on 29 December 2026, and the other programs on 27 December. Figures are medians of three measurements, in wall time, with 4 CPUs allowed for builds and 1 CPU for runs. To run them yourself, use [`bench/build_vs_run`](https://github.com/kovalang-org/kova/tree/main/bench/build_vs_run) in the Kova repository.

| Program | Language | Build wall time | Run wall time | Compile memory | Right / 12 |
| --- | --- | ---: | ---: | ---: | ---: |
| **kvt** | Kova | **0.0788 s** (1×) | **0.0192 s** (1×) | 89 MB (1×) | 12 |
| kvt (WASM) | Kova | 4.20 s (53.3×) | 0.0987 s (5.14×) | 225 MB (2.53×) | 12 |
| [blood-vt](https://github.com/anomalyco/blood/tree/v0.0.26/pkg/vt) | Blood | 4.54 s (57.6×) | 0.119 s (6.21×) | 321 MB (3.61×) | 12 |
| [libghostty-vt](https://github.com/ghostty-org/ghostty) | Zig | 34.9 s (443×) | 0.133 s (6.95×) | 784 MB (8.81×) | 12 |
| [foot](https://codeberg.org/dnkl/foot) | C | 2.22 s (28.1×) | 0.242 s (12.6×) | **86 MB** (0.966×) | 12 |
| [alacritty_terminal](https://github.com/alacritty/alacritty) | Rust | 7.12 s (90.3×) | 0.284 s (14.8×) | 399 MB (4.48×) | 12 |
| [cvt](https://github.com/charmbracelet/cvt) | Go | 1.36 s (17.3×) | 1.01 s (52.7×) | 135 MB (1.52×) | 11 |

Lower is better; in brackets, how many times kvt's.

- **Build** is a clean release build of the terminal core and a command that feeds it the input, not a GUI. Compile memory is the peak of its largest process.
- **Run** is the geometric mean over the 12 inputs, with 10,000 lines of scrollback and without drawing. On the five inputs that kvt mostly skips it is 28 to 50 times faster than libghostty-vt, and 1.1 to 3.3 times on the other seven.
- **kvt (WASM)** is the npm package in Node.js 24.14, timed from the start of the process, with `kvt`'s own character widths. Its build includes `wasm-opt` and the JavaScript bundle. It is 1.4 times faster than libghostty-vt over the 12 inputs: 3.4 times on the five that it mostly skips, but 1.3 times slower on the other seven.
- **A wrong screen** costs at least as much wall time as the slowest correct one. That affects cvt on one input.

The wall time of each input, in milliseconds:

| Test | kvt | kvt (WASM) | blood-vt | libghostty-vt | foot | alacritty_terminal | cvt |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `cursor_motion` | **62** | 151 | 115 | 123 | 137 | 169 | 557 |
| `dense_cells` | **33** | 106 | 130 | 108 | 161 | 211 | 529 |
| `light_cells` | 135 | 245 | **130** | 184 | 1,653 | 1,688 | 5,053 |
| `medium_cells` | **58** | 182 | 107 | 154 | 188 | 209 | 690 |
| `scrolling` | **7.2** | 66 | 130 | 201 | 185 | 142 | 946 |
| `scrolling_bottom_region` | **4.6** | 49 | 178 | 230 | 171 | 167 | 921 |
| `scrolling_bottom_small_region` | **3.1** | 45 | 114 | 143 | 127 | 214 | 494 |
| `scrolling_fullscreen` | **71** | 158 | 93 | 103 | 762 | 1,425 | 4,900 |
| `scrolling_top_region` | **3.1** | 48 | 110 | 143 | 110 | 317 | 601 |
| `scrolling_top_small_region` | **3.0** | 48 | 115 | 131 | 119 | 208 | 491 |
| `sync_medium_cells` | **63** | 176 | 120 | 160 | 377 | 226 | 1,125 |
| `unicode` | **37** | 129 | 107 | 42 | 390 | 204 | wrong |

## npm packages

Medians, measured on 29 December 2026 with Node.js 24. [rivals.mjs](rivals.mjs) has how each package is called.

Milliseconds for 4 MiB of output with the default 1,000 lines of scrollback, lower is better. A terminal that is already warmed up gets the output, then its screen is read. The mean is geometric. With 10,000 lines kvt is 51x faster than xterm.js.

These times don't compare with those of the native cores, which start a new process for each input and get larger ones. `kvt (WASM)` in that table is this package, measured as they are.

| Test | **kvt** | xterm.js | wongtty | ghostty-vt-js | kitty-vt-wasm | libghostty-vt-node | @wterm/ghostty | @wterm/core |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `cursor_motion` | **6.6** | 36 | 15 | 21 | 24 | 24 | 13 | 28 |
| `dense_cells` | **3.2** | 31 | 14 | 16 | 16 | 36 | 36 | 14 |
| `light_cells` | **1.8** | 32 | 8.1 | 6.1 | 17 | 49 | 28 | 11 |
| `medium_cells` | **8.0** | 53 | 20 | 27 | 27 | 44 | 47 | 28 |
| `scrolling` | **2.2** | 182 | 85 | 83 | 200 | 70 | 93 | 308 |
| `scrolling_bottom_region` | **1.6** | 1,250 | 58 | 65 | 108 | 70 | 89 | 541 |
| `scrolling_bottom_small_region` | **2.1** | 1,290 | 83 | 63 | 105 | 77 | 93 | 364 |
| `scrolling_fullscreen` | **1.6** | 53 | 15 | 12 | 35 | 51 | 35 | 39 |
| `scrolling_top_region` | **1.9** | 1,379 | 67 | 66 | 108 | 67 | 114 | 563 |
| `scrolling_top_small_region` | **1.8** | 1,333 | 63 | 63 | 108 | 68 | 111 | 364 |
| `sync_medium_cells` | **8.5** | 55 | 19 | 27 | 41 | 43 | 49 | 27 |
| `unicode` | **5.1** | 26 | 17 | 12 | 27 | 45 | 51 | 59 |
| **Mean** | **3.0** | 143 | 29 | 29 | 49 | 51 | 53 | 82 |
| kvt is faster by |  | **48x** | **9.5x** | **9.5x** | **16x** | **17x** | **18x** | **27x** |

Memory and single operations, lower is better:

|  | **kvt** | xterm.js | wongtty | ghostty-vt-js | kitty-vt-wasm | libghostty-vt-node | @wterm/ghostty | @wterm/core |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Peak memory of the process, MB | 81 | 109 | 85 | 88 | 93 | **69** | 101 | 80 |
| Idle terminal, KB | 221 | 516 | 88 | 915 | 6,618 | **60** | 911 | 904 |
| Terminal with 10,000 lines, MB | 6.7 | 17 | **0.84** | 7.3 | 27 | 6.5 | 9.9 | 11 |
| Create a terminal, ms | 0.31 | 0.23 | **0.022** | 0.82 | 3.2 | 0.07 | 0.45 | 0.41 |
| Import to the first line, ms | 11 | 13 | 29 | 32 | 13 | **4.6** | 50 | 4.8 |
| Write and read a line, µs | 3.1 | 1,063 | **1.3** | 7.1 | 2.7 | 2.2 | 24 | 3.1 |
| Redraw and read the screen, µs | **8.3** | 1,096 | 14 | 18 | 38 | 37 | 84 | 53 |
| Add and read 10,000 lines, ms | 1.8 | 5.5 | **0.73** | 2.4 | 4.3 | 6.2 | 49 | 34 |
| Narrow 10,000 lines, ms | 8.1 | 9.5 | 5.4 | 5.4 | 10 | **5.3** | 6.8 | 25 |

Package size is the npm download, the compressed package with those it depends on: 148 KB for kvt and 478 KB for xterm.js, which includes its source maps. In a browser xterm.js is smaller: both bundles are about 183 KB, but gzip makes that 46 KB for xterm.js and 120 KB for kvt, whose WebAssembly is already packed.

### Run it

[vtebench.py](vtebench.py) races this package and seven others on npm. On Linux with Python 3.12 and Node.js 24, on a machine that does nothing else:

```sh
js/bench/vtebench.py setup   # once: the inputs, this package and the others
js/bench/vtebench.py run     # prints the tables; `report` prints them again
```

vtebench's own runner isn't used: each terminal gets the output of its scripts directly. `ghostty-opentui` isn't here: it keeps all output, with no limit to set, and took over 7 GB on the scrolling benchmarks.

It runs [race.mjs](race.mjs), from `js/` by itself, with `INPUTS` the `inputs` directory that the setup made:

```sh
MODE=sustained node bench/race.mjs "$INPUTS"           # one live terminal per input
MODE=operations node bench/race.mjs "$INPUTS"          # single operations, start and memory; needs no files
MODE=peak node bench/race.mjs "$INPUTS"                # peak memory of a new process, in KB
node bench/race.mjs "$INPUTS"                          # fresh terminals, and the operations
COUNTS=1 MODE=sustained node bench/race.mjs "$INPUTS"  # Linux perf stat
```

`ONLY='^unicode$'` picks rows, `ENGINES=xterm,kvt` engines, `SCROLLBACK=1000` the history, `OUT=file.json` also stores all samples. Each command installs the pinned rivals in a new temporary directory; set `RACE_DIR` to use one again. None is installed into this project. `npm run build -- --no-wasm-opt` first compares unoptimized compiler output.

### How it measures

- `median[min-max]`, five samples after two warmups (`RUNS`, `WARM`). Engines rotate first place each round. Each JS engine has a persistent child process; time is measured there, with normal GC and without IPC. Only RSS tests force GC. `ONLY` filters row names by regex. Throughput is **write + read screen / write alone** in MiB/s. Count runs instead print **instructions / cycles per byte** for write + read. Run separately from timing: `perf stat` attaches to the Node process, including its worker threads, with counters disabled until the write. Control messages and concurrent JIT/GC are included. For short inputs especially, check the ranges.
- Same 64 KiB chunks up to 4 MiB per file. Fresh excludes construction but pays for first use of a new terminal's memory. Sustained repeats the bytes without resetting. All engines get at least six passes and 12 MiB warmup, then up to ten extra passes together until adjacent three-pass medians differ by under 15% for each engine. Unsteady rows are reported. Don't compare sustained to fresh as if the screens or allocation work were identical.
- 80×24, 10,000 history rows unless `SCROLLBACK` says otherwise; `history` and `resize` run only with that many. Ghostty drops pages, not single lines. The coder addon accepts a byte budget, **not** rows: 16 MiB for 10,000 lines, and in proportion, holds the workload but can keep more in a long run. `kitty` and `wtghost` (`@wterm/ghostty`) log unknown sequences, which costs them some time. Coder's is the npm prebuild. For coder, redraw can use `formatPlain` because there is no history; the throughput check uses `getVisibleText`. `vtjs` uses `loadEngine` once and `format`; wongtty uses bulk `textRows`; wterm exposes only cell reads. The xterm-compatible pair await the last write callback, not an extra empty write. Synchronous engines don't pay a timer.
- After each pass compare plain screen text against xterm.js. Ignore trailing spaces per row and blank rows at the end. Report first differing row per engine and input on stderr; a disagreement isn't a speed win. No style, cursor or scrollback equivalence is implied. `unicode` exposes different column widths and grapheme grouping (xterm.js and JS kvt default to Unicode 6). Look at the actual mismatches if changing versions or inputs.
- Microseconds: `line` writes and reads one line; `screen` redraws and reads all 24 rows, both medians of 500 awaited operations per sample. `history` appends to 10,000 lines then reads everything, `resize` narrows 80→60 after the same fill. Text results and the entire fill are checked outside timing. `new` creates an instance from a loaded engine. `first` is **milliseconds** from import through construction, write and line read in a fresh process, excluding Node startup. `idle` and `full` are **KiB** of incremental process RSS per retained terminal after GC, 100 with a short prompt or eight with 10,000 lines, after three baseline terminals. Repeat these rows in fresh processes, without extra warmup.
