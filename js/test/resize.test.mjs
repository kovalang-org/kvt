import assert from 'node:assert/strict'
import test from 'node:test'
import xterm from '@xterm/headless'
import { SerializeAddon } from '@xterm/addon-serialize'
import { Terminal } from 'headless'
import { run } from '../tools/differential.mjs'

const write = (t, data) => new Promise(done => t.write(data, done))

for (const [name, options, prefix] of [
    ['alternate', {}, '\x1b[?1049h'],
    ['windowsMode', { windowsMode: true }, ''],
    ['old ConPTY', { windowsPty: { backend: 'conpty', buildNumber: 19041 } }, '']
]) {
    test(`${name}: hidden cells stay readable and serializable`, async () => {
        async function read(Type) {
            const t = new Type({ ...options, cols: 20, rows: 3, allowProposedApi: true })
            const addon = new SerializeAddon()
            t.loadAddon(addon)
            await write(t, prefix + 'hello wide world\r\n1234567漢\x1b[32mé!')
            const result = []
            for (const width of [8, 20]) {
                t.resize(width, 3)
                const line = t.buffer.active.getLine(0)
                assert.equal(line.length, 20)
                assert.equal(line.translateToString(true), 'hello wide world')
                assert.equal(line.getCell(19).getChars(), '')
                assert.equal(line.getCell(20), undefined)
                result.push(line.translateToString(false, 8), t.buffer.active.getLine(1).getCell(9).getChars(), addon.serialize())
            }
            t.dispose()
            return result
        }
        assert.deepEqual(await read(Terminal), await read(xterm.Terminal))
    })
    test(`${name}: edit, erase and recycle lines at different widths`, async () => {
        for (const action of ['abc', '\x1b[2K', '\x1b[J', '\x1b[2J', '\x1b[12X', '\x1b[3@', '\x1b[5P',
            '\x1b[4hXXXXX', '\x1b[2L', '\x1b[M', '\x1b[S', '\x1b[T', '\x1b#8', '\x1bc', '\n\n\n\n\n']) {
            const ops = [prefix + '01漢23456789\r\n1234567漢abc', ['resize', 8, 3], '\x1b[H' + action,
                ['resize', 6, 4], ['resize', 10, 4], ['resize', 20, 3]]
            assert.equal(await run({ options: { ...options, cols: 20, rows: 3, scrollback: 1 }, ops }), undefined, action)
        }
    })
}

test('Windows infers wrap at the visible edge, not the retained end', async () => {
    const ops = ['12345678\r\n1234567            X', ['resize', 8, 3], '\x1b[H\n\n']
    assert.equal(await run({ options: { cols: 20, rows: 3, windowsMode: true }, ops }), undefined)
})
