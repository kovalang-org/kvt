import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generate, run, screen } from '../tools/differential.mjs'

test('seeded ASCII screens on an 80x24 terminal agree with xterm.js', async () => {
    for (let seed = 1; seed <= 8; seed++) {
        const { ops } = generate('ascii', seed)
        assert.equal(await run({ options: { cols: 80, rows: 24 }, ops }, { only: screen }), undefined, `seed ${seed}`)
    }
})
