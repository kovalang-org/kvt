// Adapted from xterm.js test/playwright/Parser.test.ts. Copyright (c) 2019 The xterm.js authors. MIT.
import { test } from 'node:test'
import assert from 'node:assert/strict'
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
