# The drop-in for @xterm/headless

An npm package with the public API of `@xterm/headless` 6.0.0 (`typings/headless.d.ts`, unchanged from xterm.js) on kvt compiled to WebAssembly. A program changes the import and nothing else.

## Build and test

- `npm ci`, then `npm run build` (needs `../tools/kova`), `npm run check` for types (after a build, which writes the wasm module's), `npm test`.
- `node bench/run.mjs [FOLDER]` compares speed and memory with `@xterm/headless`; a row under 1.00 is slower. No change may make a row slower without a reason in its commit.

## How it is made

- `src/headless.kova` is all that JavaScript calls of kvt. `tools/module.mjs` makes the module Kova writes load at once, with the wasm inside, since `new Terminal()` returns no promise; `tools/build.mjs` bundles all into `dist/`, for `import` and `require`.
- Each terminal has a wasm instance of its own. A panic ends no other terminal, and the memory is the garbage collector's: nobody has to call `dispose()`.
- `lib/core.ts` owns the instance and is the only file that calls it. A call into the wasm costs much more than reading an array, so cells are copied a block of lines at a time and kept until `version` changes, which each write does. Nothing is read before it is asked for.
- Lines have kvt's numbers inside `lib/`, which a line keeps while it is kept. Places in the buffer, which shift as lines go, are only for the API.
- A cell crosses as two numbers: what it shows, in the bits of xterm.js's `content`, and the number of its style. `Core.styles` has xterm.js's `fg` and `bg` for each style. Styles are only added until `raw_sweeps` changes; then all are read again.
- `Cell` has the fields of xterm.js's `CellData`, since addons read them.

## Rules

- xterm.js 6.0.0 decides what is right, its bugs included unless they crash or hang: here compatibility is the product. What differs on purpose has a line in `README.md`.
- What kvt itself does stays as `../PORTING.md` says. Where xterm.js differs, kvt gets an option for it, off by default, that costs nothing when it is off.
- The package has no dependencies. Code or tests taken from xterm.js (MIT) keep its notice.
- No input may panic, hang, or make memory grow without end.
