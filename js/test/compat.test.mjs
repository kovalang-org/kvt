import { test } from 'node:test'
import assert from 'node:assert/strict'
import xterm from '@xterm/headless'
import { Terminal as Local } from '../dist/headless.mjs'

const write = (terminal, data) => new Promise(done => terminal.write(data, done))

for (const [name, Terminal] of Object.entries({ xterm: xterm.Terminal, local: Local })) {
    test(`${name}: listeners added during delivery wait until the next event`, () => {
        const t = new Terminal()
        let n = 0
        function f() { if (++n < 50) t.onData(f) }
        t.onData(f)
        t.input('1')
        assert.equal(n, 1)
    })

    test(`${name}: removed listeners miss even the current event`, () => {
        const t = new Terminal()
        const calls = []
        t.onData(() => second.dispose())
        const second = t.onData(value => calls.push(value))
        t.input('1')
        assert.deepEqual(calls, [])
    })

    test(`${name}: nested fires finish the current delivery first`, () => {
        const t = new Terminal()
        const calls = []
        t.onData(value => {
            calls.push('a' + value)
            if (value === '1') t.input('2')
        })
        t.onData(value => calls.push('b' + value))
        t.input('1')
        assert.deepEqual(calls, ['a1', 'b1', 'a2', 'b2'])
    })

    test(`${name}: RIS releases a pinned viewport without markers`, async () => {
        const t = new Terminal({ rows: 2, allowProposedApi: true })
        await write(t, '\n\n')
        t.scrollToTop()
        await write(t, '\x1bc\n\n')
        assert.equal(t.buffer.active.viewportY, 1)
    })

    test(`${name}: the inactive normal viewport follows a scroll but not a resize`, async () => {
        const t = new Terminal({ cols: 4, rows: 2, allowProposedApi: true })
        const normal = t.buffer.normal
        await write(t, '123456789')
        t.scrollToTop()
        await write(t, '\x1b[?1049h')
        t.scrollToLine(3)
        assert.equal(normal.viewportY, 0)
        await write(t, '\x1b[?1049l3789\x1b[?1049h')
        assert.equal(normal.viewportY, 2)
        await write(t, '\x1b[?1049l')
        t.scrollToTop()
        await write(t, '\x1b[?1049h')
        t.scrollToBottom()
        t.resize(4, 3)
        assert.equal(normal.baseY, 1)
        assert.equal(normal.viewportY, 0)
        t.dispose()
    })

    test(`${name}: window queries use the current nested option`, async () => {
        const t = new Terminal({ windowOptions: { getWinSizeChars: true } })
        const replies = []
        t.onData(value => replies.push(value))
        t.options.windowOptions.getWinSizeChars = false
        await write(t, '\x1b[18t')
        assert.deepEqual(replies, [])
        t.options.windowOptions.getWinSizeChars = true
        await write(t, '\x1b[18t')
        assert.deepEqual(replies, ['\x1b[8;24;80t'])
    })

    test(`${name}: public options are cloneable accessors`, () => {
        const t = new Terminal()
        const snapshot = structuredClone(t.options)
        assert.equal(typeof Object.getOwnPropertyDescriptor(t.options, 'rows').get, 'function')
        assert.deepEqual(snapshot, { ...t.options })
    })

    test(`${name}: fractional tab stops leave later changes usable`, async () => {
        const t = new Terminal({ allowProposedApi: true })
        t.options.tabStopWidth = 1.5
        assert.equal(t.options.tabStopWidth, 1.5)
        t.options.convertEol = true
        await write(t, '\t')
        assert.equal(t.buffer.active.cursorX, 3)
        await write(t, '\n')
        assert.equal(t.buffer.active.cursorX, 0)
    })

    test(`${name}: fractional buffer capacities throw RangeError`, () => {
        for (const options of [{ rows: 2.5 }, { scrollback: 1.5 }]) {
            assert.throws(() => new Terminal(options), { name: 'RangeError', message: 'Invalid array length' })
        }
    })

    test(`${name}: subclasses can use their own fields and override write`, async () => {
        class Custom extends Terminal {
            events = []
            core = null
            queue = null
            drain = null
            write(data) { this.events.push(data) }
        }
        const t = new Custom({ allowProposedApi: true })
        t.onData(value => t.events.push(value))
        t.input('key')
        await new Promise(done => t.writeln('line', done))
        assert.deepEqual(t.events, ['key'])
        assert.equal(t.buffer.active.getLine(0).translateToString(true), 'line')
        assert.equal(t.buffer.active.cursorY, 1)
        assert.ok(!Object.keys(t).includes('pending'))
    })

    test(`${name}: ProgressAddon can borrow the data emitter constructor`, async () => {
        const t = new Terminal({ allowProposedApi: true })
        const change = new t._core._onData.constructor()
        const calls = []
        change.event(value => calls.push(value))
        t.parser.registerOscHandler(9, data => { change.fire(data); return true })
        await write(t, '\x1b]9;4;1;75\x07')
        assert.deepEqual(calls, ['4;1;75'])
        change.dispose()
    })

    test(`${name}: writeSync drains pending writes in order, including nested writes`, () => {
        const t = new Terminal({ allowProposedApi: true, logLevel: 'off' })
        const calls = []
        t.onWriteParsed(() => calls.push('parsed'))
        t.onCursorMove(() => calls.push('move'))
        t.write('a', () => calls.push('a'))
        t.onBell(() => t._core.writeSync('c'))
        t._core.writeSync(new Uint8Array([7, 98]))
        assert.equal(t.buffer.active.getLine(0).translateToString(true), 'abc')
        assert.deepEqual(calls, ['move', 'a', 'move', 'move'])
    })

    test(`${name}: logging follows logLevel and handles replies without listeners`, async () => {
        const calls = []
        const logger = Object.fromEntries(['trace', 'debug', 'info', 'warn', 'error'].map(level =>
            [level, (...args) => calls.push([level, ...args])]))
        const t = new Terminal({ logger, allowProposedApi: true })
        await write(t, '\x1b[777z')
        t.parser.registerCsiHandler({ final: 'y' }, () => true)
        t.options.logLevel = 'debug'
        const data = '\x1b]2;title\x1b\\\x1b[777z\x1b[6n\x1bZ\x1b[y'
        await write(t, data)
        t.options.logLevel = 'trace'
        t.input('x')
        const bytes = new Uint8Array([65])
        await write(t, bytes)
        t.options.logLevel = 'off'
        await write(t, data)
        assert.deepEqual(calls, [
            ['debug', `parsing data  "${data}"`],
            ['debug', 'Unknown CSI code: ', { identifier: 'z', params: [777] }],
            ['debug', 'sending data "\x1b[1;1R"'],
            ['debug', 'Unknown ESC code: ', { identifier: 'Z' }],
            ['debug', 'sending data "x"'], ['trace', 'sending data (codes)', [120]],
            ['debug', 'parsing data  "A"'], ['trace', 'parsing data (codes)', bytes]
        ])
    })

    test(`${name}: mode options keep their supplied value until a sequence replaces it`, async () => {
        const t = new Terminal({ allowProposedApi: true })
        t.options.convertEol = 1
        await write(t, 'a\n')
        assert.equal(t.buffer.active.cursorX, 0)
        assert.equal(t.options.convertEol, 1)
        await write(t, '\x1b[20h')
        assert.equal(t.options.convertEol, true)
    })

    test(`${name}: resizing back to the minimum clears pending wrap`, async () => {
        const t = new Terminal({ allowProposedApi: true })
        t.resize(-1, 0)
        await write(t, '234567')
        assert.equal(t.buffer.active.cursorX, 2)
        t.resize(0, 0)
        assert.equal(t.buffer.active.cursorX, 1)
    })
}

test('a rejected wasm option cannot poison subsequent configuration', () => {
    const t = new Local()
    assert.throws(() => { t.options.scrollback = 1.5 })
    assert.equal(t.options.scrollback, 1000)
    t.options.convertEol = true
    assert.equal(t.options.convertEol, true)
})

test('option descriptors, facade identity, listener context and cell data match headless', () => {
    function probe(Terminal) {
        const t = new Terminal({ allowProposedApi: true })
        const descriptors = Object.entries(Object.getOwnPropertyDescriptors(t.options)).map(([key, d]) =>
            [key, t.options[key], d.enumerable, d.configurable, typeof d.get, typeof d.set])
        t.options = Object.create({ cursorBlink: true })
        const values = [], subscriptions = []
        t.onData(function (s) { this.push(s) }, values, subscriptions)
        t.input('a')
        subscriptions[0].dispose()
        t.input('b')
        const cell = t.buffer.active.getNullCell()
        const cells = ['', 'x', '🙂', 'x\u0301'].map(s => {
            cell.setFromCharData([3, s, 1, 0])
            return [cell.isCombined(), cell.getAsCharData()]
        })
        return [descriptors, t.options.cursorBlink, t.unicode === t.unicode, t.buffer === t.buffer,
            t.parser === t.parser, values, Object.keys(cell), cells]
    }
    assert.deepEqual(probe(Local), probe(xterm.Terminal))
})

test('disposal leaves printing, wrapping and callbacks but not control handlers', async () => {
    async function probe(Terminal) {
        const t = new Terminal({ allowProposedApi: true, cols: 6 })
        const b = t.buffer.active
        await write(t, '\x1b[1mA')
        const queued = write(t, 'B\r\n\x1b[0mC\x1b[2J')
        t.dispose()
        await queued
        await write(t, '\x1b[?1049hD\x1b]2;title\x07EFG')
        return [b.type, b.cursorX, b.cursorY, b.getLine(0).translateToString(), b.getLine(1).translateToString(), b.getLine(0).getCell(2).isBold()]
    }
    assert.deepEqual(await probe(Local), await probe(xterm.Terminal))
})

test('debug and trace log parser fallbacks, mode changes and unknown attributes', async () => {
    async function probe(Terminal, logLevel) {
        const calls = []
        const logger = { debug: (...args) => calls.push(args), trace: (...args) => calls.push(args) }
        const t = new Terminal({ logLevel, logger, allowProposedApi: true })
        t.parser.registerCsiHandler({ prefix: '>', final: 'z' }, async () => true)
        t.parser.registerOscHandler(993, () => false)
        await write(t, '\x1b[>1z\x1b[?2;3:1z\x1b[38;2;77;88;99;777m\x1b[?1005;66h\x1b[?1015l\x1b>\x1b=\x01')
        await write(t, '\x1b]993;hello\x07\x1b]991;world\x07\x1bP?22!ytext\x1b\\\x1b(D\x1b(B')
        t.dispose()
        return calls
    }
    for (const level of ['debug', 'trace']) assert.deepEqual(await probe(Local, level), await probe(xterm.Terminal, level))
})

test('VS Code ConPTY delete notifications shift markers without deleting text', async () => {
    async function probe(Terminal) {
        const t = new Terminal({ allowProposedApi: true })
        const held = t._core.buffer
        await write(t, 'one\r\ntwo\r\nthree\x1b[2;8r')
        const markers = [0, 1, 2].map(y => t.registerMarker(y))
        const disposed = []
        markers[1].register({ dispose: () => disposed.push(markers[1].line) })
        const service = t._core._bufferService.buffer
        service.lines.onDeleteEmitter.fire({ index: 1, amount: 1 })
        return [held === service, held.scrollTop, held.scrollBottom, markers.map(m => m.line), disposed,
            t.buffer.active.getLine(1).translateToString(true)]
    }
    assert.deepEqual(await probe(Local), await probe(xterm.Terminal))
})

test('hyperlinks create markers without prior observation and share named links across rows', async () => {
    async function probe(Terminal) {
        const t = new Terminal({ allowProposedApi: true, cols: 3, rows: 3, scrollback: 1 })
        const seen = []
        for (const text of ['\x1b]8;id=x;url\x07abcd', 'e', '\x1b]8;id=x;url\x07', '\x1b]8;;url\x07',
            '\x1b]8;;\x07\n\n\n', '\x1b[?1049h\x1b]8;;url\x07', '\x1b[?1049l']) {
            await write(t, text)
            seen.push(t.markers.map(m => m.line))
        }
        return seen
    }
    assert.deepEqual(await probe(Local), await probe(xterm.Terminal))
})

test('handlers installed after disposal still fall through on an async false', async () => {
    async function probe(Terminal) {
        const t = new Terminal({ allowProposedApi: true })
        t.dispose()
        const called = []
        for (const n of [1, 2]) t.parser.registerOscHandler(777, async () => { called.push(n); return false })
        await write(t, '\x1b]777;a;b\x07')
        const id = { intermediates: '$', final: 'q' }
        t.parser.registerDcsHandler(id, async () => { called.push('old'); return true })
        t.parser.registerDcsHandler(id, () => new Promise(resolve => setTimeout(() => {
            called.push('new'); resolve(false)
        })))
        await write(t, '\x1bP$qm\x1b\\')
        return called
    }
    assert.deepEqual(await probe(Local), await probe(xterm.Terminal))
})

test('printing cannot revive a link whose last marker scrolled away, but OSC can reopen it', async () => {
    async function probe(Terminal, id, read) {
        const t = new Terminal({ allowProposedApi: true, cols: 20, rows: 5, scrollback: 7 })
        const open = `\x1b]8;${id};a\x07`
        await write(t, open + '\r\n'.repeat(2000))
        const lines = () => t.markers.map(m => m.line)
        const before = read && lines()
        await write(t, 'after\r\n\x1b[A up')
        const after = lines()
        await write(t, open + 'new')
        return [before, after, lines()]
    }
    for (const id of ['', 'id=x']) for (const read of [true, false]) {
        assert.deepEqual(await probe(Local, id, read), await probe(xterm.Terminal, id, read))
    }
})

test('the deferred link list grows with retained history', async () => {
    const t = new Local({ allowProposedApi: true, cols: 2, rows: 2, scrollback: 100000 })
    await write(t, '\x1b]8;;a\x07x\x1b]8;;\x07\r\n'.repeat(100000))
    assert.equal(t.markers.length, 100000)
    assert.equal(t.markers[0].line, 0)
    assert.equal(t.markers.at(-1).line, 99999)
})

test('terminal replay reads private cursor, input and mouse modes while tracking buffer trims', () => {
    function probe(Terminal) {
        const t = new Terminal({ allowProposedApi: true, rows: 2, scrollback: 1 })
        const c = t._core, state = c.coreService, trims = [], seen = []
        const lines = c._bufferService.buffer.lines
        const sub = lines.onTrim(n => trims.push(n))
        for (const text of ['\r\n'.repeat(5), '\x1b[?25l\x1b[?1006h\x1b[3 q', '\x1b[?1;2004;1016h\x1b[6 q',
            '\x1b[?1049h\n\n\n', '\x1b[?1049l', '\x1bc', '\x1b[!p']) {
            c._writeBuffer.writeSync(text)
            const m = state.decPrivateModes
            seen.push([state.isCursorHidden, c._inputHandler._coreService === state, c.coreMouseService.activeEncoding,
                m.cursorStyle, m.cursorBlink, m.applicationCursorKeys, m.bracketedPasteMode,
                lines === c._bufferService.buffer.lines, c.optionsService.rawOptions.scrollback])
        }
        sub.dispose()
        return [trims, seen]
    }
    assert.deepEqual(probe(Local), probe(xterm.Terminal))
})

test('constructor options include inherited keys and disposal releases host references before addons', () => {
    function probe(Terminal) {
        const options = Object.create({ rows: 33, linkHandler: {}, documentOverride: {} })
        Object.defineProperty(options, 'unknown', { enumerable: true, get() { throw Error('must not read') } })
        const t = new Terminal(options), seen = []
        for (const name of ['first', 'second']) t.loadAddon({
            activate(term) { seen.push([name, term === t]) },
            dispose() { seen.push([name, t.options.linkHandler, t.options.documentOverride]) }
        })
        t.dispose()
        t.dispose()
        return [Terminal.length, new Terminal(null).cols, t.rows, seen]
    }
    assert.deepEqual(probe(Local), probe(xterm.Terminal))
})

test('wrong public arguments fail with the same type and message', () => {
    function probe(Terminal) {
        const t = new Terminal({ allowProposedApi: true }), seen = []
        for (const method of ['resize', 'registerMarker', 'scrollLines', 'scrollPages', 'scrollToLine', 'loadAddon']) {
            try { t[method]({}, 1) } catch (error) { seen.push([method, error.constructor, error.message]) }
        }
        try { t.dispose() } catch (error) { seen.push(['dispose', error.constructor, error.message]) }
        return seen
    }
    assert.deepEqual(probe(Local), probe(xterm.Terminal))
})
