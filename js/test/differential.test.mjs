import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generate, lostText, reduce, run } from '../tools/differential.mjs'

test('seeded ASCII screens on an 80x24 terminal agree with xterm.js', async () => {
    for (let seed = 1; seed <= 8; seed++) {
        const { ops } = generate('ascii', seed)
        assert.equal(await run({ options: { cols: 80, rows: 24 }, ops }), undefined, `seed ${seed}`)
    }
})

test('count only the xterm.js zero-payload UTF-8 cut as lost text', async () => {
    for (const text of ['—', '。', '🀀']) {
        const bytes = Buffer.from(text)
        const ops = [bytes.subarray(0, -1), bytes.subarray(-1)]
        assert.deepEqual((await lostText({ options: {}, ops: [...ops, ...ops] }))?.ops, ops)
    }
    const bytes = Buffer.from('—')
    assert.equal(await lostText({ options: {}, ops: [bytes.slice(0, 1), bytes.slice(1)] }), undefined)
})

test('seeded small screens wrap and retain colors across writes', async () => {
    for (let seed = 1; seed <= 8; seed++) {
        assert.equal(await run(generate('colors', seed)), undefined, `seed ${seed}`)
    }
})

test('reduction keeps an essential byte cut and discards unrelated writes', async () => {
    const ops = ['abc', Buffer.from([97, 226, 128]), Buffer.from([148, 98]), 'tail']
    const small = await reduce({ options: { cols: 10, rows: 2 }, ops }, 'cursorX')
    assert.deepEqual(small.ops, [Buffer.from([226, 128]), Buffer.from([148])])
})

test('retained cells shift back into view after a resize without reflow', async () => {
    const options = { cols: 13, rows: 3 }
    const ops = ['\x1b[?1049h0123456789abc', ['resize', 8, 3], '\x1b[H\x1b[4P', ['resize', 13, 3]]
    assert.equal(await run({ options, ops }), undefined)
})

test('link markers and registered markers have the same order', async () => {
    const accepted = new Set()
    const ops = [['registerMarker'], '\x1b]8;;https://example.org\x07x\x1b]8;;\x07\r\n', ['registerMarker']]
    assert.equal(await run({ options: {}, ops }, { accepted }), undefined)
    assert.deepEqual([...accepted], [])
})

test('a buffer xterm.js breaks is told from a difference', async () => {
    const options = { cols: 80, rows: 24, scrollback: 0 }
    const diff = await run({ options, ops: ['D0123456789\n', ['resize', 5, 3]] })
    assert.equal(diff?.key, 'xterm.js breaks its buffer')
    assert.equal(diff.field, 'baseY')
})

test('leading marks cross the wrap boundary and report the extra column', async () => {
    const options = { cols: 5, rows: 3 }
    for (const ops of [['12345\x1b[0m', '\u0301', '\x1b[6n\x1b[?6n', '\u0301'], ['12345\x1b[0m\u0301\u0301']]) {
        assert.equal(await run({ options, ops }), undefined)
    }
})

test('seeded async handlers and scrolled viewports agree with xterm.js', async () => {
    for (const kind of ['async', 'viewport']) {
        for (let seed = 1; seed <= 8; seed++) assert.equal(await run(generate(kind, seed)), undefined, `${kind} ${seed}`)
    }
})

test('after dispose() queued writes still print but control handlers are gone', async () => {
    const accepted = new Set()
    const ops = [['on', 'onLineFeed', 'none'], ['hook', 0, 'false'], ['post', 'a'], ['dispose'], ['post', 'b\r\n\x1b[1m'], ['settle']]
    assert.equal(await run({ options: {}, ops }, { accepted }), undefined)
    assert.deepEqual([...accepted], [])
})

test('a resize by an onScroll listener is told apart only during a write', async () => {
    const options = { cols: 4, rows: 2 }, accepted = new Set()
    const ops = ['CD x', ['on', 'onScroll', 'resize'], 'aABCDABCD']
    assert.equal(await run({ options, ops }, { accepted }), undefined)
    assert.deepEqual([...accepted], ['resize while printing'])
    const calm = new Set()
    const scrolled = ['a\r\n\n\n', ['on', 'onScroll', 'resize'], ['scrollLines', -1], 'b']
    assert.equal(await run({ options, ops: scrolled }, { accepted: calm }), undefined)
    assert.deepEqual([...calm], [])
})

test('only a dispose() in the middle of a screen switch may leave the text on the other screen', async () => {
    const accepted = new Set()
    const ops = [['hook', 1, 'dispose'], ['post', '\x1b[?1049h'], ['post', 'ABCD'], ['settle']]
    assert.equal(await run({ options: {}, ops }, { accepted }), undefined)
    assert.deepEqual([...accepted], ['disposed while switching screens'])
    const calm = new Set()
    assert.equal(await run({ options: {}, ops: [['dispose'], ...ops.slice(1)] }, { accepted: calm }), undefined)
    assert.deepEqual([...calm], [])
})

test('only a rewrap past the scrollback may leave old text in the last rows', async () => {
    const accepted = new Set(), options = { rows: 4, scrollback: 1 }
    assert.equal(await run({ options, ops: ['\n\n\n156789a0123456789\n\n', ['resize', 4, 4]] }, { accepted }), undefined)
    assert.deepEqual([...accepted], ['wrapped past the scrollback'])
    const roomy = new Set()
    assert.equal(await run({ options: { rows: 4, scrollback: 50 }, ops: ['\n\n\n156789a0123456789\n\n', ['resize', 4, 4]] },
        { accepted: roomy }), undefined)
    assert.deepEqual([...roomy], [])
})

test('markers go in the order in which ED clears the rows', async () => {
    for (const n of [0, 1, 2]) for (const at of ['2;3H', '4;3H', '6;3H']) {
        const ops = ['\n\n\n\n\n', ...[-1, -4, 0, -2, -3].map(y => ['registerMarker', y]), `\x1b[${at}\x1b[${n}J`]
        assert.equal(await run({ options: { cols: 9, rows: 6 }, ops }), undefined, `${n} ${at}`)
    }
})

test('a link that goes on after a resize marks the row it is on then', async () => {
    const ops = ['\x1b]8;;p\x07nABC', ['writeln', 'hi'], 'ABCDa', ['resize', 14, 2], 'y']
    assert.equal(await run({ options: { cols: 4 }, ops }), undefined)
})
