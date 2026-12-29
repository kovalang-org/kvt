// node --expose-gc test/robust/gc.mjs   or   bun test/robust/gc.mjs
import assert from 'node:assert/strict'
import { Terminal } from '../../dist/headless.mjs'

// Count the actual wasm memories, not just the (small) JS wrappers. RSS includes
// reusable memory and the runtime's compiler and heap, so record it separately.
const memories = []
WebAssembly.Instance = class extends WebAssembly.Instance {
    constructor(...args) {
        super(...args)
        memories.push(new WeakRef(this.exports.memory))
    }
}
const collect = globalThis.gc ?? (() => Bun.gc(true))
const count = Number(process.argv[2] ?? 10000)
for (let i = 1; i <= count; i++) {
    new Terminal()
    // A WeakRef itself protects its target until the end of this turn. Let the
    // runtime collect normally between samples.
    if (i % 10 === 0) await new Promise(resolve => setImmediate(resolve))
    if (i % 1000 === 0 || i === count) {
        collect()
        await new Promise(resolve => setImmediate(resolve))
        collect()
        const kept = memories.filter(m => m.deref() !== undefined).length
        console.log({ made: i, kept, rss: process.memoryUsage().rss })
        assert.equal(memories.length, i % 1000 || 1000)
        memories.length = 0
        assert.ok(kept <= 1)
    }
}
