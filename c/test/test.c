// What a C program sees of kvt, and two threads at once. c/test/run builds and runs it.

#include "kvt.h"

#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(condition) \
    do { \
        if (!(condition)) { \
            fprintf(stderr, "%s:%d: %s\n", __FILE__, __LINE__, #condition); \
            exit(1); \
        } \
    } while (0)

static Kvt *terminal(uint32_t columns, uint32_t rows) {
    KvtOptions options;
    memset(&options, 0, sizeof options);
    options.columns = columns;
    options.rows = rows;
    Kvt *t = kvt_new(&options, sizeof options);
    CHECK(t != NULL);
    return t;
}

static void feed(Kvt *t, const char *text) {
    kvt_feed(t, text, strlen(text));
}

static KvtState state(const Kvt *t) {
    KvtState s;
    kvt_state(t, &s, sizeof s);
    return s;
}

static void check_bytes(const char *found, size_t len, const char *expected) {
    if (len != strlen(expected) || memcmp(found, expected, len) != 0) {
        fprintf(stderr, "found    %.*s\nexpected %s\n", (int)len, found, expected);
        exit(1);
    }
}

static void check_dump(Kvt *t, KvtSpan span, uint32_t form, const char *expected) {
    char text[4096];
    int64_t len = kvt_dump(t, span, form);
    CHECK(len >= 0 && len < (int64_t)sizeof text);
    CHECK(kvt_text(t, text, sizeof text) == (size_t)len);
    check_bytes(text, (size_t)len, expected);
}

// All output, sent in pieces of three bytes.
static void check_output(Kvt *t, const char *expected) {
    char text[4096];
    size_t len = 0, left;
    while ((left = kvt_output(t, text + len, 3)) > 0) {
        size_t n = left < 3 ? left : 3;
        kvt_output_sent(t, n);
        len += n;
        CHECK(len < sizeof text - 3);
    }
    CHECK(kvt_output(t, NULL, 0) == 0);
    check_bytes(text, len, expected);
}

static void check_detail(const Kvt *t, uint32_t detail, const char *expected) {
    char text[256];
    size_t len = kvt_event_text(t, detail, text, sizeof text);
    CHECK(len < sizeof text);
    check_bytes(text, len, expected);
}

static void test_options(void) {
    Kvt *t = kvt_new(NULL, 0);
    KvtState s = state(t);
    CHECK(s.columns == 80 && s.rows == 24 && s.top_line == 0 && s.look == 0);
    kvt_free(t);
    kvt_free(NULL);

    KvtOptions options;
    memset(&options, 0, sizeof options);
    options.flags = UINT64_C(1) << 63;
    CHECK(kvt_new(&options, sizeof options) == NULL);

    options.flags = KVT_OPTION_NO_SCROLLBACK;
    options.columns = 4;
    options.rows = 2;
    t = kvt_new(&options, sizeof options);
    feed(t, "a\r\nb\r\nc");
    s = state(t);
    CHECK(s.top_line == 1 && s.oldest_line == 1);
    check_dump(t, kvt_screen(t), KVT_DUMP_TEXT, "b\nc");
    kvt_free(t);

    // The most that fits in the fields.
    memset(&options, 0xFF, sizeof options);
    options.flags = 0;
    options.columns = 2;
    options.rows = 2;
    t = kvt_new(&options, sizeof options);
    feed(t, "a\r\nb\r\nc");
    CHECK(state(t).oldest_line == 0);
    kvt_free(t);
}

// Programs built with a smaller or a larger struct than the library's.
static void test_struct_sizes(void) {
    uint32_t options[32] = {0};
    options[0] = 7;
    Kvt *t = kvt_new((KvtOptions *)(void *)options, 4);
    CHECK(state(t).columns == 7 && state(t).rows == 24);
    kvt_free(t);
    t = kvt_new((KvtOptions *)(void *)options, sizeof options);
    CHECK(t != NULL);
    options[31] = 1;
    CHECK(kvt_new((KvtOptions *)(void *)options, sizeof options) == NULL);

    struct {
        KvtState known;
        uint64_t later;
    } large;
    memset(&large, 0xFF, sizeof large);
    kvt_state(t, &large.known, sizeof large);
    CHECK(large.known.columns == 7 && large.later == 0);
    memset(&large, 0xFF, sizeof large);
    kvt_state(t, &large.known, 8);
    CHECK(large.known.look == 0 && large.known.top_line == UINT64_MAX);
    kvt_free(t);
}

static void test_cells(void) {
    Kvt *t = terminal(10, 2);
    kvt_set_color(t, KVT_COLOR_BACKGROUND, 0x101010);
    kvt_set_color(t, 1, 0xAA0000);
    feed(t, "\x1B[1;31;4:3;58:2::1:2:3mA\x1B[m\xE4\xB8\xAD" "e\xCC\x81\x1B[7m \x1B[m"
            "\x1B]8;;http://a/\x07x\x1B]8;;\x07");
    KvtCell cells[12];
    memset(cells, 0xFF, sizeof cells);
    CHECK(kvt_cells(t, 0, cells, 12) == 10);
    CHECK(cells[10].text == UINT32_MAX);
    CHECK(cells[0].text == 'A' && cells[0].foreground == 0xAA0000 && cells[0].background == 0x101010);
    CHECK(cells[0].style
          == (KVT_STYLE_BOLD | KVT_UNDERLINE_CURLY | KVT_STYLE_UNDERLINE_COLOR | KVT_STYLE_DEFAULT_BACKGROUND));
    CHECK(kvt_underline_color(t, 0, 0) == 0x010203);
    CHECK(kvt_underline_color(t, 0, 99) == kvt_color(t, KVT_COLOR_FOREGROUND));
    CHECK(cells[1].text == 0x4E2D && cells[1].style == (KVT_STYLE_WIDE | KVT_STYLE_DEFAULT_BACKGROUND));
    CHECK(cells[2].text == 0 && cells[2].style == (KVT_STYLE_SECOND_HALF | KVT_STYLE_DEFAULT_BACKGROUND));
    CHECK(cells[3].text == 'e' && (cells[3].style & KVT_STYLE_CLUSTER) != 0);
    CHECK(cells[4].text == ' ' && cells[4].style == KVT_STYLE_REVERSE && cells[4].foreground == 0x101010);
    CHECK(cells[5].text == 'x' && (cells[5].style & KVT_STYLE_LINK) != 0);
    CHECK(cells[6].text == 0 && cells[6].style == KVT_STYLE_DEFAULT_BACKGROUND && cells[6].background == 0x101010);

    char text[16];
    check_bytes(text, kvt_cell_text(t, 0, 3, text, sizeof text), "e\xCC\x81");
    check_bytes(text, kvt_cell_text(t, 0, 2, text, sizeof text), "");
    check_bytes(text, kvt_cell_text(t, 0, 9, text, sizeof text), " ");
    check_bytes(text, kvt_link(t, 0, 5, text, sizeof text), "http://a/");
    CHECK(kvt_link(t, 0, 0, NULL, 0) == 0);

    CHECK(kvt_cells(t, 0, NULL, 0) == 10 && kvt_cells(t, 1, cells, 1) == 10);
    CHECK(kvt_cells(t, 2, cells, 12) == 0 && kvt_cells(t, KVT_NO_LINE, cells, 12) == 0);
    CHECK(kvt_cells(t, KVT_ALTERNATE_LINE, cells, 12) == 0);
    feed(t, "\x1B[?1049h");
    CHECK(kvt_cells(t, KVT_ALTERNATE_LINE + 1, cells, 12) == 10 && kvt_cells(t, 0, cells, 12) == 10);
    CHECK(state(t).is_alternate == 1 && state(t).top_line == KVT_ALTERNATE_LINE);
    CHECK(kvt_has_mode(t, 1049) && !kvt_has_mode(t, 2004) && !kvt_has_mode(t, UINT32_MAX));
    kvt_free(t);
}

static void test_changes(void) {
    Kvt *t = terminal(8, 3);
    feed(t, "a\r\nb\x1B[5 q");
    KvtState s = state(t);
    CHECK(s.cursor_line == 1 && s.cursor_column == 1 && s.cursor_shape == KVT_CURSOR_BAR);
    CHECK(s.cursor_is_visible == 1 && s.cursor_is_blinking == 1 && s.is_updating == 0);
    uint64_t first = kvt_look(t);
    CHECK(kvt_has_changed(t, 0, 0) && state(t).look == first);
    feed(t, "c\x1B[?2026h\x1B[?25l");
    uint64_t second = kvt_look(t);
    CHECK(!kvt_has_changed(t, 0, first) && kvt_has_changed(t, 1, first) && !kvt_has_changed(t, 1, second));
    CHECK(kvt_has_changed(t, 99, second));
    CHECK(state(t).is_updating == 1 && state(t).cursor_is_visible == 0);
    kvt_free(t);
}

static void test_events(void) {
    Kvt *t = terminal(20, 3);
    CHECK(kvt_event_number(t, KVT_DETAIL_LINE) == -1 && kvt_event_text(t, KVT_DETAIL_TEXT, NULL, 0) == 0);
    kvt_set_host_name(t, "here", 4);
    feed(t, "\a\a\x1B]2;name\a\x1B]7;file://here/a%20b\a\x1B]7;file://there/a\a\x1B]777;notify;one;two\a"
            "\x1B]52;pc;aGk=\a\x1B]52;c;?\ax\x1B]1337;SetMark\a\x1B]133;A\a\x1B]4;1;#fff\a");
    CHECK(kvt_next_event(t) == KVT_EVENT_BELL);
    CHECK(kvt_event_number(t, KVT_DETAIL_LINE) == -1 && kvt_event_text(t, KVT_DETAIL_TEXT, NULL, 0) == 0);
    CHECK(kvt_next_event(t) == KVT_EVENT_TITLE);
    char title[8];
    check_bytes(title, kvt_title(t, title, sizeof title), "name");
    CHECK(kvt_title(t, title, 1) == 4);
    CHECK(kvt_next_event(t) == KVT_EVENT_DIRECTORY);
    check_detail(t, KVT_DETAIL_ADDRESS, "file://here/a%20b");
    check_detail(t, KVT_DETAIL_PATH, "/a b");
    CHECK(kvt_next_event(t) == KVT_EVENT_DIRECTORY);
    check_detail(t, KVT_DETAIL_PATH, "");
    CHECK(kvt_next_event(t) == KVT_EVENT_NOTIFICATION);
    check_detail(t, KVT_DETAIL_TITLE, "one");
    check_detail(t, KVT_DETAIL_BODY, "two");
    check_detail(t, KVT_DETAIL_TEXT, "");
    CHECK(kvt_next_event(t) == KVT_EVENT_COPY);
    check_detail(t, KVT_DETAIL_TARGETS, "pc");
    check_detail(t, KVT_DETAIL_TEXT, "hi");
    CHECK(kvt_next_event(t) == KVT_EVENT_PASTE_REQUEST);
    check_detail(t, KVT_DETAIL_TARGETS, "c");
    CHECK(kvt_next_event(t) == KVT_EVENT_SEQUENCE);
    CHECK(kvt_event_number(t, KVT_DETAIL_NUMBER) == 1337 && kvt_event_number(t, KVT_DETAIL_COLUMN) == 1);
    CHECK(kvt_event_number(t, KVT_DETAIL_MARK) == -1 && kvt_event_number(t, 99) == -1);
    check_detail(t, KVT_DETAIL_TEXT, "SetMark");
    CHECK(kvt_next_event(t) == KVT_EVENT_SHELL_MARK && kvt_event_number(t, KVT_DETAIL_MARK) == 'A');
    CHECK(kvt_next_event(t) == KVT_EVENT_COLORS && kvt_color(t, 1) == 0xF0F0F0);
    CHECK(kvt_next_event(t) == KVT_EVENT_NONE && kvt_next_event(t) == KVT_EVENT_NONE);
    // An event that was given may come again.
    feed(t, "\a");
    CHECK(kvt_next_event(t) == KVT_EVENT_BELL);
    feed(t, "\a");
    CHECK(kvt_next_event(t) == KVT_EVENT_BELL && kvt_next_event(t) == KVT_EVENT_NONE);
    kvt_free(t);
}

// A host that takes nothing doesn't make the library grow without bounds.
static void test_limits(void) {
    KvtOptions options;
    memset(&options, 0, sizeof options);
    options.sequence_bytes = 1000;
    Kvt *t = kvt_new(&options, sizeof options);
    for (int i = 0; i < 1000; i++) {
        feed(t, "\x1B[c\x1B]9;hello\a");
        kvt_output(t, NULL, 0);
    }
    CHECK(kvt_output(t, NULL, 0) <= 2000);
    int count = 0;
    while (kvt_next_event(t) != KVT_EVENT_NONE) count++;
    CHECK(count > 5 && count < 100);
    kvt_output_sent(t, SIZE_MAX);
    kvt_output_sent(t, SIZE_MAX);
    CHECK(kvt_output(t, NULL, 0) <= 1000);
    // What was taken makes room, also if some event always waits.
    feed(t, "\x1B]9;first\a");
    for (int i = 0; i < 1000; i++) {
        feed(t, "\x1B]9;hello\a");
        CHECK(kvt_next_event(t) == KVT_EVENT_NOTIFICATION);
        check_detail(t, KVT_DETAIL_BODY, i == 0 ? "first" : "hello");
    }
    kvt_free(t);
}

static void test_resize(void) {
    Kvt *t = terminal(6, 3);
    KvtPoint place = {0, 5};
    KvtPoint same = kvt_moved(t, place);
    CHECK(same.line == 0 && same.column == 5);
    feed(t, "abcdefgh");
    CHECK(kvt_is_wrapped(t, 0) && !kvt_is_wrapped(t, 1) && !kvt_is_wrapped(t, KVT_NO_LINE));
    kvt_resize(t, 4, 3);
    CHECK(state(t).columns == 4);
    place = kvt_moved(t, place);
    CHECK(place.line == 1 && place.column == 1);
    check_dump(t, kvt_screen(t), KVT_DUMP_TEXT, "abcdefgh\n");
    kvt_resize(t, 0, UINT32_MAX);
    CHECK(state(t).columns == 1 && state(t).rows == 32767);
    kvt_free(t);
}

static void test_input(void) {
    Kvt *t = terminal(80, 24);
    KvtKey key;
    memset(&key, 0, sizeof key);
    key.key = 'c';
    key.modifiers = KVT_CTRL;
    CHECK(kvt_key(t, &key, sizeof key, "c", 1) == 1);
    key.key = KVT_KEY_UP;
    key.modifiers = 0;
    CHECK(kvt_key(t, &key, sizeof key, NULL, 0) == 3);
    key.action = KVT_ACTION_RELEASE;
    CHECK(kvt_key(t, &key, sizeof key, NULL, 0) == 0);
    key.action = KVT_ACTION_MOVE;
    CHECK(kvt_key(t, &key, sizeof key, NULL, 0) == KVT_ERROR_VALUE);
    key.action = KVT_ACTION_PRESS;
    key.modifiers = 256;
    CHECK(kvt_key(t, &key, sizeof key, NULL, 0) == KVT_ERROR_VALUE);
    check_output(t, "\x03\x1B[A");

    KvtMouse mouse;
    memset(&mouse, 0, sizeof mouse);
    mouse.button = KVT_BUTTON_LEFT;
    mouse.column = 4;
    mouse.row = 2;
    CHECK(kvt_mouse(t, &mouse, sizeof mouse) == 0);
    // An answer that came first is sent first.
    feed(t, "\x1B[?1000;1006;2004;1004h\x1B[5n");
    CHECK(kvt_mouse(t, &mouse, sizeof mouse) == 9);
    mouse.button = 12;
    CHECK(kvt_mouse(t, &mouse, sizeof mouse) == KVT_ERROR_VALUE);
    kvt_focus(t, true);
    kvt_paste(t, "a\x1B[201~", 7);
    check_output(t, "\x1B[0n\x1B[<0;5;3M\x1B[I\x1B[200~a [201~\x1B[201~");
    kvt_free(t);
}

static void test_shell(void) {
    Kvt *t = terminal(12, 4);
    KvtCommand command;
    CHECK(!kvt_last_command(t, &command, sizeof command));
    CHECK(kvt_prompt_before(t, KVT_NO_LINE) == KVT_NO_LINE && kvt_prompt_after(t, 0) == KVT_NO_LINE);
    feed(t, "\x1B]133;A\a$ \x1B]133;B\als\r\n\x1B]133;C\aone\r\ntwo\r\n");
    CHECK(kvt_last_command(t, &command, sizeof command) && command.is_running == 1);
    feed(t, "\x1B]133;D;3\a\x1B]133;A\a$ \x1B]133;B\a");
    CHECK(kvt_last_command(t, &command, sizeof command));
    CHECK(command.is_running == 0 && command.has_status == 1 && command.status == 3);
    CHECK(command.prompt.line == 0 && command.input.column == 2);
    check_dump(t, command.output, KVT_DUMP_TEXT, "one\ntwo\n");
    CHECK(kvt_prompt_before(t, 3) == 0 && kvt_prompt_after(t, 0) == 3);
    // The marks go along, and the prompt is emptied for the shell.
    kvt_resize(t, 2, 4);
    CHECK(kvt_last_command(t, &command, sizeof command));
    check_dump(t, command.output, KVT_DUMP_TEXT, "one\ntwo\n");
    kvt_free(t);
}

static void test_text(void) {
    Kvt *t = terminal(20, 3);
    feed(t, "say \x1B[1mhello\x1B[m, <world>\r\nHello");
    KvtPoint start = {0, 6}, end = {0, 5};
    KvtSpan span;
    CHECK(kvt_select(t, start, end, KVT_UNIT_CHARACTER, &span));
    check_dump(t, span, KVT_DUMP_TEXT, "el");
    CHECK(kvt_select(t, start, end, KVT_UNIT_WORD, &span));
    check_dump(t, span, KVT_DUMP_TEXT, "hello");
    KvtColumns columns = kvt_span_columns(t, span, 0);
    CHECK(columns.from == 4 && columns.to == 9);
    columns = kvt_span_columns(t, span, 1);
    CHECK(columns.from == 0 && columns.to == 0);
    CHECK(kvt_select(t, start, end, KVT_UNIT_LINE, &span) && span.to.column == 20);
    CHECK(kvt_select(t, start, end, KVT_UNIT_BLOCK, &span) && span.is_block == 1);
    CHECK(!kvt_select(t, start, end, 4, &span));

    KvtPoint from = {0, 0};
    CHECK(kvt_find_after(t, "hello", 5, from, &span) && span.from.column == 4 && span.to.column == 9);
    CHECK(kvt_find_after(t, "hello", 5, span.to, &span) && span.from.line == 1);
    CHECK(!kvt_find_after(t, "hello", 5, span.to, &span));
    CHECK(kvt_find_before(t, "hello", 5, span.from, &span) && span.from.line == 0);
    KvtSpan spans[2];
    memset(spans, 0xFF, sizeof spans);
    CHECK(kvt_find_all(t, "hello", 5, spans, 1) == 2);
    CHECK(spans[0].from.column == 4 && spans[1].from.line == UINT64_MAX);
    CHECK(kvt_find_all(t, NULL, 0, NULL, 0) == 0);

    CHECK(kvt_dump(t, span, KVT_DUMP_HTML) > 0);
    CHECK(kvt_dump(t, span, KVT_DUMP_HTML_PAGE) > kvt_dump(t, span, KVT_DUMP_HTML));
    CHECK(kvt_dump(t, span, 4) == KVT_ERROR_VALUE && kvt_text(t, NULL, 0) == 0);
    int64_t len = kvt_dump(t, span, KVT_DUMP_ESCAPES);
    char *codes = (char *)malloc((size_t)len);
    CHECK(kvt_text(t, codes, (size_t)len) == (size_t)len);
    Kvt *copy = terminal(20, 3);
    kvt_feed(copy, codes, (size_t)len);
    free(codes);
    check_dump(copy, kvt_screen(copy), KVT_DUMP_TEXT, "say hello, <world>\nHello\n");
    kvt_free(copy);
    kvt_free(t);
}

static Kvt *terminal_with_images(uint64_t bytes, uint64_t flags) {
    KvtOptions options;
    memset(&options, 0, sizeof options);
    options.columns = 10;
    options.rows = 4;
    options.flags = flags;
    options.image_bytes = bytes;
    Kvt *t = kvt_new(&options, sizeof options);
    CHECK(t != NULL);
    kvt_set_cell_size(t, 10, 20);
    return t;
}

static KvtPicture only_picture(const Kvt *t, uint64_t first_line, size_t lines) {
    KvtPicture pictures[2];
    CHECK(kvt_pictures(t, first_line, lines, pictures, 2) == 1);
    return pictures[0];
}

static void test_images(void) {
    // Not asked for: skipped, and nothing is said.
    Kvt *t = terminal(10, 4);
    kvt_set_cell_size(t, 10, 20);
    feed(t, "\x1B_Ga=T,i=1,f=32,s=1,v=1;AQIDBA==\x1B\\\x1B[16t");
    KvtImage image;
    CHECK(kvt_pictures(t, 0, 4, NULL, 0) == 0 && !kvt_image(t, 1, &image, sizeof image, NULL));
    CHECK(!kvt_set_image_pixels(t, 1, NULL, 0) && !kvt_answer_file(t, NULL, 0) && state(t).images_version == 0);
    check_output(t, "\x1B[6;20;10t");
    kvt_free(t);

    t = terminal_with_images(1000, 0);
    uint64_t version = state(t).images_version;
    feed(t, "ab\x1B_Ga=T,i=1,f=32,s=1,v=1,c=2,r=1,z=-5;AQIDBA==\x1B\\");
    check_output(t, "\x1B_Gi=1;OK\x1B\\");
    CHECK(state(t).images_version != version && state(t).cursor_column == 4);
    KvtPicture picture = only_picture(t, 0, 4);
    CHECK(picture.z == -5 && picture.to.x == 20 && picture.to.y == 0 && picture.to.width == 20 && picture.to.height == 20);
    CHECK(picture.source.x == 0 && picture.source.width == 1 && picture.clip.height == 20);
    uint8_t *bytes = NULL, *again = NULL;
    memset(&image, 0xFF, sizeof image);
    CHECK(kvt_image(t, picture.image, &image, sizeof image, &bytes));
    CHECK(image.bytes_count == 4 && image.width == 1 && image.height == 1 && image.format == KVT_IMAGE_RGBA);
    CHECK(memcmp(bytes, "\1\2\3\4", 4) == 0);
    // The library's own, and there until something changes.
    CHECK(kvt_image(t, picture.image, &image, 8, &again) && again == bytes);
    CHECK(!kvt_image(t, picture.image + 1, &image, sizeof image, &again) && again == bytes);

    // Other cells: the picture is as many of them.
    version = state(t).images_version;
    kvt_set_cell_size(t, 7, 9);
    CHECK(state(t).images_version != version);
    picture = only_picture(t, 0, 4);
    CHECK(picture.to.x == 14 && picture.to.width == 14 && picture.to.height == 9);

    // It goes with its text, in the scrollback and in a resize, by the usual functions.
    feed(t, "\r\nand a line that is cut\r\n\n\n\n");
    CHECK(kvt_pictures(t, state(t).top_line, 4, NULL, 0) == 0);
    KvtPoint at = {0, 2};
    CHECK(only_picture(t, 0, 1).to.y == 0);
    kvt_resize(t, 3, 4);
    at = kvt_moved(t, at);
    CHECK(only_picture(t, at.line, 1).to.x == (int64_t)at.column * 7);
    CHECK(kvt_pictures(t, KVT_NO_LINE, SIZE_MAX, NULL, 0) == 0);
    CHECK(kvt_pictures(t, KVT_ALTERNATE_LINE, SIZE_MAX, NULL, 0) == 0);
    CHECK(kvt_pictures(t, 0, SIZE_MAX, NULL, 0) == 1);
    kvt_free(t);

    // A placeholder is no text to draw.
    t = terminal_with_images(1000, 0);
    feed(t, "\x1B_Ga=T,U=1,i=1,f=32,s=1,v=1,c=2,r=1;AQIDBA==\x1B\\\x1B[38;5;1m\xF4\x8E\xBB\xAE\xCC\x85\xF4\x8E\xBB\xAEx");
    KvtCell cells[3];
    kvt_cells(t, 0, cells, 3);
    CHECK(cells[0].text == 0 && (cells[0].style & KVT_STYLE_CLUSTER) == 0 && cells[1].text == 0 && cells[2].text == 'x');
    CHECK(only_picture(t, 0, 1).clip.width == 20);
    kvt_free(t);
}

static void test_png(void) {
    // 2 by 1 pixels, of which only the header is there.
    const char *png = "\x1B_Ga=T,f=100;iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAABhYmNkZWZnaA==\x1B\\";
    Kvt *t = terminal_with_images(1000, 0);
    feed(t, png);
    uint64_t number = only_picture(t, 0, 4).image, version = state(t).images_version;
    KvtImage image;
    uint8_t *bytes = NULL;
    CHECK(kvt_image(t, number, &image, sizeof image, &bytes) && image.format == KVT_IMAGE_PNG);
    CHECK(image.width == 2 && image.height == 1 && image.bytes_count > 8 && memcmp(bytes, "\x89PNG", 4) == 0);

    uint8_t pixels[8] = {1, 2, 3, 4, 5, 6, 7, 8};
    CHECK(!kvt_set_image_pixels(t, number, pixels, 7) && !kvt_set_image_pixels(t, number + 1, pixels, 8));
    CHECK(kvt_set_image_pixels(t, number, pixels, 8) && state(t).images_version != version);
    CHECK(kvt_image(t, number, &image, sizeof image, &bytes) && image.format == KVT_IMAGE_RGBA);
    CHECK(image.bytes_count == 8 && bytes != pixels && memcmp(bytes, pixels, 8) == 0);
    CHECK(!kvt_set_image_pixels(t, number, pixels, 8) && !kvt_set_image_pixels(t, number, NULL, 0));

    // One that can't be decoded.
    feed(t, "\x1B[2J");
    feed(t, png);
    number = only_picture(t, 0, 4).image;
    CHECK(kvt_set_image_pixels(t, number, NULL, 0));
    CHECK(kvt_pictures(t, 0, 4, NULL, 0) == 0 && !kvt_image(t, number, &image, sizeof image, NULL));
    kvt_free(t);
}

static void test_image_files(void) {
    // `L2E=` is "/a".
    const char *two = "x\x1B_Ga=T,i=1,t=f,f=32,s=1,v=1,O=3,C=1;L2E=\x1B\\y\a\x1B_Ga=T,i=2,t=s,f=24,s=1,v=1,C=1;L2I=\x1B\\z";
    const char *refused = "\x1B_Gi=1;EBADF:the file can't be read\x1B\\\x1B_Gi=2;EBADF:the file can't be read\x1B\\";
    const uint8_t pixels[4] = {1, 2, 3, 4};
    Kvt *t = terminal_with_images(1000, 0);
    feed(t, two);
    CHECK(kvt_next_event(t) == KVT_EVENT_BELL && kvt_next_event(t) == KVT_EVENT_NONE);
    check_output(t, refused);
    kvt_free(t);

    t = terminal_with_images(1000, KVT_OPTION_IMAGE_FILES);
    feed(t, two);
    check_dump(t, kvt_screen(t), KVT_DUMP_TEXT, "x\n\n\n");
    CHECK(!kvt_answer_file(t, pixels, 4));
    CHECK(kvt_next_event(t) == KVT_EVENT_IMAGE_FILE);
    check_detail(t, KVT_DETAIL_NAME, "/a");
    check_detail(t, KVT_DETAIL_TEXT, "");
    CHECK(kvt_event_number(t, KVT_DETAIL_MEDIUM) == 'f' && kvt_event_number(t, KVT_DETAIL_OFFSET) == 3);
    CHECK(kvt_event_number(t, KVT_DETAIL_LENGTH) == 4 && kvt_event_number(t, KVT_DETAIL_LINE) == -1);
    CHECK(kvt_answer_file(t, pixels, 4) && !kvt_answer_file(t, pixels, 4));
    CHECK(kvt_event_number(t, KVT_DETAIL_MEDIUM) == -1);
    check_dump(t, kvt_screen(t), KVT_DUMP_TEXT, "xy\n\n\n");
    CHECK(kvt_next_event(t) == KVT_EVENT_BELL && kvt_next_event(t) == KVT_EVENT_IMAGE_FILE);
    check_detail(t, KVT_DETAIL_NAME, "/b");
    CHECK(kvt_event_number(t, KVT_DETAIL_MEDIUM) == 's' && kvt_event_number(t, KVT_DETAIL_LENGTH) == 3);
    // Passed over: refused.
    CHECK(kvt_next_event(t) == KVT_EVENT_NONE && kvt_next_event(t) == KVT_EVENT_NONE);
    check_dump(t, kvt_screen(t), KVT_DUMP_TEXT, "xyz\n\n\n");
    check_output(t, "\x1B_Gi=1;OK\x1B\\\x1B_Gi=2;EBADF:the file can't be read\x1B\\");
    CHECK(only_picture(t, 0, 4).to.x == 10);

    // A host that takes no events: the next feed refuses all that is left of the last.
    feed(t, "\x1B[2J\x1B[H");
    feed(t, two);
    kvt_set_color(t, 1, 0);
    feed(t, "!");
    check_dump(t, kvt_screen(t), KVT_DUMP_TEXT, "xyz!\n\n\n");
    check_output(t, refused);
    CHECK(kvt_next_event(t) == KVT_EVENT_COLORS && kvt_next_event(t) == KVT_EVENT_BELL);
    CHECK(kvt_next_event(t) == KVT_EVENT_NONE);
    // An answer that comes too late is for no other file.
    feed(t, two);
    CHECK(kvt_next_event(t) == KVT_EVENT_IMAGE_FILE);
    feed(t, two);
    CHECK(!kvt_answer_file(t, pixels, 4));
    CHECK(kvt_next_event(t) == KVT_EVENT_BELL && kvt_next_event(t) == KVT_EVENT_IMAGE_FILE);
    // Freed while it waits.
    kvt_free(t);
}

// Each thread makes a terminal, uses it many times and frees one the other thread made.
static void *work(void *own) {
    Kvt *t = terminal(10, 3);
    for (int i = 0; i < 2000; i++) {
        feed(t, "\x1B[H\x1B[3");
        feed(t, "1mhello\x1B[c");
        kvt_look(t);
        check_dump(t, kvt_screen(t), KVT_DUMP_TEXT, "hello\n\n");
        kvt_output_sent(t, SIZE_MAX);
    }
    kvt_free((Kvt *)own);
    return t;
}

static void test_threads(void) {
    pthread_t threads[2];
    void *made[2];
    for (int i = 0; i < 2; i++) CHECK(pthread_create(&threads[i], NULL, work, terminal(3, 3)) == 0);
    for (int i = 0; i < 2; i++) CHECK(pthread_join(threads[i], &made[i]) == 0);
    for (int i = 0; i < 2; i++) kvt_free((Kvt *)made[i]);
}

int main(void) {
    test_options();
    test_struct_sizes();
    test_cells();
    test_changes();
    test_events();
    test_limits();
    test_resize();
    test_input();
    test_shell();
    test_text();
    test_images();
    test_png();
    test_image_files();
    test_threads();
    puts("ok");
    return 0;
}
