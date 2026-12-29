import assert from 'node:assert/strict'
import test from 'node:test'
import xterm from '@xterm/headless'
import { Terminal } from 'headless'

test('string and byte decoders retain separate partial characters across writes', async () => {
    async function screen(Term) {
        const term = new Term({ allowProposedApi: true })
        for (const part of ['a\ud800', [0xe2], 'B\udc00', [0x82, 0xac, 0xed, 0xa0, 0x80, 255], '\ufeffC',
            [0xc2], [0x9d], '2;title', [0xc2], [0x9c], '\u009b3CX']) {
            await new Promise(done => term.write(typeof part === 'string' ? part : Uint8Array.from(part), done))
        }
        const text = term.buffer.active.getLine(0).translateToString(true)
        term.dispose()
        return text
    }
    assert.equal(await screen(Terminal), await screen(xterm.Terminal))
})

test('a high surrogate at the end of a slice waits for the next write', async () => {
    const term = new Terminal({ allowProposedApi: true })
    const text = 'a long string with an emoji 👩'
    await new Promise(done => term.write(text.slice(0, -1), done))
    assert.equal(term.buffer.active.cursorX, text.length - 2)
    await new Promise(done => term.write(text.slice(-1), done))
    assert.equal(term.buffer.active.getLine(0).translateToString(true), text)
    term.dispose()
})
