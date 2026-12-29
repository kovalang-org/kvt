// Runs the measurements on one engine: `node --expose-gc bench/one.mjs PACKAGE`, where PACKAGE is a path or a name
// that has `Terminal`. Only the public API of @xterm/headless is used, the same code for each. Prints JSON.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const [name, folder] = process.argv.slice(2)
const results = {}
const median = (list) => list.sort((a, b) => a - b)[list.length >> 1]
// Runs for at least `ms`, after as long a warm-up, and gives the median of one call in microseconds.
function time(call, ms = 150) {
    for (let end = performance.now() + ms, i = 0; performance.now() < end; i++) call(i)
    const list = []
    for (let end = performance.now() + ms, i = 0; performance.now() < end || list.length < 5; i++) {
        const start = performance.now()
        call(i)
        list.push(performance.now() - start)
    }
    return median(list) * 1000
}
const collect = () => { for (let i = 0; i < 4; i++) globalThis.gc?.() }
const bytes = (text) => new TextEncoder().encode(text)

let start = performance.now()
const { Terminal } = createRequire(import.meta.url)(name)
const make = (scrollback = 1000) => new Terminal({ cols: 80, rows: 24, scrollback, allowProposedApi: true })
const first = make()
await new Promise((done) => first.write('x', done))
results['load, first write (ms)'] = performance.now() - start

const wait = (t, data) => new Promise((done) => t.write(data, done))

// Input like that of a coding agent's terminal: a build log, a diff, a progress line and a redrawn box.
let log = ''
for (let i = 0; i < 4000; i++) {
    log += `\x1b[32m   Compiling\x1b[0m package-${i} v1.${i % 90}.0 (/home/user/src/package-${i})\r\n`
    if (i % 3 === 0) log += `\x1b[31m-    const value${i} = await load(${i})\x1b[39m\r\n\x1b[32m+    const value${i} = load(${i}, { cache: true })\x1b[39m\r\n`
    if (i % 5 === 0) log += `\r\x1b[2K\x1b[38;5;${i % 256}m⠋\x1b[0m Building ${i}/4000 \x1b[1m\x1b[38;2;200;${i % 255};90m████\x1b[0m`
    if (i % 40 === 0) log += '\x1b[3A\x1b[2K│ > working… \x1b[2mesc to stop\x1b[22m │\x1b[3B\r\n'
}
const logBytes = bytes(log)

const shell = 'agent log with shell integration'
const inputs = { 'agent log': logBytes, [shell]: logBytes, 'agent log with onLineFeed': logBytes }
if (folder) for (const file of fs.readdirSync(folder).filter((f) => f.endsWith('.bin')).sort()) {
    const fd = fs.openSync(path.join(folder, file)), head = Buffer.alloc(4 << 20)
    inputs[path.basename(file, '.bin')] = new Uint8Array(head.subarray(0, fs.readSync(fd, head)))
    fs.closeSync(fd)
}
for (const [input, data] of Object.entries(inputs)) {
    const pieces = []
    for (let i = 0; i < data.length; i += 65536) pieces.push(data.subarray(i, i + 65536))
    const list = []
    for (let i = 0; i < 7; i++) {
        const t = make()
        if (input === 'agent log with onLineFeed') t.onLineFeed(() => {})
        if (input === shell) {
            for (const id of [133, 633, 1337, 7, 9]) t.parser.registerOscHandler(id, () => false)
        }
        start = performance.now()
        for (const piece of pieces) t.write(piece)
        await wait(t, '')
        list.push(performance.now() - start)
        t.dispose()
    }
    results[`parse ${input} (ns/byte)`] = median(list) * 1e6 / data.length
}

{
    const t = make()
    const line = '\x1b[32mok\x1b[0m line\r\n', small = bytes(line)
    for (const [kind, data] of [['string', line], ['bytes', small]]) {
        const list = []
        for (let round = 0; round < 7; round++) {
            start = performance.now()
            for (let i = 0; i < 20000; i++) t.write(data)
            await wait(t, '')
            list.push((performance.now() - start) / 20)
        }
        results[`write of 17 bytes, ${kind} (us)`] = median(list)
    }
}

{
    const t = make(10000)
    for (let i = 0; i < 3; i++) await wait(t, logBytes)
    const buffer = t.buffer.active
    let sum = 0
    const read = (from, count) => {
        const cell = buffer.getNullCell()
        for (let y = from; y < from + count; y++) {
            const line = buffer.getLine(y)
            for (let x = 0; x < 80; x++) {
                line.getCell(x, cell)
                sum += cell.getChars().length + cell.getWidth() + cell.getFgColor() + cell.getBgColor() + cell.isBold() + cell.isFgRGB()
            }
        }
    }
    const text = (from, count) => {
        for (let y = from; y < from + count; y++) sum += buffer.getLine(y).translateToString(true).length
    }
    results['cells of the screen, again (us)'] = time(() => read(buffer.baseY, 24))
    results['text of the screen, again (us)'] = time(() => text(buffer.baseY, 24))
    results['cells of 10,000 lines (us)'] = time(() => read(0, buffer.length), 300)
    results['text of 10,000 lines (us)'] = time(() => text(0, buffer.length), 300)
    // As an agent does: something is written, then the screen is read. xterm.js writes later, in a timer, so its part
    // is timed from within the callback.
    for (const [kind, look] of [['cells', read], ['text', text]]) {
        const list = []
        for (let i = 0; i < 400; i++) {
            await new Promise((done) => t.write(`\x1b[5;5H\x1b[3${i % 8}m${i % 10}`, () => {
                start = performance.now()
                look(buffer.baseY, 24)
                list.push(performance.now() - start)
                done()
            }))
        }
        results[`${kind} of the screen after a write (us)`] = median(list.slice(100)) * 1000
    }
    results['resize, 10,000 lines (us)'] = time((i) => t.resize(i % 2 ? 80 : 60, 24), 300)
    if (sum === 0.5) console.log(sum)
}

if (globalThis.gc) {
    const measure = async (count, scrollback, data) => {
        const list = []
        collect()
        await new Promise((done) => setTimeout(done, 50))
        const before = process.memoryUsage().rss
        for (let i = 0; i < count; i++) { const t = make(scrollback); await wait(t, data); list.push(t) }
        collect()
        await new Promise((done) => setTimeout(done, 50))
        const each = (process.memoryUsage().rss - before) / count / 1024
        for (const t of list) t.dispose()
        return each
    }
    results['memory, idle terminal (KB)'] = await measure(40, 1000, '$ ')
    const long = new Uint8Array(logBytes.length * 2)
    long.set(logBytes)
    long.set(logBytes, logBytes.length)
    results['memory, 10,000 lines (KB)'] = await measure(15, 10000, long)
    results['new terminal (us)'] = time(() => make().dispose())
}
console.log(JSON.stringify(results))
