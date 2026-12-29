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

test('parser stops on each event, even inside CSI, not on each cursor move', async () => {
    const t = new Terminal({ allowProposedApi: true, rows: 2 })
    const calls = []
    const b = t.buffer.active
    t.onScroll(n => calls.push(['scroll', n, b.baseY]))
    t.onLineFeed(() => calls.push(['lf', b.cursorY, b.cursorX]))
    t.onBell(() => calls.push(['bell', b.cursorX]))
    t.onCursorMove(() => calls.push(['cursor', b.cursorX]))
    t.parser.registerCsiHandler({ final: 'm' }, params => { calls.push(params); return false })
    await new Promise(done => t.write('a\nb\n\n\x1b[3\x071mc', done))
    assert.deepEqual(calls, [['lf', 1, 1], ['scroll', 1, 1], ['lf', 1, 2], ['scroll', 2, 2],
        ['lf', 1, 2], ['bell', 2], [31], ['cursor', 3]])
})

test('markers track edits and leave the list before disposal listeners run', async () => {
    const t = new Terminal({ allowProposedApi: true, rows: 3, scrollback: 1 })
    const a = t.registerMarker()
    const b = t.registerMarker(1)
    const calls = []
    a.onDispose(() => calls.push([a.line, a.isDisposed, t.markers.includes(a)]))
    await new Promise(done => t.write('\n\n\n\n', done))
    assert.deepEqual(calls, [[-1, true, false]])
    assert.equal(b.line, 0)
    const c = t.registerMarker(-1)
    await new Promise(done => t.write('\x1b[H\x1b[L', done))
    assert.equal(c.line, 3)
    await new Promise(done => t.write('\x1b[2J', done))
    assert.equal(c.isDisposed, true)
    assert.equal(b.isDisposed, false)
})
