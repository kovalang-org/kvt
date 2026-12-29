// Builds the package into dist/: kvt's wasm, then all of it as one file, for `import` and for `require`.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { build } from 'esbuild'
import { syncModule } from './module.mjs'

const root = new URL('..', import.meta.url).pathname
execFileSync('../tools/kova', ['build', '--release'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] })
const wasm = `${root}kova-out/browser-wasm/release`
fs.writeFileSync(`${wasm}/module.js`, syncModule(wasm))
fs.writeFileSync(`${wasm}/module.d.ts`,
    fs.readFileSync(`${wasm}/app.d.ts`, 'utf8').replace('instantiate(): Promise<Library>', 'instantiate(properties: (code: number, preceding: number) => number, onPanic: (error: Error) => void, onMemory: (memory: Int32Array) => void, windowFlags: () => number): Library'))
for (const [format, name] of [['esm', 'mjs'], ['cjs', 'cjs']]) {
    await build({
        entryPoints: [`${root}lib/${format === 'esm' ? 'esm' : 'headless'}.ts`],
        outfile: `${root}dist/headless.${name}`,
        bundle: true, format, target: 'es2022', logLevel: 'warning',
        alias: { '#kvt': `${wasm}/module.js` },
    })
}

// Declare the file's own module, not an ambient module tied to the upstream package name.
const types = fs.readFileSync(`${root}node_modules/@xterm/headless/typings/xterm-headless.d.ts`, 'utf8')
fs.writeFileSync(`${root}dist/headless.d.ts`, types
    .replace("declare module '@xterm/headless' {\n", '').replace(/\n}\s*$/, '\n')
    .replace(/^  /gm, '').replace(/^interface /gm, 'export interface '))
