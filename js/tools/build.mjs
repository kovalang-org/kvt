import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { build } from 'esbuild'
import { syncModule } from './module.mjs'

const root = new URL('..', import.meta.url).pathname
execFileSync('../tools/kova', ['build', '--release'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] })
const wasm = `${root}kova-out/browser-wasm/release`
// Keep Kova's output intact: an incremental build may reuse it.
const bytes = process.argv.includes('--no-wasm-opt') ? fs.readFileSync(`${wasm}/app.wasm`)
    : execFileSync(process.execPath, [`${root}node_modules/binaryen/bin/wasm-opt`, '-O3',
        '--enable-multivalue', '--enable-simd', '--enable-bulk-memory', '--enable-nontrapping-float-to-int', '--enable-sign-ext',
        `${wasm}/app.wasm`, '-o', '-'], { stdio: ['ignore', 'pipe', 'inherit'] })
fs.writeFileSync(`${wasm}/module.js`, syncModule(wasm, bytes))
fs.writeFileSync(`${wasm}/module.d.ts`,
    fs.readFileSync(`${wasm}/app.d.ts`, 'utf8').replace('instantiate(): Promise<Library>', 'instantiate(properties: (code: number, preceding: number) => number, onPanic: (error: Error) => void, onMemory: (memory: Int32Array) => void, windowFlags: () => number): Library'))
const bundle = (outfile, early) => build({
    entryPoints: [`${root}lib/headless.cts`],
    outfile,
    bundle: true, minify: true, format: 'cjs', target: 'es2022', logLevel: 'warning',
    alias: { '#kvt': `${wasm}/module.js` },
    define: { WAIT_EARLY: String(early) },
})
await bundle(`${root}dist/headless.cjs`, false)
// The tests' inputs are too short to wait for a look, but in this one, which isn't published.
await bundle(`${root}kova-out/early.cjs`, true)
fs.copyFileSync(`${root}lib/headless.mjs`, `${root}dist/headless.mjs`)

// Declare the file's own module, not an ambient module tied to the upstream package name.
const types = fs.readFileSync(`${root}node_modules/@xterm/headless/typings/xterm-headless.d.ts`, 'utf8')
fs.writeFileSync(`${root}dist/headless.d.ts`, types
    .replace("declare module '@xterm/headless' {\n", '').replace(/\n}\s*$/, '\n')
    .replace(/^  /gm, '').replace(/^interface /gm, 'export interface '))
