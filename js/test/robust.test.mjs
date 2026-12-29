import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { Terminal } from '@kovalang/kvt-headless'

// Isolate deliberate traps, memory measurements and the fixture's temporary build.
function run(script, ...args) {
    execFileSync(process.execPath, ['--expose-gc', `test/robust/${script}.mjs`, ...args], { timeout: 60000 })
}

test('a line keeps its identity across wasm renumbering', () => run('rebase'))
test('a failed memory.grow ends only its terminal', () => run('panic'))
test('100,000 lines of wide scrollback', () => run('history'))
test('a burst leaves reusable memory, not unbounded styles, links or marks', () => run('burst'))
test('dropping terminals releases their wasm memories without dispose', () => run('gc', '200'))
test('one seeded round on the wasm', () => run('fuzz', '0', '1'))

test('the JS and wasm sides must agree on the dimensions', () => {
    assert.throws(() => new Terminal({ cols: 32768 }), /32767/)
    const t = new Terminal({ cols: 32767, rows: 1 })
    assert.throws(() => t.resize(1, 32768), /32767/)
    assert.equal(t.cols, 32767)
    t.resize(2, 32767)
    assert.equal(t.rows, 32767)
})

test('erasing a cropped wide character does not write past the row', async () => {
    const t = new Terminal({ allowProposedApi: true, rows: 1, cols: 3, scrollback: 0 })
    await new Promise(done => t.write('a界', done))
    t.resize(2, 1)
    const line = t.buffer.active.getLine(0)
    assert.equal(line.getCell(1).getWidth(), 2)
    await new Promise(done => t.write('\x1b[41m\x1b[2K', done))
    assert.equal(line.translateToString(), '  ')
    assert.equal(line.getCell(1).getWidth(), 1)
})

// resize leaves a width-two cluster in the last column, with no following cell.
// Compare the individual cells too: translateToString skips over the next column
// whether it is a second half, another character or outside the row.
test('operations on a cropped wide cluster stay inside the row', async () => {
    const { SerializeAddon } = await import('@xterm/addon-serialize')
    const { default: xterm } = await import('@xterm/headless')
    async function read(Term, steps) {
        const t = new Term({ allowProposedApi: true, rows: 3, cols: 4 })
        const addon = new SerializeAddon()
        t.loadAddon(addon)
        for (const step of ['ab界\u0301', 3, ...steps]) {
            if (typeof step === 'number') t.resize(step, 3)
            else await new Promise(done => t.write(step, done))
        }
        const buffer = t.buffer.active
        const lines = Array.from({ length: buffer.length }, (_, y) => {
            const line = buffer.getLine(y)
            return [line.translateToString(), ...Array.from({ length: t.cols }, (_, x) => {
                const cell = line.getCell(x)
                return [cell.getChars(), cell.getWidth()]
            })]
        })
        const output = addon.serialize()
        t.dispose()
        return [lines, output]
    }
    for (const steps of [
        [], ['\r\x1b[@'], ['\r\x1b[P'], ['\x1b[X'], ['X'], ['\x1b[4hX'], ['\x1b[ @'], ['\x1b[ A'],
        ['\x1b[b'], ['\u0301'], [4], [4, '\x1b[3GX'], ['\r\n', 2], ['\r\n', 2, 6], ['\r\n', 4, 2, 6]
    ]) assert.deepEqual(await read(Terminal, steps), await read(xterm.Terminal, steps), JSON.stringify(steps))
})

test('with no wrap, overflow clamps the cursor before dropping a wide glyph', async () => {
    for (const [first, next, cursor, lead, last] of [
        ['01234', '5界', 5, '4', '5'],
        ['界界界', 'A', 6, '界', 'A'],
        ['界界界', '界', 5, '界', ''],
        ['界界界', '\x1b[6GA', 6, '', 'A']
    ]) {
        const t = new Terminal({ allowProposedApi: true, cols: 6 })
        const write = text => new Promise(done => t.write(text, done))
        await write('\x1b[?7l' + first)
        const b = t.buffer.active
        const before = b.cursorX
        let moves = 0
        t.onCursorMove(() => moves++)
        await write(next)
        assert.equal(b.cursorX, cursor)
        assert.equal(moves, Number(before !== cursor))
        const line = b.getLine(0)
        assert.equal(line.getCell(4).getChars(), lead)
        assert.equal(line.getCell(5).getChars(), last)
        assert.equal(line.getCell(5).getWidth(), 1)
        t.dispose()
    }
})
