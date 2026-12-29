import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Terminal } from '../dist/headless.mjs'

test('writes wait their turn, even writes made by a callback', async () => {
    const t = new Terminal({ allowProposedApi: true, cols: 3 })
    const b = t.buffer.active
    const calls = []
    await new Promise(resolve => {
        t.write('e\u0301ab', () => {
            calls.push(b.cursorX)
            t.write('d', resolve)
        })
        t.write('c', () => calls.push(b.cursorX))
        calls.push(b.cursorX)
    })
    assert.deepEqual(calls, [0, 3, 1])
    assert.equal(b.getLine(0).getCell(0).getChars(), 'e\u0301')
    assert.equal(b.getLine(1).translateToString(true), 'cd')
    assert.equal(b.getLine(1).isWrapped, true)
    t.dispose()
})

test('individual events stay in input order, before callback and writeParsed', async () => {
    const t = new Terminal()
    const calls = []
    t.onData(data => calls.push(data))
    t.onBell(() => calls.push('bell'))
    t.onTitleChange(title => calls.push(title))
    t.onWriteParsed(() => calls.push('parsed'))
    await new Promise(resolve => t.write('hi\x07\x07\x1b]0;title\x07\x1b[6n\x1b]2;title\x07', () => {
        calls.push('callback')
        resolve()
    }))
    assert.deepEqual(calls, ['bell', 'bell', 'title', '\x1b[1;3R', 'title', 'callback', 'parsed'])
})

test('the viewport stays on its line until user input', async () => {
    const t = new Terminal({ allowProposedApi: true, rows: 2, scrollback: 3 })
    const b = t.buffer.normal
    await new Promise(done => t.write('\n\n\n\n', done))
    t.scrollPages(-1)
    assert.equal(b.viewportY, 2)
    await new Promise(done => t.write('\n', done))
    assert.equal(b.viewportY, 1)
    t.input('x')
    assert.equal(b.viewportY, 3)
    t.clear()
    assert.equal(b.viewportY, 0)
})
