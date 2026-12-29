# Headless terminal

Read terminal output into a screen and scrollback buffer without rendering it. This package implements the public API of `@xterm/headless` 6.0.0 on [kvt](https://github.com/kovalang-org/kvt) compiled to WebAssembly. It has no runtime dependencies. In Node.js, use version 19 or later.

Each `Terminal` has its own WebAssembly instance. Construction is synchronous, but `write` queues input. Read the result in the callback:

```js
import { Terminal } from 'headless'

const terminal = new Terminal({ cols: 80, rows: 24, allowProposedApi: true })
terminal.write('hello', () => {
    console.log(terminal.buffer.active.getLine(0).translateToString(true))
    terminal.dispose()
})
```

## Switching from @xterm/headless

- **Imports.** In Node.js, upstream requires a default ESM import (`import pkg from '@xterm/headless'`, then `new pkg.Terminal()`). Here the default import, the named import above and `require('headless').Terminal` all give access to the same class. The TypeScript declarations also work if you install this package under the name `@xterm/headless`.
- **Addons.** The declarations in `@xterm/addon-serialize` 0.14.0 and `@xterm/addon-unicode11` 0.9.0 import types from `@xterm/xterm`. For strict TypeScript checks, install `@xterm/xterm` 6.0.0 as a dev dependency. The browser terminal is not needed at runtime.
- **Character widths.** As in xterm.js, the default is Unicode 6. To use Unicode 11, load `@xterm/addon-unicode11` and set `terminal.unicode.activeVersion = '11'`. Enable `allowProposedApi` to access `terminal.unicode`. Version `11` uses a built-in table when printing. Other providers, including `@xterm/addon-unicode-graphemes`, run their `charProperties` or `wcwidth` in JavaScript. This package also accepts `'kvt'` for kvt's grapheme rules, though it does not list that choice in `versions`.

## Differences that can affect programs

- **Write timing.** A queued write runs on `setImmediate` where available, otherwise a `MessageChannel` task or a zero-delay timer. Its callback can run **before** a previously scheduled zero-delay timer. Wait for the callback, not a timer, to read the result. Writes use `setTimeout` instead when you replace it after import, or when a Jest, Vitest or `node:test` fake clock is detected at import. Advance the clock to run them, as with xterm.js.
- **Buffer reads.** Fetch lines and cells again after a write, reset or scrollback trim. Objects held across updates can read differently here and in xterm.js. The upstream types also warn against keeping them. To save text, call `translateToString` before the next update.
- **After disposal.** What later writes leave on the screen after `dispose()` may differ from xterm.js.
- **Markers.** `terminal.markers` lists only markers you registered. It omits the internal markers xterm.js creates for OSC 8 hyperlinks.
- **Narrowing without reflow.** On the alternate screen, with `windowsMode` or with older ConPTY, narrowing the terminal cuts off text beyond the right edge. `getLine().length` becomes the new width. Widening the terminal does not restore the text. xterm.js keeps both the text and the old length.
- **Logging.** At `logLevel: 'debug'` or `'trace'`, the configured `logger` receives incoming writes, outgoing data and unknown CSI and ESC codes with a single final byte. Trace adds character codes. Other parser diagnostics (OSC, DCS, prefixed sequences, unknown SGR and unsupported modes) are omitted. The slow-handler warning uses `console.warn`, as in xterm.js.
- **Async parser handlers.** A rejected handler reports the error on a microtask and processing continues with the next handler. The slow-handler warning does not report the same error again as an unhandled rejection. Its five-second timer is cancelled when the handler settles, so it won't keep Node running.

## Limits and edge cases

- **Size.** Construction and resize throw an `Error` if either dimension exceeds 32,767 cells. A combined character can occupy at most 64 UTF-8 bytes per cell.
- **Fractional options.** Setting a fractional `scrollback` at runtime throws immediately and keeps the old value. xterm.js accepts it, then throws from a timer. Fractional column counts are rejected here. A fractional tab width repeats from its first reachable whole stop.
- **Private API.** Calling `_core.writeSync` from a handler or listener queues the write behind the text being parsed instead of re-entering the parser.
- **80/132-column mode.** The control sequences `CSI ? 3 h` and `CSI ? 3 l` do not resize and reset this terminal, even if you enable `windowOptions.setWinLines` (off by default).
- **Parser hooks.** OSC handler identifiers must fit in an unsigned 32-bit integer. If you register the first ESC or CSI handler midway through a sequence, the part already read is limited to one intermediate byte, 32 parameter slots and values up to 65,535. This applies only to that sequence.
- **Resizing during a write.** If an `onScroll` listener calls `resize()`, the rest of the text wraps at the new width immediately. xterm.js uses the old width until the next control character and loses text that no longer fits.
- **Resizing with little scrollback.** If rewrapping a line produces more rows than fit, this package keeps the newest rows. xterm.js can keep older rows instead. With `scrollback: 0`, reducing both dimensions keeps the viewport within the buffer. In xterm.js the bottom of the viewport can end up past the last line, causing typing to overwrite row 0.
- **Split UTF-8.** This package keeps a character split across writes even when the first write ends in the continuation byte `0x80`. xterm.js can drop it. This affects some dashes, curly quotes, `…` and CJK punctuation such as `。`.
- **Pending wrap.** A zero-width mark that cannot join the previous character while a wrap is pending is dropped. The cursor and its position report stay at the wrap boundary instead of advancing past it as in xterm.js. Another such mark still does not wrap.
- **Memory.** The screen, scrollback and temporary allocations must fit in one 32-bit WebAssembly memory per terminal (4 GiB maximum). `scrollback` limits lines, not bytes. Long, distinct hyperlinks count too: 10,000 lines with a different 2 KB link on each can use about 1.5 GB. A burst can grow that memory permanently. Freed space is reused. The garbage collector can reclaim the whole memory once the terminal and its views are unreachable, even without `dispose()`.
- **WebAssembly failure.** If an instance runs out of memory or traps, the failing call throws an error named `Panic`. For queued writes this happens during processing, not when enqueuing. The failed write and the rest of the queue receive no callbacks. Further writes and calls requiring that instance throw the same error. `dispose()` and other terminals still work.
