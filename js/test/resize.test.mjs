import assert from 'node:assert/strict'
import test from 'node:test'
import xterm from '@xterm/headless'
import { SerializeAddon } from '@xterm/addon-serialize'
import { Terminal } from '@kovalang/kvt-headless'
import { run } from '../tools/differential.mjs'

const write = (t, data) => new Promise(done => t.write(data, done))

for (const [name, options, prefix] of [
    ['alternate', {}, '\x1b[?1049h'],
    ['windowsMode', { windowsMode: true }, ''],
    ['old ConPTY', { windowsPty: { backend: 'conpty', buildNumber: 19041 } }, '']
]) {
    test(`${name}: hidden cells stay readable and serializable`, async () => {
        async function read(Type) {
            const t = new Type({ ...options, cols: 20, rows: 3, allowProposedApi: true })
            const addon = new SerializeAddon()
            t.loadAddon(addon)
            await write(t, prefix + 'hello wide world\r\n1234567漢\x1b[32mé!')
            const result = []
            for (const width of [8, 20]) {
                t.resize(width, 3)
                const line = t.buffer.active.getLine(0)
                assert.equal(line.length, 20)
                assert.equal(line.translateToString(true), 'hello wide world')
                assert.equal(line.getCell(19).getChars(), '')
                assert.equal(line.getCell(20), undefined)
                result.push(line.translateToString(false, 8), t.buffer.active.getLine(1).getCell(9).getChars(), addon.serialize())
            }
            t.dispose()
            return result
        }
        assert.deepEqual(await read(Terminal), await read(xterm.Terminal))
    })
    test(`${name}: edit, erase and recycle lines at different widths`, async () => {
        for (const action of ['abc', '\x1b[2K', '\x1b[J', '\x1b[2J', '\x1b[12X', '\x1b[3@', '\x1b[5P',
            '12345678\x1b[1K', '12345678\x1b[1J', '\x1b[2;8H漢', '\x1b[4hXXXXX',
            '\x1b[2L', '\x1b[M', '\x1b[S', '\x1b[T', '\x1b#8', '\x1bc', '\n\n\n\n\n']) {
            const ops = [prefix + '01漢23456789\r\n1234567漢abc', ['resize', 8, 3], '\x1b[H' + action,
                ['resize', 6, 4], ['resize', 10, 4], ['resize', 20, 3]]
            assert.equal(await run({ options: { ...options, cols: 20, rows: 3, scrollback: 1 }, ops }), undefined, action)
        }
    })
}

test('Windows infers wrap at the visible edge, not the retained end', async () => {
    const ops = ['12345678\r\n1234567            X', ['resize', 8, 3], '\x1b[H\n\n']
    assert.equal(await run({ options: { cols: 20, rows: 3, windowsMode: true }, ops }), undefined)
})

test('switching reflow back on uses retained cells in the next narrower resize', async () => {
    const ops = ['0123456漢abcdef\r\n', ['resize', 8, 5], ['options', { windowsMode: false }], ['resize', 4, 5]]
    assert.equal(await run({ options: { cols: 20, rows: 5, windowsMode: true }, ops }), undefined)
})

test('DECCOLM resizes before reset, even at the requested width, then continues parsing', async () => {
    for (const setWinLines of [true, false]) {
        const options = { cols: 80, rows: 4, windowOptions: { setWinLines } }
        const ops = ['abc\x1b[?3$p\x1b[?1049hALT\x1b[?3;7lxyz\x1b[?3$p\x1b[?3lT',
            '\x1b[?1;3hafter\x1b[?3$p\x1b[?3hB\x1b[?3lC\x1b[?3$p']
        assert.equal(await run({ options, ops }, { listeners: true }), undefined)
    }
})

test('DECCOLM needs no event listener and reads mutable permissions', async () => {
    const t = new Terminal({ cols: 10, rows: 3, allowProposedApi: true, windowOptions: {} })
    await write(t, 'A\x1b[?3hB')
    assert.equal(t.cols, 10)
    t.options.windowOptions.setWinLines = true
    await write(t, '\x1b[?3hC')
    assert.equal(t.cols, 132)
    assert.equal(t.buffer.active.getLine(0).translateToString(true), 'C')
    t.dispose()
})

test('DECCOLM respects consuming and falling-through parser handlers across a pause', async () => {
    async function parse(Type) {
        const t = new Type({ cols: 12, rows: 3, allowProposedApi: true, windowOptions: {} })
        const log = []
        const capture = name => log.push([name, t.cols, t.buffer.active.getLine(0).translateToString(true)])
        const id = { prefix: '?', final: 'h' }
        t.parser.registerCsiHandler(id, () => { capture('fallback'); return false })
        t.parser.registerCsiHandler(id, async () => {
            capture('start')
            await Promise.resolve()
            t.options.windowOptions.setWinLines = true
            return t.cols === 132
        })
        t.parser.registerCsiHandler({ final: 'm' }, () => { capture('sgr'); return false })
        await write(t, 'abc\x1b[?3')
        await write(t, 'hX\x1b[mY\x1b[?3hZ\x1b[?3lQ')
        capture('end')
        t.dispose()
        return log
    }
    assert.deepEqual(await parse(Terminal), await parse(xterm.Terminal))
})

test('a leading mark at pending wrap occupies a retained cell and advances the logical cursor', async () => {
    for (const windowsMode of [false, true]) for (const after of [['resize', 12, 3], '\n', '\x1b[1K', "\x1b[2'}"]) {
        const ops = ['abcdefghi', ['resize', 5, 3], '\r12345\x1b[4l\u200d', after]
        assert.equal(await run({ options: { cols: 14, rows: 3, windowsMode }, ops }), undefined)
    }
})

test('DECDC moves a retained cell onto the right edge of an old ConPTY line', async () => {
    const options = { windowsPty: { backend: 'conpty', buildNumber: 19041 } }
    assert.equal(await run({ options, ops: ['012345678', ['resize', 8, 4], "\x9b'~"] }), undefined)
})

test('disposal does not change how alternate lines resize', async () => {
    for (const fromListener of [false, true]) {
        const ops = [['post', '\x1b[?1049h'], ['settle']]
        if (fromListener) ops.unshift(['on', 'onCursorMove', 'dispose'])
        else ops.push(['dispose'])
        ops.push(['resize', 7, 5])
        assert.equal(await run({ options: {}, ops }), undefined)
    }
})
