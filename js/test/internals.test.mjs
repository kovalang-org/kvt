// The private state that programs read of `_core`, compared with xterm.js 6.0.0's.
import assert from 'node:assert/strict'
import test from 'node:test'
import xterm from '@xterm/headless'
import { Terminal as Local } from '../dist/headless.mjs'

function screen(buffer, cols) {
    const pen = buffer.savedCurAttrData
    return {
        at: [buffer.x, buffer.y, buffer.ybase, buffer.ydisp, buffer.scrollTop, buffer.scrollBottom],
        saved: [buffer.savedX, buffer.savedY, pen.fg, pen.bg],
        tabs: Object.keys(buffer.tabs).filter(x => buffer.tabs[x] && x < cols),
        lines: Array.from({ length: buffer.lines.length }, (_, y) => {
            const line = buffer.lines.get(y)
            return [line.isWrapped, line.translateToString(true)]
        })
    }
}
function state(t) {
    const c = t._core
    return {
        size: [c.cols, c.rows, c._bufferService.cols, c._bufferService.rows, c.options.scrollback],
        normal: screen(c.buffers.normal, c.cols), alt: screen(c.buffers.alt, c.cols),
        active: [c.buffer === c.buffers.active, c.buffers.active === c.buffers.alt, c._bufferService.buffers === c.buffers],
        modes: { ...c.coreService.modes }, dec: { ...c.coreService.decPrivateModes }, hidden: c.coreService.isCursorHidden,
        mouse: [c.coreMouseService.activeProtocol, c.coreMouseService.activeEncoding, c.coreMouseService.areMouseEventsActive],
        scrolling: c._bufferService.isUserScrolling, parser: c._inputHandler._parser.currentState
    }
}
function same(inputs, options) {
    const [ours, theirs] = [Local, xterm.Terminal].map(T => new T({ allowProposedApi: true, cols: 20, rows: 5, scrollback: 6, logLevel: 'off', ...options }))
    inputs.forEach((input, i) => {
        for (const t of [ours, theirs]) {
            if (typeof input === 'string') t._core.writeSync(input)
            else input(t)
        }
        assert.deepEqual(state(ours), state(theirs), `after ${JSON.stringify(inputs.slice(0, i + 1).map(String))}`)
    })
}

test('modes, buffers and saved cursors', () => {
    same(['one\r\ntwo\x1b[1;31m\x1b7', '\x1b[2;4r\x1b[3g\x1b[5G\x1bH', '\x1b[?1049h\x1b[2;3rx', '\x1b[4h\x1b[?6h\x1b[?7l\x1b[?45h\x1b[?66h\x1b[?1004h',
        'a\x1b7', t => t.resize(12, 4), '\x1b[?1049l', t => t.resize(30, 7), '\x1b[?2026h\x1b[?1000h', '\x1b[?1002;1006h', '\x1b[?1003;1016h', '\x1b[?9h',
        '\n'.repeat(20), t => t.scrollLines(-3), 'x\n', t => t.scrollToBottom(), t => t.clear(), '\x1b[!p', '\x1b[?25l\x1bc', t => t.reset()])
})

test('where a sequence was cut', () => {
    for (const part of ['\x1b', '\x1b(', '\x1b[', '\x1b[?', '\x1b[1', '\x1b[1;', '\x1b[1$', '\x1b[1$1', '\x1b]', '\x1b]0;a', '\x1b_', '\x1b_a', '\x1b^', '\x1bX', '\x1bP1$ra', 'é'])
        same([part, '\x18'])
})

test('random output', () => {
    let seed = 7
    const random = n => (seed = Math.imul(seed, 1103515245) + 12345 >>> 0) % 65521 % n
    const parts = ['abc', 'long text that wraps over', '\r\n', '\n\n\n', '\x1b7', '\x1b8', '\x1b[?1049h', '\x1b[?1049l', '\x1b[?47h', '\x1b[?1047l', '\x1b[2;4r', '\x1b[r', '\x1b[H',
        '\x1b[3;7H', '\x1b[1;4;32m', '\x1b[m', '\x1bH', '\x1b[g', '\x1b[3g', '\t', '\x1b[2J', '\x1b[3J', '\x1b[?6h', '\x1b[?6l', '\x1b[?7l', '\x1b[?7h', '\x1b[4h', '\x1b[4l', '\x1bM', '\x1b[2L',
        '\x1b[?1000h', '\x1b[?1003l', '\x1b[?1006h', '\x1b[?1016l', '\x1b[!p', '\x1bc', '\x1b[3 q']
    for (let i = 0; i < 60; i++) same(Array.from({ length: 40 }, () => parts[random(parts.length)]))
})

test('addresses of links', async () => {
    for (const T of [Local, xterm.Terminal]) {
        const t = new T({ allowProposedApi: true }), Cell = t.buffer.active.getNullCell().constructor
        t._core.writeSync('\x1b]8;;http://é/a\x07x\x1b]8;id=1;http://b\x07y\x1b]8;;\x07z')
        const line = t._core.buffer.lines.get(0)
        assert.deepEqual([0, 1, 2].map(x => t._core._oscLinkService.getLinkData(line.loadCell(x, new Cell()).extended.urlId)?.uri),
            ['http://é/a', 'http://b', undefined])
        assert.equal(t._core._oscLinkService.getLinkData(99), undefined)
    }
})

test('mouse events', () => {
    function probe(T, mode) {
        const t = new T({ allowProposedApi: true }), seen = []
        t.onData(d => seen.push(d))
        t.onBinary(d => seen.push('binary ' + d))
        t._core.writeSync(mode)
        for (const col of [0, 5, 79, 80]) for (const button of [0, 2, 3, 4, 8]) for (const action of [0, 1, 2, 32, 32]) for (const ctrl of [false, true]) {
            const e = { col, row: 3, x: col * 8, y: 30, button, action, ctrl, alt: false, shift: button === 0 }
            seen.push([t._core.coreMouseService.triggerMouseEvent(e), e])
        }
        t.options.disableStdin = true
        t._core.coreMouseService.triggerMouseEvent({ col: 1, row: 1, x: 1, y: 1, button: 0, action: 1 })
        return seen
    }
    for (const mode of ['', '\x1b[?9h', '\x1b[?1000h', '\x1b[?1002h', '\x1b[?1003h', '\x1b[?1000;1006h', '\x1b[?1003;1006h', '\x1b[?1003;1016h'])
        assert.deepEqual(probe(Local, mode), probe(xterm.Terminal, mode), JSON.stringify(mode))
    const t = new Local({ cols: 300 })
    t._core.writeSync('\x1b[?1000h')
    assert.equal(t._core.mouseStateService.encodeMouseEvent({ button: 4, action: 0, col: 10, row: 5, x: 80, y: 90 }), '\x1b[M`*%')
    assert.equal(t._core.mouseStateService.encodeMouseEvent({ button: 0, action: 1, col: 250, row: 5, x: 80, y: 90 }), '')
})

test('data that the terminal sends', () => {
    function probe(T) {
        const t = new T(), seen = []
        t.onData(d => seen.push(d))
        t.onBinary(d => seen.push(['binary', d]))
        const send = () => { t._core.coreService.triggerDataEvent('a', true); t._core.coreService.triggerBinaryEvent('\xff') }
        send()
        t.options.disableStdin = true
        send()
        return seen
    }
    assert.deepEqual(probe(Local), probe(xterm.Terminal))
})

test('colour requests', () => {
    function probe(T) {
        const t = new T({ allowProposedApi: true }), seen = []
        t.parser.registerOscHandler(4, data => data === '1;taken')
        const first = t._core._inputHandler.onColor(e => seen.push(e))
        const second = t._core._inputHandler.onColor(e => seen.push(e.length))
        t.parser.registerOscHandler(11, data => { seen.push(data); return data === '#111' })
        const colors = ['#123', '#123456', '#123456789', '#123456789abc', '#12', '#12345', 'rgb:1/2/f', 'rgb:12/34/ff', 'RGB:123/456/FFF', 'rgb:1234/5678/ffff',
            'rgb:1/22/333', '?', '', 'red', '#ggg']
        for (const c of colors) for (const command of [`4;1;${c}`, `4;256;${c};2;${c}`, `4;${c}`, `10;${c}`, `10;${c};${c};#fff;#000`, `11;${c}`, `12;${c};${c}`]) t._core.writeSync(`\x1b]${command}\x07`)
        for (const command of ['4;1;taken', '4;1;#111;2', '4;x;#111;3;#222', '11;#111', '104', '104;', '104;1', '104;1;x;300;2', '110', '111', '112;x']) t._core.writeSync(`\x1b]${command}\x07`)
        first.dispose()
        second.dispose()
        t._core.writeSync('\x1b]10;#fff\x07')
        return seen
    }
    assert.deepEqual(probe(Local), probe(xterm.Terminal))
})

test('names of 6.1 beta', () => {
    const t = new Local(), seen = []
    for (const text of ['', '\x1b[?25l']) {
        t._core.writeSync(text)
        seen.push(t.modes.showCursor)
    }
    assert.deepEqual(seen, [true, false])
    assert.deepEqual(Object.keys(t.modes), Object.keys(new xterm.Terminal().modes))
    assert.equal(t._core.mouseStateService, t._core.coreMouseService)
})

test('kitty keyboard flags, once the host turns them on as in 6.1', () => {
    const t = new Local({ allowProposedApi: true }), seen = [], c = t._core
    t.onData(d => seen.push(d))
    const flags = text => { c.writeSync(text); return c.coreService.kittyKeyboard.flags }
    assert.equal(flags('\x1b[>1u\x1b[?u'), 0)
    c.optionsService.rawOptions.vtExtensions = { kittyKeyboard: true }
    assert.deepEqual(['\x1b[>3u', '\x1b[>7u', '\x1b[<u', '\x1b[=8;2u', '\x1b[=2;3u', '\x1b[?u', '\x1b[?1049h', '\x1b[>5u', '\x1b[?1049l', '\x1b[>4;2m', '\x1b[!p', '\x1b[>1u', '\x1bc'].map(flags),
        [3, 7, 3, 11, 9, 9, 0, 5, 9, 9, 0, 1, 0])
    assert.deepEqual(seen, ['\x1b[?9u'])
    // A long write, which may not be processed until it is read.
    assert.equal(flags('text\r\n'.repeat(5000) + '\x1b[>5u' + 'text\r\n'.repeat(5000)), 5)
})
