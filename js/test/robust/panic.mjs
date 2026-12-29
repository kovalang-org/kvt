// Lower the module's memory limit for this process only. Exercise real failed
// memory.grow calls, not a mock of how Kova handles them.
import assert from 'node:assert/strict'
import { Terminal } from '@kovalang/kvt-headless'

WebAssembly.Module = class extends WebAssembly.Module {
    constructor(bytes) {
        let at = 8 // magic and version
        while (at < bytes.length && bytes[at] !== 5) {
            at++
            let size = 0
            for (let shift = 0; ; shift += 7) {
                const b = bytes[at++]
                size += (b & 127) * 2 ** shift
                if (b < 128) break
            }
            at += size
        }
        // One memory, with a two-byte minimum and no maximum. Give it 8 MiB.
        assert.deepEqual([...bytes.slice(at, at + 4)], [5, 4, 1, 0])
        super(Buffer.concat([bytes.slice(0, at), Buffer.from([5, 6, 1, 1, bytes[at + 4], bytes[at + 5], 128, 1]), bytes.slice(at + 6)]))
    }
}
const open = () => new Terminal({ allowProposedApi: true })
const live = open()
const write = (t, text) => new Promise(done => t.write(text, done))
const bad = open()
await write(bad, 'ok')
const line = bad.buffer.active.getLine(0)
assert.equal(line.translateToString(true), 'ok')
bad.onBell(() => {})
let called = false
const failed = new Promise(resolve => process.once('uncaughtException', resolve))
bad.write('x'.repeat(8 << 20), () => { called = true })
bad.write('queued', () => { called = true })
const error = await failed
assert.equal(error.name, 'Panic')
for (const call of [() => line.getCell(0), () => bad.buffer.active, () => bad.reset(), () => bad.resize(2, 2), () => bad.write('')]) {
    assert.throws(call, e => e === error)
}
bad.dispose()
const other = open()
assert.throws(() => other.resize(2000, 2000), { name: 'Panic' })
other.dispose()
await write(live, 'alive')
assert.equal(live.buffer.active.getLine(0).translateToString(true), 'alive')
assert.equal(called, false)

// A trap during resume is still an error from processing input, not a rejected
// promise the caller can handle (write doesn't return one).
const asyncTerm = new Terminal({ allowProposedApi: true, scrollback: 20000 })
asyncTerm.parser.registerCsiHandler({ final: 'z' }, async () => true)
const resumed = new Promise(resolve => process.once('uncaughtException', (error, origin) => resolve({ error, origin })))
asyncTerm.write('\x1b[z' + '\n'.repeat(20000))
const failure = await resumed
assert.equal(failure.error.name, 'Panic')
assert.equal(failure.origin, 'uncaughtException')

// A separate synchronous failure while a handler waits has already been thrown.
// Settling the handler must not re-enter the dead module and throw it again.
const paused = open()
let release
paused.parser.registerCsiHandler({ final: 'z' }, () => new Promise(resolve => { release = resolve }))
paused.input('')
paused.write('\x1b[z')
assert.throws(() => paused.resize(2000, 2000), { name: 'Panic' })
release(true)
await write(live, '!')
