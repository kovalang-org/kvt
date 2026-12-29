# Differences from xterm

kvt gives the screen xterm gives. What differs on purpose:

- Text is always UTF-8. Bytes from 0x80 to 0x9F are never controls, and the characters U+0080 to U+009F print nothing.
- An escape sequence ends at the next ESC, also in the text of OSC and DCS, as in the VT500 series.
- Code points that Unicode counts as one character (UAX #29) are one cell: flags, families of emoji, Hangul jamos. xterm only adds marks to a cell. A character's width is `std::unicode`'s: 2 if it holds a wide code point or U+FE0F.
- A character that U+FE0F makes wide in the last column goes to the next row. Past 64 bytes a character takes no more marks.
- Of those rules, U+0600 and the other prepended marks don't join what comes after them, and a lone leading jamo doesn't join a whole syllable, so that most text is printed without a look at the character before it.
- SUB cancels a sequence and prints nothing; xterm prints ␦.
- `CSI b` repeats the character before the cursor, whatever came between, and a wide one whole from between its halves; in xterm it must follow the character at once. It stops once the screen is full of the character, with the cursor where all of them would have left it.
- A wide character that doesn't fit at the end of a row leaves the last column empty, in the background colour; xterm leaves what was there.
- An empty number in a colour of SGR is 0, as in `38;2;;128;0`; xterm ignores such a colour.
- Of the DEC and national character sets there are ASCII, British and the line drawing; any other name gives ASCII. They change only ASCII bytes, as the text is UTF-8.
- Mode 3 (132 columns) is ignored, as in xterm unless it is allowed to change its size.
- A hyperlink with an address over 2,083 bytes is plain text. If the styles, links and marks of the scrollback take more than `Options.scrollback_bytes`, its oldest lines go; past 524,287 addresses in use, for which a host has to allow more than the default, a new one is plain text.
- An OSC longer than `Options.sequence_bytes` is dropped whole.
- The cursor blinks if either DECSCUSR or mode 12 asks for it; in xterm, by its default, not if both do.
- `CSI ? 996 n` and mode 2031 tell whether the user's background is light or dark, as in Contour and Ghostty.
- Mode 1001 (highlight tracking) is remembered and sends nothing: xterm waits there for an answer from the program.

xterm doesn't wrap text again on a resize. Here foot, Ghostty and kitty were looked at too, and where they differ:

- Text at the bottom of the screen stays there when the height changes, with lines from the scrollback or to it. If there are blank rows below the text and the cursor, they go first, and a taller screen gets more of them, as in Ghostty: a cleared screen stays clear. xterm and foot fill it from the scrollback, kitty doesn't by default.
- Text below the cursor is kept, though the cursor may then have to go to the top left corner, as in Ghostty. In xterm what is below the last row is lost. So it is here where there is no scrollback: on the alternate screen, and with `scrollback_lines` 0.
- A row goes on in the next only if the next was written by wrapping, as in Ghostty: not once it is erased or another is moved there. In xterm the first row alone decides, but there nothing is joined for good.
- The blanks left of the cursor are wrapped with the text, as in Ghostty and foot. Right after the last character of a full row the cursor waits there, as if it had just been printed; in those two it goes to the next row.
- A background after the end of the text takes no row of its own, as in kitty, and where it reached the edge it still does. foot and Ghostty wrap such blanks.
- In a single column a wide character becomes a blank, as in foot. This can't be undone.
- The margins are reset, as in xterm, Ghostty and kitty; foot keeps those that fit. Origin mode stays; xterm turns it off. Tab stops stay, and new columns have one every eighth, as in kitty; foot and Ghostty set all anew. Mode 2026 is turned off, as in those three.
- A saved cursor moves with its character, or goes to the top left corner if that has left the screen, as in Ghostty.
- Rows of double width are wrapped again at half the columns.
- A shell's prompt is emptied for the shell to draw it again, if the host passes on where it starts (OSC 133), as in kitty and Ghostty, and keeps its number of rows. If it starts behind an output without a line feed, only what comes after that is emptied, and gets a row of its own; in kitty the whole row goes. With only another height nothing else needs it; those two empty the prompt then too.

What the keys send is xterm's too, with xterm's defaults, until the program asks for more with modifyOtherKeys or the flags of kitty's keyboard protocol. So Ctrl+I is a tab, Ctrl+[ an ESC and Ctrl+Shift+A the byte 0x01, where Ghostty and libvterm send `CSI u` unasked. On purpose:

- Alt always sends an ESC first, as if xterm's `metaSendsEscape` were on. Shift+Alt+Tab keeps that ESC; in xterm the Alt is lost.
- At level 1 of modifyOtherKeys a key sent as a number tells all its modifiers; xterm leaves out Alt.
- Of XTMODKEYS there is only modifyOtherKeys, 0 to 2 (3 counts as 2), without a mask, and no XTFMTKEYS.
- Super counts as xterm's Meta: 8 in the number for the modifiers.
- A release of the wheel sends nothing; xterm sends the press again, or a release for a wheel that goes sideways.
- Mode 1007 is on from the start, as in foot, Ghostty and Alacritty, so that the wheel scrolls `less`; in xterm it is off. `Options.wheel_sends_arrows` decides, also after RIS, as in Ghostty; in foot RIS leaves the mode. kitty has no such mode and always sends the keys.
- Those arrow keys are sent as the keyboard's are, by mode 1 and kitty's flags, as in kitty and foot; Ghostty and Alacritty know only the plain forms. Modifiers are left out, as in kitty and Ghostty: Ctrl+Up is another command. A wheel that goes sideways sends none; in Alacritty it does.
- In pasted text every control character but tab, line feed and carriage return becomes a space, also U+0080 to U+009F; xterm lets some through, such as Ctrl+P. Bytes that are not UTF-8 become U+FFFD.

Of kitty's protocol all five flags work. Where its page leaves a choice:

- The stack of flags holds 12 for each screen. DECSTR leaves the flags as they are, RIS clears them.
- With the flag for event types also the keys that send text report their release, as in Ghostty and foot.
- The keypad's 5 without NumLock sends `CSI E`, one of the two forms the page gives.
- Backspace is 0x7F whatever mode 67 says, once the flag to disambiguate or that for all keys is on.

# Messages and shell marks

xterm has none of these but the clipboard. `kvt::message` and `kvt::shell` follow kitty's pages, Per Bothner's "semantic prompts", and what Ghostty, foot, kitty and WezTerm do. Where they differ:

- A directory's `?` and `#` are part of its path, as in foot, as many shells send the path as it is. A `%` that is no escape makes the address malformed; foot takes it as it stands. An address without a host is this machine's, as in foot; `file:/path` is none.
- OSC 9 with ConEmu's commands 1 to 12 is never a notification, as in kitty; Ghostty shows those it can't read, foot leaves out any number.
- OSC 777 ends the title at the first `;`, as foot, kitty and Ghostty do; the body may be missing, as in foot and kitty.
- Control characters in a notification become spaces, as its text may be in base64 and be sent on.
- One notification in pieces is kept at a time, as in kitty. Over 64 KiB it is dropped whole; kitty cuts it.
- OSC 52 with text that is neither `?` nor base64 is ignored; in xterm it empties the clipboard.
- `OSC 133 ; A` doesn't move the cursor to a new line first, as in foot and kitty; Ghostty and WezTerm do.
- A prompt's further lines (`k=s`, `k=c`) and right part (`k=r`) are no prompts of their own.
- What a shell draws again after a resize is told by `redraw` in `OSC 133 ; A`: `0` nothing, `last` the last line, as in Ghostty, else all. The last further line counts as the start, as in kitty, unless `B` follows it. A shell that never marked an output with `C` has nothing emptied, as it may be running a command; kitty and Ghostty empty that command's output.
- A mark stays on its line of the screen when a program inserts or deletes lines above it. In foot, kitty and Ghostty it belongs to the row and moves with it; here the core would have to report every such move, for the few programs that do that among a shell's output.
- The output of a command that still runs goes up to the end of the cursor's line, not to the cursor: that may be back at the start, as with a progress bar, or on the last character of a full line.
- Marks on the alternate screen are left out: kitty and Ghostty don't jump to them either.

# Images

xterm has no such images. `kvt::image` follows kitty's page, and what kitty, Ghostty and WezTerm do. Left out are animation (the first picture stays), placements relative to another, colours from the palette (`f=8`, `f=16`) and questions about features (`e`); each is answered with `EINVAL`. There is no sixel: the programs that people use speak both, and text written over a sixel erases that part of it, which each cell would have to know. Where they differ:

- An image whose first line leaves the lines a program scrolls (`CSI L`, `M`, `S`, `T` inside margins) is gone, unless that line goes to the scrollback; one that goes past their lower end is drawn over what is below. kitty and Ghostty cut such an image at the margin.
- With both `c` and `r` the image fills these cells, as in kitty and Ghostty; kitty's page says that it keeps its shape.
- An image that reaches the right edge leaves the cursor at the start of the next line, as in kitty and Ghostty.
- The lines that the cursor goes down are at most 1,000; an image of more is refused. Ghostty goes down by one screen at most, and kitty by more than there is.
- Only `CSI 2 J` deletes the images on the screen, as kitty's page has it, and frees those that are shown nowhere. In WezTerm text erases an image too.
- `CSI 3 J` deletes those that are in the scrollback as a whole; kitty deletes all.
- New data for an image takes the place of the old when all of it has come and is right; in kitty the old one goes at once.
- An `I` without an `i` gets numbers from 2,147,483,647 down, away from those that programs choose, as in Ghostty; kitty gives the lowest that is free.
- For placeholders without an underline colour the newest virtual placement counts.
- An APC must be ended by `ESC \`. With another ESC it is dropped.
- The checksum of zlib's data isn't looked at, nor whether its codes use up all bits.
- A question (`a=q`) ends an image that hasn't all come, as the program that sent it may have been stopped. In kitty and Ghostty it is taken for the next part.

The table of the marks after U+10EEEE is from Ghostty's `graphics_unicode.zig`. `src/image/testdata` has the output of kitty 0.51's icat, and data written by zlib.

# Selecting, searching and copying

xterm, foot, Ghostty and kitty all copy a line that was cut at the edge as one, and leave out what was never written at the end of a line. Where they differ:

- Spaces printed at the end of a line are left out too, as in Ghostty, as full-screen programs fill their lines with them; xterm, foot and kitty keep them unless told otherwise. In a block that goes for the end of its part of each line.
- A selection by line has no line feed at its end, as in Ghostty, so that a command that is pasted waits for Enter; foot adds one.
- A word ends at a blank or one of ``,│`|:"'()[]{}<>``, foot's list, so that a path is one word; in xterm and kitty more characters end it. A blank selects the blanks around it, and one of the others itself alone.
- A search takes upper and lower case as the same unless the text has an upper case letter, as in foot; Ghostty always does, for ASCII only. Here it goes by Unicode's case folding. A match has to be whole characters: `e` doesn't find an `e` with an accent of its own code point.
- HTML has the lines as they are on the screen, cut at the edge, as in xterm and Ghostty.

# libvterm's tests

`tools/libvterm/cases` turns libvterm 0.3.3's 387 tests, two of which are two cases each, into 299 stored cases and leaves out 90. They are what libvterm shows, checked against what its tests say. Left out are:

| Tests | Why |
|--:|---|
| 19, 15 | keyboard and mouse: they are in `src/input/testdata/libvterm` |
| 5 | the clipboard (OSC 52): `kvt::message` reads it, and the host answers |
| 15 | a resize, or reflow, in the middle: they are in `src/resize.test.kova` |
| 13 | bytes from 0x80 to 0xFF that are controls or letters of another character set: the text is UTF-8 |
| 2 | the characters U+0080 to U+009F, which are controls to libvterm |
| 5 | BEL as the end of DCS, APC, PM and SOS: in xterm it ends an OSC only |
| 1 | a line feed inside an OSC: xterm doesn't carry it out |
| 2 | overlong UTF-8 and surrogates: libvterm gives one U+FFFD for each, kvt one for each part that could not begin a character |
| 1 | a code point above U+10FFFF |
| 3 | more than 6 code points in a character: libvterm drops the others |
| 1 | reverse video of the whole screen (mode 5): libvterm turns over every cell, kvt remembers the mode |
| 1 | `CSI L`: in xterm the cursor also goes to the left margin |
| 1 | `CSI b` at the end of a row: in xterm the text goes on in the next |
| 2 | margins in the wrong order, or set while mode 69 is off: xterm ignores them, libvterm moves the cursor to the corner |
| 1 | default colours set from outside |
| 2 | answers with the program's name, and in 8-bit controls |
| 1 | `CSI 9 b` before any character: libvterm never ends |

Of the 34 for keyboard and mouse 27 send what libvterm wants. In the other 7 xterm sends something else in 17 places, each marked in the file with what libvterm wants: Ctrl with a capital letter, Ctrl+I, Space with Shift, Ctrl+Tab, a mouse past column 223 (xterm: NUL) and the button in mode 1015 (xterm adds 32).

# Ghostty's tests

`src/input/testdata/ghostty` holds the cases of its `key_encode.zig`, `mouse_encode.zig` and `paste.zig`. In 15 places kvt sends something else, marked in the file: 12 as xterm does, and three by kitty's page: Shift+A sends the text it types, and text without a key has the number 0. Left out are the tests of macOS's Option key and of keys an input method takes, which are for the program that has the window to sort out, those of win32-input-mode and the Help key, and those of pixels outside the window.

The JavaScript binding follows xterm.js 6.0.0 instead. The options in `js/lib/options.ts` are
adapted from its `OptionsService.ts`; `js/test/api.test.mjs` is its headless public Terminal test
with types erased and imports for the local package and Node's test runner (MIT, see `LICENSE`).
