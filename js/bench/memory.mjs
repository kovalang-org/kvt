// What one terminal takes, in KB: `node --expose-gc bench/memory.mjs PACKAGE idle|long`. A process of its own for each,
// since what was freed before would be used again and not show.
//
// It is what the process has more of the machine's memory (RSS), so that it counts JavaScript's heap, its buffers and
// the wasm's memory alike, and no memory that is only reserved. There are enough terminals that what a heap keeps free
// for later, which depends on when its collector ran, counts for little.
import { createRequire } from 'node:module'
import { agentLog, MEMORY } from './log.mjs'

const [name, kind] = process.argv.slice(2)
const { Terminal } = createRequire(import.meta.url)(name)
const count = kind === 'idle' ? 600 : 20
const long = new Uint8Array(agentLog.length * 2)
long.set(agentLog)
long.set(agentLog, agentLog.length)
const list = []
async function open() {
    const t = new Terminal({ cols: 80, rows: 24, scrollback: kind === 'idle' ? 1000 : 10000, allowProposedApi: true })
    await new Promise((done) => t.write(kind === 'idle' ? '$ ' : long, done))
    list.push(t)
}
async function used() {
    for (let i = 0; i < 6; i++) {
        globalThis.gc()
        await new Promise((done) => setTimeout(done, 20))
    }
    return process.memoryUsage().rss
}
// The first ones also pay for the code.
for (let i = 0; i < 3; i++) await open()
const before = await used()
for (let i = 0; i < count; i++) await open()
const after = await used()
console.log(JSON.stringify({ [MEMORY[kind]]: (after - before) / count / 1024 }))
if (list.length === 0) console.log(list)
