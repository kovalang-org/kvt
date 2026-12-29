# The drop-in for @xterm/headless

An npm package with the public API of `@xterm/headless` 6.0.0 (`dist/headless.d.ts`, built from xterm.js’s declarations without the fixed module name) on kvt compiled to WebAssembly. A program changes the import and nothing else.

## Build and test

- `npm ci`, then `npm run build` (needs `../tools/kova`), `npm run check` for types (after a build, which writes the wasm module's), `npm test`.
- `node bench/run.mjs [--rows REGEX] [FOLDER]` compares speed and memory with `@xterm/headless`, `RUNTIME=bun` before it in Bun; a ratio under 1.00 is slower. Times move with what else the machine does, so look at the range beside the ratio, and at instructions. No change may make a row slower without a reason in its commit.

## How it is made

- `src/headless.kova` is all that JavaScript calls of kvt. `tools/module.mjs` makes the module Kova writes load at once, with the wasm inside, packed, since `new Terminal()` returns no promise (`lib/inflate.ts` unpacks it where Node.js's zlib isn't at hand); `tools/build.mjs` bundles all into `dist/`, for `import` and `require`.
- Each terminal has a wasm instance of its own. A panic ends no other terminal, and the memory is the garbage collector's: nobody has to call `dispose()`.
- `lib/core.ts` owns the instance and is the only file that calls it. A call into the wasm costs much more than reading an array, so cells are never copied: `look` and `look_at_lines` write where the lines' cells lie to a list that stays in one place, and JavaScript reads both in the wasm's memory. A place holds until `version` changes, which each write does; a line asks again then. Nothing is asked before it is wanted.
- A call that makes the wasm's memory larger empties the view of it, and `tools/module.mjs` gives `Core.memory` a new one. Read `core.memory` anew after a call. It is signed, since numbers from 2**31 on are slow in all engines.
- Lines have kvt's numbers inside `lib/`, which a line keeps while it is kept. Places in the buffer, which shift as lines go, are only for the API.
- A cell has the bits of `../src/cell.kova`: `content` in `lib/cell.ts` turns the lower half into xterm.js's, and the upper half is the number of its style. The columns from a line's count of cells on are empty, whatever lies there. `Core.styles` has xterm.js's `fg` and `bg` for each style. Styles are only added until `raw_sweeps` changes; then all are read again.
- `Cell` has the fields of xterm.js's `CellData`, since addons read them. `lib/internals.ts` is `_core`: the private state that programs read, under xterm.js's names.

## Rules

- xterm.js 6.0.0 decides what is right, its bugs included unless they crash, hang or lose text: here compatibility is the product. What differs on purpose has a line in `../docs/js.md`.
- What kvt itself does stays as `../PORTING.md` says. Where xterm.js differs, kvt gets an option for it, off by default, that costs nothing when it is off.
- The major and minor version of `package.json` and `kova.toml` are those of the xterm.js it follows, so that ranges on `@xterm/headless` accept it; the patch is ours.
- The package has no dependencies. Code or tests taken from xterm.js (MIT) keep its notice.
- No input may panic, hang, or make memory grow without end.
