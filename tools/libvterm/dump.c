/* What libvterm makes of the pieces on standard input: `dump COLUMNS ROWS`, each piece a line of hex digits. After each:
   "ROW COLUMN WIDTH CODEPOINTS FG BG ATTRIBUTES" for every cell, "cursor ROW COLUMN", "answer HEX", "end". */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "vterm.h"

static void color(VTermColor c) {
    if (VTERM_COLOR_IS_DEFAULT_FG(&c) || VTERM_COLOR_IS_DEFAULT_BG(&c)) printf(" -");
    else if (VTERM_COLOR_IS_INDEXED(&c)) printf(" p%d", c.indexed.idx);
    else printf(" #%02x%02x%02x", c.rgb.red, c.rgb.green, c.rgb.blue);
}

int main(int argc, char **argv) {
    if (argc != 3) return 2;
    int cols = atoi(argv[1]), rows = atoi(argv[2]);
    VTerm *vt = vterm_new(rows, cols);
    vterm_set_utf8(vt, 1);
    VTermScreen *s = vterm_obtain_screen(vt);
    static const VTermScreenCallbacks none;
    vterm_screen_set_callbacks(s, &none, NULL);
    vterm_screen_enable_altscreen(s, 1);
    vterm_screen_reset(s, 1);
    static char line[1 << 20], out[4096];
    while (fgets(line, sizeof line, stdin)) {
        size_t n = strcspn(line, "\n") / 2;
        for (size_t i = 0; i < n; i++) {
            unsigned b;
            sscanf(line + 2 * i, "%2x", &b);
            line[i] = (char)b;
        }
        vterm_input_write(vt, line, n);
        for (int r = 0; r < rows; r++) {
            VTermScreenCell c;
            for (int x = 0; x < cols; x += c.width > 0 ? c.width : 1) {
                vterm_screen_get_cell(s, (VTermPos){r, x}, &c);
                printf("%d %d %d %x", r, x, c.width, c.chars[0] ? c.chars[0] : 0x20);
                for (int i = 1; i < VTERM_MAX_CHARS_PER_CELL && c.chars[0] && c.chars[i]; i++) printf("+%x", c.chars[i]);
                color(c.fg);
                color(c.bg);
                putchar(' ');
                if (c.attrs.bold) putchar('b');
                if (c.attrs.italic) putchar('i');
                if (c.attrs.underline) printf("u%d", c.attrs.underline);
                if (c.attrs.blink) putchar('k');
                if (c.attrs.reverse) putchar('r');
                if (c.attrs.conceal) putchar('h');
                if (c.attrs.strike) putchar('s');
                putchar('\n');
            }
        }
        VTermPos pos;
        vterm_state_get_cursorpos(vterm_obtain_state(vt), &pos);
        printf("cursor %d %d\nanswer ", pos.row, pos.col);
        for (size_t k = vterm_output_read(vt, out, sizeof out), i = 0; i < k; i++) printf("%02x", (unsigned char)out[i]);
        printf("\nend\n");
    }
    vterm_free(vt);
}
