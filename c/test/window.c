// The window of examples/cmd/window in C, with standard output as the glass: after each piece of what the
// program wrote it draws the lines that changed.
//
//     window FILE

#include "kvt.h"

#include <stdio.h>
#include <stdlib.h>

typedef struct {
    Kvt *terminal;
    KvtCell *cells;
    // What is on the glass: the line at its top, and the look it was drawn at.
    uint64_t drawn_top, drawn_at;
} Window;

static void act_on_events(Window *w) {
    char text[256];
    size_t len;
    uint32_t kind;
    while ((kind = kvt_next_event(w->terminal)) != KVT_EVENT_NONE) {
        switch (kind) {
        case KVT_EVENT_BELL: putchar('\a'); break;
        case KVT_EVENT_TITLE:
            len = kvt_title(w->terminal, text, sizeof text);
            printf("\x1B]2;%.*s\a", (int)(len < sizeof text ? len : sizeof text), text);
            break;
        // All is drawn again.
        case KVT_EVENT_COLORS: w->drawn_at = 0; break;
        default: break;
        }
    }
}

static void put_color(int code, uint32_t rgb) {
    printf(";%d;2;%u;%u;%u", code, (unsigned)(rgb >> 16), (unsigned)(rgb >> 8 & 0xFF), (unsigned)(rgb & 0xFF));
}

static void put_code_point(uint32_t c) {
    if (c < 0x80) {
        putchar((int)c);
    } else if (c < 0x800) {
        printf("%c%c", (int)(0xC0 | c >> 6), (int)(0x80 | (c & 0x3F)));
    } else if (c < 0x10000) {
        printf("%c%c%c", (int)(0xE0 | c >> 12), (int)(0x80 | (c >> 6 & 0x3F)), (int)(0x80 | (c & 0x3F)));
    } else {
        printf("%c%c%c%c", (int)(0xF0 | c >> 18), (int)(0x80 | (c >> 12 & 0x3F)), (int)(0x80 | (c >> 6 & 0x3F)),
               (int)(0x80 | (c & 0x3F)));
    }
}

static void draw_line(const Window *w, uint64_t line, uint32_t columns) {
    const uint32_t shape = KVT_STYLE_WIDE | KVT_STYLE_SECOND_HALF | KVT_STYLE_CLUSTER;
    kvt_cells(w->terminal, line, w->cells, columns);
    fputs("\x1B[0m\x1B[2K", stdout);
    for (uint32_t x = 0; x < columns; x++) {
        KvtCell c = w->cells[x], before = w->cells[x > 0 ? x - 1 : 0];
        // Two underlines of other colours are alike here.
        if (x == 0 || c.foreground != before.foreground || c.background != before.background
            || (c.style & ~shape) != (before.style & ~shape) || (c.style & KVT_STYLE_UNDERLINE_COLOR) != 0) {
            fputs("\x1B[0", stdout);
            put_color(38, c.foreground);
            put_color(48, c.background);
            put_color(58, (c.style & KVT_STYLE_UNDERLINE_COLOR) != 0 ? kvt_underline_color(w->terminal, line, x)
                                                                     : c.foreground);
            if ((c.style & KVT_STYLE_BOLD) != 0) fputs(";1", stdout);
            printf(";4:%um", (unsigned)((c.style & KVT_STYLE_UNDERLINE) / KVT_UNDERLINE_SINGLE));
        }
        if ((c.style & KVT_STYLE_CLUSTER) != 0) {
            char text[256];
            size_t len = kvt_cell_text(w->terminal, line, x, text, sizeof text);
            fwrite(text, 1, len < sizeof text ? len : sizeof text, stdout);
        } else if ((c.style & KVT_STYLE_SECOND_HALF) == 0) {
            put_code_point(c.text == 0 ? ' ' : c.text);
        }
    }
}

static void draw(Window *w) {
    uint64_t look = kvt_look(w->terminal);
    KvtState s;
    kvt_state(w->terminal, &s, sizeof s);
    // In the middle of an update nothing is drawn: a real window waits a tenth of a second at most.
    if (s.is_updating) return;
    for (uint32_t y = 0; y < s.rows; y++) {
        // A window that can move pixels would move them by `top_line - drawn_top` lines instead.
        if (s.top_line != w->drawn_top || kvt_has_changed(w->terminal, s.top_line + y, w->drawn_at)) {
            printf("\x1B[%uH", (unsigned)(y + 1));
            draw_line(w, s.top_line + y, s.columns);
        }
    }
    w->drawn_top = s.top_line;
    w->drawn_at = look;
    printf("\x1B[%u;%uH\x1B[?25%c", (unsigned)(s.cursor_line - s.top_line + 1), (unsigned)(s.cursor_column + 1),
           s.cursor_is_visible ? 'h' : 'l');
}

int main(int argc, char **argv) {
    Window w = {kvt_new(NULL, 0), (KvtCell *)malloc(80 * sizeof(KvtCell)), 0, 0};
    FILE *program = argc == 2 ? fopen(argv[1], "rb") : NULL;
    if (program == NULL || w.cells == NULL) return 2;
    char output[4096];
    size_t len;
    while ((len = fread(output, 1, sizeof output, program)) > 0) {
        kvt_feed(w.terminal, output, len);
        act_on_events(&w);
        // A real window writes these to the program.
        kvt_output_sent(w.terminal, kvt_output(w.terminal, NULL, 0));
        draw(&w);
    }
    fclose(program);
    free(w.cells);
    kvt_free(w.terminal);
    return 0;
}
