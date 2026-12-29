// Adapted from xterm.js test/playwright/Parser.test.ts. Copyright (c) 2019 The xterm.js authors. MIT.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import xterm from '@xterm/headless'
import { Terminal } from '../dist/headless.mjs'

const make = () => new Terminal({ allowProposedApi: true })
const write = (t, data) => new Promise(resolve => t.write(data, resolve))
const sequences = [
    ['Esc', { intermediates: '(', final: 'Z' }, '\x1b(Z', []],
    ['Csi', { intermediates: '+', final: 'Z' }, '\x1b[1;2+Z', [[1, 2]]],
    ['Dcs', { intermediates: '+', final: 'q' }, '\x1bP1;2+qsome data\x1b\\', ['some data', [1, 2]]],
    ['Osc', 666, '\x1b]666;some data\x07', ['some data']]
]
for (const [kind, id, sequence, args] of sequences) {
    test(`async ${kind}: last registered first, false continues at the same sequence`, async () => {
        const t = make(), calls = []
        const add = f => t.parser[`register${kind}Handler`](id, f)
        add((...data) => { calls.push(['A', ...data]); return false })
        add(async (...data) => { await Promise.resolve(); calls.push(['B', ...data]); return false })
        add((...data) => { calls.push(['C', ...data]); return false })
        await write(t, sequence)
        assert.deepEqual(calls, ['C', 'B', 'A'].map(name => [name, ...args]))
    })
}

// The public cases of EscapeSequenceParser.test.ts and InputHandler.test.ts (xterm.js, MIT).
const line = (t, y = 0) => t.buffer.active.getLine(y).translateToString(true)

for (const [kind, id, sequence, args] of sequences) {
    test(`${kind}: handled sequences stop bubbling; dispose is idempotent and live`, async () => {
        const t = make(), calls = []
        const add = f => t.parser[`register${kind}Handler`](id, f)
        const a = add((...data) => { calls.push(['A', ...data]); return false })
        const b = add(async (...data) => { b.dispose(); calls.push(['B', ...data]); return true })
        const c = add((...data) => { calls.push(['C', ...data]); return false })
        await write(t, sequence.repeat(2))
        b.dispose()
        c.dispose()
        c.dispose()
        await write(t, sequence)
        a.dispose()
        await write(t, sequence)
        assert.deepEqual(calls, ['C', 'B', 'C', 'A', 'A'].map(name => [name, ...args]))
    })
}

test('CSI uses JS arrays, separating subparameters and preserving missing numbers', async () => {
    const t = make(), calls = []
    t.parser.registerCsiHandler({ final: 'm' }, p => { calls.push(p); return false })
    t.parser.registerCsiHandler({ final: 'm' }, p => { p.length = 0; return false })
    await write(t, '\x1b[38;5;123mparams\x1b[38:2::50:100:150msubparams\x1b[m')
    assert.deepEqual(calls, [[38, 5, 123], [38, [2, -1, 50, 100, 150]], [0]])
    calls.length = 0
    await write(t, `\x1b[${'1;'.repeat(33)}m\x1b[9${':5'.repeat(33)};2147483648;65536m`)
    assert.deepEqual(calls, [Array(32).fill(1), [9, Array(32).fill(5), 2147483647, 65536]])
})

test('async CUP with CPR check, and suppress the built-in on true', async () => {
    const t = make(), cup = [], cpr = []
    t.parser.registerCsiHandler({ final: 'H' }, async p => { cup.push(p); return false })
    t.onData(data => cpr.push(data.slice(2, -1).split(';').map(Number)))
    await write(t, 'aaa\x1b[3;4H\x1b[6nbbb\x1b[6;8H\x1b[6n')
    assert.deepEqual(cup, [[3, 4], [6, 8]])
    assert.deepEqual(cpr, cup)
    t.parser.registerCsiHandler({ final: 'H' }, async () => true)
    await write(t, '\x1b[H!')
    assert.equal(line(t, 5), '       !')
})

test('async OSC and DCS see the screen before the suffix', async () => {
    const t = make(), seen = []
    const during = async (...args) => {
        await Promise.resolve()
        seen.push([line(t), line(t, 1), ...args])
        return true
    }
    t.parser.registerOscHandler(1000, during)
    t.parser.registerDcsHandler({ final: 'a' }, during)
    await write(t, 'hello world!\r\n\x1b]1000;some data\x07\x1bP1;2asome data\x1b\\second line')
    assert.deepEqual(seen, [['hello world!', '', 'some data'], ['hello world!', '', 'some data', [1, 2]]])
    assert.equal(line(t, 1), 'second line')
})

test('a pending handler holds up the write, its callback, later writes and recursive writes', async () => {
    const t = make(), seen = []
    const entered = Promise.withResolvers(), release = Promise.withResolvers(), drained = Promise.withResolvers()
    t.parser.registerEscHandler({ final: 'E' }, () => {
        t.write('D', () => { seen.push(line(t)); drained.resolve() })
        entered.resolve()
        return release.promise
    })
    t.write('A\x1bEB', () => seen.push(line(t)))
    t.write('C', () => seen.push(line(t)))
    await entered.promise
    assert.equal(line(t), 'A')
    assert.deepEqual(seen, [])
    release.resolve(true)
    await drained.promise
    assert.deepEqual(seen, ['AB', 'ABC', 'ABCD'])
})

test('ESC, CSI and DCS identifiers include up to two intermediates and one prefix', async () => {
    const t = make(), expected = [], seen = [], all = []
    let text = ''
    for (const kind of ['Esc', 'Csi', 'Dcs']) {
        for (const prefix of kind === 'Esc' ? [''] : ['', '?']) {
            for (const intermediates of ['', '!', '!!']) {
                const id = { prefix, intermediates, final: 'z' }
                all.push(t.parser[`register${kind}Handler`](id, (...args) => {
                    seen.push([kind, id, ...args]); return true
                }))
                text += { Esc: '\x1b', Csi: '\x1b[', Dcs: '\x1bP' }[kind] + prefix +
                    (kind === 'Esc' ? '' : '1;') + intermediates + 'z' + (kind === 'Dcs' ? 'AB\x1b\\' : '')
                expected.push([kind, id, ...{ Esc: [], Csi: [[1, 0]], Dcs: ['AB', [1, 0]] }[kind]])
            }
        }
    }
    await write(t, text)
    for (const handle of all) handle.dispose()
    await write(t, text)
    assert.deepEqual(seen, expected)
})

test('function identifier byte ranges', () => {
    const p = make().parser
    for (const kind of ['Csi', 'Dcs', 'Esc']) {
        const add = id => p[`register${kind}Handler`](id, () => true).dispose()
        const low = kind === 'Esc' ? 48 : 64
        for (let i = low; i <= 126; i++) add({ final: String.fromCharCode(i) })
        for (const final of [String.fromCharCode(low - 1), '\x7f']) {
            assert.throws(() => add({ final }), { message: `final must be in range ${low} .. 126` })
        }
        for (let i = 32; i <= 47; i++) add({ final: 'z', intermediates: String.fromCharCode(i).repeat(2) })
        for (const prefix of '<=>?') add({ final: 'z', prefix })
        for (const prefix of [';', '@', '??']) assert.throws(() => add({ final: 'z', prefix }), /prefix/)
        for (const intermediates of ['\x1f', '0', '!!!']) assert.throws(() => add({ final: 'z', intermediates }), /intermediate/)
        assert.throws(() => add({ final: 'zz' }), /single byte/)
    }
})

for (const split of [false, true]) {
    test(`mixed hooks, C1, CAN and SUB, ${split ? 'byte by byte' : 'whole'}`, async () => {
        const t = make(), seen = []
        const hook = name => async (...args) => { seen.push([name, ...args]); return true }
        t.parser.registerCsiHandler({ final: 'm' }, hook('SGR'))
        t.parser.registerEscHandler({ intermediates: '%', final: 'G' }, hook('ESC %G'))
        t.parser.registerEscHandler({ final: 'E' }, hook('ESC E'))
        t.parser.registerDcsHandler({ intermediates: '+$', final: 'a' }, hook('DCS'))
        t.parser.registerOscHandler(1, hook('OSC'))
        const text = '\x1b[1;31mhello \x1b%Gwor\x1bEld!\x9bm\r\n$>' +
            '\x901;2::55;3+$aäbc;däe\x9c\x9d1;foo=bar🦊\x9cFIN' +
            '\x1bP+$aabort\x18\x1b]1;abort\x1a\x901+$aabort\x1a\x9d1;abort\x18'
        if (split) for (const byte of new TextEncoder().encode(text)) t.write(Uint8Array.of(byte))
        await write(t, split ? '' : text)
        assert.deepEqual(seen, [['SGR', [1, 31]], ['ESC %G'], ['ESC E'], ['SGR', [0]],
            ['DCS', 'äbc;däe', [1, 2, [-1, 55], 3]], ['OSC', 'foo=bar🦊']])
        assert.equal(line(t), 'hello world!')
        assert.equal(line(t, 1), '$>FIN')
    })
}

test('window manipulation permissions apply before custom CSI t callbacks', async () => {
    const t = make(), seen = []
    t.parser.registerCsiHandler({ final: 't' }, p => { seen.push(p); return true })
    await write(t, '\x1b[8;10;20t')
    t.options.windowOptions = { setWinSizeChars: true, setWinLines: true }
    await write(t, '\x1b[8;10;20t\x1b[1t\x1b[25t')
    assert.deepEqual(seen, [[8, 10, 20], [25]])
})

test('payload limits count UTF-16 units, not UTF-8 bytes or code points', async () => {
    const t = make(), seen = []
    t.parser.registerOscHandler(7, data => { seen.push(data.length); return true })
    t.parser.registerDcsHandler({ final: 'z' }, data => { seen.push(data.length); return true })
    const chunk = 'x'.repeat(999_999)
    for (const start of ['\x1b]7;', '\x1bPz']) {
        for (const extra of ['', '!']) {
            t.write(start)
            for (let i = 0; i < 10; i++) t.write(chunk)
            await write(t, '🦊'.repeat(5) + extra + '\x1b\\')
        }
    }
    assert.deepEqual(seen, [10_000_000, 10_000_000])
})

test('a throw stops input; rejection reports once, falls through and clears the watchdog', async () => {
    // Exercise actual uncaught exceptions in a child, not the test runner process.
    const { execFileSync } = await import('node:child_process')
    const run = mode => JSON.parse(execFileSync(process.execPath, ['-e', `
        const { Terminal } = require(${JSON.stringify(new URL('../dist/headless.cjs', import.meta.url).pathname)})
        const t = new Terminal({ allowProposedApi: true }), calls = []
        process.on('uncaughtException', (err, origin) => calls.push(origin, err.message))
        process.on('unhandledRejection', () => calls.push('duplicate'))
        t.parser.registerCsiHandler({ final: 'z' }, () => { calls.push('fallback'); return true })
        t.parser.registerCsiHandler({ final: 'z' }, () => {
            const error = new Error('broken')
            if (process.argv[1] === 'throw') throw error
            return Promise.reject(error)
        })
        t.write('A\\x1b[zB', () => calls.push('done'))
        process.on('beforeExit', () => console.log(JSON.stringify([...calls, t.buffer.active.getLine(0).translateToString(true)])))
    `, mode], { encoding: 'utf8', timeout: 4000 }))
    assert.deepEqual(run('throw'), ['uncaughtException', 'broken', 'A'])
    assert.deepEqual(run('reject'), ['uncaughtException', 'broken', 'fallback', 'done', 'AB'])
})

test('OSC keeps DEL, DCS retains embedded controls, ST starts a new ESC sequence', async () => {
    const t = make(), seen = []
    t.parser.registerEscHandler({ final: '\\' }, () => { seen.push('ST'); return false })
    t.parser.registerOscHandler(7, data => { seen.push(data); return true })
    t.parser.registerDcsHandler({ final: 'z' }, (data, p) => { seen.push(data, p); return true })
    await write(t, '\x1bP0:1z\x7fabc\x7f\x00\x07\r\n\x1b\\\x1b]7;a\x7f\x00b\x07\x1bP1+qignore\x1b\\')
    assert.deepEqual(seen, ['abc\x7f\x00\x07\r\n', [0], 'ST', 'a\x7fb', 'ST'])
})

test('C1 after a nonmatching CSI starts fresh parameters', async () => {
    const t = make(), seen = []
    t.parser.registerCsiHandler({ final: 'z' }, params => { seen.push(params); return true })
    await write(t, '\x1b[?45;1h\x9b12z\x1b[45m\x9b3z')
    assert.deepEqual(seen, [[12], [3]])
})

test('plain and observed SGR agree at number and parameter limits', async () => {
    for (const observe of [false, true]) {
        const t = make()
        if (observe) t.parser.registerCsiHandler({ final: 'm' }, () => false)
        const inputs = ['4294967297', ';', '0;', '4:3', '1;'.repeat(32) + '0']
        await write(t, inputs.map(p => `\x1b[0m\x1b[${p}mX`).join(''))
        const row = t.buffer.active.getLine(0)
        assert.deepEqual(inputs.map((_, i) => !!row.getCell(i).isBold()), [false, false, false, false, true])
        assert.ok(row.getCell(3).isUnderline())
    }
})

for (const Term of [xterm.Terminal, Terminal]) {
    const name = Term === Terminal ? 'kvt' : 'xterm.js'
    test(`${name}: disposal drops parser handlers but not queued write callbacks`, async () => {
        for (const bell of [false, true]) {
            const t = new Term({ allowProposedApi: true }), calls = []
            t.parser.registerOscHandler(77, s => { calls.push(s); return true })
            t.onBell(() => t.dispose())
            const pending = write(t, (bell ? '\x07' : '') + '\x1b]77;abc\x07')
            if (!bell) t.dispose()
            await pending
            assert.deepEqual(calls, [])
        }
    })

    test(`${name}: disposal while paused drops only the payload handler list`, async () => {
        for (const [kind, id, sequence] of sequences) {
            const t = new Term({ allowProposedApi: true, logLevel: 'off' }), calls = []
            const add = f => t.parser[`register${kind}Handler`](id, f)
            add(() => { calls.push('older'); return true })
            add(async () => { calls.push('first'); return false })
            t.input('a')
            const pending = write(t, sequence)
            t.dispose()
            await pending
            assert.deepEqual(calls, kind === 'Osc' || kind === 'Dcs' ? ['first'] : ['first', 'older'], kind)
        }
    })

    test(`${name}: async handlers resume writes after input on the same microtask as xterm.js`, async ctx => {
        // Keep the scheduler inside its 12 ms slice even on a busy machine.
        ctx.mock.method(performance, 'now', () => 1)
        for (const [kind, id, sequence, event] of [
            ['Esc', { final: 'D' }, '\x1bD', 1],
            ['Csi', { final: 'n' }, '\x1b[6n', '\x1b[2;1R'],
            ['Dcs', { intermediates: '$', final: 'q' }, '\x1bP$qm\x1b\\', '\x1bP1$r0m\x1b\\'],
            ['Osc', 2, '\x1b]2;title\x07', 'title']
        ]) {
            for (const handled of [true, false]) {
                const t = new Term({ rows: 2, allowProposedApi: true, logLevel: 'off' }), seen = []
                await write(t, '\n')
                t.parser[`register${kind}Handler`](id, async () => handled)
                t.input('a')
                t.input('b')
                for (const key of ['onScroll', 'onLineFeed', 'onCursorMove', 'onData', 'onBell', 'onTitleChange', 'onWriteParsed']) {
                    t[key](value => seen.push(value ?? key))
                }
                t.write(sequence, () => seen.push('first'))
                t.write('X\x07', () => seen.push('second'))
                t.write('\n', () => seen.push('third'))
                await Promise.resolve()
                if (kind === 'Osc' || kind === 'Dcs') await Promise.resolve()
                assert.deepEqual(seen, [], kind)
                await Promise.resolve()
                const expected = handled ? [] : [event]
                expected.push('first', 'onBell', 'onCursorMove', 'second',
                    !handled && kind === 'Esc' ? 2 : 1, 'onLineFeed', 'third', 'onWriteParsed')
                assert.deepEqual(seen, expected, kind)
                t.dispose()
            }
        }
    })

    test(`${name}: a slow parser handler yields before fallback, suffix and callback`, async () => {
        const t = new Term({ allowProposedApi: true, logLevel: 'off' }), calls = []
        t.parser.registerCsiHandler({ final: 'z' }, () => { calls.push('older'); return true })
        t.parser.registerCsiHandler({ final: 'z' }, async ([n]) => {
            await new Promise(resolve => setTimeout(resolve, 20))
            // Race the resume on its own queue, not across two event-loop phases.
            const schedule = Term === Terminal ? setImmediate : setTimeout
            schedule(() => calls.push(line(t)))
            return n === 1
        })
        await write(t, 'a\x1b[1zb\x1b[2zc')
        assert.deepEqual(calls, ['a', 'ab', 'older'])
        assert.equal(line(t), 'abc')
        t.dispose()
    })
}

for (const Term of [xterm.Terminal, Terminal]) {
    const name = Term === Terminal ? 'kvt' : 'xterm.js'
    test(`${name}: DCS drops DEL at the start of a new data run`, async () => {
        const t = new Term({ allowProposedApi: true }), seen = []
        t.parser.registerDcsHandler({ final: 'q' }, s => { seen.push(s); return true })
        await write(t, '\x1bPqabc')
        await write(t, '\x7f\x7fd\x7fe\x1b\\')
        assert.deepEqual(seen, ['abcd\x7fe'])
        t.dispose()
    })
    test(`${name}: OSC and DCS drop malformed bytes but preserve literal surrogates and U+FFFD`, async () => {
        const t = new Term({ allowProposedApi: true }), seen = []
        const hook = s => { seen.push(s); return true }
        t.parser.registerOscHandler(77, hook)
        t.parser.registerDcsHandler({ final: 'q' }, hook)
        for (const start of ['\x1b]77;', '\x1bPq']) {
            t.write(start)
            t.write(Uint8Array.of(255, 97, 0xe2))
            t.write(Uint8Array.of(0x82, 98, 0xed, 0xa0))
            t.write(Uint8Array.of(0x80, 0xef, 0xbf, 0xbd))
            t.write('\ud800a\udc00\ufeff')
            await write(t, '🦊\x1b\\')
        }
        assert.deepEqual(seen, Array(2).fill('ab\ufffd\ud800a\udc00🦊'))
        t.dispose()
    })
}

for (const Term of [xterm.Terminal, Terminal]) {
    const name = Term === Terminal ? 'kvt' : 'xterm.js'
    for (const [kind, id, before, after, full, late] of [
        ['Esc', { intermediates: '(', final: 'Z' }, '\x1b(', 'Z', [], []],
        ['Csi', { prefix: '?', final: 'z' }, '\x1b[?42:1:;2', '3z', [[42, [1, -1], 23]], [[42, [1, -1], 23]]],
        ['Osc', 77, '\x1b]77;ab', 'cd\x07', ['abcd'], ['cd']],
        ['Dcs', { final: 'q' }, '\x1bP42qab', 'cd\x1b\\', ['abcd', [42]], ['cd', [0]]]
    ]) {
        test(`${name}: register and dispose ${kind} handlers midway through a sequence`, async () => {
            for (const action of ['first', 'add', 'remove', 'replace', 'empty']) {
                const t = new Term({ allowProposedApi: true }), calls = []
                const add = () => t.parser[`register${kind}Handler`](id, (...args) => { calls.push(args); return false })
                const first = action === 'first' ? undefined : add()
                if (action === 'empty') first.dispose()
                await write(t, before)
                if (action === 'remove' || action === 'replace') first.dispose()
                if (action !== 'remove') add()
                await write(t, after)
                const absent = action === 'first' && (kind === 'Osc' || kind === 'Dcs')
                assert.deepEqual(calls, action === 'remove' || absent ? [] : action === 'add' ? [late, full] : [late], action)
                calls.length = 0
                await write(t, before + after)
                assert.deepEqual(calls, action === 'remove' ? [] : action === 'add' ? [full, full] : [full], action)
                t.dispose()
            }
        })
    }
    test(`${name}: built-in OSC lists are live; DCS before its final has no list yet`, async () => {
        const t = new Term({ allowProposedApi: true }), calls = []
        await write(t, '\x1b]2;🦊')
        t.parser.registerOscHandler(2, s => { calls.push(s); return true })
        await write(t, 'tail\x07\x1bP42')
        t.parser.registerDcsHandler({ final: 'q' }, (s, p) => { calls.push(s, p); return true })
        await write(t, 'qall\x1b\\')
        assert.deepEqual(calls, ['tail', 'all', [42]])
        t.dispose()
    })
}

for (const Term of [xterm.Terminal, Terminal]) {
    const name = Term === Terminal ? 'kvt' : 'xterm.js'
    test(`${name}: a non-ASCII printable ends SOS, PM or APC without swallowing the suffix`, async () => {
        for (const watched of [false, true]) {
            const t = new Term({ allowProposedApi: true, logLevel: 'off' })
            if (watched) t.parser.registerOscHandler(77, () => true)
            t.write('\x1b_abcédef\x1b\\\x1b^abc🦊xyz\x1bX')
            for (const byte of new TextEncoder().encode('abc你ABC')) t.write(Uint8Array.of(byte))
            await write(t, '\x1b_abc\ufeffskip\x1b\\!')
            assert.equal(line(t), 'defxyzABC!')
            t.dispose()
        }
    })
    test(`${name}: title notifications and parser payloads use the same decoder`, async () => {
        const t = new Term({ allowProposedApi: true }), titles = []
        t.onTitleChange(s => titles.push(s))
        t.write(Uint8Array.of(27, 93, 50, 59, 255, 7))
        await write(t, '\x1b]2;\ud800a\x07')
        assert.deepEqual(titles, ['', '\ud800a'])
        t.dispose()
    })
}

for (const Term of [xterm.Terminal, Terminal]) {
    const name = Term === Terminal ? 'kvt' : 'xterm.js'
    test(`${name}: after disposal input no longer makes the next write synchronous`, async () => {
        const t = new Term({ allowProposedApi: true }), calls = []
        t.dispose()
        t.parser.registerCsiHandler({ prefix: '?', final: 'h' }, p => { calls.push(p); return true })
        t.input('a')
        const pending = write(t, '\x1b[?2004h')
        assert.deepEqual(calls, [])
        await pending
        assert.deepEqual(calls, [[2004]])
    })
}

test('large OSC numbers do not alias the low 32 bits or each other', async () => {
    async function probe(Terminal) {
        const t = new Terminal({ allowProposedApi: true }), calls = []
        const hooks = [2, 2 ** 32 + 2, 2 ** 33 + 2].map(id => t.parser.registerOscHandler(id, data => {
            calls.push([id, data]); return true
        }))
        const text = '\x1b]4294967298;a;b\x07\x1b]2;c\x07\x1b]8589934594;d\x07'
        await write(t, text)
        hooks[1].dispose()
        await write(t, text)
        return calls
    }
    assert.deepEqual(await probe(Terminal), await probe(xterm.Terminal))
})
