// Everything the library does, in random order, on random mixes of what a terminal reads.
//
//     fuzz FIRST_SEED COUNT
//
// Ends with a message where a promise of kvt.h is broken. A seed gives the same each time.

#include "kvt.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(condition) \
    do { \
        if (!(condition)) { \
            fprintf(stderr, "seed %llu, %s:%d: %s\n", (unsigned long long)seed, __FILE__, __LINE__, #condition); \
            exit(1); \
        } \
    } while (0)

static uint64_t seed, dice;

static uint64_t below(uint64_t n) {
    // xorshift64*
    dice ^= dice >> 12;
    dice ^= dice << 25;
    dice ^= dice >> 27;
    return (dice * UINT64_C(0x2545F4914F6CDD1D) >> 16) % n;
}

// `#` stands for a number, `@` for a letter that ends a CSI sequence, `?` for one that may come before its
// numbers.
static const char *const pieces[] = {
    "a", "hello ", "0123456789abcdefghij", "a line that is longer than the screen is wide, ", "\r\n", "\n\n\n", "\r",
    "\b", "\t", "\x0E`qx\x0F", "\x18", "\x80", "\xFF", "\xE4\xB8", "\xE4\xB8\xAD\xE6\x96\x87", "\xC3\xA9", "e\xCC\x81",
    "\xE2\x80\x8D", "\xEF\xB8\x8F", "\xF0\x9F\x91\xA9\xE2\x80\x8D\xF0\x9F\x9A\x80", "\xF0\x9F\x87\xAB\xF0\x9F\x87\xB7",
    "\xC4\xB0\xC3\x9F\xEF\xAC\x83", "\x1B", "\x1B[", "\x1B""7", "\x1B""8", "\x1B""D", "\x1B""M", "\x1B""c", "\x1B(0",
    "\x1B(B", "\x1B#3", "\x1B#6", "\x1B#8", "\x1B=", "\x1B>", "\x1B[@", "\x1B[#@", "\x1B[#@", "\x1B[#;#@",
    "\x1B[#;#@", "\x1B[?#;#;#@", "\x1B[#;#H", "\x1B[#;#r", "\x1B[r", "\x1B[H", "\x1B[2J", "\x1B[K", "\x1B[m", "\x1B[#m",
    "\x1B[7m", "\x1B[1;3#;4#m", "\x1B[38;5;#;48;2;#;#;#m", "\x1B[4:3;58:2::1:2:#m", "\x1B[>#u", "\x1B[=#;#u",
    "\x1B[>4;#m", "\x1B[# q", "\x1B[#\"q", "\x1B[#'}", "\x1B[#'~", "\x1B[!p", "\x1B[4h", "\x1B[20h", "\x1B[?5h",
    "\x1B[?6h", "\x1B[?69h", "\x1B[?1000;1006h", "\x1B[?1003;1005h", "\x1B[?1015h", "\x1B[?1016h", "\x1B[?2004;1004h",
    "\x1B[?66h", "\x1B[?1049h", "\x1B[?1049h", "\x1B[?1049l", "\x1B[?1049l", "\x1B[3J", "\x1B[c", "\x1B[#n",
    "\x1BP$q@\x1B\\", "\x1B_text\x1B\\", "\x1B]2;t#\a", "\x1B]4;#;#cd;#;?\a", "\x1B]11;#ab\a", "\x1B]104\a",
    "\x1B]8;;http://a\"<'>&/#\a", "\x1B]8;;javascript:x\a", "\x1B]8;;mailto:x\"y\a", "\x1B]8;;\a", "\x1B]7;file://h/a%2#b\a",
    "\x1B]7;file:///%00\a", "\x1B]9;hello\a", "\x1B]777;notify;a;b\a", "\x1B]99;i=#:d=0;part\a",
    "\x1B]99;i=#:p=body:e=1;aGk=\a", "\x1B]52;c;aGk=\a", "\x1B]52;c;?\a", "\x1B]133;A\a", "\x1B]133;A\a$ \x1B]133;B\a",
    "\x1B]133;P;k=#\a", "\x1B]133;A;redraw=#\a", "\x1B]133;B\a", "ls\r\n\x1B]133;C\a", "\x1B]133;C\a", "\x1B]133;D;#\a",
    "\x1B]133;D\a", "\x1B]#;x\a", "\x1B]52;c;",
};

#define PIECES (sizeof pieces / sizeof *pieces)

// The same for images: whole ones, some in parts, compressed or in files; places, placeholders and deleting.
static const char *const image_pieces[] = {
    "\x1B_Ga=T,i=#,f=32,s=1,v=1,c=#,r=#;AQIDBA==\x1B\\", "\x1B_Ga=T,f=24,s=2,v=1,z=-#;AQIDBAUG\x1B\\",
    "\x1B_Ga=t,i=#,I=#,f=24,s=1,v=2;AQIDBAUG\x1B\\", "\x1B_Ga=T,i=#,p=#,s=2,v=2,m=1;AQIDBAUGBwg=\x1B\\",
    "\x1B_Gm=0;AQIDBAUGBwg=\x1B\\", "\x1B_Gm=1;AQID\x1B\\", "\x1B_Ga=T,i=#,f=100;iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAB4eHh4eHh4eHh4eHh4eHh4eHh4eA==\x1B\\",
    "\x1B_Ga=T,f=100,C=1;iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAABhYmNkZWZnaA==\x1B\\", "\x1B_Ga=T,U=1,i=#,f=32,s=1,v=1,c=#,r=#;AQIDBA==\x1B\\",
    "\x1B_Ga=T,i=#,f=32,s=1,v=1,o=z;eJxjZGJmAQAAGAAL\x1B\\",
    "\x1B_Ga=p,i=#,p=#,c=#,r=#,x=#,w=#,X=#,Y=#,z=#;\x1B\\", "\x1B_Ga=p,i=#,C=1;\x1B\\", "\x1B_Ga=q,i=#,s=1,v=1;AQID\x1B\\",
    "\x1B_Ga=T,i=#,t=f,f=32,s=1,v=1,C=1;L2E=\x1B\\", "\x1B_Ga=T,i=#,t=t,f=100,S=#,O=#;L2E=\x1B\\",
    "\x1B_Ga=T,t=s,f=24,s=1,v=1,q=1;L2EA\x1B\\", "\x1B_Ga=d\x1B\\", "\x1B_Ga=d,d=I,i=#\x1B\\", "\x1B_Ga=d,d=p,x=#,y=#\x1B\\",
    "\x1B[38;5;#m\xF4\x8E\xBB\xAE\xCC\x85\xCC\x8D\xF4\x8E\xBB\xAE", "\x1B[38;5;#m\xF4\x8E\xBB\xAE", "\x1B[2J", "\x1B[16t",
    "\x1B[#L", "\x1B[#M", "\r\n\n\n\n",
};

#define IMAGE_PIECES (sizeof image_pieces / sizeof *image_pieces)

static const char *const wanted[] = {"a", "aa", "HE", "llo", " ", "a ", "ss", "i", "e", "e\xCC\x81", "", "\n", "\xFF", "\xE4\xB8\xAD"};

#define WANTED (sizeof wanted / sizeof *wanted)

enum { MOST = 64, TEXT = 1 << 16 };

typedef struct {
    Kvt *t;
    KvtOptions options;
    const char *kinds[40];
    size_t kind_count;
    // What `kvt_pictures` said last of an image.
    uint64_t image;
    uint32_t image_width, image_height;
    KvtPoint places[2];
    uint64_t looked;
    char text[TEXT];
} Host;

// Makes a piece of a program's output in `text`.
static size_t print(Host *h) {
    size_t len = 0;
    for (uint64_t i = below(40); i > 0; i--) {
        for (const char *p = h->kinds[below(h->kind_count)]; *p != '\0'; p++) {
            char part[24] = {*p, '\0'};
            uint64_t kind = below(12);
            if (*p == '#') {
                snprintf(part, sizeof part, "%llu",
                         (unsigned long long)(kind == 0 ? below(100000) : kind == 1 ? below(UINT64_MAX) : below(12)));
                if (kind == 2) part[0] = '\0';
            } else if (*p == '@' && kind != 0) {
                part[0] = (char)('@' + below(63));
            }
            size_t n = strlen(part);
            memcpy(h->text + len, part, n);
            len += n;
        }
    }
    return len;
}

static void feed(Host *h) {
    size_t len = print(h);
    // The heap's own checks see a read past the end of this one.
    char *bytes = (char *)malloc(len);
    memcpy(bytes, h->text, len);
    kvt_feed(h->t, bytes, len);
    free(bytes);
    if (below(30) == 0) {
        for (uint64_t i = below(500); i > 0; i--) kvt_feed(h->t, "line\r\n", 6);
    }
}

static KvtState state(const Kvt *t) {
    KvtState s;
    kvt_state(t, &s, sizeof s);
    CHECK(s.oldest_line <= s.top_line && s.cursor_column < s.columns);
    CHECK(s.cursor_line >= s.top_line && s.cursor_line < s.top_line + s.rows);
    return s;
}

static uint64_t any_line(const Kvt *t) {
    KvtState s = state(t);
    switch (below(16)) {
    case 0: return KVT_NO_LINE - below(3);
    case 1: return KVT_ALTERNATE_LINE + below(9) - 2;
    case 2: return below(s.top_line + 99);
    case 3: return below(UINT64_MAX);
    default: return s.oldest_line + below(s.top_line + s.rows - s.oldest_line);
    }
}

static KvtPoint any_point(const Kvt *t) {
    KvtPoint p = {any_line(t), below(12) == 0 ? UINT64_MAX - below(2) : below(MOST)};
    return p;
}

static KvtSpan any_span(const Kvt *t) {
    KvtSpan span = {any_point(t), any_point(t), below(3)};
    return span;
}

static void check_cells(const Kvt *t, uint64_t line) {
    KvtState s = state(t);
    size_t room = (size_t)below(MOST);
    KvtCell *cells = (KvtCell *)malloc(room * sizeof *cells);
    size_t count = kvt_cells(t, line, cells, room);
    CHECK(count == 0 || count == s.columns);
    CHECK(count != 0 || line < s.top_line || line >= s.top_line + s.rows);
    for (size_t x = 0; x < count && x < room; x++) {
        KvtCell c = cells[x];
        CHECK(c.text <= 0x10FFFF && c.foreground <= 0xFFFFFF && c.background <= 0xFFFFFF && c.style < 1u << 18);
        if ((c.style & KVT_STYLE_WIDE) != 0) {
            CHECK(x + 1 < count && (x + 1 == room || (cells[x + 1].style & KVT_STYLE_SECOND_HALF) != 0));
        }
        char text[256];
        size_t len = kvt_cell_text(t, line, (uint32_t)x, text, sizeof text);
        if ((c.style & KVT_STYLE_SECOND_HALF) != 0) {
            CHECK(c.text == 0 && len == 0 && x > 0 && (cells[x - 1].style & KVT_STYLE_WIDE) != 0);
        } else if ((c.style & KVT_STYLE_CLUSTER) != 0) {
            CHECK(c.text != 0 && len > 1);
        } else if (c.text < 0x80) {
            // The last column has no text at all where a wide character didn't fit.
            CHECK((len == 1 && text[0] == (c.text == 0 ? ' ' : (char)c.text)) || (len == 0 && c.text == 0));
        }
        CHECK(((c.style & KVT_STYLE_LINK) != 0) == (kvt_link(t, line, (uint32_t)x, NULL, 0) != 0));
        CHECK(kvt_underline_color(t, line, (uint32_t)x) <= 0xFFFFFF);
    }
    free(cells);
}

static char *dump(Kvt *t, KvtSpan span, uint32_t form, size_t *len) {
    int64_t made = kvt_dump(t, span, form);
    CHECK(made >= 0);
    *len = (size_t)made;
    char *text = (char *)malloc(*len + 1);
    CHECK(kvt_text(t, text, *len) == *len);
    text[*len] = '\0';
    return text;
}

static void take_events(Host *h) {
    uint32_t kind;
    while ((kind = kvt_next_event(h->t)) != KVT_EVENT_NONE) {
        CHECK(kind <= KVT_EVENT_IMAGE_FILE);
        if (kind == KVT_EVENT_IMAGE_FILE) {
            CHECK((h->options.flags & KVT_OPTION_IMAGE_FILES) != 0 && h->options.image_bytes != 0);
            int64_t most = kvt_event_number(h->t, KVT_DETAIL_LENGTH);
            CHECK(most >= 0 && kvt_event_text(h->t, KVT_DETAIL_NAME, NULL, 0) > 0);
            if (below(3) == 0) kvt_resize(h->t, 1 + (uint32_t)below(30), 1 + (uint32_t)below(12));
            size_t count = (size_t)below(6);
            uint8_t *file = (uint8_t *)calloc(count + 1, 1);
            if (below(3) != 0) {
                CHECK(kvt_answer_file(h->t, file, count) && !kvt_answer_file(h->t, file, count));
            }
            free(file);
        }
        for (uint32_t detail = 0; detail < 60; detail++) {
            kvt_event_number(h->t, detail);
            size_t len = kvt_event_text(h->t, detail, h->text, TEXT);
            if (detail == KVT_DETAIL_PATH && len > 0) CHECK(h->text[0] == '/' && memchr(h->text, 0, len) == NULL);
        }
        if (below(8) == 0) break;
    }
    kvt_output_sent(h->t, below(kvt_output(h->t, h->text, (size_t)below(TEXT)) + 2));
}

// Text without blanks and line feeds.
static size_t squeeze(char *text, size_t len) {
    size_t n = 0;
    for (size_t i = 0; i < len; i++) {
        if (text[i] != ' ' && text[i] != '\n') text[n++] = text[i];
    }
    return n;
}

// What is drawn as selected is what is copied, but for blanks and what holds a place for an image.
static void check_selection(Host *h) {
    KvtState s = state(h->t);
    KvtSpan span;
    if (!kvt_select(h->t, h->places[0], h->places[1], (uint32_t)below(5), &span)) return;
    size_t len;
    char *copied = dump(h->t, span, KVT_DUMP_TEXT, &len);
    if ((h->places[0].line >= KVT_ALTERNATE_LINE) == (s.is_alternate != 0)) {
        CHECK(span.from.line >= s.oldest_line && span.to.line < s.top_line + s.rows);
        size_t room = len + 256, n = 0;
        char *drawn = (char *)malloc(room);
        for (uint64_t line = span.from.line; line <= span.to.line; line++) {
            KvtColumns part = kvt_span_columns(h->t, span, line);
            CHECK(part.from <= part.to && part.to <= s.columns);
            for (uint32_t x = part.from; x < part.to; x++) {
                size_t size = kvt_cell_text(h->t, line, x, drawn + n, room - n);
                CHECK(size <= room - n);
                n += squeeze(drawn + n, size);
            }
        }
        len = squeeze(copied, len);
        CHECK(strstr(copied, "\xF4\x8E\xBB\xAE") != NULL || (n == len && memcmp(drawn, copied, n) == 0));
        free(drawn);
    }
    free(copied);
}

static int same(KvtSpan a, KvtSpan b) {
    return memcmp(&a, &b, sizeof a) == 0;
}

// Going from match to match, either way, gives those that `kvt_find_all` does.
static void check_search(Host *h) {
    const char *text = wanted[below(WANTED)];
    size_t len = strlen(text), count = kvt_find_all(h->t, text, len, NULL, 0), i = 0;
    KvtSpan *all = (KvtSpan *)malloc((count + 1) * sizeof *all), span;
    CHECK(kvt_find_all(h->t, text, len, all, count) == count);
    KvtPoint at = {0, 0};
    for (; i < 40 && kvt_find_after(h->t, text, len, at, &span); i++) {
        CHECK(i < count && same(span, all[i]));
        at = span.to;
    }
    CHECK(i == count || i == 40);
    at.line = KVT_NO_LINE;
    for (i = 0; i < 40 && kvt_find_before(h->t, text, len, at, &span); i++) {
        CHECK(i < count && same(span, all[count - 1 - i]));
        at = span.from;
    }
    CHECK(i == count || i == 40);
    free(all);
}

// Nothing a program prints gets out of its place in the HTML.
static void check_html(Host *h) {
    size_t len;
    char *html = dump(h->t, any_span(h->t), KVT_DUMP_HTML, &len);
    int depth = 0;
    for (const char *p = html; (p = strpbrk(p, "<>")) != NULL; p++) {
        CHECK(*p == '<');
        const char *end = strchr(p, '>');
        CHECK(end != NULL);
        if (p[1] == '/') {
            depth--;
        } else {
            CHECK(strncmp(p, "<pre style=\"", 12) == 0 || strncmp(p, "<span style=\"", 13) == 0
                  || strncmp(p, "<a href=\"http:", 14) == 0 || strncmp(p, "<a href=\"mailto:", 16) == 0);
            depth++;
        }
        p = end;
    }
    CHECK(depth == 0);
    free(html);
}

// What has not changed since a look is drawn as it was then.
static void check_look(Host *h) {
    // This may read on behind a file.
    while (kvt_next_event(h->t) != KVT_EVENT_NONE) {}
    KvtState before = state(h->t);
    uint64_t look = kvt_look(h->t);
    KvtCell *old = (KvtCell *)malloc(before.rows * before.columns * sizeof *old), now[MOST];
    for (uint32_t y = 0; y < before.rows; y++) {
        kvt_cells(h->t, before.top_line + y, old + y * before.columns, before.columns);
        kvt_has_changed(h->t, any_line(h->t), h->looked);
    }
    feed(h);
    int is_colored = 0;
    for (uint32_t kind; (kind = kvt_next_event(h->t)) != KVT_EVENT_NONE;) is_colored |= kind == KVT_EVENT_COLORS;
    CHECK(kvt_look(h->t) == look + 1);
    // Mode 5 changes the colours of all.
    for (uint32_t y = 0; y < before.rows && !is_colored; y++) {
        uint64_t line = before.top_line + y;
        if (kvt_has_changed(h->t, line, look)) continue;
        if (kvt_cells(h->t, line, now, MOST) == 0) {
            CHECK(state(h->t).is_alternate != before.is_alternate);
            continue;
        }
        for (uint32_t x = 0; x < before.columns; x++) {
            KvtCell was = old[y * before.columns + x];
            CHECK(was.text == now[x].text);
            CHECK(was.foreground == now[x].foreground || was.foreground == now[x].background);
        }
    }
    free(old);
    h->looked = look;
}

static void check_marks(Host *h) {
    KvtCommand command;
    if (kvt_last_command(h->t, &command, sizeof command)) {
        size_t len;
        CHECK(command.output.from.line < KVT_ALTERNATE_LINE);
        free(dump(h->t, command.output, KVT_DUMP_TEXT, &len));
    }
    uint64_t line = any_line(h->t), before = kvt_prompt_before(h->t, line), after = kvt_prompt_after(h->t, line);
    CHECK((before == KVT_NO_LINE || before < line) && (after == KVT_NO_LINE || after > line));
}

// Pictures are of images that are there, and their bytes can be read; decodes some PNGs.
static void check_images(Host *h) {
    KvtState s = state(h->t);
    uint64_t line = below(4) ? s.top_line : any_line(h->t);
    size_t lines = below(4) ? s.rows : (size_t)below(UINT64_MAX), room = (size_t)below(20);
    KvtPicture *pictures = (KvtPicture *)malloc(room * sizeof *pictures);
    size_t count = kvt_pictures(h->t, line, lines, pictures, room);
    CHECK(count == 0 || h->options.image_bytes != 0);
    KvtImage image;
    uint8_t *bytes = NULL;
    for (size_t i = 0; i < count && i < room; i++) {
        KvtPicture p = pictures[i];
        CHECK(i == 0 || pictures[i - 1].z <= p.z);
        CHECK(kvt_image(h->t, p.image, &image, sizeof image, &bytes));
        CHECK(p.source.x >= 0 && p.source.y >= 0 && p.source.width > 0 && p.source.height > 0);
        CHECK(p.source.x + p.source.width <= image.width && p.source.y + p.source.height <= image.height);
        CHECK(p.to.width > 0 && p.to.height > 0 && image.bytes_count <= h->options.image_bytes);
        uint64_t pixels = (uint64_t)image.width * image.height;
        CHECK(image.format <= KVT_IMAGE_PNG);
        CHECK(image.format == KVT_IMAGE_PNG || image.bytes_count == pixels * (image.format == KVT_IMAGE_RGB ? 3 : 4));
        CHECK(image.format != KVT_IMAGE_PNG || (image.bytes_count >= 33 && bytes[0] == 0x89));
        unsigned sum = 0;
        for (uint64_t k = 0; k < image.bytes_count; k++) sum += bytes[k];
        CHECK(sum < UINT32_MAX);
        // A number is always the same image.
        if (h->image == p.image) CHECK(h->image_width == image.width && h->image_height == image.height);
        h->image = p.image, h->image_width = image.width, h->image_height = image.height;
    }
    for (size_t i = 0; i < count && i < room && below(2); i++) {
        if (!kvt_image(h->t, pictures[i].image, &image, sizeof image, NULL)) continue;
        size_t size = (size_t)image.width * image.height * 4;
        uint8_t *pixels = (uint8_t *)calloc(size, 1);
        uint32_t format = image.format;
        uint64_t version = state(h->t).images_version;
        CHECK(!kvt_set_image_pixels(h->t, pictures[i].image, pixels, size - 1));
        size_t given = below(4) ? size : 0;
        CHECK(kvt_set_image_pixels(h->t, pictures[i].image, pixels, given) == (format == KVT_IMAGE_PNG));
        CHECK((state(h->t).images_version != version) == (format == KVT_IMAGE_PNG));
        int is_there = kvt_image(h->t, pictures[i].image, &image, sizeof image, &bytes);
        CHECK(is_there == (given != 0 || format != KVT_IMAGE_PNG));
        CHECK(!is_there || format != KVT_IMAGE_PNG || (image.format == KVT_IMAGE_RGBA && image.bytes_count == size));
        free(pixels);
    }
    free(pictures);
    if (below(3) == 0) kvt_set_cell_size(h->t, (uint32_t)below(below(4) ? 30 : UINT32_MAX), (uint32_t)below(40));
}

// A host that passes over the files it is asked for sees what one does that isn't asked, whenever it takes the
// events.
static void check_refusal(Host *h) {
    KvtOptions options = h->options;
    options.flags &= ~KVT_OPTION_IMAGE_FILES;
    Kvt *plain = kvt_new(&options, sizeof options);
    options.flags |= KVT_OPTION_IMAGE_FILES;
    Kvt *asked = kvt_new(&options, sizeof options);
    for (uint64_t i = 1 + below(4); i > 0; i--) {
        size_t len = print(h);
        kvt_feed(plain, h->text, len);
        kvt_feed(asked, h->text, len);
        for (uint64_t k = i == 1 ? UINT64_MAX : below(4); k > 0 && kvt_next_event(asked) != KVT_EVENT_NONE; k--) {}
    }
    KvtState a = state(plain), b = state(asked);
    // The versions needn't be the same.
    a.images_version = b.images_version = 0;
    CHECK(memcmp(&a, &b, sizeof a) == 0);
    CHECK(kvt_pictures(plain, 0, SIZE_MAX, NULL, 0) == kvt_pictures(asked, 0, SIZE_MAX, NULL, 0));
    size_t len, other;
    char *text = dump(plain, kvt_screen(plain), KVT_DUMP_TEXT, &len);
    char *twin = dump(asked, kvt_screen(asked), KVT_DUMP_TEXT, &other);
    CHECK(len == other && memcmp(text, twin, len) == 0);
    free(text), free(twin);
    len = kvt_output(plain, NULL, 0);
    text = (char *)malloc(len), twin = (char *)malloc(len);
    kvt_output(plain, text, len);
    CHECK(kvt_output(asked, twin, len) == len && memcmp(text, twin, len) == 0);
    free(text), free(twin);
    kvt_free(plain);
    kvt_free(asked);
}

static void give_input(Host *h) {
    KvtKey key = {(uint32_t)below(2) ? (uint32_t)below(128) : (uint32_t)(57340 + below(130)), (uint32_t)below(128),
                  (uint32_t)below(256), (uint32_t)below(4)};
    if (below(8) == 0) key.key = (uint32_t)below(UINT32_MAX);
    if (below(8) == 0) key.us_key = (uint32_t)below(UINT32_MAX);
    const char *text = wanted[below(WANTED)];
    size_t before = kvt_output(h->t, NULL, 0);
    int64_t added = kvt_key(h->t, &key, sizeof key, text, strlen(text));
    CHECK(added == (key.action == KVT_ACTION_MOVE ? KVT_ERROR_VALUE : added) && added >= KVT_ERROR_VALUE);
    KvtMouse mouse;
    memset(&mouse, 0, sizeof mouse);
    mouse.action = (uint32_t)below(4);
    mouse.button = (uint32_t)below(13);
    mouse.modifiers = (uint32_t)below(256);
    mouse.column = (uint32_t)(below(4) ? below(300) : below(UINT32_MAX));
    mouse.row = (uint32_t)(below(4) ? below(300) : below(UINT32_MAX));
    mouse.x = (uint32_t)below(UINT32_MAX);
    int64_t moved = kvt_mouse(h->t, &mouse, sizeof mouse);
    size_t after = kvt_output(h->t, NULL, 0);
    CHECK(after == before + (size_t)(added > 0 ? added : 0) + (size_t)(moved > 0 ? moved : 0));
    kvt_paste(h->t, "a\x1B[201~\xFF", 8);
    kvt_focus(h->t, below(2) == 0);
}

static void step(Host *h) {
    size_t len;
    switch (below(14)) {
    case 0: case 1: case 2: feed(h); break;
    case 3: take_events(h); break;
    case 4:
        kvt_resize(h->t, 1 + (uint32_t)below(30), 1 + (uint32_t)below(12));
        for (int i = 0; i < 2; i++) h->places[i] = kvt_moved(h->t, h->places[i]);
        break;
    case 5: h->places[0] = any_point(h->t), h->places[1] = any_point(h->t); break;
    case 6: check_selection(h); break;
    case 7: check_search(h); break;
    case 8:
        check_html(h);
        free(dump(h->t, any_span(h->t), (uint32_t)below(4), &len));
        kvt_span_columns(h->t, any_span(h->t), any_line(h->t));
        break;
    case 9: check_look(h); break;
    case 10: check_marks(h), give_input(h); break;
    case 11: check_images(h); break;
    case 12:
        if (h->options.image_bytes != 0 && below(4) == 0) check_refusal(h);
        break;
    default:
        for (int i = 0; i < 4; i++) check_cells(h->t, any_line(h->t));
        kvt_set_color(h->t, (uint32_t)below(300), (uint32_t)below(UINT32_MAX));
        CHECK(kvt_color(h->t, (uint32_t)below(300)) <= 0xFFFFFF);
        kvt_is_wrapped(h->t, any_line(h->t));
        kvt_has_mode(h->t, (uint32_t)below(3000));
        kvt_title(h->t, h->text, (size_t)below(9));
    }
}

int main(int argc, char **argv) {
    if (argc != 3) return 2;
    uint64_t first = strtoull(argv[1], NULL, 10), count = strtoull(argv[2], NULL, 10);
    Host *h = (Host *)malloc(sizeof *h);
    for (seed = first; seed < first + count; seed++) {
        dice = (seed + 1) * UINT64_C(0x9E3779B97F4A7C15);
        memset(h, 0, sizeof *h);
        KvtOptions options = {1 + (uint32_t)below(30), 1 + (uint32_t)below(12), below(4) * 200,
                              UINT64_C(1000) << below(17), UINT64_C(20) << below(12), below(8),
                              below(2) ? UINT64_C(1) << below(12) : 0};
        h->options = options;
        h->t = kvt_new(&options, sizeof options);
        // Few kinds a round, so that those that need each other meet often.
        h->kind_count = 4 + (size_t)below(36);
        for (size_t i = 0; i < h->kind_count; i++) {
            h->kinds[i] = options.image_bytes != 0 && below(2) ? image_pieces[below(IMAGE_PIECES)] : pieces[below(PIECES)];
        }
        for (int i = 0; i < 150; i++) step(h);
        kvt_free(h->t);
    }
    free(h);
    puts("ok");
    return 0;
}
