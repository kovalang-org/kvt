import assert from 'node:assert/strict'
import test from 'node:test'
import { Terminal } from '@kovalang/kvt-headless'
import unicode11 from '@xterm/addon-unicode11'

const write = (t, data) => new Promise(resolve => t.write(data, resolve))

test('the Unicode 11 addon registers but does not select its version', async () => {
    const t = new Terminal({ allowProposedApi: true })
    assert.deepEqual(t.unicode.versions, ['6'])
    assert.throws(() => t.unicode.activeVersion = '11', /unknown Unicode version "11"/)
    t.loadAddon(new unicode11.Unicode11Addon())
    assert.deepEqual(t.unicode.versions, ['6', '11'])
    assert.equal(t.unicode.activeVersion, '6')
    await write(t, '😀')
    assert.equal(t.buffer.active.cursorX, 1)
    t.unicode.activeVersion = '11'
    await write(t, '😀')
    assert.equal(t.buffer.active.cursorX, 3)
    t.unicode.activeVersion = 'kvt'
    await write(t, '👩‍💻')
    assert.equal(t.buffer.active.cursorX, 5)
    t.dispose()
})

test('a leading mark occupies a zero-width cell; controls break joins but writes do not', async () => {
    const t = new Terminal({ allowProposedApi: true })
    await write(t, '\u0301漢')
    await write(t, '\u0301\x1b[0m\u0301')
    const line = t.buffer.active.getLine(0)
    assert.deepEqual([0, 1, 2, 3].map(x => line.getCell(x).getWidth()), [0, 2, 0, 0])
    assert.equal(t.buffer.active.cursorX, 4)
    t.dispose()
})

test('a JavaScript provider sees translated print data and the preceding state, even for ASCII', async () => {
    const t = new Terminal({ allowProposedApi: true })
    const calls = []
    t.unicode.register({ version: 'custom', wcwidth: () => 2, charProperties(code, preceding) {
        calls.push([code, preceding])
        return preceding ? 5 : 12
    } })
    t.unicode.activeVersion = 'custom'
    await write(t, 'a')
    await write(t, '\ud800\x1b[0m漢')
    assert.deepEqual(calls, [[97, 0], [0xd800, 12], [0x6f22, 0]])
    assert.equal(t.buffer.active.getLine(0).getCell(0).getChars(), 'a\ud800')
    assert.equal(t.buffer.active.cursorX, 4)
    t.dispose()
})

test('trim the whole line by the width of the last character before slicing', async () => {
    const t = new Terminal({ allowProposedApi: true, cols: 6 })
    await write(t, '\u0301\r\n漢\r\na  b\r\n\u0301\u0301')
    const line = y => t.buffer.active.getLine(y)
    assert.equal(line(0).translateToString(true), '')
    assert.equal(line(0).translateToString(false, 0, 1), '\u0301')
    assert.equal(line(1).translateToString(true, 1), ' ')
    assert.equal(line(2).translateToString(true, 0, 3), 'a  ')
    assert.equal(line(3).translateToString(true), '\u0301')
    t.dispose()
})

test('a mark after a control at the right edge leaves the wrap pending', async () => {
    const t = new Terminal({ allowProposedApi: true, cols: 5, rows: 3 })
    await write(t, '12345\x1b[0m\u0301')
    assert.equal(t.buffer.active.cursorY, 0)
    assert.equal(t.buffer.active.cursorX, 6)
    assert.equal(t.buffer.active.getLine(0).translateToString(), '12345')
    await write(t, 'X')
    assert.equal(t.buffer.active.getLine(1).translateToString(true), 'X')
    t.dispose()
})

test('REP remembers a wide character that wrapped under the kvt width rules', async () => {
    const t = new Terminal({ allowProposedApi: true, cols: 10 })
    t.unicode.activeVersion = 'kvt'
    await write(t, 'aaaaaaaaaa中\x1b[2b|')
    assert.equal(t.buffer.active.getLine(1).translateToString(true), '中中中|')
    t.dispose()
})

test('writing after a cropped wide lead clears it on every print path', async () => {
    for (const [text, glyph] of [['x', 'x'], ['\x1b[?7lx', 'x'], ['\x1b(0a', '▒'], ['中', '中']]) {
        const t = new Terminal({ allowProposedApi: true, cols: 3, rows: 2 })
        await write(t, '\x1b[?1049ha界')
        t.resize(2, 2)
        t.resize(4, 2)
        await write(t, '\x1b[1;3H' + text)
        assert.equal(t.buffer.active.getLine(0).translateToString(true), 'a ' + glyph)
        t.dispose()
    }
})
