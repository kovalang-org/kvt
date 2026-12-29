import assert from 'node:assert/strict'
import test from 'node:test'
import { SerializeAddon } from '@xterm/addon-serialize'
import { Terminal } from 'headless'

test('serialize restores the pen even after an SGR with no following text', async () => {
    const term = new Terminal({ allowProposedApi: true })
    const addon = new SerializeAddon()
    term.loadAddon(addon)
    for (const sgr of ['32', '0', '1;4', '0', '38;2;3;4;5']) {
        await new Promise(done => term.write(`\x1b[${sgr}m`, done))
        const output = addon.serialize({ excludeModes: true })
        assert.equal(output, sgr === '0' ? '' : `\x1b[${sgr}m`)
    }
    term.dispose()
})
