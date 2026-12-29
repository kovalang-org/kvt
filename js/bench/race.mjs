// node bench/race.mjs INPUTS, the directory that ../bench/inputs.py writes. See bench/README.md.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, fork, spawn } from 'node:child_process'
import { on, once } from 'node:events'
import { agentLog } from './log.mjs'

const ours = new URL('../dist/headless.cjs', import.meta.url).href
const [directory, child, kind] = process.argv.slice(2)
const { COUNTS, OUT, MODE = 'fresh', ONLY = '.', RUNS = 5, WARM = 2, SCROLLBACK = 10000 } = process.env
const inputs = `agent vim nvim htop build less tmux ls gitlog cat cjk emoji cursor_motion dense_cells light_cells medium_cells
    scrolling scrolling_bottom_region scrolling_bottom_small_region scrolling_fullscreen scrolling_top_region
    scrolling_top_small_region sync_medium_cells unicode`.split(/\s+/)
const sustained = MODE === 'sustained', peak = MODE === 'peak'
const js = process.env.ENGINES?.split(',') ?? ['xterm', 'vtjs', 'wongtty', 'wterm', 'coder', 'kitty', 'wtghost', 'opentui', 'kvt']
const now = () => performance.now()
const line = Buffer.from('\x1b[Hstep 1234')
const frame = Buffer.from(Array.from({ length: 24 }, (_, i) => `\x1b[${i + 1};1H\x1b[32mrow ${i}\x1b[m ${'abcdefgh'.repeat(8)}`).join(''))
const log = Buffer.from(Array.from({ length: 10000 }, (_, i) => `step ${i} ${'abcdefgh'.repeat(7)}\r\n`).join(''))
const append = Buffer.from('done\r\n')
const clean = s => s.replace(/ +$/gm, '').replace(/\n+$/, '')
const historyText = log.toString().replaceAll('\r', '')
const frameText = frame.toString().replace(/\x1b\[\d+;1H/g, '\n').replace(/\x1b\[\d*m/g, '').slice(1)
const packages = ['@xterm/headless@6.0.0', '@gkoreli/ghostty-vt-js@1.19.0', 'wongtty@0.0.5', '@wterm/core@0.6.2', '@coder/libghostty-vt-node@0.1.0-beta.0',
    'kitty-vt-wasm@0.2.0', '@wterm/ghostty@0.6.2', 'ghostty-opentui@1.5.0']

function chunks(data) {
    const list = []
    for (let i = 0; i < data.length; i += 65536) list.push(new Uint8Array(data.subarray(i, i + 65536)))
    return list
}
function feed(t, parts) {
    for (let i = 0; i < parts.length - 1; i++) t.write(parts[i])
    return (t.last ?? t.write)(parts.at(-1))
}

// Fresh process per cold start or RSS sample. Keep the instances live through GC.
async function isolated(load) {
    if (kind === 'peak') {
        // 32 MiB through one terminal. `node` reads the same and has none: what Node.js itself takes.
        const parts = chunks(fs.readFileSync(`${directory}/input.bin`))
        const t = child === 'node' ? { write() {}, screen() {}, close() {} } : await (await load(child, ours))()
        const bytes = parts.reduce((sum, part) => sum + part.length, 0)
        for (let done = 0; done < 32 << 20; done += bytes) await feed(t, parts)
        t.screen()
        console.log(process.resourceUsage().maxRSS)
        t.close()
        return
    }
    const start = now()
    const make = await load(child, ours)
    if (kind === 'first') {
        const t = await make()
        await feed(t, [line])
        if (t.line() !== 'step 1234') throw Error(child)
        console.log(now() - start)
        t.close()
        return
    }
    const keep = [], idle = kind === 'idle', n = idle ? 100 : 8
    const parts = chunks(idle ? line : log)
    async function rss(count) {
        for (let i = 0; i < count; i++) {
            const t = await make()
            await feed(t, parts)
            keep.push(t)
        }
        for (let i = 0; i < 4; i++) {
            global.gc()
            await new Promise(resolve => setImmediate(resolve))
        }
        return process.memoryUsage.rss()
    }
    const baseline = await rss(3)
    console.log((await rss(n) - baseline) / n / 1024)
    for (const t of keep) t.close()
}

const events = ['-x,', '-e', 'instructions:u,cycles:u']
function counters(output, bytes) {
    return ['instructions', 'cycles'].map(name => {
        const value = output.split('\n').find(s => s.includes(`,,${name}:u,`))?.split(',')[0]
        if (!Number(value)) throw Error(output)
        return Number(value) / bytes
    })
}
// Attach only around the measured write + screen read, not module loading, setup or validation.
async function count(bytes, run) {
    const p = spawn('perf', ['stat', ...events, '-p', String(process.pid), '--delay=-1', '--control=fd:0,1'])
    let output = ''
    p.stderr.on('data', s => output += s)
    async function command(s) {
        p.stdin.write(s + '\n')
        const [reply] = await once(p.stdout, 'data')
        if (!reply.toString().startsWith('ack')) throw Error(output)
    }
    await command('enable')
    await run()
    await command('disable')
    p.kill('SIGINT')
    await once(p, 'close')
    return counters(output, bytes)
}

async function throughput(t, parts, bytes, measure) {
    let screen, start, parsed
    async function run() {
        start = now()
        const done = feed(t, parts)
        if (done) await done
        parsed = now()
        screen = t.screen()
    }
    let values
    if (COUNTS && measure) values = await count(bytes, run)
    else {
        await run()
        values = [now(), parsed].map(end => bytes / (end - start) * 1000 / 1048576)
    }
    return { screen, values }
}

async function operation(make, row, measuring) {
    if (row === 'new') {
        const start = now()
        const t = await make()
        const elapsed = now() - start
        t.close()
        return elapsed * 1000
    }
    const t = await make()
    const long = row === 'history' || row === 'resize'
    if (long) {
        await feed(t, chunks(log))
        // Only while warming up: the garbage of this check would be collected in the timed part.
        if (!measuring && clean(t.history()) !== clean(historyText)) throw Error('incomplete history')
    }
    const data = [row === 'line' ? line : long ? append : frame]
    const n = long ? 1 : 500
    let result
    const times = []
    for (let i = 0; i < n; i++) {
        const start = now()
        if (row === 'resize') t.resize(60)
        else {
            const done = feed(t, data)
            if (done) await done
            result = row === 'screen' && t.redraw ? t.redraw() : t[row]()
        }
        times.push((now() - start) * 1000)
    }
    if (row === 'line' && result !== 'step 1234' || row === 'screen' && clean(result) !== frameText ||
        row === 'history' && clean(result) !== historyText + 'done') throw Error(row)
    t.close()
    return median(times)
}

function median(values) {
    return values.sort((a, b) => a - b)[values.length >> 1]
}
function summary(values) {
    values.sort((a, b) => a - b)
    const f = v => +v.toPrecision(3)
    return `${f(values[values.length >> 1])}[${f(values[0])}-${f(values.at(-1))}]`
}
// The engines must not pay for one another's garbage collections. A child lives
// for the entire race. Only commands and results cross IPC, never timed work.
async function worker(load) {
    let make
    try { make = await load(child, ours) }
    catch (error) {
        if (child !== 'coder') throw error
        process.send({ unavailable: error.message })
        return
    }
    process.send({ ready: true })
    let previous, parts, terminal
    for await (const [{ row, bytes, measuring }] of on(process, 'message', { close: ['disconnect'] })) {
        if (!bytes) {
            process.send({ values: [await operation(make, row, measuring)] })
            continue
        }
        if (row !== previous) {
            terminal?.close()
            parts = chunks(fs.readFileSync(`${directory}/input.bin`))
            if (sustained) terminal = await make()
            previous = row
        }
        const t = terminal ?? await make()
        const result = await throughput(t, parts, bytes, measuring)
        if (!sustained) t.close()
        process.send(result)
    }
    terminal?.close()
}

// Some engines print to stdout too, and a lot: the result is the last line.
function fresh(dir, name, what) {
    const output = execFileSync(process.execPath, ['--expose-gc', process.argv[1], dir, name, what], { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: Infinity })
    return Number(output.toString().trim().split('\n').at(-1))
}

async function race(dir, children) {
    const engines = {}
    fs.mkdirSync(dir, { recursive: true })
    fs.copyFileSync(new URL('rivals.mjs', import.meta.url), `${dir}/rivals.mjs`)
    if (!fs.existsSync(`${dir}/node_modules`)) execFileSync('npm', ['install', '--prefix', dir, '--no-audit', '--no-fund', ...packages])
    if (directory === '--install') return
    if (!peak) for (const name of js) {
        const proc = fork(process.argv[1], [dir, name, 'worker'], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] })
        children.push(proc)
        const replies = on(proc, 'message', { close: ['exit'] })
        async function receive() {
            const { done, value } = await replies.next()
            if (done) throw Error(`${name} exited: ${proc.signalCode ?? proc.exitCode}`)
            return value[0]
        }
        const hello = await receive()
        if (hello.unavailable) console.error('coder unavailable:', hello.unavailable)
        else engines[name] = request => { proc.send(request); return receive() }
    }
    const order = peak ? ['node', ...js] : js.filter(name => engines[name])
    // Both of these fill 10,000 lines.
    const operations = ['line', 'screen', ...+SCROLLBACK >= 10000 ? ['history', 'resize'] : [], 'new', 'first', 'idle', 'full']
    const rows = COUNTS || sustained || peak ? inputs : MODE === 'operations' ? operations : [...operations, ...inputs]
    const results = { mode: MODE, scrollback: +SCROLLBACK, node: process.version, packages, values: {}, differs: {} }
    console.log(MODE, ...order)
    for (const row of rows.filter(k => new RegExp(ONLY).test(k))) {
        const values = {}, warm = {}, differences = new Set()
        let bytes
        const file = `${dir}/input.bin`
        if (inputs.includes(row)) {
            let data = agentLog
            if (row !== 'agent') {
                const fd = fs.openSync(path.join(directory, row + '.bin'))
                const head = Buffer.allocUnsafe(4 << 20)
                data = head.subarray(0, fs.readSync(fd, head))
                fs.closeSync(fd)
            }
            bytes = data.length
            fs.writeFileSync(file, data)
        }
        const separate = peak || ['first', 'idle', 'full'].includes(row)
        const minWarm = separate ? 0 : sustained ? Math.max(+WARM, 6, Math.ceil((12 << 20) / bytes)) : +WARM
        let warmed = 0, measured = 0
        while (measured < RUNS) {
            const measuring = warmed >= minWarm && (!sustained || steady(warm) || warmed >= minWarm + 10)
            const screens = {}
            const turn = (warmed + measured) % order.length
            for (const name of [...order.slice(turn), ...order.slice(0, turn)]) {
                let sample
                if (separate) sample = [fresh(dir, name, peak ? 'peak' : row)]
                else {
                    const result = await engines[name]({ row, bytes, measuring })
                    if (bytes) screens[name] = clean(result.screen)
                    sample = result.values
                }
                if (measuring) (values[name] ??= []).push(sample)
                else (warm[name] ??= []).push(sample[0])
            }
            const ref = screens.xterm
            for (const [name, text] of Object.entries(screens)) if (text !== ref && !differences.has(name)) {
                differences.add(name)
                const a = ref.split('\n'), b = text.split('\n')
                let y = 0
                while (a[y] === b[y]) y++
                console.error(row, name, 'pass', warmed + measured + 1, 'row', y, JSON.stringify([a[y], b[y]]))
            }
            if (measuring) measured++
            else warmed++
        }
        if (sustained && !steady(warm)) console.error(row, 'still noisy after', warmed, 'warmups')
        console.log(row, ...order.map(name => values[name][0].map((_, j) => summary(values[name].map(v => v[j]))).join('/')))
        results.values[row] = Object.fromEntries(order.map(name => [name, values[name].map(sample => sample[0])]))
        results.differs[row] = [...differences]
        if (OUT) fs.writeFileSync(OUT, JSON.stringify(results))
    }
}

// Warm every terminal for the same number of passes. Compare two windows, not single outliers.
function steady(warm) {
    return Object.values(warm).every(v => Math.abs(median(v.slice(-3)) / median(v.slice(-6, -3)) - 1) < 0.15)
}

if (child) {
    const { load } = await import(`${directory}/rivals.mjs`)
    if (kind === 'worker') await worker(load)
    else await isolated(load)
} else {
    const children = []
    const dir = process.env.RACE_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'vt-race-'))
    try { await race(dir, children) }
    finally {
        for (const proc of children) if (proc.connected) proc.disconnect()
        if (!process.env.RACE_DIR) fs.rmSync(dir, { recursive: true, force: true })
    }
}
