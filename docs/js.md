# Using kvt from JavaScript

`@kovalang/kvt-headless` has the public API of `@xterm/headless` 6.0.0, on kvt compiled to WebAssembly. Start with the [example in the README](../README.md#javascript). It does not replace `@xterm/xterm`, the terminal shown in a browser.

Each `Terminal` has its own WebAssembly instance. Construction is synchronous, but `write` queues input: read the result in its callback.

## Switching from @xterm/headless

Change the import:

```js
import pkg from '@kovalang/kvt-headless' // was '@xterm/headless'
```

Or change no code, and install this package under the old name:

```sh
npm install @xterm/headless@npm:@kovalang/kvt-headless
```

`pnpm add`, `yarn add` and `bun add` take the same name. Three things can get in the way:

- **Workspaces.** Name each one that imports it, also those that don't list it: `-w server -w web`.
- **New versions.** Many projects refuse packages published in the last days (`min-release-age`, `minimumReleaseAge`). npm then says that there is no version.
- **Yarn 4** wants a version too: `@xterm/headless@npm:@kovalang/kvt-headless@6`. **Bun 1.4.0 to 1.4.3** keep the package that is there: run `bun remove @xterm/headless` first.

This also serves dependencies that import `@xterm/headless`, when they resolve to that install. The major and minor version are those of the xterm.js it replaces, so `^6.0.0` accepts it; the patch number is its own. If a dependency asks for a range that this package's version is outside of, npm gives it its own copy of xterm.js, or refuses to install when the range is a peer dependency. Then add an override to your `package.json`:

```json
"overrides": { "@xterm/headless": "$@xterm/headless" }
```

- **Imports.** In Node.js, `@xterm/headless` can only be imported as a default (`import pkg from '@xterm/headless'`, then `new pkg.Terminal()`). Here that, `import { Terminal }` and `require(...).Terminal` all give the same class.
- **Addons.** The declarations in `@xterm/addon-serialize` 0.14.0 and `@xterm/addon-unicode11` 0.9.0 import types from `@xterm/xterm`. For strict TypeScript checks, install `@xterm/xterm` 6.0.0 as a dev dependency. The browser terminal is not needed at runtime.
- **Character widths.** As in xterm.js, the default is Unicode 6. To use Unicode 11, load `@xterm/addon-unicode11` and set `terminal.unicode.activeVersion = '11'`. Enable `allowProposedApi` to access `terminal.unicode`. Version `11` uses a built-in table when printing. Other providers, including `@xterm/addon-unicode-graphemes`, run their `charProperties` or `wcwidth` in JavaScript. This package also accepts `'kvt'` for kvt's grapheme rules, though it does not list that choice in `versions`.

## Differences that can affect programs

The most likely to be noticed come first.

- **Write timing.** Writes are processed sooner: an awaited write takes microseconds, not the millisecond or more of a timer. So the callback can run before a zero-delay timer that you started before `write`, or a `setImmediate` started right after it. A timer started after `write` finds the text in the buffer, as in xterm.js. Writes use `setTimeout` alone when you replace it after import, or when a Jest, Vitest or `node:test` fake clock is detected at import. Advance the clock to run them, as with xterm.js.
- **Private state.** `_core` has what addons and programs were found to read: modes, mouse tracking, both buffers with their lines, margins, tab stops and saved cursors, the parser's state, the addresses of links and colour requests. The [list](../js/test/hosts/README.md#private-state) has the names. It can only be read. Anything else, such as `_charsetService`, and `_line` or `_buffer` on lines and buffers, is `undefined`. `getLinkData` gives a link's address without its `id`.
- **Programs on a 6.1 beta.** This package does what 6.0.0 does. From 6.1 it only has `modes.showCursor`, and in `_core` `mouseStateService` and kitty's keyboard flags. For instance, `buffer` still needs `allowProposedApi`, and `CSI > q` gets no reply.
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
