# kvt

The core of a terminal emulator in Kova, a library and a command: it reads what a program writes to a terminal and keeps the screen, with colours, wide characters and scrollback. It draws nothing. It follows the designs of Blood's [vt](https://github.com/anomalyco/blood/tree/v0.0.19/pkg/vt), [Ghostty](https://github.com/ghostty-org/ghostty)'s libghostty-vt and [foot](https://codeberg.org/dnkl/foot), and takes tests from [libvterm](https://www.leonerd.org.uk/code/libvterm/).

## Build and test

- `tools/kova` runs `$KOVA`, else `.kova/bin/kova`, else the `kova` on the `PATH`. It must be the Kova release in `kova-version`.
- Learn Kova from `tools/kova doc` (start there; also `doc <topic>`, `doc --search <words>`), `tools/kova --help` and the compiler's errors.
- Run `tools/kova check`, `tools/kova test` and `tools/kova test --release` from the root. `tools/kova build --release` gives no warnings; it builds the command and the C library, `tools/kova build --release cmd/kvt` the command alone.
- `tools/width-table` writes `src/width/table.kova`. When Kova's `std::unicode` moves to another Unicode version, the tests of `src/width` fail: set the version there and run it.
- `src/testdata/libvterm` holds libvterm's tests as bytes and screens, written by `tools/libvterm/cases` (format: `src/stored.test.kova`; what is left out: `PORTING.md`). `src/input/testdata` holds cases of keys, mouse and paste (format: `src/input/input.test.kova`).
- Optional (Python 3.10+): `tools/differential` compares kvt with other terminals on random mixes of sequences, and on files cut at several places. Supply a second executable implementing `COLUMNS ROWS FILE -s`; no external terminal adapters are included. A previous kvt build works.
- `src/c_api/` is the library for C (`c/README.md`): after a change to it run `c/test/run`. `c/test/fuzz.c` uses all of the library in random order, also to find faults in the modules behind it.
- `examples/` is a package of its own: run `../tools/kova test` there too.
- Commits follow Conventional Commits (`fix(parser): …`), with the why in the body.

## Rules

- When the right screen is in doubt, xterm decides; `ctlseqs` and its source are the reference. A difference kept on purpose has a line in `PORTING.md` with its reason.
- The fast paths give the screen the slow parser gives, wherever the input is cut. Tests feed each case whole and byte by byte.
- No input may panic, overflow the stack, or make memory grow past the scrollback, the size of the screen and the bytes allowed for images.
- No special case for a benchmark's or a test's input.
- `std` only: no dependencies, no `import c`, and `ptr` in `src/c_api/` and `src/raw.kova` alone. Checks stay on in release.

## Comments

- A public item gets a doc comment only if it says more than its name and signature.
- Private code gets one where a terminal's behaviour, or the reason for a fast path, isn't plain from the code.

## Licence

MIT. `LICENSE` keeps the notices of the projects whose code or tests were carried over; `PORTING.md` says which parts. Do not copy kitty implementation code. The image fixtures are icat output; the placeholder numbers are protocol data via Ghostty (PORTING.md).
