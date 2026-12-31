## kvt 0.2.3

- `Deferred.feed_to_hook` can skip text that scrolls away unseen while still delivering events to listeners at once. `Deferred.settled` gives access to the terminal after it reads any waiting input.
- Kova programs can read saved screen state, tab stops, link addresses and parser state with `raw_screen`, `raw_tabs`, `raw_link` and `raw_parser_state`.
- Build from source with Kova 0.4.0.

## @kovalang/kvt-headless 6.0.1

- `_core` has much more of the private state that programs read of xterm.js: every mode, both buffers with their lines, tab stops and saved cursors, the mouse protocol and its reports, the parser's state, the addresses of links and colour requests. Before, a program found `undefined` there. See [what is there](js/test/hosts/README.md#private-state).
- Programs written for the 6.1 betas find `modes.showCursor` and `_core.mouseStateService`, and can turn on kitty's keyboard flags. The rest is as in 6.0.0.
- The [guide](docs/js.md#switching-from-xtermheadless) tells what to do with Yarn 4, Bun 1.4.0 to 1.4.3, workspaces, and projects that refuse new packages.

## @kovalang/kvt-headless 6.0.0

The first release on npm of the drop-in replacement for `@xterm/headless`. Its major and minor version are those of the xterm.js whose API it has, so that it can be installed under the old name where a package asks for `^6.0.0`. See the [JavaScript guide](docs/js.md).

Since the preview in kvt 0.2.2, output that scrolls away unseen is also skipped when the host listens to `onData`, which makes such a terminal about 5x faster on vtebench.

## kvt 0.2.2

- **Faster:** output that scrolls away before anyone looks at the screen is no longer drawn. In C, `kvt_feed` keeps it until you read the terminal; events and replies still come at once. In Kova, `Deferred` does the same. Rows that nobody saw get no line numbers, so later rows have lower numbers than before. Colour changes, cursor movement and Chinese, Japanese and Korean text take fewer steps too.
- `CSI SP @` and `CSI SP A` shift the scrolling region left and right.
- Resizing no longer hangs after a combining mark on a character at the right edge.
- Terminals keep working after more than a billion lines, also when a resize wraps text across that limit.
- A combining mark after a full row no longer wraps the cursor early. OSC strings accept DEL, and a C1 control starts a sequence with no parameters left over from the last one.
- **JavaScript (preview):** [js](js) has a drop-in replacement for `@xterm/headless`, built from source.
- Build from source with Kova 0.3.3. `kvt.h` is unchanged.

## kvt 0.2.1

Build from source with Kova 0.3.2.

## kvt 0.2.0

Build from source with Kova 0.3.0. The C header is unchanged. The C bindings in `kvt::c_api` are no longer importable from Kova. `import kvt` and the other public modules work as before.
