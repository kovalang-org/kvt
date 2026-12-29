import assert from 'node:assert/strict'
import test from 'node:test'
import { SerializeAddon } from '@xterm/addon-serialize'
import { Terminal } from '@kovalang/kvt-headless'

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

test('the scroll region read by serialize uses inclusive bounds', async () => {
    const term = new Terminal({ rows: 10 })
    for (const [sequence, top, bottom] of [['', 0, 9], ['2;8', 1, 7], ['', 0, 9]]) {
        await new Promise(done => term.write(`\x1b[${sequence}r`, done))
        assert.equal(term._core.buffer.scrollTop, top)
        assert.equal(term._core.buffer.scrollBottom, bottom)
    }
    term.dispose()
})

test('the pen exposes extended underline attributes before any print', async () => {
    const term = new Terminal()
    await new Promise(done => term.write('\x1b[4:3;58:2::1:2:3m', done))
    const pen = term._core._inputHandler._curAttrData
    assert.equal(pen.getUnderlineStyle(), 3)
    assert.equal(pen.getUnderlineColor(), 0x010203)
    term.dispose()
})
