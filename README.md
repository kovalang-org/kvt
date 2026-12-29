# kvt

**A terminal emulator core in pure Kova, 7x faster than libghostty-vt on [vtebench](https://github.com/alacritty/vtebench), with a C ABI.**

## Quick Start

### C Library

Each [release](https://github.com/kovalang-org/kvt/releases) has a `kvt-<version>-<platform>.tar.gz` archive with `kvt.h`, static and shared libraries and a `pkg-config` file. You can link it without installing Kova.

```sh
v=0.2.2 p=linux-x86_64   # or linux-arm64, macos-arm64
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

In a Kova v0.3.3 package, add the dependency, save the example as `src/main.kova` and run `kova run`.

```sh
kova add https://github.com/kovalang-org/kvt@0.2.2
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

We measured kvt 0.2.2 with Kova 0.3.3 and blood-vt with Blood 0.0.26 on 29 December 2026, and the other programs on 27 December. Median of three measurements on an AMD Ryzen 5 8600G running Linux. Wall time with 4 CPUs allowed for builds and 1 CPU for runs. To run them yourself, use [`bench/build_vs_run`](https://github.com/kovalang-org/kova/tree/main/bench/build_vs_run) in the Kova repository.

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/pareto-dark.svg">
  <img src="docs/pareto-light.svg" width="640" alt="Release build and run speeds by wall time (4 CPUs to build, 1 CPU to run) relative to foot. Figures in the table below.">
</picture>
</p>

Further right means faster to build and higher means faster to run, both relative to foot (C) on logarithmic scales.

Each core reads the 12 [vtebench](https://github.com/alacritty/vtebench) inputs in 64 KiB chunks. The timings don't include drawing. The screen is 80 × 24 with 10,000 lines of scrollback. The Unicode input omits 316 characters for which the cores disagree on width or joining.

Run time is the geometric mean over the 12 inputs. kvt never reads what has scrolled out of the scrollback before the screen is read, which is most of the output in five of the scrolling inputs. There it is 28 to 50 times faster than libghostty-vt, and 1.1 to 3.3 times on the other seven. The final screens are the same. A wrong screen costs at least as much wall time as the slowest correct one. That affects cvt on one input.

| Program | Language | Build wall time | Run wall time | Compile memory | Right / 12 |
| --- | --- | ---: | ---: | ---: | ---: |
| **kvt** | Kova | **0.0788 s** (1×) | **0.0192 s** (1×) | 89 MB (1×) | 12 |
| [blood-vt](https://github.com/anomalyco/blood/tree/v0.0.26/pkg/vt) | Blood | 4.54 s (57.6×) | 0.119 s (6.21×) | 321 MB (3.61×) | 12 |
| [libghostty-vt](https://github.com/ghostty-org/ghostty) | Zig | 34.9 s (443×) | 0.133 s (6.95×) | 784 MB (8.81×) | 12 |
| [foot](https://codeberg.org/dnkl/foot) | C | 2.22 s (28.1×) | 0.242 s (12.6×) | **86 MB** (0.966×) | 12 |
| [alacritty_terminal](https://github.com/alacritty/alacritty) | Rust | 7.12 s (90.3×) | 0.284 s (14.8×) | 399 MB (4.48×) | 12 |
| [cvt](https://github.com/charmbracelet/cvt) | Go | 1.36 s (17.3×) | 1.01 s (52.7×) | 135 MB (1.52×) | 11 |

Lower is better; in brackets, how many times kvt's. Compile time is a clean release build, and compile memory the peak of its largest process. Each build is the terminal core and a command that feeds it the input, not a GUI.

The wall time of each input, in milliseconds:

| Test | kvt | blood-vt | libghostty-vt | foot | alacritty_terminal | cvt |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `cursor_motion` | **62** | 115 | 123 | 137 | 169 | 557 |
| `dense_cells` | **33** | 130 | 108 | 161 | 211 | 529 |
| `light_cells` | 135 | **130** | 184 | 1,653 | 1,688 | 5,053 |
| `medium_cells` | **58** | 107 | 154 | 188 | 209 | 690 |
| `scrolling` | **7.2** | 130 | 201 | 185 | 142 | 946 |
| `scrolling_bottom_region` | **4.6** | 178 | 230 | 171 | 167 | 921 |
| `scrolling_bottom_small_region` | **3.1** | 114 | 143 | 127 | 214 | 494 |
| `scrolling_fullscreen` | **71** | 93 | 103 | 762 | 1,425 | 4,900 |
| `scrolling_top_region` | **3.1** | 110 | 143 | 110 | 317 | 601 |
| `scrolling_top_small_region` | **3.0** | 115 | 131 | 119 | 208 | 491 |
| `sync_medium_cells` | **63** | 120 | 160 | 377 | 226 | 1,125 |
| `unicode` | **37** | 107 | 42 | 390 | 204 | wrong |

## Compatibility

When terminals disagree, [xterm](https://invisible-island.net/xterm/ctlseqs/ctlseqs.html) decides. [PORTING.md](PORTING.md) lists deliberate differences. In particular, kvt reads UTF-8 only, groups joined emoji into one cell and rewraps the main screen and scrollback on resize. The alternate screen doesn't rewrap.

The C API has [a few omissions](c/README.md#not-there), including the full history of shell commands.

## Credits

kvt takes tests from Paul Evans's [libvterm](https://www.leonerd.org.uk/code/libvterm/). The keyboard, mouse and paste tests also draw on [Ghostty](https://github.com/ghostty-org/ghostty) by Mitchell Hashimoto and contributors, as does the table for image placeholders. The parser follows [Blood's vt](https://github.com/anomalyco/blood/tree/v0.0.19/pkg/vt), the cell layout follows Ghostty and the row table follows [foot](https://codeberg.org/dnkl/foot).

## Status

The APIs may change before 1.0. Releases cover Linux (x86-64 and arm64) and macOS 15 or later (Apple silicon). The C library needs glibc 2.34 or later on Linux.

Found a bug? Open an issue with the version, your platform, the smallest input that shows it, and what you expected.

### Build From Source

You need a C compiler and [Kova](https://github.com/kovalang-org/kova) v0.3.3. From the repository root:

```sh
curl -fsSL https://raw.githubusercontent.com/kovalang-org/kova/v0.3.3/install.sh | KOVA_VERSION=0.3.3 sh
tools/kova build --release
tools/kova test --release
```

The build writes the command, header and libraries to `kova-out/release/`. The [C tests](c/test/run) cover C11, C++ and Python and include a run with Clang’s sanitizers.

## License

[MIT](LICENSE). Include [NOTICES](NOTICES) when redistributing the command or libraries.
