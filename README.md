# kvt

**A terminal emulator core in pure Kova, 1.7x faster than libghostty-vt, with a C ABI.**

## Quick Start

### C Library

Each [release](https://github.com/kovalang-org/kvt/releases) has a `kvt-<version>-<platform>.tar.gz` archive with `kvt.h`, static and shared libraries and a `pkg-config` file. You can link it without installing Kova.

```sh
v=0.1.0 p=linux-x86_64   # or linux-arm64, macos-arm64
d=kvt-$v-$p
curl -fLO https://github.com/kovalang-org/kvt/releases/download/v$v/$d.tar.gz
curl -fLO https://github.com/kovalang-org/kvt/releases/download/v$v/SHA256SUMS
sha256sum --ignore-missing -c SHA256SUMS   # macOS: shasum -a 256 --ignore-missing -c SHA256SUMS
tar xzf "$d.tar.gz"
```

Save this as `main.c`:

```c
#include <kvt.h>
#include <stdio.h>

int main(void) {
    KvtOptions opts = {.columns = 80, .rows = 2};
    Kvt *t = kvt_new(&opts, sizeof opts);
    if (!t) return 1;
    const char bytes[] = "loading\r\033[2Kready\r\n$ ";
    kvt_feed(t, bytes, sizeof bytes - 1);
    char text[128];
    kvt_dump(t, kvt_screen(t), KVT_DUMP_TEXT);
    size_t n = kvt_text(t, text, sizeof text);
    kvt_free(t);
    if (n > sizeof text) return 1;
    fwrite(text, 1, n, stdout);
    putchar('\n');
}
```

```sh
cc -std=c11 -I"$d" main.c "$d/libkvt.a" -lm -pthread -o app
./app
```

The carriage return moves the cursor back to the left edge. `ESC [ 2 K` clears the line, so you see `ready` above `$`, with no trace of `loading`. The [C guide](c/README.md) shows how to read individual cells and send replies back to the program.

### From Kova

In a Kova v0.2.0 package, add the dependency, save the example as `src/main.kova` and run `kova run`.

```sh
kova add https://github.com/kovalang-org/kvt@0.1.0
```

```kova
import kvt
import std
import std::stdout

fn main(io: std::Io) !std::IoError {
    var t = kvt::Terminal.new(kvt::Options{ columns: 80, rows: 2, .. })
    t->feed("loading\r\x1B[2Kready\r\n$ ")
    try stdout::print(t.screen_text(), io)
}
```

See the [guide](docs/guide.md) for the event loop, scrollback limits and kitty graphics.

## Benchmarks

Median of three runs on an AMD Ryzen 5 8600G running Linux, 24 December 2026. To run them yourself, use [`bench/build_vs_run`](https://github.com/kovalang-org/kova/tree/main/bench/build_vs_run) in the Kova repository.

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/pareto-dark.svg">
  <img src="docs/pareto-light.svg" width="640" alt="Release build and run speeds relative to foot. Figures in the table below.">
</picture>
</p>

Further right means faster to build and higher means faster to run, both relative to foot (C) on logarithmic scales.

Each core reads the 12 [vtebench](https://github.com/alacritty/vtebench) inputs in 64 KiB chunks. The timings don't include drawing. The screen is 80 × 24 with 10,000 lines of scrollback. The Unicode input omits 316 characters for which the cores disagree on width or joining.

Run time is the geometric mean over the 12 inputs. A wrong screen costs at least as much CPU time as the slowest correct one. That affects cvt on one input.

| Program | Language | Compile time | Run time | Compile memory | Right / 12 |
| --- | --- | ---: | ---: | ---: | ---: |
| **kvt** | Kova | **0.076 s** (1×) | **0.080 s** (1×) | **60 MB** (1×) | 12 |
| [blood-vt](https://github.com/anomalyco/blood/tree/v0.0.19/pkg/vt) | Blood | 9.54 s (126×) | 0.104 s (1.29×) | 309 MB (5.12×) | 12 |
| [libghostty-vt](https://github.com/ghostty-org/ghostty) | Zig | 53.5 s (709×) | 0.134 s (1.66×) | 796 MB (13×) | 12 |
| [foot](https://codeberg.org/dnkl/foot) | C | 2.68 s (35×) | 0.240 s (2.98×) | 86 MB (1.43×) | 12 |
| [alacritty_terminal](https://github.com/alacritty/alacritty) | Rust | 23.0 s (304×) | 0.284 s (3.53×) | 399 MB (6.62×) | 12 |
| [cvt](https://github.com/charmbracelet/cvt) | Go | 3.35 s (44×) | 0.991 s (12×) | 134 MB (2.22×) | 11 |

Times are CPU time, and lower is better; in brackets, how many times kvt's. Compile time is a clean release build, and compile memory the peak of its largest process. Each build is the terminal core and a command that feeds it the input, not a GUI.

The CPU time of each input, in milliseconds:

| Test | kvt | blood-vt | libghostty-vt | foot | alacritty_terminal | cvt |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `cursor_motion` | **77** | 88 | 123 | 136 | 168 | 548 |
| `dense_cells` | **80** | 99 | 110 | 158 | 208 | 519 |
| `light_cells` | 134 | **117** | 185 | 1,648 | 1,709 | 5,052 |
| `medium_cells` | **65** | 91 | 149 | 188 | 205 | 684 |
| `scrolling` | **68** | 114 | 197 | 184 | 143 | 887 |
| `scrolling_bottom_region` | **98** | 152 | 232 | 167 | 165 | 854 |
| `scrolling_bottom_small_region` | **71** | 100 | 142 | 126 | 211 | 500 |
| `scrolling_fullscreen` | **80** | 89 | 103 | 760 | 1,427 | 4,901 |
| `scrolling_top_region` | **93** | 100 | 144 | 108 | 323 | 553 |
| `scrolling_top_small_region` | **85** | 100 | 141 | 118 | 215 | 487 |
| `sync_medium_cells` | **71** | 100 | 158 | 378 | 225 | 1,138 |
| `unicode` | 65 | 107 | **41** | 390 | 202 | wrong |

## Compatibility

When terminals disagree, [xterm](https://invisible-island.net/xterm/ctlseqs/ctlseqs.html) decides. [PORTING.md](PORTING.md) lists deliberate differences. In particular, kvt reads UTF-8 only, groups joined emoji into one cell and rewraps the main screen and scrollback on resize. The alternate screen doesn't rewrap.

The C API has [a few omissions](c/README.md#not-there), including the full history of shell commands.

## Credits

kvt takes tests from Paul Evans's [libvterm](https://www.leonerd.org.uk/code/libvterm/). The keyboard, mouse and paste tests also draw on [Ghostty](https://github.com/ghostty-org/ghostty) by Mitchell Hashimoto and contributors, as does the table for image placeholders. The parser follows [Blood's vt](https://github.com/anomalyco/blood/tree/v0.0.19/pkg/vt), the cell layout follows Ghostty and the row table follows [foot](https://codeberg.org/dnkl/foot).

## Status

The APIs may change before 1.0. Releases cover Linux (x86-64 and arm64) and macOS 15 or later (Apple silicon). The C library needs glibc 2.34 or later on Linux.

Found a bug? Open an issue with the version, your platform, the smallest input that shows it, and what you expected.

### Build From Source

You need a C compiler and [Kova](https://github.com/kovalang-org/kova) v0.2.0. From the repository root:

```sh
curl -fsSL https://raw.githubusercontent.com/kovalang-org/kova/main/install.sh | KOVA_VERSION=0.2.0 sh
tools/kova build --release
tools/kova test --release
```

The build writes the command, header and libraries to `kova-out/release/`. The [C tests](c/test/run) cover C11, C++ and Python and include a run with Clang’s sanitizers.

## License

[MIT](LICENSE). Include [NOTICES](NOTICES) when redistributing the command or libraries.
