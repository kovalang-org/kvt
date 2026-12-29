# @kovalang/kvt-headless

**Drop-in replacement for `@xterm/headless`, 48x faster on [vtebench](https://github.com/alacritty/vtebench).**

It reads terminal output into a screen and scrollback buffer without rendering it, with the public API of `@xterm/headless` 6.0.0, on [kvt](https://github.com/kovalang-org/kvt) compiled to WebAssembly. It has no runtime dependencies and runs in browsers and in Node.js 16.20 or later. It does not replace `@xterm/xterm`, the terminal shown in a browser.

Each `Terminal` has its own WebAssembly instance. Construction is synchronous, but `write` queues input. Read the result in the callback:

```js
import { Terminal } from '@kovalang/kvt-headless'

const terminal = new Terminal({ cols: 80, rows: 24, allowProposedApi: true })
terminal.write('hello', () => {
    console.log(terminal.buffer.active.getLine(0).translateToString(true))
    terminal.dispose()
})
```

## Switching from @xterm/headless

Change the import:

```js
import pkg from '@kovalang/kvt-headless' // was '@xterm/headless'
```

Or change no code, and install this package under the old name:

```sh
npm install @xterm/headless@npm:@kovalang/kvt-headless
```

This also serves dependencies that import `@xterm/headless`, when they resolve to that install. If a dependency asks for a version range that this package's version is outside of, npm gives it its own copy of xterm.js, or refuses to install when the range is a peer dependency. Then add an override to your `package.json`:

```json
"overrides": { "@xterm/headless": "$@xterm/headless" }
```

- **Imports.** In Node.js, `@xterm/headless` can only be imported as a default (`import pkg from '@xterm/headless'`, then `new pkg.Terminal()`). Here that, `import { Terminal }` and `require(...).Terminal` all give the same class.
- **Addons.** The declarations in `@xterm/addon-serialize` 0.14.0 and `@xterm/addon-unicode11` 0.9.0 import types from `@xterm/xterm`. For strict TypeScript checks, install `@xterm/xterm` 6.0.0 as a dev dependency. The browser terminal is not needed at runtime.
- **Character widths.** As in xterm.js, the default is Unicode 6. To use Unicode 11, load `@xterm/addon-unicode11` and set `terminal.unicode.activeVersion = '11'`. Enable `allowProposedApi` to access `terminal.unicode`. Version `11` uses a built-in table when printing. Other providers, including `@xterm/addon-unicode-graphemes`, run their `charProperties` or `wcwidth` in JavaScript. This package also accepts `'kvt'` for kvt's grapheme rules, though it does not list that choice in `versions`.

## Speed

MiB/s on the 12 benchmarks of [vtebench](https://github.com/alacritty/vtebench), at 80 × 24 with the default 1,000 lines of scrollback. Each terminal gets the output in 64 KiB pieces, then its screen is read. With 10,000 lines it is 51x faster than xterm.js. Higher is better:

| Test | **kvt** | xterm.js | wongtty | ghostty-vt-js | kitty-vt-wasm | libghostty-vt-node | @wterm/ghostty | @wterm/core |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `cursor_motion` | **607** | 112 | 261 | 192 | 167 | 166 | 304 | 144 |
| `dense_cells` | **1,236** | 129 | 285 | 247 | 251 | 111 | 112 | 296 |
| `light_cells` | **2,175** | 126 | 494 | 658 | 235 | 82 | 142 | 348 |
| `medium_cells` | **500** | 75 | 201 | 148 | 147 | 91 | 86 | 145 |
| `scrolling` | **1,786** | 22 | 47 | 48 | 20 | 57 | 43 | 13 |
| `scrolling_bottom_region` | **2,506** | 3.2 | 69 | 62 | 37 | 57 | 45 | 7.4 |
| `scrolling_bottom_small_region` | **1,889** | 3.1 | 48 | 63 | 38 | 52 | 43 | 11 |
| `scrolling_fullscreen` | **2,461** | 76 | 270 | 345 | 115 | 78 | 115 | 103 |
| `scrolling_top_region` | **2,147** | 2.9 | 60 | 61 | 37 | 60 | 35 | 7.1 |
| `scrolling_top_small_region` | **2,214** | 3 | 63 | 63 | 37 | 59 | 36 | 11 |
| `sync_medium_cells` | **469** | 73 | 206 | 149 | 98 | 93 | 82 | 148 |
| `unicode` | **792** | 151 | 242 | 338 | 150 | 88 | 79 | 68 |
| **Mean** | **1,328** | 28 | 140 | 140 | 82 | 78 | 75 | 49 |
| kvt is faster by |  | **48x** | **9.5x** | **9.5x** | **16x** | **17x** | **18x** | **27x** |

Output that nobody can see any more isn't processed, which helps most where a lot scrolls by.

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

Medians, measured on 29 December 2026 on an AMD Ryzen 5 8600G with Linux and Node.js 24. The mean is geometric. [How to run it](https://github.com/kovalang-org/kvt/blob/main/js/bench/README.md), with all versions.

## Differences that can affect programs

The most likely to be noticed come first.

- **Write timing.** Writes are processed sooner: an awaited write takes microseconds, not the millisecond or more of a timer. So the callback can run before a zero-delay timer that you started before `write`, or a `setImmediate` started right after it. A timer started after `write` finds the text in the buffer, as in xterm.js. Writes use `setTimeout` alone when you replace it after import, or when a Jest, Vitest or `node:test` fake clock is detected at import. Advance the clock to run them, as with xterm.js.
- **Private state.** `_core` has only what the serialize, unicode11 and progress addons and the programs in [test/hosts](https://github.com/kovalang-org/kvt/blob/main/js/test/hosts/README.md) use. Anything else there, and `_line` or `_buffer` on lines and buffers, is `undefined`.
- **Lines held across updates.** A line you keep follows later writes and scrolling as in xterm.js, also when its row is used again. After `reset()`, `clear()`, a resize that rewraps, or anything that moves rows within the screen (inserting or deleting lines, a reverse scroll, margins below the first row), it shows what is now at its position. In xterm.js it stays with its old text, on the screen or not. Fetch lines again after an update, as the upstream types advise. Cells are copies in both.
- **Errors in async parser handlers.** When a handler's promise rejects, both report the error and go on with the next handler. xterm.js reports the same error a second time, as an unhandled rejection of its slow-handler warning, and keeps Node running for five seconds.
- **Logging.** At `debug` and `trace`, an unknown OSC or DCS sequence is logged when it ends, in one piece. xterm.js logs each write's part as it comes, and cancelled sequences too.

## Limits and edge cases

- **Size.** Construction and resize throw an `Error` if either dimension exceeds 32,767 cells. A combined character can occupy at most 64 UTF-8 bytes per cell.
- **Fractional numbers.** Setting a fractional `scrollback` throws at once and keeps the old value. xterm.js accepts it, then throws from a timer. A fractional `cols` is refused by the constructor. xterm.js accepts it and loses text.
- **Split UTF-8.** This package keeps a character split across writes even when the first write ends in the continuation byte `0x80`. xterm.js can drop it. This affects some dashes, curly quotes, `…` and CJK punctuation such as `。`.
- **Resizing during a write.** If an `onScroll` listener calls `resize()`, directly or through another listener, the rest of the text wraps at the new width immediately. xterm.js uses the old width until the next control character and loses text that no longer fits.
- **Resizing with little scrollback.** If rewrapping a line produces more rows than fit, this package keeps the newest rows. xterm.js can keep older rows instead. With `scrollback: 0`, reducing both dimensions keeps the viewport within the buffer. In xterm.js the bottom of the viewport can end up past the last line, causing typing to overwrite row 0.
- **Text after a dropped wide character.** With wraparound off, a wide character with no room in the last column is dropped. If the character before it is wide too, or a combining mark widens it, xterm.js clears that one when more text arrives in another `write()` or after a control sequence, but not when the text follows directly. This package always keeps it, so the result does not depend on how output is split.
- **Writing from a parser handler.** `_core.writeSync` called from a handler or listener queues the write behind the text being parsed. xterm.js parses the current text again from its start and prints part of it twice.
- **Handlers registered in the middle of a sequence.** If you register the first ESC or CSI handler midway through a sequence, the part already read is limited to one intermediate byte, 32 parameter slots and values up to 65,535. This applies only to that sequence.
- **After disposal.** If `dispose()` is called while a sequence switches between the normal and alternate screens, later text goes to the screen shown. In xterm.js it goes to the other one.
- **Link markers after a switch or reset.** xterm.js puts a marker in `terminal.markers` on every line of a hyperlink. If a link is still open when a program switches to the alternate screen, and `markers` was not read before, the lines printed there get none. If a link with an `id` is opened again on the other screen or after `ESC c`, xterm.js leaves out the marker on a row that had one before.
- **Rewrapping combined characters.** When a resize moves two characters made of several code points that stand side by side, xterm.js can replace the second with a copy of the first.
- **Memory.** The screen, scrollback and temporary allocations must fit in one 32-bit WebAssembly memory per terminal (4 GiB maximum). `scrollback` limits lines, not bytes. Long, distinct hyperlinks count too: 10,000 lines with a different 2 KB link on each can use about 1.5 GB. A burst can grow that memory permanently. Freed space is reused. The garbage collector can reclaim the whole memory once the terminal and its views are unreachable, even without `dispose()`.
- **Large writes.** Once more output than the scrollback holds has scrolled past, further output can stay unprocessed until something reads the terminal. That read then takes longer, about 0.5 ms at 1,000 lines and 3 ms at 10,000, but most of the skipped lines are never processed at all. Output of one and a half to three times the scrollback, read right after, costs up to 20% more the first time. A terminal that received several megabytes can keep more memory: about 1 MB at 1,000 lines, up to 4 MB at 10,000.
- **WebAssembly failure.** If an instance runs out of memory or traps, the failing call throws an error named `Panic`. For queued writes this happens during processing, not when enqueuing. The failed write and the rest of the queue receive no callbacks. Further writes and calls requiring that instance throw the same error. `dispose()` and other terminals still work.
