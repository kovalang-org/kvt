// Runs the measurements on one engine: `node --expose-gc bench/one.mjs PACKAGE [ROWS [FOLDER]]`, where PACKAGE is a path
// or a name that has `Terminal`, and ROWS a regular expression for the rows to measure. Only the public API of @xterm/headless is used, the same code for each. Prints JSON.
// Memory is measured by bench/memory.mjs, in a process that did nothing before.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { agentLog as logBytes, shellLog } from './log.mjs'

const [name, rows = '', folder] = process.argv.slice(2)
const wanted = new RegExp(rows)
const results = {}
// `measure` returns what goes into the row.
async function row(what, measure) {
    if (wanted.test(what)) results[what] = await measure()
}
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

let start = performance.now()
const { Terminal } = createRequire(import.meta.url)(name)
const make = (scrollback = 1000) => new Terminal({ cols: 80, rows: 24, scrollback, allowProposedApi: true })
const first = make()
await new Promise((done) => first.write('x', done))
const loaded = performance.now() - start
await row('load, first write (ms)', () => loaded)

const wait = (t, data) => new Promise((done) => t.write(data, done))

const registered = 'agent log with OSC handlers registered', shell = 'agent log with shell integration'
const listened = 'agent log with onLineFeed'
const cold = ['agent log', listened, shell]
const inputs = { 'agent log': logBytes, [registered]: logBytes, [shell]: shellLog, [listened]: logBytes }
if (folder) for (const file of fs.readdirSync(folder).filter((f) => f.endsWith('.bin')).sort()) {
    const fd = fs.openSync(path.join(folder, file)), head = Buffer.alloc(4 << 20)
    inputs[path.basename(file, '.bin')] = new Uint8Array(head.subarray(0, fs.readSync(fd, head)))
    fs.closeSync(fd)
}
// Gives the time of each pass, in a terminal of its own, and how often handlers were called.
async function parse(input, data, passes) {
    const pieces = []
    for (let i = 0; i < data.length; i += 65536) pieces.push(data.subarray(i, i + 65536))
    const list = []
    let calls = 0, characters = 0
    for (let i = 0; i < passes; i++) {
        const t = make()
        if (input === listened) t.onLineFeed(() => {})
        if (input === registered || input === shell) {
            for (const id of [133, 633, 1337, 7, 9]) {
                t.parser.registerOscHandler(id, (data) => {
                    calls++
                    characters += data.length
                    return id === 633
                })
            }
        }
        start = performance.now()
        for (const piece of pieces) t.write(piece)
        await wait(t, '')
        list.push((performance.now() - start) * 1e6 / data.length)
        t.dispose()
    }
    // Not a time: bench/run.mjs checks that it is the same for all.
    if (calls > 0) results[`= calls and characters, ${input}, ${passes} passes`] = `${calls} ${characters}`
    return list
}
for (const [input, data] of Object.entries(inputs)) {
    // Cold: the first pass in a process of its own, as a program's first half megabyte is. Warm: the later half of 14,
    // when the engine has compiled what it will.
    if (cold.includes(input)) await row(`cold parse ${input} (ns/byte)`, async () => (await parse(input, data, 1))[0])
    await row(`parse ${input} (ns/byte)`, async () => median((await parse(input, data, 14)).slice(7)))
}

{
    const t = make()
    const line = '\x1b[32mok\x1b[0m line\r\n', small = new TextEncoder().encode(line)
    for (const [kind, data] of [['string', line], ['bytes', small]]) await row(`write of 17 bytes, ${kind} (us)`, async () => {
        const list = []
        for (let round = 0; round < 7; round++) {
            start = performance.now()
            for (let i = 0; i < 20000; i++) t.write(data)
            await wait(t, '')
            list.push((performance.now() - start) / 20)
        }
        return median(list)
    })
}

if (['cells', 'text'].some((kind) => wanted.test(`${kind} of the screen, again (us)`) || wanted.test(`${kind} of 10,000 lines (us)`)
    || wanted.test(`${kind} of the screen after a write (us)`)) || wanted.test('resize, 10,000 lines (us)')) {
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
    await row('cells of the screen, again (us)', () => time(() => read(buffer.baseY, 24)))
    await row('text of the screen, again (us)', () => time(() => text(buffer.baseY, 24)))
    await row('cells of 10,000 lines (us)', () => time(() => read(0, buffer.length), 300))
    await row('text of 10,000 lines (us)', () => time(() => text(0, buffer.length), 300))
    // As an agent does: something is written, then the screen is read. xterm.js writes later, in a timer, so its part
    // is timed from within the callback.
    for (const [kind, look] of [['cells', read], ['text', text]]) await row(`${kind} of the screen after a write (us)`, async () => {
        const list = []
        for (let i = 0; i < 400; i++) {
            await new Promise((done) => t.write(`\x1b[5;5H\x1b[3${i % 8}m${i % 10}`, () => {
                start = performance.now()
                look(buffer.baseY, 24)
                list.push(performance.now() - start)
                done()
            }))
        }
        return median(list.slice(100)) * 1000
    })
    await row('resize, 10,000 lines (us)', () => time((i) => t.resize(i % 2 ? 80 : 60, 24), 300))
    if (sum === 0.5) console.log(sum)
}

await row('new terminal (us)', () => time(() => make().dispose()))
// With what a new one may put off until it is used. Twenty at a time, as each engine waits for a timer before it writes.
await row('new terminal, a write and a read of its screen (us)', async () => {
    const list = []
    let sum = 0
    for (let round = 0; round < 40; round++) {
        start = performance.now()
        await Promise.all(Array.from({ length: 20 }, () => new Promise((done) => {
            const t = make()
            t.write('\x1b[32m~/src\x1b[0m $ ', () => {
                const buffer = t.buffer.active, cell = buffer.getNullCell()
                for (let y = 0; y < 24; y++) {
                    const line = buffer.getLine(y)
                    for (let x = 0; x < 80; x++) sum += line.getCell(x, cell).getWidth()
                }
                t.dispose()
                done()
            })
        })))
        list.push((performance.now() - start) / 20 * 1000)
    }
    if (sum === 0.5) console.log(sum)
    return median(list.slice(10))
})
console.log(JSON.stringify(results))
