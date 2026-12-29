import xterm from '@xterm/headless'
import { Terminal } from '../dist/headless.mjs'
import { parseArgs, isDeepStrictEqual } from 'node:util'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { classes, generate, random } from './differential-input.mjs'
export { generate }

const cellMethods = `getChars getWidth getCode getFgColorMode getBgColorMode getFgColor getBgColor
    isFgRGB isBgRGB isFgPalette isBgPalette isFgDefault isBgDefault isAttributeDefault
    isInverse isBold isUnderline isBlink isInvisible isStrikethrough isItalic isDim isOverline`.split(/\s+/)
const bufferProps = ['cursorX', 'cursorY', 'type', 'baseY', 'viewportY', 'length']
const events = ['onBell', 'onBinary', 'onCursorMove', 'onData', 'onLineFeed', 'onWriteParsed',
    'onResize', 'onScroll', 'onTitleChange', 'onBufferChange', 'onDispose']

export const screen = [...bufferProps, ...cellMethods, 'getLine', 'getCell', 'isWrapped', 'translateToString']
const fields = [...screen, ...events, 'cols', 'rows', 'modes', 'options', 'markers', 'events']

function compareBuffer(a, b, check) {
    for (const key of bufferProps) check(key, a[key], b[key])
    const left = a.getNullCell(), right = b.getNullCell()
    function cells(c, d, y, x) {
        if (!c || !d) return check('getCell', !!c, !!d, y, x)
        for (const key of cellMethods) check(key, c[key](), d[key](), y, x)
    }
    cells(left, right)
    for (let y = 0; y < Math.min(a.length, b.length); y++) {
        const l = a.getLine(y), r = b.getLine(y)
        if (!l || !r) {
            check('getLine', !!l, !!r, y)
            continue
        }
        check('isWrapped', l.isWrapped, r.isWrapped, y)
        check('length', l.length, r.length, y)
        for (let x = 0; x < Math.min(l.length, r.length); x++) {
            cells(l.getCell(x, left), r.getCell(x, right), y, x)
        }
        for (const trim of [false, true]) check('translateToString', l.translateToString(trim), r.translateToString(trim), y)
    }
}

function observe(term, listen) {
    const log = [], registered = []
    for (const name of listen) {
        if (name === 'onDispose') continue
        if (name === 'onBufferChange') term.buffer.onBufferChange(b => log.push([name, b.type]))
        else term[name](value => log.push([name, value]))
    }
    return {
        log,
        markers() {
            // IDs are process-global. Compare identity and creation order within this terminal.
            return [term.markers.map(m => registered.indexOf(m)), registered.map(m => m && [m.line, m.isDisposed])]
        },
        apply(op) {
            const [method, ...args] = Array.isArray(op) ? op : ['write', op]
            switch (method) {
                case 'write': case 'writeln': return new Promise(resolve => term[method](...args, resolve))
                case 'options': term.options = structuredClone(args[0]); break
                case 'registerMarker': {
                    const marker = term.registerMarker(...args)
                    const id = registered.push(marker) - 1
                    if (listen.includes('onDispose')) marker?.onDispose(() => log.push(['onDispose', id]))
                    break
                }
                case 'disposeMarker': registered.find(m => m && !m.isDisposed)?.dispose(); break
                default: term[method](...args)
            }
        }
    }
}

export async function run({ options, ops }, { only, skip = [], missing = new Set() } = {}) {
    const opts = { allowProposedApi: true, ...options }
    const ref = new xterm.Terminal(structuredClone(opts)), kvt = new Terminal(opts)
    const enabled = key => (!only || only.includes(key)) && !skip.includes(key)
    function available(name, obj = kvt) {
        try {
            if (name in obj) {
                void obj[name] // A proposed API getter can still be a stub.
                return true
            }
        } catch (e) {
            if (!/not implemented/i.test(e.message)) throw e
        }
        missing.add(name)
        return false
    }
    let difference, buffer
    function check(key, expected, actual, y, x) {
        if (expected === actual || !enabled(key) || isDeepStrictEqual(expected, actual)) return
        difference = { key, buffer, y, x, expected, actual }
        throw difference
    }
    try {
        const listen = events.filter(name => (name === 'onDispose' || available(name, name === 'onBufferChange' ? kvt.buffer : kvt))
            && !skip.includes('events') && !skip.includes(name) && (enabled('events') || enabled(name)))
        const a = observe(ref, listen), b = observe(kvt, listen)
        const props = ['cols', 'rows', 'modes'].filter(name => available(name))
        const keys = available('options') ? Object.keys(ref.options).filter(key => available(key, kvt.options)) : []
        const buffers = ['active', 'normal', 'alternate'].filter(name => available(name, kvt.buffer))
        const markers = available('markers')
        for (const op of ops) {
            if (Array.isArray(op) && op[0] !== 'disposeMarker' && !available(op[0])) continue
            await Promise.all([a.apply(op), b.apply(op)])
            for (const key of props) check(key, ref[key], kvt[key])
            for (const key of keys) if (ref.options[key] !== kvt.options[key]) check('options', [key, ref.options[key]], [key, kvt.options[key]])
            if (markers) check('markers', a.markers(), b.markers())
            if (!isDeepStrictEqual(a.log, b.log)) {
                for (const name of listen) {
                    const matches = e => e[0] === name
                    check(name, a.log.filter(matches), b.log.filter(matches))
                }
                check('events', a.log, b.log)
            }
            a.log.length = b.log.length = 0
            for (const name of buffers) {
                if (name !== 'active' && ref.buffer[name] === ref.buffer.active && kvt.buffer[name] === kvt.buffer.active) continue
                buffer = name
                compareBuffer(ref.buffer[name], kvt.buffer[name], check)
                buffer = undefined
            }
        }
    } catch (error) {
        if (error !== difference) throw error
        return difference
    } finally {
        ref.dispose()
        kvt.dispose()
    }
}

// Delete contiguous chunks down to single operations, then single code points or bytes.
async function shrink(items, fails) {
    for (let n = items.length; n; n = Math.floor(n / 2)) {
        for (let i = 0; i + n <= items.length;) {
            const less = items.slice(0, i).concat(items.slice(i + n))
            if (await fails(less)) items = less
            else i += n
        }
    }
    return items
}

export async function reduce({ options, ops }, key, skip) {
    const fails = async ops => !!await run({ options, ops }, { only: [key], skip })
    ops = await shrink(ops, fails)
    for (let i = 0; i < ops.length; i++) {
        if (Array.isArray(ops[i])) continue
        const pack = typeof ops[i] === 'string' ? chars => chars.join('') : bytes => Buffer.from(bytes)
        ops[i] = pack(await shrink([...ops[i]], chars => fails(ops.with(i, pack(chars)))))
    }
    // Prefer readable repros, but only when the string decoder fails too.
    for (let i = 0; i < ops.length; i++) {
        if (!Buffer.isBuffer(ops[i])) continue
        const text = ops[i].toString()
        if (Buffer.from(text).equals(ops[i]) && await fails(ops.with(i, text))) ops[i] = text
    }
    return { options, ops: await shrink(ops, fails) }
}

function* files(path, seed) {
    const paths = statSync(path).isDirectory()
        ? readdirSync(path).sort().filter(name => /\.(in|unit)$/.test(name)).map(name => join(path, name)) : [path]
    if (!paths.length) throw Error(`No .in or .unit files in ${path}`)
    for (const file of paths) {
        const data = readFileSync(file), rand = random(seed)
        const options = { cols: 80, rows: file.endsWith('.in') ? 25 : 24 }
        const ops = []
        for (let i = 0; i < data.length;) {
            const start = i
            i += 1 + rand(Math.min(65536, Math.ceil(data.length / 2)))
            ops.push(data.subarray(start, i))
        }
        yield [file, { options, ops }]
    }
}

async function main() {
    const { values } = parseArgs({ options: {
        class: { type: 'string', default: classes.join(',') },
        seed: { type: 'string', default: '1' }, cases: { type: 'string', default: '100' },
        only: { type: 'string' }, skip: { type: 'string' }, files: { type: 'string' },
        all: { type: 'boolean' }, survey: { type: 'boolean' }, help: { type: 'boolean' }
    } })
    if (values.help) {
        console.log(`node tools/differential.mjs --class ${classes} --seed 1 --cases 100
    --files FILE|DIR   instead, read a recording or all .in (80x25) and .unit (80x24) files
    --only getChars,getWidth   or --skip isWrapped,onScroll   filter observations
    --all   reduce every failing case and count identical repros (slow)
    --survey   count all failures by first difference instead of stopping to reduce one per class`)
        return
    }
    const seed = Number(values.seed), count = Number(values.cases)
    if (!Number.isSafeInteger(seed) || !Number.isSafeInteger(count) || count < 1) throw Error('Expected integer seed and positive cases')
    const missing = new Set()
    const filter = { only: values.only?.split(','), skip: values.skip?.split(','), missing }
    for (const field of [...filter.only ?? [], ...filter.skip ?? []]) {
        if (!fields.includes(field)) throw Error(`Unknown observation ${field}; choose from ${fields}`)
    }
    function* cases(kind) {
        for (let i = 0; i < count; i++) yield [seed + i, generate(kind, seed + i)]
    }
    for (const kind of values.files ? ['files'] : values.class.split(',')) {
        const failures = new Map()
        const repros = new Map()
        let total = 0
        for (const [id, input] of values.files ? files(values.files, seed) : cases(kind)) {
            total++
            const diff = await run(input, filter)
            if (!diff) continue
            process.exitCode = 1
            if (!failures.has(diff.key)) console.log(kind, id, JSON.stringify(diff).slice(0, 500))
            failures.set(diff.key, (failures.get(diff.key) ?? 0) + 1)
            if (values.survey) continue
            const small = await reduce(input, diff.key, filter.skip)
            const label = JSON.stringify(small) + ' ' + JSON.stringify(await run(small, { ...filter, only: [diff.key] }))
            repros.set(label, (repros.get(label) ?? 0) + 1)
            if (!values.all) break
        }
        for (const [label, hits] of repros) console.log(`${hits}×`, label)
        console.log(kind, total, 'cases, failures:', Object.fromEntries(failures))
    }
    if (missing.size) console.log('Not available (skipped):', [...missing].sort().join(', '))
}

if (import.meta.main) await main()
