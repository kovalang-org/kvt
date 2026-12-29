// Run once per process so the high water mark is that of just one implementation.
import assert from 'node:assert/strict'
const { Terminal } = (await import(process.argv[2] ?? '@kovalang/kvt-headless')).default
const t = new Terminal({ allowProposedApi: true, cols: 200, rows: 2, scrollback: 100000 })
const text = Array.from({ length: 100001 }, (_, i) => String(i)).join('\r\n')
const start = performance.now()
await new Promise(done => t.write(text, done))
const elapsed = performance.now() - start
const b = t.buffer.active
assert.equal(b.length, 100001)
for (let i = 0; i < b.length; i++) assert.equal(b.getLine(i).translateToString(true), String(i))
console.log({ elapsed, rss: process.memoryUsage().rss, peakKiB: process.resourceUsage().maxRSS })
