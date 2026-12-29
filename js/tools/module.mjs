// Turns the module `kova build` writes, which loads its wasm beside itself and takes a promise to,
// into one that holds the wasm, packed, and is there at once, as `new Terminal()` has to be.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { deflateRawSync } from 'node:zlib'

const inflate = fileURLToPath(new URL('../lib/inflate.ts', import.meta.url))

export function syncModule(folder, bytes) {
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
    swap('export async function instantiate() {\n    const $ = await $instance.start();', 'export function instantiate(properties, onPanic, onMemory, windowFlags) {\n    const $ = $instance.start();\n    $.page.properties = properties;\n    $.page.windowFlags = windowFlags;\n    $.onPanic = onPanic;\n    if (onMemory) $.onMemory = onMemory;\n    $.remember();')
    swap('$js2.windowFlags(', '$.windowFlags(')
    swap('$js2.properties(', '$.properties(')
    swap('const $file = new URL("./app.wasm", import.meta.url);\n', '')
    cut('// The compiled module, for all that this page', '// One program: a module')
    swap('static async start()', 'static start()')
    swap('await WebAssembly.instantiate(await $compile(), {', 'new WebAssembly.Instance($compile(), {')
    // Seeds of hash tables only. Node before 19 has no global `crypto`, and a bundler must not see an import of it.
    swap('crypto.getRandomValues($.view(Uint8Array, at, count));', `const bytes = $.view(Uint8Array, at, count);
            if (globalThis.crypto?.getRandomValues) crypto.getRandomValues(bytes);
            else for (let i = 0; i < count; i++) bytes[i] = Math.random() * 256;`)
    // End the instance with the original error. The caller invalidates its cached reads and
    // cancels pending writes here, even when the failed call was not a write.
    swap('console.error(said);', '')
    swap('this.ended = true;\n            throw this.failed(error);',
        'this.ended = this.failed(error);\n            this.onPanic?.(this.ended);\n            throw this.ended;')
    cut('if (this.ended) throw new Error(', '// What it holds just now')
    swap('if (this.running)', 'if (this.ended) throw this.ended;\n        if (this.running)')
    // The cells are read where they are (lib/core.ts), so there is always a view of all the memory. The one before is
    // empty once a call has made the memory larger.
    swap('        try {\n            return call();', '        try {\n            const result = call();\n            if (this.memory.length === 0) this.remember();\n            return result;')
    swap('    view(Type, at, count) {', `    memory = new Int32Array(0);
    onMemory = () => {};

    remember() {
        this.memory = new Int32Array(this.wasm.memory.buffer);
        this.onMemory(this.memory);
    }

    view(Type, at, count) {`)
    const wasm = withRoom(bytes)
    return `import { inflate } from ${JSON.stringify(inflate)};
${text}
const $wasm = "${deflateRawSync(wasm, { level: 9 }).toString('base64')}";

function $compile() {
    if ($module) return $module;
    const packed = globalThis.Buffer ? Buffer.from($wasm, "base64") : Uint8Array.from(atob($wasm), (c) => c.charCodeAt(0));
    const zlib = globalThis.process?.getBuiltinModule?.("node:zlib");
    return $module = new WebAssembly.Module(zlib ? zlib.inflateRawSync(packed) : inflate(packed, ${wasm.length}));
}
`
}

// Lets a memory start with the megabyte that Kova's heap adds at its first use. Growing costs a system call in one
// engine; in JavaScriptCore it is a copy into another memory, after which the machine has to back all of it, with the
// four megabytes for the stack that are hardly ever touched.
function withRoom(wasm) {
    const MEMORY = 5, ROOM = 16
    for (let at = 8; at < wasm.length;) {
        const id = wasm[at]
        const [size, start] = number(wasm, at + 1)
        if (id === MEMORY) {
            // One memory, with no maximum: 1, 0, then the pages it starts with.
            const [pages, end] = number(wasm, start + 2)
            if (wasm[start] !== 1 || wasm[start + 1] !== 0 || end !== start + size || pages + ROOM > 0x3fff) break
            const more = pages + ROOM
            const section = [MEMORY, 4, 1, 0, more & 0x7f | 0x80, more >> 7]
            return Buffer.concat([wasm.subarray(0, at), Buffer.from(section), wasm.subarray(end)])
        }
        at = start + size
    }
    throw new Error("app.wasm's memory isn't as this Kova wrote it")
}

// The number at `at`, in LEB128, and where it ends.
function number(bytes, at) {
    let value = 0
    for (let shift = 0; ; shift += 7) {
        const byte = bytes[at++]
        value |= (byte & 0x7f) << shift
        if (byte < 0x80) return [value, at]
    }
}
