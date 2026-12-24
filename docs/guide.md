# Using kvt from Kova

Start with the [example in the README](../README.md#from-kova). The snippets below use `terminal` for your `kvt::Terminal`. Functions such as `draw_line` and `ring` belong to your window. For a complete example, see [window](../examples/cmd/window).

## Feeding

```kova
terminal->feed(bytes)  // as they come, cut anywhere
try program->write(terminal->take_replies(), io)  // what the terminal answers
for event in terminal->take_events() {
    match event {
        kvt::Event.Bell => ring()
        kvt::Event.Title => set_title(terminal.title())
        kvt::Event.Colors => redraw_all()
        kvt::Event.Command => {
            // An OSC sequence that is for you: see "Messages and shell marks".
            act_on(event.number, event.text, event.at)
        }
    }
}
```

There are no callbacks, threads, locks or clocks. A `Terminal` is one value that you may move or put in a `std::Mutex`.

Drain replies and events after each `feed`. Each queue holds up to `sequence_bytes` (1 MiB by default). Further replies or events are dropped. A program that asks for the clipboard (OSC 52 with `?`) gets no answer unless you write one.

## Reading

A line has a number, and keeps it while it is on the screen or in the scrollback. The screen is the `rows()` lines from `top_line()` on; the scrollback lies between `oldest_line()` and that. So a place you remember, as a `Point`, stays right while output goes on. Line 3 is the fourth line of the screen only until it scrolls: that is `top_line() + 3`.

```kova
for line in terminal.oldest_line()..<terminal.top_line() + terminal.rows() {
    for cell in terminal.cells(line) {
        let style: kvt::Style = terminal.style(cell)
        terminal.append_text(cell, mut text)
    }
}
```

- `cells(line)` is a view of what is stored, up to the last cell that may not be empty. A line that is no longer kept has none.
- `cell.character()` is the code point, 0 if there is none or there are several.
- `cell.columns()` is 2 for a wide character and 0 for the cell after it. `append_text` gives a space for an empty cell and nothing for a second half.
- `colors(style)` works out what to draw, from the palette and what is reversed. `style.has(kvt::BOLD)` and `style.underline()` tell the rest, `link(cell)` the address of a hyperlink.
- `screen_text()`, `line_text(line)` and `text(span)` give text. Where a line was only cut at the edge, `text` puts no line feed. A span may go past what is kept: from line 0 to `usize.MAX` is all of the main screen and its scrollback.
- `cursor()` says where the cursor is and how the program wants it, `has_mode(number)` whether a DEC private mode is on.

`set_color` sets your user's colours: 0 to 255, `kvt::FOREGROUND`, `kvt::BACKGROUND` and `kvt::CURSOR`. Do it before the first `feed`, as programs ask for them.

## Resizing

`terminal->resize(columns, rows)`, and then tell the process its new size. Lines that were cut at the edge are put together and cut anew, in the scrollback too. The alternate screen is only cut or widened, as its program draws it again. A narrower screen needs more lines for the same text, so a full scrollback loses its oldest.

If you show images, call `images->resize` in place of both functions here: see "Images".

With a new width a line may get another number: this is the only thing that changes one. `resize_keeping` returns where the text went, on both screens. Ask it for every place you remember:

```kova
let moves: kvt::Moves = terminal->resize_keeping(columns, rows, marks.redrawn_from(terminal))
marks->move(moves)
ends = [moves.point(ends[0]), moves.point(ends[1])]
```

You may ask later, after more output, but only for places from before the resize, and once for each. With only another height every line keeps its number, but for a prompt that starts behind other text.

A shell draws its prompt again after a resize, and goes back to its start by the old width. The third argument is that start, which `shell::Marks` knows: the prompt is emptied and keeps its rows, or the shell would erase output above it. Give null if you keep no marks. Take the events and add their marks before the resize, as those have places too.

## Drawing what changed

```kova
let look: u64 = terminal->look()
let top: usize = terminal.top_line()
for y in 0..<terminal.rows() {
    if top != drawn_top || terminal.has_changed(top + y, drawn_at) {
        draw_line(y, terminal, top + y)
    }
}
drawn_top = top
drawn_at = look
```

Look once for each frame, not after each `feed`: a look compares the screen with a copy of it. Feeding costs the same whether anyone looks or not. Several readers can each keep the number of their own last look. Don't draw while `has_mode(2026)` is true: the program is in the middle of an update.

A line that only moved up with the text has not changed. The cursor is not part of a line, and new colours are told by `Event.Colors`.

## Keys, mouse and paste

`kvt::input` turns what the user does into the bytes the program expects, by the modes it has set:

```kova
let event = input::KeyEvent{ key: u32('c'), modifiers: input::CTRL, .. }
event.append("c", terminal, mut bytes)
```

On the alternate screen the wheel sends arrow keys to a program that didn't ask for the mouse, so that it scrolls `less` and `man`: append one `MouseEvent` for each line. If the wheel sends nothing on the main screen, scroll your own view. `Options.wheel_sends_arrows` turns this off, until a program sets mode 1007.

`MouseEvent`, `append_focus` and `append_paste` do the same for the rest. kitty's keyboard protocol and xterm's modifyOtherKeys are there.

## Messages and shell marks

`kvt::message` reads what programs ask of you by OSC sequences, and `kvt::shell` keeps where a shell's prompts and commands are, if the shell sends marks (OSC 133), as fish does by itself and bash and zsh with the scripts of Ghostty, kitty or WezTerm.

```kova
let message: ?message::Message = reader->read(event.number, event.text)
match message {
    null => {}  // unknown, malformed or not complete yet
    message::Message.Directory => directory = message::local_path(message.address, host_name)
    message::Message.Notification => notify(message.title, message.body)
    message::Message.Copy => copy(message.text)
    message::Message.PasteRequest => {}  // it wants to read the clipboard
    message::Message.ShellMark => {
        marks->add(message, event.at, terminal)
    }
}
```

`reader` is a `message::Reader`, one for each terminal, and `marks` a `shell::Marks`. `local_path` gives null for a directory on another machine, as when the shell runs over ssh.

```kova
let last: ?shell::Command = marks.last_command(terminal)
if last != null && last.end != null {
    let output: ?kvt::Span = last.output_span(terminal)
    if output != null {
        show(terminal.text(output), last.status)
    }
}
```

`commands(terminal)` gives all that are kept, `prompt_before(line, terminal)` and `prompt_after` the prompts to jump to. A mark stays on its line as text scrolls, and is forgotten with it. It does not follow text that a program moves within the screen by inserting or deleting lines. In a resize they need `marks->move(moves)`: see "Resizing".

## Images

`kvt::image` shows images by [kitty's graphics protocol](https://sw.kovidgoyal.net/kitty/graphics-protocol/), which icat, timg, chafa, yazi, notcurses, mpv and neovim's plugins speak. Without it the terminal skips them, and a program that doesn't import it pays nothing for it.

```kova
terminal->set_cell_size(kvt::CellSize{ width: 10, height: 20 })  // and again when the font changes
var images = image::Images.new(image::DEFAULT_BYTES)

images->feed(mut terminal, bytes)  // in place of `terminal->feed(bytes)`, always
images->resize(mut terminal, columns, rows, null)  // in place of `terminal->resize(columns, rows)`, always

for picture in images.pictures(first_line, terminal.rows(), terminal) {
    let shown: ?image::Image = images.get(picture.image)
    if shown != null {
        // The part `source` of the image goes to `to`, in pixels from the top left corner of
        // `first_line`; of that only what is inside `clip` is drawn.
        draw(shown, picture.source, picture.to, picture.clip)
    }
}
```

- The pictures come lowest first; those with a `z` below 0 go under the text. `picture.image` is never used for another image, so it is the key for a texture; once `get` gives null the texture can go. `version()` is another number when images may have changed though no text did.
- An image is `Rgb`, `Rgba` or `Png`. A PNG is for you to decode; its size is known without. `set_pixels` keeps what you decoded in its place, if you have no texture to keep it in.
- Images stay on their text as it scrolls, also in the scrollback. Placeholders (U+10EEEE), which programs use inside tmux, are found in the text of the lines you ask for; don't draw that character, `image::PLACEHOLDER`.
- `images->resize` takes what `resize_keeping` takes and returns its `Moves`: see "Resizing". After the terminal's own `resize` images are lost or in the wrong place.
- The images of a terminal take at most the bytes given to `new`. The oldest go first.
- A program may ask for a file or shared memory to be shown. `feed` refuses, and it sends the data in its output instead if it can. If you want to allow it, call `feed_to_file`: it stops where a program names a file, and you give the file's bytes to `answer`, or null. The program is told the same if the file isn't there, isn't allowed or isn't an image. Think of who writes the name: any program, any text that is printed, any machine you are connected to.

## Selecting, searching and copying

`kvt::selection` turns two places, where the button went down and where the mouse is, into a span: by `Character`, `Word`, `Line` or `Block`.

```kova
ends[1] = kvt::Point{ line: shown_line, column: column }
let selected: ?kvt::Span = selection::span(ends, selection::Unit.Word, terminal)
if selected != null {
    copy(terminal.text(selected))
}
```

Keep the two places, not the span. They stay on their text as it scrolls; after a resize ask its `Moves` for both. The span is null once its lines have left the scrollback. `selection::columns(selected, line, terminal)` tells what to draw of a line. A wide character is in a selection as a whole or not at all.

`kvt::search` finds text in the scrollback and the screen, also where a line was cut at the edge: `find_all(text, terminal)` gives every match, `find_after` and `find_before` the next one from a place. Upper and lower case are the same unless the text has an upper case letter.

`kvt::dump` gives more than `text` does:

- `escape_codes(first_line, terminal)` gives bytes that show the same screen in a new terminal of the same size, with the lines above it from `first_line` on.
- `html(span, terminal)` gives a `pre` element in the terminal's colours, and `html_page` a page with it. What programs print is escaped, and only links to `http`, `https`, `ftp` and `mailto` can be clicked.

In both, text after 16 MiB of addresses is no link any more, as a few bytes of output can repeat a long one.

## Limits

The scrollback keeps `scrollback_lines` (10,000) or what fits in `scrollback_bytes` (64 MiB), whichever is less. As much again is for what those lines hold besides their cells: styles, addresses of links, characters with marks. If they take more, as hardly anything but hostile output does, the oldest lines go. A single OSC longer than `sequence_bytes` is dropped whole. A notification in pieces has at most 64 KiB, a directory 4,096 bytes, and `Marks` keeps the last 65,536 marks at most. Images have a limit of their own, and at most 4,096 are kept, in at most 16,384 places.

## Examples and the command

[window](../examples/cmd/window) draws a terminal on its own standard output. The [second example](../examples/cmd/agent) drives a full-screen program and reads its screen.

The test command `kvt COLUMNS ROWS FILE` prints the final screen and cursor position. Put `-s` after the filename for individual cells.

See [PORTING.md](../PORTING.md) for differences from xterm and the [C guide](../c/README.md) for C and Python.
