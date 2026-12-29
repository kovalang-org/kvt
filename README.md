# kvt

**The fastest terminal emulator core, for JavaScript and C. 48x faster than [@xterm/headless](https://www.npmjs.com/package/@xterm/headless) in Node.js, 7x faster than [libghostty-vt](https://github.com/ghostty-org/ghostty) natively.**

A drop-in replacement for `@xterm/headless`, and a C library with no dependencies. Written in pure [Kova](https://github.com/kovalang-org/kova).

<p align="center">
<a href="https://github.com/kovalang-org/kvt/blob/main/js/bench/README.md">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/kovalang-org/kvt/main/docs/speed-dark.svg">
  <img src="https://raw.githubusercontent.com/kovalang-org/kvt/main/docs/speed-light.svg" width="640" alt="Run speed on vtebench. In Node.js, kvt is 48x faster than @xterm/headless, wongtty 5x and @coder/libghostty-vt-node 2.8x. Natively, kvt is 7x faster than libghostty-vt and blood-vt 1.1x; foot, alacritty_terminal and cvt are slower.">
</picture>
</a>
</p>

Run speed on vtebench, longer is faster. See [Benchmarks](#benchmarks).

## Quick Start

### JavaScript

`@kovalang/kvt-headless` is a drop-in replacement for `@xterm/headless` 6.0.0, compiled to WebAssembly. It runs in Node.js and browsers, with no dependencies.

```sh
npm install @kovalang/kvt-headless
```

```js
import { Terminal } from '@kovalang/kvt-headless' // was '@xterm/headless'

const terminal = new Terminal({ cols: 80, rows: 24, allowProposedApi: true })
terminal.write('loading\r\x1b[2Kready', () => {
    console.log(terminal.buffer.active.getLine(0).translateToString(true)) // ready
})
```

To switch without changing code, install it under the old name:

```sh
npm install @xterm/headless@npm:@kovalang/kvt-headless
```

The [JavaScript guide](https://github.com/kovalang-org/kvt/blob/main/docs/js.md) covers addons, character widths and differences from xterm.js.

### C

**Download a [release](https://github.com/kovalang-org/kvt/releases)**, which has the header, static and shared libraries and a `pkg-config` file:

```sh
d=kvt-0.2.2-linux-x86_64   # or linux-arm64, macos-arm64
curl -fL https://github.com/kovalang-org/kvt/releases/download/v0.2.2/$d.tar.gz | tar xz
```

**Save this as `main.c`**:

```c
#include <kvt.h>
#include <stdio.h>

int main(void) {
    KvtOptions options = {.columns = 80, .rows = 2};
    Kvt *t = kvt_new(&options, sizeof options);
    if (!t) return 1;
    const char output[] = "loading\r\033[2Kready\r\n$ ";
    kvt_feed(t, output, sizeof output - 1);

    char text[512];
    kvt_dump(t, kvt_screen(t), KVT_DUMP_TEXT);
    size_t size = kvt_text(t, text, sizeof text);
    kvt_free(t);
    if (size > sizeof text) return 1;
    printf("%.*s\n", (int)size, text);
}
```

**Build and run it**:

```sh
cc -I$d main.c $d/libkvt.a -lm -pthread -o app
./app    # `ready`, then `$`: the escape codes erased `loading`
```

The [C guide](https://github.com/kovalang-org/kvt/blob/main/docs/c.md) covers cells, colours, images and Python.

### Kova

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

The [Kova guide](https://github.com/kovalang-org/kvt/blob/main/docs/guide.md) covers the event loop and everything below.

## Features

The C and Kova libraries have all of these. The JavaScript package has the API of `@xterm/headless`.

- **Skips what nobody sees**: output that scrolls out of the scrollback before you read it is never processed, while events and replies still arrive. In Kova, use `kvt::Deferred` for this.
- **Redraws only what changed**: ask which lines changed since your last frame.
- **Modern Unicode**: flags, emoji families and combining marks each take one cell.
- **Reflow on resize**: long lines wrap again, in the scrollback too, and selections can follow their text.
- **Keyboard, mouse and paste**: turns input into the bytes a program expects, including kitty's keyboard protocol.
- **Images**: kitty's graphics protocol, also inside tmux.
- **Shell integration**: jump between prompts, or get the last command's output and exit status.
- **Select, search and export**: by word, line or block; as text, HTML or escape codes.
- **Easy to embed**: no callbacks, threads or dependencies, and memory stays bounded whatever a program prints.

## Benchmarks

kvt 0.2.2 on an AMD Ryzen 5 8600G running Linux, on the 12 workloads of [vtebench](https://github.com/alacritty/vtebench), the Alacritty terminal's benchmark suite.

For methodology, results per workload and reproduction steps, see [js/bench/README.md](https://github.com/kovalang-org/kvt/blob/main/js/bench/README.md).

### Native

Compile is a clean release build. Run is the geometric mean of the 12 workloads, each in a new process. `kvt (WASM)` is the npm package in Node.js; most of its compile time is `wasm-opt`.

| Program | Language | Compile | Run |
| --- | --- | --- | --- |
| **kvt** | Kova | **0.079 s** (1x) | **0.019 s** (1x) |
| **kvt (WASM)** | Kova | 4.20 s (53x) | 0.099 s (5.14x) |
| [blood-vt](https://github.com/anomalyco/blood/tree/v0.0.26/pkg/vt) | Blood | 4.54 s (58x) | 0.119 s (6.21x) |
| [libghostty-vt](https://github.com/ghostty-org/ghostty) | Zig | 34.9 s (443x) | 0.133 s (6.95x) |
| [foot](https://codeberg.org/dnkl/foot) | C | 2.22 s (28x) | 0.242 s (13x) |
| [alacritty_terminal](https://github.com/alacritty/alacritty) | Rust | 7.12 s (90x) | 0.284 s (15x) |
| [cvt](https://github.com/charmbracelet/cvt) | Go | 1.36 s (17x) | 1.01 s (53x) |

<p align="center">
<a href="https://github.com/kovalang-org/kvt/blob/main/js/bench/README.md">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/kovalang-org/kvt/main/docs/pareto-dark.svg">
  <img src="https://raw.githubusercontent.com/kovalang-org/kvt/main/docs/pareto-light.svg" width="640" alt="Compile speed against run speed of terminal cores written in Kova, C, Rust, Zig, Go and Blood, relative to foot. kvt compiles 28x faster than foot and runs 13x faster. The times are in the table above.">
</picture>
</a>
</p>

Compile and run speed relative to `foot`, by wall time.

### JavaScript

Run is the geometric mean of the 12 workloads, each 4 MiB fed to a warmed-up terminal in Node.js 24. Package size is the npm download, with dependencies.

| Package | Run | Peak Memory | Package Size |
| --- | --- | --- | --- |
| **@kovalang/kvt-headless** | **3.0 ms** (1x) | 81 MB | **150 KB** (1x) |
| [wongtty](https://www.npmjs.com/package/wongtty) | 29 ms (9.5x) | 85 MB | 496 KB (3.3x) |
| [@gkoreli/ghostty-vt-js](https://www.npmjs.com/package/@gkoreli/ghostty-vt-js) | 29 ms (9.5x) | 88 MB | 704 KB (4.7x) |
| [kitty-vt-wasm](https://www.npmjs.com/package/kitty-vt-wasm) | 49 ms (16x) | 93 MB | 278 KB (1.9x) |
| [@coder/libghostty-vt-node](https://www.npmjs.com/package/@coder/libghostty-vt-node) | 51 ms (17x) | **69 MB** | 4,995 KB (33x) |
| [@wterm/ghostty](https://www.npmjs.com/package/@wterm/ghostty) | 53 ms (18x) | 101 MB | 483 KB (3.2x) |
| [@wterm/core](https://www.npmjs.com/package/@wterm/core) | 82 ms (27x) | 80 MB | 244 KB (1.6x) |
| [@xterm/headless](https://www.npmjs.com/package/@xterm/headless) | 143 ms (48x) | 109 MB | 478 KB (3.2x) |

## Status

- **Platforms**: Linux (x86-64 and arm64, glibc 2.34 or later), macOS 15 or later (Apple silicon), and WebAssembly for Node.js 16.20 or later and browsers.
- **Follows xterm**: the few deliberate differences are in [PORTING.md](https://github.com/kovalang-org/kvt/blob/main/PORTING.md). Text is always UTF-8.
- **Bug reports are welcome**: open an issue with your version, platform and the smallest input that shows it.

## Build from Source

You need a C compiler and [Kova](https://github.com/kovalang-org/kova) 0.3.3:

```sh
curl -fsSL https://raw.githubusercontent.com/kovalang-org/kova/v0.3.3/install.sh | KOVA_VERSION=0.3.3 sh
tools/kova build --release   # the C library and the command, in kova-out/release/
tools/kova test --release
```

For the npm package, also run this with Node.js:

```sh
cd js && npm ci && npm run build && npm pack
```

## Credits

kvt builds on the designs of [Blood's vt](https://github.com/anomalyco/blood/tree/v0.0.19/pkg/vt) (parser), [Ghostty](https://github.com/ghostty-org/ghostty) (cells) and [foot](https://codeberg.org/dnkl/foot) (rows), and on tests from [libvterm](https://www.leonerd.org.uk/code/libvterm/), Ghostty and [xterm.js](https://github.com/xtermjs/xterm.js).

## License

[MIT](https://github.com/kovalang-org/kvt/blob/main/LICENSE).
