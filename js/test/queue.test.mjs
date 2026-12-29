import { execFileSync } from 'node:child_process'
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

// Disable the independent slow-handler watchdog on both sides (tested separately in parser.test.mjs).
// Run uncaught errors in separate processes so the test runner doesn't intercept them. A sync
// handler or callback aborts the turn, while an async rejection or listener error lets it finish.
for (const failure of ['handler', 'callback', 'rejection', 'listener']) {
    test(`write queue after a ${failure} error`, () => {
        function run(name) {
            return execFileSync(process.execPath, ['-e', `
                // Both yield between writes after 12 ms, so a pause of the machine would change the order.
                performance.now = () => 0
                const { Terminal } = require(${JSON.stringify(name)})
                const t = new Terminal({ allowProposedApi: true, logLevel: 'off' })
                const trace = []
                const fail = ${JSON.stringify(failure)}
                process.on('uncaughtException', (error, origin) => trace.push(origin))
                t.parser.registerCsiHandler({ final: 'm' }, () => {
                    trace.push('handler')
                    if (fail === 'handler') throw Error(fail)
                    if (fail === 'rejection') {
                        Promise.resolve().then(() => {}).then(() => {}).then(() => trace.push('tick'))
                        return Promise.reject(Error(fail))
                    }
                    return false
                })
                t.onBell(() => { if (fail === 'listener') throw Error(fail) })
                t.write('a\\x1b[mb\\x07', () => {
                    trace.push('callback')
                    if (fail === 'callback') throw Error(fail)
                })
                t.write('c', () => trace.push('next'))
                process.on('beforeExit', () => console.log(trace, t.buffer.active.getLine(0).translateToString(true)))
            `], { cwd: new URL('..', import.meta.url), encoding: 'utf8' })
        }
        assert.equal(run('./dist/headless.cjs'), run('@xterm/headless'))
    })
}

test('input changes options, including through soft reset; replies use those options', async () => {
    const t = new Terminal({ cursorStyle: 'bar' })
    const replies = []
    t.onData(s => replies.push(s))
    await new Promise(done => t.write('\x1b[?12h\x1b[20h\x1b[!p\x1bP$q q\x1b\\\x1b[20$p\x1b]10;?\x07', done))
    assert.equal(t.options.cursorBlink, true)
    assert.equal(t.options.convertEol, true)
    assert.deepEqual(replies, ['\x1bP1$r5 q\x1b\\', '\x1b[20;1$y'])
    t.options.convertEol = false
    await new Promise(done => t.write('\x1b[20$p', done))
    assert.equal(replies.at(-1), '\x1b[20;2$y')
})

test('onScroll sees each blank continuation and every row scrolled by ED 2, not ED 3', async () => {
    const t = new Terminal({ allowProposedApi: true, rows: 2, cols: 3, scrollOnEraseInDisplay: true })
    const b = t.buffer.active
    const calls = []
    t.scrollLines(-1)
    t.onScroll(y => calls.push([y, b.cursorX, b.getLine(y + 1).translateToString(true)]))
    await new Promise(done => t.write('abcdefg\x1b[2J\x1b[3J', done))
    assert.deepEqual(calls, [[1, 0, ''], [2, 1, ''], [3, 1, '']])
    assert.equal(b.baseY, 0)
})

test('listeners see scrolling before LF clamps a full line and before DECRST restores the cursor', async () => {
    const t = new Terminal({ allowProposedApi: true, rows: 2, cols: 3 })
    const seen = []
    t.onScroll(() => seen.push(['scroll', t.buffer.active.cursorX]))
    t.onLineFeed(() => seen.push(['lf', t.buffer.active.cursorX]))
    t.buffer.onBufferChange(b => seen.push([b.type, b.cursorX, t.modes.wraparoundMode]))
    await new Promise(done => t.write('abcdef\n\x1b[?1049h\rX\x1b[?1049;7l', done))
    assert.deepEqual(seen, [['scroll', 3], ['lf', 2], ['scroll', 2], ['alternate', 2, true],
        ['scroll', 1], ['normal', 1, true]])
    assert.equal(t.buffer.normal.cursorX, 2)
    assert.equal(t.modes.wraparoundMode, false)
})

test('DECRQSS ignores DCS parameters, including when a handler declines', async () => {
    const t = new Terminal({ allowProposedApi: true })
    const replies = []
    t.onData(s => replies.push(s))
    await new Promise(done => t.write('\x1bP1$q\x1b\\', done))
    t.parser.registerDcsHandler({ intermediates: '$', final: 'q' }, () => false)
    await new Promise(done => t.write('\x1bP1;2:3$\x01q\x7fm\x1b\\\x1bP?1$qm\x1b\\', done))
    assert.deepEqual(replies, ['\x1bP0$r\x1b\\', '\x1bP1$r0m\x1b\\'])
})

test('user scrolling is shared across buffers and survives clear and scrollToLine at the same line', async () => {
    const t = new Terminal({ allowProposedApi: true, rows: 4 })
    const write = data => new Promise(done => t.write(data, done))
    t.resize(80, 2)
    await write('\n\n')
    t.scrollToTop()
    t.clear()
    t.input('a')
    t.scrollToLine(0)
    await write('\n\n')
    assert.equal(t.buffer.normal.viewportY, 0)
    await write('\x1b[?1049h\n')
    assert.equal(t.buffer.alternate.viewportY, 0)
    t.scrollToBottom()
    assert.equal(t.buffer.alternate.viewportY, 1)
    await write('\x1b[?1049l')
    assert.equal(t.buffer.normal.viewportY, 0)
    await write('\n')
    assert.equal(t.buffer.normal.viewportY, 2)
})

test('RIS snapshots the current dimensions for the constructor-only options without listeners', async () => {
    const t = new Terminal()
    t.resize(7, 3)
    await new Promise(done => t.write("\x1b[!p", done))
    assert.deepEqual([t.options.cols, t.options.rows], [80, 24])
    await new Promise(done => t.write('\x1bc', done))
    t.resize(9, 6)
    assert.deepEqual([t.options.cols, t.options.rows], [7, 3])
    t.reset()
    assert.deepEqual([t.options.cols, t.options.rows], [9, 6])
})

test('a zero-delay timer started after write() finds the text there, however long the work in between', async () => {
    const t = new Terminal({ allowProposedApi: true })
    const seen = []
    for (let i = 1; i <= 20; i++) {
        await new Promise(done => t.write('a', done))
        t.write('b')
        const timer = new Promise(resolve => setTimeout(() => resolve(t.buffer.active.cursorX), 0))
        for (const end = performance.now() + 1.5; performance.now() < end;);
        seen.push(await timer)
    }
    assert.deepEqual(seen, Array.from(seen, (_, i) => 2 * i + 2))
    t.dispose()
})

test('a clock mocking only setTimeout drives queued writes', ctx => {
    ctx.mock.timers.enable({ apis: ['setTimeout'] })
    const t = new Terminal()
    let called = false
    t.write('x', () => { called = true })
    assert.equal(called, false)
    ctx.mock.timers.tick(1)
    assert.equal(called, true)
    t.dispose()
})

test('a test clock installed before import also drives writes', () => {
    execFileSync(process.execPath, ['-e', `
        const { mock } = require('node:test')
        mock.timers.enable({ apis: ['setTimeout'] })
        const t = new (require('@kovalang/kvt-headless').Terminal)()
        let called = false
        t.write('x', () => { called = true })
        require('node:assert/strict').equal(called, false)
        mock.timers.tick(1)
        require('node:assert/strict').equal(called, true)
        t.dispose()
    `])
})

test('without setImmediate, a write yields to microtasks and leaves no live ports', () => {
    const trace = execFileSync(process.execPath, ['-e', `
        globalThis.setImmediate = undefined
        const t = new (require('@kovalang/kvt-headless').Terminal)()
        t.write('x', () => process.stdout.write('callback'))
        queueMicrotask(() => process.stdout.write('microtask '))
    `], { timeout: 5000 })
    assert.equal(String(trace), 'microtask callback')
})
