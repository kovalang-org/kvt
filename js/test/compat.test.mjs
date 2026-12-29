import { test } from 'node:test'
import assert from 'node:assert/strict'
import xterm from '@xterm/headless'
import { Terminal as Local } from '../dist/headless.mjs'

const write = (terminal, data) => new Promise(done => terminal.write(data, done))

for (const [name, Terminal] of Object.entries({ xterm: xterm.Terminal, local: Local })) {
    test(`${name}: listeners added during delivery wait until the next event`, () => {
        const t = new Terminal()
        let n = 0
        function f() { if (++n < 50) t.onData(f) }
        t.onData(f)
        t.input('1')
        assert.equal(n, 1)
    })

    test(`${name}: removed listeners miss even the current event`, () => {
        const t = new Terminal()
        const calls = []
        t.onData(() => second.dispose())
        const second = t.onData(value => calls.push(value))
        t.input('1')
        assert.deepEqual(calls, [])
    })

    test(`${name}: nested fires finish the current delivery first`, () => {
        const t = new Terminal()
        const calls = []
        t.onData(value => {
            calls.push('a' + value)
            if (value === '1') t.input('2')
        })
        t.onData(value => calls.push('b' + value))
        t.input('1')
        assert.deepEqual(calls, ['a1', 'b1', 'a2', 'b2'])
    })

    test(`${name}: RIS releases a pinned viewport without markers`, async () => {
        const t = new Terminal({ rows: 2, allowProposedApi: true })
        await write(t, '\n\n')
        t.scrollToTop()
        await write(t, '\x1bc\n\n')
        assert.equal(t.buffer.active.viewportY, 1)
    })

    test(`${name}: window queries use the current nested option`, async () => {
        const t = new Terminal({ windowOptions: { getWinSizeChars: true } })
        const replies = []
        t.onData(value => replies.push(value))
        t.options.windowOptions.getWinSizeChars = false
        await write(t, '\x1b[18t')
        assert.deepEqual(replies, [])
        t.options.windowOptions.getWinSizeChars = true
        await write(t, '\x1b[18t')
        assert.deepEqual(replies, ['\x1b[8;24;80t'])
    })
}
