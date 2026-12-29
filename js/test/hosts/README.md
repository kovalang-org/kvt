# Running downstream tests

From `js/`, after `npm ci && npm run build`:

```sh
work=$(mktemp -d)
test/hosts/run "$work"
# After changing and rebuilding the package, reuse the same clones and baselines:
test/hosts/run "$work" candidate
```

Use an isolated Linux environment with Git, Node 24, npm, a C++ toolchain for node-pty, Bash, Python 3 and Vim. This downloads and runs third-party code, including interactive shell tests. Remove the temporary directory when done. The package itself needs none of these test dependencies.

The three passes are `pinned` (the version installed by or for the project), `six` (`@xterm/headless` 6.0.0) and `candidate` (this checkout). Only the `node_modules/@xterm/headless` link changes. The script prints each version and each suite's results. The following are the terminal suites, not whole application test runs:

- xterm.js 6.0.0: serialize 0.14.0 (24 unit and 39 Playwright cases) and unicode11 0.9.0 (one Playwright case). `addons.mjs` ports the browser fixtures to Node. The HTML tests get xterm's theme and selection model; the round trips compare wrap flags, cell text, widths and attributes instead of a private storage layout.
- VS Code 1.151.1: pty service and host, prompt input model, agent host headless terminal, shell integration addon and seven recorded sessions. The browser suites load the same headless constructor through an AMD adapter; there is no UI, Electron or actual Windows or macOS environment. The project's 6.1.0-beta.335 passes 142 with one upstream pending ConPTY case. On 6.0.0, the beta serialize addon sees no `modes.showCursor` and appends `ESC[?25l`, failing one replay assertion. `results.mjs` prints the failure and compares the candidate's test names, outcomes and failure messages with `six.json`; the test is not skipped.
- Gemini CLI 0.74.1: shell execution and terminal serialization (112), Ink render and ambiguous-width rendering (10).
- terminalcp 1.3.3: terminal manager (15), bundled with esbuild including the terminal package, with native node-pty external.
- tui-use 0.1.18: session and screen snapshots (28).
- tasuku at `09fd8a8`: ESM terminal and PTY suites (8).

## Private state

`test/hosts/replay DIR [six|candidate]` runs the unmodified terminal tests of smaller programs at pinned commits, without installing their repositories. They read what the public API lacks:

| Program | File | Private properties of `_core` |
| --- | --- | --- |
| Synara | `apps/server/src/terminal/terminalModeReplay.ts` | `optionsService.rawOptions`, `_writeBuffer.writeSync`, `coreService.isCursorHidden` |
| Paseo | `packages/app/src/terminal/native-renderer/headless-terminal-state.ts` | `_bufferService.buffer.lines.onTrim`, `coreService.isCursorHidden`, `coreService.decPrivateModes` (`applicationCursorKeys`, `bracketedPasteMode`, `cursorStyle`, `cursorBlink`) |
| Optio | `apps/cli/src/local/screen.ts` | `coreMouseService.activeEncoding`, `coreService.isCursorHidden` |
| Rezi | `packages/node/src/testing/screen.ts` | `_inputHandler._coreService.isCursorHidden` |
| Vue TUI | `packages/testing/src/emulator.ts` | `coreService.isCursorHidden` |

One Paseo test fails with both packages: it needs `_core.mouseStateService`, which exists only in the 6.1 betas. The script compares each test's outcome and message with 6.0.0. `Agent Duel` reads that service too, and isn't supported on 6.0.0 either.
