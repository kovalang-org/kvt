import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generate, lostText, pastEdge, pastEdgeReport, reduce, run } from '../tools/differential.mjs'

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

test('only the text xterm.js keeps past a cut edge is accepted', async () => {
    const accepted = new Set(), options = { cols: 13, rows: 3 }
    const ops = ['\x1b[?1049h0123456789abc', ['resize', 8, 3], ['resize', 13, 3]]
    assert.equal(await run({ options, ops }, { accepted }), undefined)
    assert.deepEqual([...accepted], ['uncut'])
    // A shift moves the kept text into the part both show: that is reported.
    assert.equal((await run({ options, ops: [...ops, '\x1b[H\x1b[4P'] }))?.key, 'getChars')
})

test('only the markers of links are accepted', async () => {
    const accepted = new Set()
    const ops = [['registerMarker'], '\x1b]8;;https://example.org\x07x\x1b]8;;\x07\r\n', ['registerMarker']]
    assert.equal(await run({ options: {}, ops }, { accepted }), undefined)
    assert.deepEqual([...accepted], ['link markers'])
})

test('a cursor of xterm.js past the edge is accepted only if ours is at the edge', () => {
    assert.equal(pastEdge(6, 5, 5), true)
    for (const [expected, actual] of [[6, 1], [6, 4], [5, 4], [4, 5]]) assert.equal(pastEdge(expected, actual, 5), false)
    assert.equal(pastEdgeReport('\x1b[1;7R', '\x1b[1;6R', 5), true)
    assert.equal(pastEdgeReport('\x1b[?1;7R', '\x1b[?1;6R', 5), true)
    assert.equal(pastEdgeReport('\x1b[1;7R', '\x1b[2;6R', 5), false)
    assert.equal(pastEdgeReport('\x1b[?1;7R', '\x1b[1;6R', 5), false)
    assert.equal(pastEdgeReport('\x1b[1;7R', '\x1b[1;5R', 5), false)
})

test('a buffer xterm.js breaks is told from a difference', async () => {
    const options = { cols: 80, rows: 24, scrollback: 0 }
    const diff = await run({ options, ops: ['D0123456789\n', ['resize', 5, 3]] })
    assert.equal(diff?.key, 'xterm.js breaks its buffer')
    assert.equal(diff.field, 'baseY')
})

test('the move of a cursor past the edge is accepted, a missing move elsewhere is not', async () => {
    const accepted = new Set(), options = { cols: 5, rows: 3 }
    assert.equal(await run({ options, ops: ['12345\x1b[0m', '\u0301'] }, { accepted }), undefined)
    assert.deepEqual([...accepted], ['cursor past edge'])
    assert.equal((await run({ options, ops: ['12345\x1b[0m\u0301\u0301'] }))?.key, 'cursorX')
})

test('seeded async handlers and scrolled viewports agree with xterm.js', async () => {
    for (const kind of ['async', 'viewport']) {
        for (let seed = 1; seed <= 8; seed++) assert.equal(await run(generate(kind, seed)), undefined, `${kind} ${seed}`)
    }
})

test('after dispose() only calls and errors count', async () => {
    const accepted = new Set()
    const ops = [['on', 'onLineFeed', 'none'], ['hook', 0, 'false'], ['post', 'a'], ['dispose'], ['post', 'b\r\n\x1b[1m'], ['settle']]
    assert.equal(await run({ options: {}, ops }, { accepted }), undefined)
    assert.deepEqual([...accepted], ['after dispose'])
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
