# Headless terminal

The API of `@xterm/headless` 6.0.0, backed by kvt compiled to WebAssembly. Each `Terminal` has its own instance. Construction is synchronous; wait for the write callback before reading the result.

```js
import { Terminal } from 'headless'

const terminal = new Terminal({ cols: 80, rows: 24, allowProposedApi: true })
terminal.write('hello', () => {
    console.log(terminal.buffer.active.getLine(0).translateToString(true))
    terminal.dispose()
})
```

## Character widths

The default is Unicode 6. Load `@xterm/addon-unicode11` and set `terminal.unicode.activeVersion = '11'` for Unicode 11. Version `11` uses the built-in table when printing. Other registered providers, including `@xterm/addon-unicode-graphemes`, run their `charProperties` or `wcwidth` in JavaScript. As with xterm.js, enable `allowProposedApi` to use `terminal.unicode`.

## Differences from xterm.js

- Set `terminal.unicode.activeVersion = 'kvt'` for kvt's own grapheme rules. This extra choice is not listed in `versions`. Combined characters are limited to 64 UTF-8 bytes per cell.
- A zero-width mark that cannot join at a pending wrap is dropped. The cursor and its position report stay at the wrap boundary instead of advancing past it as in xterm.js; another such mark still does not wrap.

- A side longer than 32,767 cells throws an `Error` at construction or resize.
- The screen, scrollback and temporary allocations must fit in one 32-bit WebAssembly memory. A burst can grow it permanently. Freed space is reused; the garbage collector can reclaim the whole memory when the terminal and its views are no longer reachable, even without `dispose()`.
- If the module runs out of memory or traps, the failing call throws an error named `Panic`. For queued writes it is thrown while processing the queue, not when enqueuing. The failed write and the rest of the queue receive no callbacks. Further writes and calls requiring that module throw the same error. `dispose()` and other terminals still work.
- A rejected parser handler reports the error on a microtask and continues with the next handler. The slow-handler warning does not report it a second time as an unhandled rejection.
- The five-second warning timer is cancelled when the handler settles, so it does not keep Node running.
- Where lines aren't wrapped again on a resize (the alternate screen, `windowsMode` and older ConPTY), making the terminal narrower cuts them: `getLine().length` is the new width, and after making it wider again the text past the edge is gone until the program draws it. xterm.js keeps that text and the old length.
- When a resize wraps a line into more rows than `scrollback` has room for, the newest rows stay. xterm.js can put older rows of that line in their place.
- With `scrollback: 0`, resizing to fewer rows and columns can put the bottom of xterm.js’s viewport (`baseY + rows - 1`) past its last line, so typing overwrites row 0. Here the viewport stays within the buffer.
- A character whose UTF-8 bytes come in two writes is always kept. xterm.js drops it if the last byte of the first write is 0x80 and not the character's first, which hits dashes, curly quotes, `…` and CJK punctuation such as `。`.
- After a listener of `onScroll` calls `resize()` while text is written, the rest of that text wraps at the new width at once. xterm.js goes on with the old width until the next control character, and loses what no longer fits.
- `terminal.markers` holds only markers you registered. It does not expose the internal markers xterm.js creates to track OSC 8 hyperlinks.
