import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generate, lostText, run } from '../tools/differential.mjs'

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
        assert.deepEqual((await lostText({ options: {}, ops }))?.ops, ops)
    }
    const bytes = Buffer.from('—')
    assert.equal(await lostText({ options: {}, ops: [bytes.slice(0, 1), bytes.slice(1)] }), undefined)
})

test('seeded small screens wrap and retain colors across writes', async () => {
    for (let seed = 1; seed <= 8; seed++) {
        assert.equal(await run(generate('colors', seed)), undefined, `seed ${seed}`)
    }
})
