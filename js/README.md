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

## Differences from xterm.js

- A side longer than 32,767 cells throws an `Error` at construction or resize.
- The screen, scrollback and temporary allocations must fit in one 32-bit WebAssembly memory. A burst can grow it permanently. Freed space is reused; the garbage collector can reclaim the whole memory when the terminal and its views are no longer reachable, even without `dispose()`.
- If the module runs out of memory or traps, the failing call throws an error named `Panic`. For queued writes it is thrown while processing the queue, not when enqueuing. The failed write and the rest of the queue receive no callbacks. Further writes and calls requiring that module throw the same error. `dispose()` and other terminals still work.
- A rejected parser handler reports the error on a microtask and continues with the next handler. The slow-handler warning does not report it a second time as an unhandled rejection.
- The five-second warning timer is cancelled when the handler settles, so it does not keep Node running.
- A character whose UTF-8 bytes come in two writes is always kept. xterm.js drops it if the last byte of the first write is 0x80 and not the character's first, which hits dashes, curly quotes, `…` and CJK punctuation such as `。`.
