import assert from 'node:assert/strict'
import test from 'node:test'
import { Terminal } from '@kovalang/kvt-headless'

// On purpose not as xterm.js, which drops a character cut after a byte 0x80: see docs/js.md.
test('a character cut between two byte writes is kept, wherever the cut is', async () => {
    for (const char of ['é', '—', '’', '…', '。', '「', '─', '漢', '😀', '🀀']) {
        const bytes = Buffer.from(`a${char}bc`)
        for (let cut = 1; cut < bytes.length; cut++) {
            const term = new Terminal({ allowProposedApi: true })
            term.write(bytes.subarray(0, cut))
            await new Promise(done => term.write(bytes.subarray(cut), done))
            assert.equal(term.buffer.active.getLine(0).translateToString(true), `a${char}bc`, `${char} cut at ${cut}`)
            term.dispose()
        }
    }
})
