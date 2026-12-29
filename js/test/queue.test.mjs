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
