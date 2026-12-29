# Using kvt from C

kvt as a C library, for C, C++ and every language that calls C. From the root of the repository, with a C compiler:

```sh
tools/kova build --release
```

That writes `kvt.h`, `libkvt.a` and `libkvt.so` to `kova-out/release/`, beside the command. The header says what each function and constant does. Compile with `-Ikova-out/release`, and link with `-lkvt`, or with `libkvt.a -lm -pthread`. On macOS the shared library is `libkvt.dylib`, in the Python example below too. On Linux it needs glibc 2.34 or later. Pass on [`LICENSE`](../LICENSE) and [`NOTICES`](../NOTICES) with every copy of the library.

## From C

```c
#include <kvt.h>
#include <stdio.h>
#include <string.h>

int main(void) {
    const char *output = "loading\r\x1B[2K\x1B[32mready\x1B[m\r\n$ ";
    KvtOptions options = {.columns = 80, .rows = 2};
    Kvt *t = kvt_new(&options, sizeof options);
    if (t == NULL) return 1;
    kvt_feed(t, output, strlen(output));

    KvtState state;
    kvt_state(t, &state, sizeof state);
    for (uint32_t y = 0; y < state.rows; y++) {
        KvtCell cells[80];
        size_t count = kvt_cells(t, state.top_line + y, cells, 80);
        while (count > 0 && cells[count - 1].text == 0) count--;
        for (size_t x = 0; x < count; x++) putchar((int)cells[x].text);
        putchar('\n');
    }
    kvt_free(t);
}
```

A window does this, over and over:

1. `kvt_feed` what the program wrote.
2. `kvt_next_event` until there is none: the title, the bell, other colours, the clipboard, notifications.
3. Write `kvt_output` to the program, and tell `kvt_output_sent` how much of it the system took.
4. Once for each frame, unless `is_updating`: `kvt_look`, `kvt_state`, and for each row that `kvt_has_changed`, or for all if `top_line` is another, `kvt_cells`.

[`c/test/window.c`](../c/test/window.c) is that in 120 lines, with its own output for a window. Keys, the mouse and pasted text go in with `kvt_key`, `kvt_mouse` and `kvt_paste`, whose bytes come out of `kvt_output`, in order with the terminal's answers.

## Images

A host that sets `image_bytes` gets the images that programs show by kitty's graphics protocol. `kvt_feed` and `kvt_resize` take care of them; without it they are skipped and cost nothing.

```c
#include <kvt.h>
#include <stdio.h>
#include <string.h>

int main(void) {
    KvtOptions options = {.columns = 80, .rows = 24, .image_bytes = KVT_IMAGE_BYTES};
    Kvt *t = kvt_new(&options, sizeof options);
    if (t == NULL) return 1;
    kvt_set_cell_size(t, 10, 20);  // and again when the font changes

    // One pixel, 3 columns by 2 rows large.
    const char *output = "ab\x1B_Ga=T,f=24,s=1,v=1,c=3,r=2;/wAA\x1B\\";
    kvt_feed(t, output, strlen(output));

    KvtState state;
    kvt_state(t, &state, sizeof state);
    KvtPicture pictures[100];
    size_t count = kvt_pictures(t, state.top_line, state.rows, pictures, 100);
    for (size_t i = 0; i < count && i < 100; i++) {
        KvtPicture p = pictures[i];
        KvtImage image;
        uint8_t *bytes;
        if (!kvt_image(t, p.image, &image, sizeof image, &bytes)) continue;
        // Make a texture for `p.image` if you have none yet, and draw `p.source` of it at `p.to`.
        printf("image of %ux%u, first byte %u, at %d,%d, %dx%d\n", (unsigned)image.width, (unsigned)image.height,
               (unsigned)bytes[0], (int)p.to.x, (int)p.to.y, (int)p.to.width, (int)p.to.height);
    }
    kvt_free(t);
}
```

- **When to draw.** Once for each frame, after the events: again if a line has changed, or `top_line`, or `images_version` of `kvt_state`.
- **PNG.** An image may be `KVT_IMAGE_PNG`: decode `bytes` with the decoder you have. A host without textures gives the pixels to `kvt_set_image_pixels`, and gets them from `kvt_image` from then on; one that can't decode the file gives none, and the image is gone.
- **Files.** Programs may name a file or shared memory in place of sending an image. That is refused, and they send it instead if they can. With `KVT_OPTION_IMAGE_FILES` you are asked: `kvt_next_event` returns `KVT_EVENT_IMAGE_FILE`, and `kvt_answer_file` takes what is in the file. What comes after it in the program's output is read then, so go on with `kvt_next_event`, and take `kvt_output` when there is none. If you pass over the event, the file is refused. Read what the header says of names before you open one.
- **Placeholders.** Inside tmux programs print the character U+10EEEE where an image is to be. `kvt_cells` gives an empty cell for it. In the text of `kvt_dump` it stays, as in what kitty and Ghostty copy.

## From Python

This runs a program in a terminal and prints its screen.

```python
import os
import pty
from ctypes import CDLL, POINTER, Structure, byref, c_char_p, c_int64, c_size_t, c_uint32, c_uint64, c_void_p, create_string_buffer, sizeof


class Options(Structure):
    _fields_ = [("columns", c_uint32), ("rows", c_uint32), ("scrollback_lines", c_uint64),
                ("scrollback_bytes", c_uint64), ("sequence_bytes", c_uint64), ("flags", c_uint64)]


class Point(Structure):
    _fields_ = [("line", c_uint64), ("column", c_uint64)]


class Span(Structure):
    _fields_ = [("start", Point), ("end", Point), ("is_block", c_uint64)]


lib = CDLL("kova-out/release/libkvt.so")
lib.kvt_new.restype, lib.kvt_new.argtypes = c_void_p, [POINTER(Options), c_size_t]
lib.kvt_free.restype, lib.kvt_free.argtypes = None, [c_void_p]
lib.kvt_feed.restype, lib.kvt_feed.argtypes = None, [c_void_p, c_char_p, c_size_t]
lib.kvt_output.restype, lib.kvt_output.argtypes = c_size_t, [c_void_p, c_void_p, c_size_t]
lib.kvt_output_sent.restype, lib.kvt_output_sent.argtypes = None, [c_void_p, c_size_t]
lib.kvt_screen.restype, lib.kvt_screen.argtypes = Span, [c_void_p]
lib.kvt_dump.restype, lib.kvt_dump.argtypes = c_int64, [c_void_p, Span, c_uint32]
lib.kvt_text.restype, lib.kvt_text.argtypes = c_size_t, [c_void_p, c_void_p, c_size_t]

DUMP_TEXT = 0  # KVT_DUMP_TEXT of kvt.h


class Terminal:
    def __init__(self, columns: int = 80, rows: int = 24):
        options = Options(columns=columns, rows=rows)
        self.t = lib.kvt_new(byref(options), sizeof(options))

    def __del__(self):
        lib.kvt_free(self.t)

    def feed(self, data: bytes) -> bytes:
        """Takes what the program wrote, and returns what to write to it."""
        lib.kvt_feed(self.t, data, len(data))
        size = lib.kvt_output(self.t, None, 0)
        output = create_string_buffer(size)
        lib.kvt_output(self.t, output, size)
        lib.kvt_output_sent(self.t, size)
        return output.raw

    def screen(self) -> str:
        size = lib.kvt_dump(self.t, lib.kvt_screen(self.t), DUMP_TEXT)
        text = create_string_buffer(size)
        lib.kvt_text(self.t, text, size)
        return text.raw.decode()


terminal = Terminal()
pid, fd = pty.fork()
if pid == 0:
    os.execvp("sh", ["sh", "-c", r"printf 'loading\r\033[2K\033[1mhello\033[m from sh'"])
while True:
    try:
        data = os.read(fd, 65536)
    except OSError:  # Linux: the program has ended
        break
    if not data:
        break
    try:
        os.write(fd, terminal.feed(data))
    except OSError:  # macOS: the program has ended, as the next read tells
        pass
os.waitpid(pid, 0)
print(terminal.screen().rstrip())
```

`ctypes` releases the interpreter's lock during a call, so threads with a terminal each run at the same time.

## The manner

As kmark's C library: its `c/README.md` says how names, handles, texts, errors, options and threads work. What is kvt's own:

- **No callbacks.** The library calls nothing of yours. Output and events wait until you take them.
- **No pointers into the terminal**, but for the bytes of an image, which are large: `kvt_image` lends them until the next call that may change the terminal. `kvt_cells` copies, 16 bytes a cell with the colours worked out, so that a row is one call and stays right after the next `kvt_feed`, or on another thread. A terminal shared by two threads needs a lock of yours; hold it while you copy the rows that changed, not while you draw them.
- **Structs that can grow.** With a pointer to `KvtOptions`, `KvtState`, `KvtKey`, `KvtMouse`, `KvtCommand` or `KvtImage` goes its `sizeof`. Later versions may add fields at the end: a program keeps running with a newer library, and a newer program sees 0 in what an older library doesn't know, or is refused if it asks for it. Set such a struct to zero before you fill it in. `KvtCell`, `KvtPoint`, `KvtSpan`, `KvtColumns`, `KvtRectangle` and `KvtPicture` stay as they are.
- **Lines have numbers** that stay theirs while they scroll. Keep places as `KvtPoint`s: the ends of a selection, a match, the top of a view that is scrolled back. After `kvt_resize` ask `kvt_moved` for each, once.
- **Any value may be passed**: places that aren't there, spans turned round, bytes that are no text. Only a broken pointer or size, or NULL where the header doesn't allow it, is an error of the host that can end the process.
- **Shell marks are kept for you.** `kvt_feed` reads them and `kvt_resize` moves them.
- **Memory** is bounded by the options, whatever the program prints and whether or not anyone takes the output and the events.
- **Stack.** 64 KB is enough.

## Not there

Say if you need one of these. They are in the Kova library:

- the list of all commands that shell marks tell of; there are the last one and the prompts to jump to
- colours as the program gave them (number 4 of the palette, say): cells have what they come to
- a check of the clipboard's text, or the answer to a program that asks for it: the header says what to write

## Test

The library is `src/c_api/`, a module of the package. `c/test/run` builds the library and tests it from C11, C++ and Python, and with Clang's sanitizers. `c/test/fuzz.c` does everything in random order and checks what the header promises: `kova-out/dev-sanitize/fuzz SEED COUNT` for more of it.
