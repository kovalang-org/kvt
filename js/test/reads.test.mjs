// Cells are read where they lie in the wasm's memory: a line held from before must show what is there now.
import assert from 'node:assert/strict'
import test from 'node:test'
import xterm from '@xterm/headless'
import { Terminal } from '../dist/headless.mjs'

const write = (t, data) => new Promise((done) => t.write(data, done))

test('lines held over writes, erasures and a larger memory agree with xterm.js', async () => {
    const options = { cols: 40, rows: 6, scrollback: 20000, allowProposedApi: true }
    const both = [new Terminal(options), new xterm.Terminal(options)]
    await Promise.all(both.map((t) => write(t, 'first \x1b[1;31mred\x1b[m line\r\nsecond e\u0301\r\nthird')))
    const held = both.map((t) => [0, 1, 2, 3].map((y) => t.buffer.active.getLine(y)))
    const look = (lines) => lines.map((line) => [line.translateToString(), line.translateToString(true), line.translateToString(true, -2), line.translateToString(false, 3, 50), ...Array.from({ length: 40 }, (_, x) => {
        const cell = line.getCell(x)
        return [cell.getChars(), cell.getWidth(), cell.getFgColor(), cell.getBgColor(), !!cell.isBold()].join()
    })])
    const same = (when) => assert.deepEqual(look(held[0]), look(held[1]), when)
    same('at first')
    for (const [when, data] of [
        ['overwritten', '\x1b[1;1HFIRST\x1b[2;3H\x1b[44m\x1b[K\x1b[m'],
        ['erased to a shorter line', '\x1b[1;4H\x1b[K\x1b[3;1Hx'],
        ['written past its end', '\x1b[3;20H\x1b[38;2;1;2;3mfar'],
        ['scrolled away while the memory grows', 'some text on a line\r\n'.repeat(15000)],
    ]) {
        await Promise.all(both.map((t) => write(t, data)))
        same(when)
    }
})

test('long Latin runs stop at wide cells and clusters, not at the scratch buffer size', async () => {
    const options = { cols: 4096, allowProposedApi: true }
    const text = 'é'.repeat(1024) + '漢' + 'x'.repeat(1025) + 'e\u0301' + 'z'.repeat(1024)
    const t = new Terminal(options)
    await write(t, text)
    const line = t.buffer.active.getLine(0)
    assert.equal(line.translateToString(true), text)
    assert.equal(line.translateToString(true, 1024, 1026), '漢')
    assert.equal(line.translateToString(true, 1026, 2052), 'x'.repeat(1025) + 'e\u0301')
    t.dispose()
})

test('a held line follows its recycled slot; a held cell keeps its contents', async () => {
    async function probe(Terminal, screen) {
        const t = new Terminal({ allowProposedApi: true, cols: 3, rows: 2, scrollback: 1 })
        await write(t, screen + 'abc\r\ndef')
        const line = t.buffer.active.getLine(0), cell = line.getCell(0), seen = []
        for (const text of ['\r\n1', '\r\né', '\r\n34567', '\r\nA', '\r\nB']) {
            await write(t, text)
            seen.push([line.translateToString(true), line.isWrapped, line.getCell(0).getChars(), cell.getChars()])
        }
        return seen
    }
    for (const screen of ['', '\x1b[?1049h']) assert.deepEqual(await probe(Terminal, screen), await probe(xterm.Terminal, screen))
})
