// Turns the module `kova build` writes, which loads its wasm beside itself and takes a promise to,
// into one that holds the wasm and is there at once, as `new Terminal()` has to be.
import fs from 'node:fs'

export function syncModule(folder) {
    let text = fs.readFileSync(`${folder}/app.js`, 'utf8')
    const swap = (from, to) => {
        if (text.split(from).length !== 2) throw new Error(`app.js isn't as this Kova wrote it: ${from}`)
        text = text.replace(from, () => to)
    }
    const cut = (from, to) => {
        const start = text.indexOf(from), end = text.indexOf(to)
        if (start < 0 || end < start) throw new Error(`app.js isn't as this Kova wrote it: ${from}`)
        text = text.slice(0, start) + text.slice(end)
    }
    swap('export async function instantiate() {\n    const $ = await $instance.start();', 'export function instantiate(properties, onPanic) {\n    const $ = $instance.start();\n    $.page.properties = properties;\n    $.onPanic = onPanic;')
    swap('$js2.properties(', '$.properties(')
    swap('const $file = new URL("./app.wasm", import.meta.url);\n', '')
    cut('// The compiled module, for all that this page', '// One program: a module')
    swap('static async start()', 'static start()')
    swap('await WebAssembly.instantiate(await $compile(), {', 'new WebAssembly.Instance($compile(), {')
    // End the instance with the original error. The caller invalidates its cached reads and
    // cancels pending writes here, even when the failed call was not a write.
    swap('console.error(said);', '')
    swap('this.ended = true;\n            throw this.failed(error);',
        'this.ended = this.failed(error);\n            this.onPanic?.(this.ended);\n            throw this.ended;')
    cut('if (this.ended) throw new Error(', '// What it holds just now')
    swap('if (this.running)', 'if (this.ended) throw this.ended;\n        if (this.running)')
    const wasm = fs.readFileSync(`${folder}/app.wasm`).toString('base64')
    return `${text}
const $wasm = "${wasm}";

function $compile() {
    return $module ??= new WebAssembly.Module(
        globalThis.Buffer ? Buffer.from($wasm, "base64") : Uint8Array.from(atob($wasm), (c) => c.charCodeAt(0)));
}
`
}
