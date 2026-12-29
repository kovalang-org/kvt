import xterm from '@xterm/headless'
import { Terminal } from '../dist/headless.mjs'
import { parseArgs, isDeepStrictEqual } from 'node:util'

const classes = ['ascii', 'widths', 'sequences', 'resize', 'colors']

// One seed per case, independent of how many choices earlier cases made.
export function generate(kind, seed) {
    const rand = n => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        return Math.floor(seed * n / 2 ** 32)
    }
    const pick = list => list[rand(list.length)]
    const size = () => [4 + rand(13), 2 + rand(5)]
    const [cols, rows] = size()
    const ops = []
    let text = ''
    function flush() {
        if (text) ops.push(text)
        text = ''
    }
    for (let n = 5 + rand(30); n; n--) {
        if (kind === 'resize' && !rand(6)) {
            flush()
            ops.push(['resize', ...size()])
            continue
        }
        if (rand(2)) text += pick(['a', ' xy', 'ABCD', '0123456789', '\r\n'])
        else switch (kind) {
            case 'widths': text += pick(['漢', '가', '😀', 'é', '\u0301', '🇵🇱', '❤️', '👩‍💻']); break
            case 'colors': text += `\x1b[${pick(['', 1, 3, 4, 7, 31, 45, '38;5;1', '48;2;1;2;3'])}mX`; break
            case 'sequences': text += `\x1b[${rand(5)}${pick('ABCDEFGIJKLMPSTXZ`abdeg')}`; break
            default: text += pick(['\r', '\n', ' ', 'ab', 'CD'])
        }
        if (!rand(6)) flush()
    }
    flush()
    return { options: { cols, rows }, ops }
}

const cellMethods = `getChars getWidth getCode getFgColorMode getBgColorMode getFgColor getBgColor
    isFgRGB isBgRGB isFgPalette isBgPalette isFgDefault isBgDefault isAttributeDefault
    isInverse isBold isUnderline isBlink isInvisible isStrikethrough isItalic isDim isOverline`.split(/\s+/)

function compare(a, b, check) {
    for (const key of ['cursorX', 'cursorY', 'type', 'baseY', 'viewportY', 'length']) {
        check(key, a[key], b[key])
    }
    for (let y = 0; y < Math.min(a.length, b.length); y++) {
        const l = a.getLine(y), r = b.getLine(y)
        check('isWrapped', l.isWrapped, r.isWrapped, y)
        check('length', l.length, r.length, y)
        for (let x = 0; x < Math.min(l.length, r.length); x++) {
            const c = l.getCell(x), d = r.getCell(x)
            for (const key of cellMethods) check(key, c[key](), d[key](), y, x)
        }
    }
}

export async function run({ options, ops }, { only, skip = [] } = {}) {
    const opts = { allowProposedApi: true, ...options }
    const ref = new xterm.Terminal(opts), kvt = new Terminal(opts)
    const write = (t, data) => new Promise(resolve => t.write(data, resolve))
    let difference
    function check(key, expected, actual, y, x) {
        if (expected === actual || (only && !only.includes(key)) || skip.includes(key)) return
        if (isDeepStrictEqual(expected, actual)) return
        difference = { key, y, x, expected, actual }
        throw difference
    }
    try {
        for (const op of ops) {
            if (typeof op === 'string') await Promise.all([write(ref, op), write(kvt, op)])
            else {
                const [method, ...args] = op
                ref[method](...args)
                kvt[method](...args)
            }
            compare(ref.buffer.active, kvt.buffer.active, check)
        }
    } catch (error) {
        if (error !== difference) throw error
        return difference
    } finally {
        ref.dispose()
        kvt.dispose()
    }
}

// Delete contiguous chunks down to single operations, then single code points.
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

export async function reduce({ options, ops }, key) {
    const fails = async ops => !!await run({ options, ops }, { only: [key] })
    ops = await shrink(ops, fails)
    for (let i = 0; i < ops.length; i++) {
        if (typeof ops[i] === 'string') ops[i] = (await shrink([...ops[i]], chars => fails(ops.with(i, chars.join(''))))).join('')
    }
    return { options, ops: await shrink(ops, fails) }
}

if (import.meta.main) {
    const { values } = parseArgs({ options: {
        class: { type: 'string', default: classes.join(',') },
        seed: { type: 'string', default: '1' }, cases: { type: 'string', default: '100' },
        only: { type: 'string' }, skip: { type: 'string' }, help: { type: 'boolean' }
    } })
    if (values.help) {
        console.log(`node tools/differential.mjs --class ${classes} --seed 1 --cases 100 [--only getChars,getWidth | --skip isWrapped]`)
        process.exit(0)
    }
    const filter = { only: values.only?.split(','), skip: values.skip?.split(',') }
    for (const kind of values.class.split(',')) {
        if (!classes.includes(kind)) throw Error(`Unknown class ${kind}`)
        for (let i = 0; i < Number(values.cases); i++) {
            const seed = Number(values.seed) + i
            const input = generate(kind, seed)
            const diff = await run(input, filter)
            if (!diff) continue
            console.log(kind, seed, JSON.stringify(diff))
            const small = await reduce(input, diff.key)
            console.log(JSON.stringify(small), JSON.stringify(await run(small, { only: [diff.key] })))
            process.exitCode = 1
            break
        }
        if (!process.exitCode) console.log(kind, values.cases, 'passed')
    }
}
