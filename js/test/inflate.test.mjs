import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import test from 'node:test'
import { constants, deflateRawSync } from 'node:zlib'
import { buildSync } from 'esbuild'

const code = buildSync({ entryPoints: ['lib/inflate.ts'], format: 'esm', write: false }).outputFiles[0].text
const { inflate } = await import(`data:text/javascript,${encodeURIComponent(code)}`)

test('unpacks what zlib packs', () => {
    const wasm = fs.readFileSync('kova-out/browser-wasm/release/app.wasm')
    const inputs = [Buffer.alloc(0), Buffer.from('a'), Buffer.alloc(100_000, 'ab'), randomBytes(200_000),
        Buffer.concat([wasm, randomBytes(70_000), wasm.subarray(0, 40_000)]), wasm]
    for (const input of inputs) for (const level of [0, 1, 9]) for (const strategy of [constants.Z_DEFAULT_STRATEGY, constants.Z_FIXED, constants.Z_HUFFMAN_ONLY]) {
        const packed = deflateRawSync(input, { level, strategy })
        assert.ok(Buffer.from(inflate(packed, input.length)).equals(input), `${input.length} bytes, level ${level}, strategy ${strategy}`)
    }
})
