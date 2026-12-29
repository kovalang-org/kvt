// After npm run build: node (or bun) test/robust/fuzz.mjs [seconds] [seed]
// Exercise the wasm directly, including one column (xterm.js clamps it to two).
import assert from 'node:assert/strict'
const { instantiate } = await import(process.env.KVT_MODULE ?? '../../kova-out/browser-wasm/release/module.js')
const seconds = Number(process.argv[2] ?? 600)
let seed = Number(process.argv[3] ?? 1)
function pick(n) {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) % n
}
const one = values => values[pick(values.length)]
const number = () => one(['', 0, 1, 2, 32767, 65535, 4294967295, '9'.repeat(100), pick(100)])
const commands = ['\r\n', '\x1bD', '\x1bM', '\x1bE', '\x1b7', '\x1b8', '\x1b#6', '\x1bc', '界', '🇦🇧', '😀', 'e\u0301', 'x', '\t', '\x1b[?1049h', '\x1b[?1049l', '\x1b[?69h', '\x1b[?6h', '\x1b[?7l', '\x1b]8;;url\x07', '\x1b[2J', '\x1b[3J']
function sequence() {
    switch (pick(6)) {
        case 0: return `\x1b[${number()};${number()}${one('Hfrs')}`
        case 1: return `\x1b[${number()}${one('@ABCDEGHIJKLMPSTXZbcdghlmn')}`
        case 2: return `\x1b[38;2;${pick(256)};${pick(256)};${pick(256)}m`
        default: return one(commands)
    }
}
let calls = 0
function run(round) {
    const lib = instantiate()
    const t = lib.open(1, 1, one([0, 1, 100, 10000, 0xffffffff]))
    if (round % 32 === 0) {
        const large = 'z'.repeat(1 << 21)
        for (const prefix of ['\x1b]2;', '\x1bP$q', '\x1b_G']) lib.feed_text(t, prefix + large + '\x1b\\')
        // Test the maximum on each axis separately: widening 100,000 retained
        // lines to 32,767 columns would deliberately exceed the address space.
        for (const [cols, rows] of [[1, 32767], [32767, 1]]) {
            const edge = lib.open(cols, rows, 0)
            lib.feed_text(edge, '\x1b[9999999;9999999H!')
            lib.resize(edge, 1, 1)
            edge.free()
        }
        const deep = lib.open(1, 1, 0xffffffff)
        lib.feed_text(deep, 'a\r\n'.repeat(100000))
        lib.resize(deep, 2, 2)
        deep.free()
    }
    for (let i = 0; i < 256; i++) {
        switch (pick(16)) {
            case 0: lib.resize(t, 1 + pick(150), 1 + pick(48)); break
            case 1: lib.resize(t, 1 + pick(3), 1 + pick(3)); break
            case 2: {
                const [oldest, top] = lib.state(t)
                assert.ok(oldest <= top)
                lib.cells(t, one([oldest, top]), 4)
                break
            }
            case 3: case 4: lib.feed(t, Uint8Array.from({ length: pick(512) }, () => pick(256))); break
            default: lib.feed_text(t, Array.from({ length: 1 + pick(32) }, sequence).join(''))
        }
        calls++
    }
    t.free()
}
const start = Date.now()
let rounds = 0
let report = 0
do {
    const initial = seed >>> 0
    try { run(rounds) } catch (e) {
        console.error({ rounds, initial, calls })
        throw e
    }
    rounds++
    if (Date.now() > report) {
        console.log({ rounds, calls, seconds: (Date.now() - start) / 1000 })
        report = Date.now() + 60000
    }
} while (Date.now() - start < seconds * 1000)
console.log({ rounds, calls, seconds: (Date.now() - start) / 1000 })
