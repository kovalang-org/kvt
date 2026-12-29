// Cases of xterm.js's InputHandler.test.ts and Buffer.test.ts that can be put through the public API.
// Copyright (c) The xterm.js authors. MIT, see LICENSE. Where a test there sets the cursor or calls a handler, the
// sequence that does so stands here, and in place of its expected values the whole screen is compared with xterm.js's.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import xterm from '@xterm/headless'
import { Terminal } from '../dist/headless.mjs'
import { run, screen } from '../tools/differential.mjs'

const same = async (options, ...ops) =>
    assert.equal(await run({ options, ops }, { only: [...screen, 'markers'] }), undefined, JSON.stringify({ options, ops }))
const small = { cols: 5, rows: 5, scrollback: 1 }
const full = '12345'.repeat(6)
const fill = (cols, rows) => 'a'.repeat(cols * rows)

describe('InputHandler', () => {
    test('SL, SR, DECIC and DECDC', async () => {
        for (const final of [' @', ' A', "'}", "'~"]) {
            await same(small, full, `\x1b[${final}`, `\x1b[0${final}`, `\x1b[2${final}`)
            for (const n of ['', 1, 2, 9]) await same(small, full, '\x1b[3;3H', `\x1b[${n}${final}`)
            await same(small, full, '\x1b[2;4r\x1b[5;2H', `\x1b[${final}`)
        }
    })
    test('BS with and without reverse wraparound', async () => {
        const erase = '\x08 \x08'
        await same(small, '12345', erase, erase.repeat(5))
        await same(small, '1234512345', erase.repeat(20))
        for (const text of ['12345', '1234512345', '12345\r\n12345', '￥￥￥', '￥￥￥￥￥￥￥￥￥￥￥￥']) {
            await same(small, '\x1b[?45h', text, erase, erase.repeat(7), erase.repeat(100))
        }
        for (const place of ['5;5', '4;5', '1;5']) {
            await same(small, '#####abcdefghijklmnopqrstuvwxy', '\x1b[?45h\x1b[2;4r', `\x1b[${place}H`, erase.repeat(100))
        }
    })
    test('save and restore cursor', () => same({ cols: 20, rows: 5 }, 'ab\r\n\x1b[31mc\x1b[s', '\x1b[4;9H\x1b[42mx', '\x1b[uy'))
    test('cursor saves the extended flag but not the link on both screens', async () => {
        const forms = [['\x1b7', '\x1b8'], ['\x1b[s', '\x1b[u'], ['\x1b[?1048h', '\x1b[?1048l'], ['\x1b[?1049h', '\x1b[?1049l']]
        for (const screen of ['', '\x1b[?1049h']) for (const [save, restore] of forms) {
            for (const saved of ['', 'd']) for (const current of ['', 'e']) {
                await same(small, `${screen}\x1b]8;;${saved}\x07${save}\x1b]8;;${current}\x07${restore}2`)
            }
        }
    })
    test('underlines and links after restoring the cursor', async () => {
        for (const seq of ['4', '4:3', '4:', '4:0', '4:9', '21', '4;58:5:9', '']) for (const link of ['', '\x1b]8;;http://a\x1b\\'])
            for (const next of ['\x1b[59m', '\x1b[58;5;9m', '\x1b[9;58m', '\x1b[24m', '\x1b[m', '\x1b[4m', '\x1b[1m', '\x1b]8;;\x1b\\']) {
                await same({}, `${link}\x1b[${seq}mA\x1b[?1049lB${next}C`)
                await same({}, `${link}\x1b[${seq}mA\x1b7\x1b[mB\x1b8C${next}D`)
                await same({}, `\x1b7${link}\x1b[${seq}mA\x1b8B${next}C`)
            }
    })
    test('a mark where no character is, in insert mode', () => same({}, '9\x1b[4h\r\u0301', 'a\x1b[3G\u0301b'))
    test('ICH and DCH', async () => {
        const line = 'a'.repeat(70) + '1234567890'
        for (const final of '@P') for (const n of [0, 1, 2, 10, 100]) await same({ cols: 80, rows: 30 }, line, line, `\x1b[1;71H\x1b[${n}${final}`)
    })
    test('EL and ED, with wrapped lines', async () => {
        const size = { cols: 80, rows: 7 }
        // ED 1 in the last column of the last line throws in xterm.js, so no text goes that far.
        for (const final of 'KJ') for (const q of ['', '?']) for (const n of ['', 0, 1, 2, 3]) {
            for (const place of ['3;41', '3;1', '3;80', '6;1', '7;79']) await same(size, fill(80, 7), `\x1b[${place}H\x1b[${q}${n}${final}`)
            await same(size, fill(80, 7).slice(9), `\x1b[2;80H\x1b[${q}${n}${final}`)
        }
    })
    test('ED 2 with scrollOnEraseInDisplay', () =>
        same({ cols: 80, rows: 30, scrollOnEraseInDisplay: true }, fill(80, 2), '\x1b[2J', '\x1b[30;1H' + fill(80, 1), '\x1b[2J'))
    test('early wrap of a wide character', async () => {
        await same(small, '\u200b')
        await same(small, '12345\r￥￥￥')
    })
    test('the alternate screen', async () => {
        for (const mode of [47, 1047, 1048, 1049]) await same({}, `\x1b[?${mode}h\r\n\x1b[31mJUNK\x1b[?${mode}lTEST`)
        await same({}, '\x1b[?1049h\r\n\x1b[31m\x1b[s\x1b[?1049lTEST', '\x1b[?1049h\x1b[uTEST')
        await same({}, '\x1b[42m\x1b[?1049h')
    })
    test('the alternate screen has a scrollback after the rows get fewer', async () => {
        const lines = '\x1b[H' + Array.from({ length: 10 }, (_, i) => i + 1).join('\r\n')
        const size = { cols: 10, rows: 8 }, fewer = ['resize', 10, 4]
        for (const mode of [47, 1047, 1049]) {
            const show = `\x1b[?${mode}h`, leave = `\x1b[?${mode}l`
            await same(size, 'hi', fewer, show + lines)
            await same(size, 'hi', fewer, ['resize', 10, 6], show + lines)
            await same(size, 'hi', fewer, ['resize', 10, 12], show + lines)
            await same(size, 'hi', fewer, show + lines, leave, show + lines, leave)
            await same(size, 'hi', fewer, show + lines, ['resize', 12, 3], lines, ['resize', 10, 9], lines, leave, show + lines)
            await same(size, show, fewer, lines, leave, show + lines)
            await same(size, 'hi', fewer, '\x1bc', show + lines)
            await same(size, 'hi', fewer, show + lines, '\x1bc', show + lines)
        }
    })
    test('the viewport after a resize while scrolled up', async () => {
        const text = 'abcdefghijklmno\r\n'.repeat(12)
        for (const line of [0, 3, 9]) for (const [cols, rows] of [[4, 5], [20, 5], [10, 2], [10, 9], [6, 8]]) {
            await same({ cols: 10, rows: 5, scrollback: 60 }, text, ['scrollToLine', line], ['resize', cols, rows], ['resize', 10, 5])
        }
    })
    test('cursor movement, also out of range', async () => {
        for (const final of 'ABCDEFGHf`adeIZ') for (const n of ['', 0, 1, 4, 999]) for (const from of ['', '\x1b[5;5H', '\x1b[999;999H', '\x1b[3;1Habcdefghij']) {
            await same({ cols: 10, rows: 10 }, from, `\x1b[${n}${final}`, `\x1b[${n}${final}`, 'x')
        }
        for (const place of ['6;8', '6', ';8', '0;0', '999;999']) await same({ cols: 10, rows: 10 }, `\x1b[${place}H`, `\x1b[${place}f`)
        for (const final of 'PX@') await same({ cols: 10, rows: 3 }, '0123456789', `\x1b[1${final}`, `\x1b[999${final}`)
    })
    test('scroll margins', async () => {
        const lines = Array.from({ length: 10 }, (_, i) => `${i}\r\n`).join('')
        for (const margins of ['', '3;7', '0;0', '3;1000', '7;2', '3;3']) for (const final of 'STLM') for (const place of ['1;1', '4;1', '9;1']) {
            await same({ cols: 10, rows: 10 }, lines, `\x1b[${margins}r`, `\x1b[${place}H\x1b[2${final}`, 'x')
        }
    })
    test('halves of wide characters', async () => {
        for (const seq of ['##', '\x1b[K', '\x1b[1K', '\x1b[@', '\x1b[P', '\x1b[X', '\x1b[2X']) for (const x of [1, 2, 3, 6, 10]) {
            await same({ cols: 10, rows: 5 }, '￥'.repeat(25), `\x1b[2;${x}H${seq}`)
        }
    })
    test('DECSTR', () => same({ cols: 10, rows: 5 }, '\x1b[4h\x1b[2;4r\x1b[1;2;32;43m\x1b[4;4H\x1b[s\x1b[?6h', '\x1b[!p', '\x1b[uabc\r\n\n\n\n\n\nd'))
    test('erasing and going on with the cursor past the last column', async () => {
        for (const seq of ['K', '1K', '2K', 'J', '1J', '2J', '3J', 'X', '@', 'P', 'A', 'B', 'C', 'D', 'I', 'Z', 's', '6n']) {
            await same({ cols: 10, rows: 5 }, '##########', `\x1b[${seq}`, '\x1b[D', '#')
            await same({ cols: 10, rows: 5 }, '##########', `\x1b[${seq}`, 'ab')
        }
    })
    test('protected characters', async () => {
        for (const seq of ['K', '1K', '2K', 'J', '1J', '2J']) for (const q of ['', '?']) {
            await same({ cols: 20, rows: 4 }, '###\x1b[1"qerase\x1b[0"q***\x1b[2"q+\x1b[1;5H', `\x1b[${q}${seq}`)
        }
    })
})

describe('Buffer', () => {
    test('fewer and more rows, with the cursor at the top, the end and in between', async () => {
        for (const text of ['', 'a', 'a\r\nb\r\nc', '\n'.repeat(23), '\n'.repeat(33), 'x\r\n'.repeat(40) + '\x1b[5;1H']) {
            for (const scrollback of [0, 5, 1000]) for (const rows of [2, 19, 25, 34]) {
                await same({ cols: 80, rows: 24, scrollback }, text, ['resize', 80, rows], ['resize', 80, 24], 'z')
            }
        }
    })
    // Not where one line takes more rows than there is room for above it: see docs/js.md, `scrollback`.
    test('lines that wrap, and unwrap again', async () => {
        const texts = ['abcdefghij\r\n0123456789\r\n', 'ab\tcd\r\n', 'a\t'.repeat(9) + '\r\n', '汉语'.repeat(6) + '\r\n\r\nx',
            'e\u0301'.repeat(12) + '\r\n', 'abcdefghij'.repeat(5), '\x1b[44mabc\x1b[K\r\nabcdefghijklmnop\x1b[K\r\n', 'x\r\n'.repeat(9) + 'abcdefghij'.repeat(4) + '\r\n']
        for (const text of texts) for (const scrollback of [50, 1000]) for (const reflowCursorLine of [false, true]) {
            for (const widths of [[5, 1, 10], [2, 3, 4, 5, 20], [9, 10, 11, 12, 13], [30, 7]]) {
                await same({ cols: 10, rows: 5, scrollback, reflowCursorLine }, text, ...widths.map(cols => ['resize', cols, 5]), 'end')
            }
        }
    })
    test('parts of a wrapped line that go out of the scrollback', () =>
        same({ cols: 10, rows: 5, scrollback: 1 }, '\r\n\r\n\r\nabcdefghij\r\n', ['resize', 2, 5], ['resize', 10, 5], 'end'))
    test('markers follow their lines, or go with them', async () => {
        for (const scrollback of [1, 2, 1000]) for (const [cols, rows] of [[2, 10], [2, 4], [5, 16], [20, 10]]) {
            await same({ cols: 10, rows: 16, scrollback }, 'abcdefghij', ['registerMarker'], '\r\n0123456789', ['registerMarker'], '\r\nk',
                ['registerMarker'], '\r\n', ['resize', cols, rows], ['resize', 10, 16], '\n'.repeat(30))
        }
    })
    test('markers below the screen move with a scrolling region above them', async () => {
        for (const scrollback of [0, 1, 1000]) for (const offset of [1, 2, 9]) {
            await same({ cols: 10, rows: 3, scrollback }, '\r\n\r\n', ['registerMarker', offset], '\x1b[1;2r\x1b[2H', '\n', '\n\n', '\x1b[r\x1b[3H', '\n'.repeat(4))
        }
    })
})

test('resize restores stops from the last tab even when the buffer narrows', async () => {
    assert.equal(await run({ options: {}, ops: ['\x1b[3g', ['resize', 16, 4], '\t'] }), undefined)
})

test('shrinking the alternate buffer trims hyperlink markers above the cursor', () =>
    same(small, '\x1b[?1049h\x1b]8;;u\x07a\nb\nc\nd\ne', ['resize', 5, 3], '\nf'))

test('DECALN copies an explicit underline, not the link style', async () => {
    for (const sgr of ['', '\x1b[4m']) await same(small, `${sgr}\x1b]8;;t\x07\x1b#8`)
})

test('a mark after a dropped wide glyph widens the preceding cell without a placeholder', () =>
    same(small, '\x1b[?7l123a가x'))

test('a mark whose character was cropped or dropped lands on a blank as wide as that was', async () => {
    await same({}, '\u754c\u754c\u754c', ['resize', 6, 2], '\u0301')
    await same({}, '\u754ca', ['resize', 2, 2], '\u0301', 'x')
    await same({ cols: 13 }, 'xy0123456789\x1b[?7l\u1100\u1161', '\rab\x1b[12Gz')
})

test('an unpaired wide cell survives edits and resizes', async () => {
    for (const windowsMode of [false, true]) for (const before of ['', 'abcdefg', '\u6f22\u6f22\u6f22\u6f22']) {
        for (const edit of ['', '\x1b[K', '\x1b[1K', '\x1b[D\x1b[X', '\x1b[3G\x1b[P', '\x1b[3G\x1b[@', '\n', '\x1b[M']) {
            for (const width of [4, 7, 12]) {
                await same({ cols: 8, rows: 4, scrollback: 50, windowsMode },
                    `${before}\x1b[?7l\x1b[8G\u1100\u1161${edit}`, ['resize', width, 4], ['resize', 9, 4], '\x1b[2;1Hy')
            }
        }
    }
})

test('hyperlink markers follow alternate rows that scrolled off before a resize or a clear', async () => {
    // Shrunk before its first use, the alternate buffer keeps rows above the screen.
    const open = [['resize', 5, 3], '\x1b[?1049h\x1b[3;1H\n\n\x1b]8;;u\x07a\b']
    for (const next of [['resize', 5, 2], ['resize', 6, 3], ['resize', 5, 4], ['resize', 5, 6], ['clear']]) {
        await same({ cols: 5, rows: 5 }, ...open, next, '\x1b[L')
        // Growing with the cursor higher up, xterm.js puts its screen past the end of its lines.
        if (!(next[2] > 3)) await same({ cols: 5, rows: 5 }, ...open, '\x1b[2;1Hb', next, '\x1b[L')
    }
})

test('a link left open over any number of lines keeps its markers', () => {
    const lines = '\n'.repeat(100)
    for (const id of ['', 'id=a']) {
        const [ours, theirs] = [Terminal, xterm.Terminal].map(Class => {
            const t = new Class({ allowProposedApi: true, cols: 10, rows: 5, scrollback: 20, logLevel: 'off' })
            t._core.writeSync(`\x1b]8;${id};u\x07`)
            for (let i = 0; i < 1400; i++) t._core.writeSync(`x${lines.replaceAll('\n', 'x\n')}`)
            // Reopens the link that has an id.
            t._core.writeSync(`\x1b]8;;\x07\x1b]8;${id};u\x07y`)
            return t.markers.map(m => m.line)
        })
        assert.equal(theirs.length, 25)
        assert.deepEqual(ours, theirs)
    }
})

test('an OSC 8 with an id but no address leaves the link open', async () => {
    for (const end of ['id=1;', 'x;', ' ;', ';', '']) for (const id of ['', 'id=1']) {
        await same({}, `\x1b]8;${id};u\x07a\x1b]8;${end}\x07b\r\nc`)
    }
})

test('hyperlink markers after the lines of an open link are gone', () => {
    const open = '\x1b]8;id=1;u\x07'
    for (const text of [
        `\r\n\r\n\r\n${open}\x1b[A\x1b[Ti`, `\r\n\r\n\r\n${open}\x1b[A\x1b[Ti\r\nk${open}l`,
        `${open}a\x1b]8;;\x07\r\n\r\n\r\n${open}\x1b[A\x1b[Ti`, `\r\n\r\n${open}a\x1b[Ab${'\x1b[4;1H\n'.repeat(4)}c`,
        `${open}x中x`, `${open}x中\r\nx`,
    ]) for (const cols of [2, 6]) {
        const [ours, theirs] = [Terminal, xterm.Terminal].map(Class => {
            const t = new Class({ allowProposedApi: true, cols, rows: 4, scrollback: 2, logLevel: 'off' })
            t._core.writeSync(text)
            return t.markers.map(m => m.line)
        })
        assert.deepEqual(ours, theirs, JSON.stringify(text))
    }
})
