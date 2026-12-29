import assert from 'node:assert/strict'
import { Terminal } from '@kovalang/kvt-headless'

let memory
WebAssembly.Instance = class extends WebAssembly.Instance {
    constructor(...args) {
        super(...args)
        memory = this.exports.memory
    }
}
const t = new Terminal({ allowProposedApi: true, cols: 20, rows: 3, scrollback: 20 })
const write = text => new Promise(done => t.write(text, done))
const bytes = () => memory.buffer.byteLength
const initial = bytes()
await write('\x1b]2;' + 'a'.repeat(4 << 20) + '\x07')
await write('\x1b]2;short\x07')
const after = bytes()
assert.ok(after > initial)
// Fill and overwrite the same few lines with a different 2083-byte URL, RGB style
// and combined character for every cell. More sweeps must not mean more memory.
let n = 0
async function overwrite() {
    for (let batch = 0; batch < 16; batch++) {
        let text = ''
        for (let j = 0; j < 256; j++, n++) {
            text += `\x1b]8;;${String(n).padStart(2083, 'x')}\x07\x1b[38;2;${n >> 16};${n >> 8 & 255};${n & 255}m`
            text += String.fromCodePoint(0x4e00 + n % 20000, 0x301 + Math.floor(n / 20000))
        }
        await write(text)
    }
}
await overwrite()
await overwrite()
const warm = bytes()
for (let i = 0; i < 4; i++) await overwrite()
const end = bytes()
console.log({ initial, after, warm, end })
assert.equal(t.buffer.active.length, 23)
assert.ok(end >= after)
assert.ok(end <= warm + 1048576)
