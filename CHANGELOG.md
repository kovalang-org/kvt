## kvt 0.2.2

- **Faster:** output that scrolls away before anyone looks at the screen is no longer drawn. In C, `kvt_feed` keeps it until you read the terminal; events and replies still come at once. In Kova, `Deferred` does the same. Rows that nobody saw get no line numbers, so later rows have lower numbers than before. Colour changes, cursor movement and Chinese, Japanese and Korean text take fewer steps too.
- `CSI SP @` and `CSI SP A` shift the scrolling region left and right.
- Resizing no longer hangs after a combining mark on a character at the right edge.
- Terminals keep working after more than a billion lines, also when a resize wraps text across that limit.
- A combining mark after a full row no longer wraps the cursor early. OSC strings accept DEL, and a C1 control starts a sequence with no parameters left over from the last one.
- **JavaScript (preview):** [js](js) has a drop-in replacement for `@xterm/headless`, built from source. It isn't on npm yet.
- Build from source with Kova 0.3.3. `kvt.h` is unchanged.

## kvt 0.2.1

Build from source with Kova 0.3.2.

## kvt 0.2.0

Build from source with Kova 0.3.0. The C header is unchanged. The C bindings in `kvt::c_api` are no longer importable from Kova. `import kvt` and the other public modules work as before.
