# Headless races

From `js/`, after `npm run build` (or `npm run build -- --no-wasm-opt` for a comparison with unoptimized compiler output). `INPUTS` is a directory of 80×24 terminal recordings (`cat.bin`, etc.). `ONLY='^agent$'` needs no files. Use the same Node version, machine and inputs for every engine. Each command installs pinned rivals in a new temporary directory, or set `RACE_DIR` to an empty directory once and reuse it. No rivals are installed into this project.

```sh
node bench/race.mjs "$INPUTS"                          # fresh and agent operations
MODE=sustained node bench/race.mjs "$INPUTS"           # one live terminal per input
COUNTS=1 MODE=sustained node bench/race.mjs "$INPUTS"  # Linux perf stat; also works for fresh/native
NATIVE="$BIN" node bench/race.mjs "$INPUTS"             # native programs below
```

- `median[min-max]`, five samples after two warmups (`RUNS`, `WARM`). Engines rotate first place each round. Each JS engine has a persistent child process; time is measured there, with normal GC and without IPC. Only RSS tests force GC. `ONLY` filters row names by regex. Throughput is **write + read screen / write alone** in MiB/s. Count runs instead print **instructions / cycles per byte** for write + read. Run separately from timing: `perf stat` attaches to the Node process, including its worker threads, with counters disabled until the write. Control messages and concurrent JIT/GC are included. For short inputs especially, check the ranges.
- Same 64 KiB chunks, first 4 MiB per file or the entire agent log. Fresh excludes construction but pays for first use of a new terminal's memory. Sustained repeats the bytes without resetting. All engines get at least six passes and 12 MiB warmup, then up to ten extra passes together until adjacent three-pass medians differ by under 15% for each engine. Unsteady rows are reported. Don't compare sustained to fresh as if the screens or allocation work were identical.
- 80×24, 10,000 history rows, or `SCROLLBACK`; `history` needs the 10,000. `ENGINES=xterm,kvt` picks engines. Ghostty drops pages, not single lines. The coder addon accepts a byte budget, **not** rows: 16 MiB for 10,000 lines, and in proportion, holds the workload but can keep more in a long run. `opentui` has no setting for it. `kitty` and `wtghost` (`@wterm/ghostty`) log unknown sequences, which costs them some time. The benchmark uses the npm prebuild, not the separately built native library. For coder, redraw can use `formatPlain` because there is no history; the throughput check uses `getVisibleText`. `vtjs` uses `loadEngine` once and `format`; wongtty uses bulk `textRows`; wterm exposes only cell reads. The xterm-compatible pair await the last write callback, not an extra empty write. Synchronous engines don't pay a timer.
- After each pass compare plain screen text against xterm.js (native: kvt). Ignore trailing spaces per row and blank rows at the end. Report first differing row per engine and input on stderr; a disagreement isn't a speed win. No style, cursor or scrollback equivalence is implied. In the 80×24 set, `emoji` and `unicode` expose different column widths and grapheme grouping (xterm.js and JS kvt default to Unicode 6). Rio can store a literal tab instead of spaces. Look at the actual mismatches if changing versions or inputs.
- Microseconds: `line` writes and reads one line; `screen` redraws and reads all 24 rows, both medians of 500 awaited operations per sample. `history` appends to 10,000 lines then reads everything, `resize` narrows 80→60 after the same fill. Text results and the entire fill are checked outside timing. `new` creates an instance from a loaded engine. `first` is **milliseconds** from import through construction, write and line read in a fresh process, excluding Node startup. `idle` and `full` are **KiB** of incremental process RSS per retained terminal after GC, 100 with a short prompt or eight with 10,000 lines, after three baseline terminals. Repeat these rows in fresh processes, without extra warmup.

## Native

`BIN` contains `ghostty`, `wongtty`, `rio`, `blood`, `kvt`. Each command takes `80 24 FILE`, reads 64 KiB pieces and prints the 24 screen rows. Timing and counters include process startup, file reads, screen output and exit. Use `tools/kova build --release cmd/kvt` and the release Blood VT and Zig wrappers from the same corpus harness, with 10,000 lines. For Ghostty point the Zig wrapper's `build.zig.zon` dependency at a main checkout and build `zig build -Doptimize=ReleaseFast -Dcpu=native` with SIMD enabled. For Rust copy `bench/native` into a temporary directory alongside `rio` and `wongtty` checkouts:

```sh
cd native
RUSTFLAGS='-Ctarget-cpu=native' cargo build --release
cp target/release/vt-rust "$BIN/rio"
ln -s rio "$BIN/wongtty"   # executable name selects the engine
```

`kvt` lets output wait until the end (`kvt::Deferred`), as the C library does. With 64 MB files, so that startup is negligible, it was 3.0 times as fast as Ghostty `3aec13b` built for the same CPU, geometric mean of 16 outputs: 28 times on scrolling, 1.8 on emoji and 1.06 on mixed Unicode.

Record the actual revisions with results. Tested with Ghostty `3aec13b`, Rio `f581d2a`, wongtty `d29a479` and Blood 0.0.19.
