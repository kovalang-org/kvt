import { isUtf8 } from 'node:buffer'
import { AsyncLocalStorage } from 'node:async_hooks'
import unicode11 from '@xterm/addon-unicode11'
import xterm from '@xterm/headless'
import { Terminal } from '../dist/headless.mjs'
import { parseArgs, isDeepStrictEqual } from 'node:util'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { classes, generate, random, targets } from './differential-input.mjs'
export { generate }

// Replaced after the import, the timer drives our queued writes too, so both terminals take turns on one
// clock. Otherwise ours, sooner by design, may have run a listener's write when the two are compared.
const timer = globalThis.setTimeout
globalThis.setTimeout = Object.assign((...args) => timer(...args), timer)
// Both also pause between queued writes, and fire onWriteParsed, once 12 ms have passed. A pause of
// the machine would then show in one of them alone, so for both no time passes.
performance.now = () => 0

const cellMethods = `getChars getWidth getCode getFgColorMode getBgColorMode getFgColor getBgColor
    isFgRGB isBgRGB isFgPalette isBgPalette isFgDefault isBgDefault isAttributeDefault
    isInverse isBold isUnderline isBlink isInvisible isStrikethrough isItalic isDim isOverline`.split(/\s+/)
const bufferProps = ['cursorX', 'cursorY', 'type', 'baseY', 'viewportY', 'length']
const events = ['onBell', 'onBinary', 'onCursorMove', 'onData', 'onLineFeed', 'onWriteParsed',
    'onResize', 'onScroll', 'onTitleChange', 'onBufferChange', 'onDispose']

export const screen = [...bufferProps, ...cellMethods, 'getLine', 'getCell', 'isWrapped', 'translateToString']
const fields = [...screen, ...events, 'cols', 'rows', 'modes', 'options', 'markers', 'events', 'listeners', 'parser', 'unicode', 'throws', 'callback', 'reentry', 'disposed']

// Where xterm.js doesn't wrap lines again, narrowing leaves them their old length and the text past
// the edge; ours cuts them. Remember what each of its lines kept, by column, to accept that and nothing else.
const describe = cell => JSON.stringify(cellMethods.map(key => cell[key]()))
const blank = describe(new xterm.Terminal({ allowProposedApi: true }).buffer.normal.getLine(0).getCell(0))
const uncut = new WeakMap()
let watched = false

function rememberUncut(term) {
    for (const buffer of [term.buffer.normal, term.buffer.alternate]) {
        for (let y = 0; y < buffer.length; y++) {
            const line = buffer.getLine(y), kept = line._line
            // Wrapping again moves cells between lines, so nothing remembered holds any more.
            if (buffer._buffer._isReflowEnabled) uncut.delete(kept)
            else if (line.length > term.cols) {
                if (!watched) {
                    // A line that scrolls out is used again for a new one.
                    const proto = Object.getPrototypeOf(kept), copyFrom = proto.copyFrom
                    proto.copyFrom = function (...args) {
                        uncut.delete(this)
                        return copyFrom.apply(this, args)
                    }
                    watched = true
                }
                if (!uncut.has(kept)) uncut.set(kept, new Map())
                for (let x = term.cols; x < line.length; x++) uncut.get(kept).set(x, describe(line.getCell(x)))
            }
        }
    }
}

// Marks that can't join at a pending wrap move the cursor of xterm.js past the place of a pending wrap,
// its own maximum; ours stays there.
export const pastEdge = (expected, actual, cols) => expected > cols && actual === cols

export function pastEdgeReport(expected, actual, cols) {
    const [a, b] = [expected, actual].map(data => /^(\x1b\[\??\d+;)(\d+)R$/.exec(data))
    return !!a && !!b && a[1] === b[1] && pastEdge(a[2] - 1, b[2] - 1, cols)
}

function compareBuffer(a, b, cols, check, accept) {
    for (const key of bufferProps) {
        if (key === 'cursorX' && pastEdge(a[key], b[key], cols)) accept('cursor past edge')
        else check(key, a[key], b[key])
    }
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
        const kept = uncut.get(l._line)
        let end = Math.min(l.length, r.length)
        if (kept && l.length > r.length && r.length === cols && kept.has(r.length)) accept('uncut')
        else check('length', l.length, r.length, y)
        for (let x = 0; x < Math.min(l.length, r.length); x++) {
            const c = l.getCell(x, left), d = r.getCell(x, right)
            if (kept?.has(x) && describe(c) === kept.get(x) && describe(c) !== blank && describe(d) === blank) {
                accept('uncut')
                end = Math.min(end, x)
            } else cells(c, d, y, x)
        }
        if (end < l.length) {
            // What is trimmed depends on the text past the edge.
            check('translateToString', l.translateToString(false, 0, end), r.translateToString(false, 0, end), y)
        } else for (const trim of [false, true]) check('translateToString', l.translateToString(trim), r.translateToString(trim), y)
    }
}

// Do not retain live buffer views: they would show the end of the write, not
// what an event listener could read before the next character was parsed.
function snapshot(term, props) {
    const b = term.buffer.active
    const state = {}
    for (const key of props) state[key] = term[key]
    for (const key of bufferProps) state[key] = b[key]
    state.lines = Array.from({ length: b.length }, (_, y) => {
        const line = b.getLine(y)
        return line && [line.isWrapped, line.translateToString()]
    })
    return state
}

// A write runs in a later timer. A thrown parser error never reaches the
// callback. Associate just that timer with the pending write, not the harness.
const writing = new AsyncLocalStorage()
const noCallback = 'no callback'
function write(term, method, args, called) {
    return new Promise((resolve, reject) => {
        const pending = { reject, write: true }
        // After dispose() a callback may never come.
        const late = setTimeout(reject, 3000, noCallback)
        writing.run(pending, () => term[method](...args, () => {
            called?.()
            clearTimeout(late)
            pending.reject = undefined
            resolve()
        }))
    })
}

function observe(term, listen, snapshotProps, options) {
    const log = [], registered = [], states = new Map(), hooks = []
    function record(name, value) {
        log.push([name, value])
        if (snapshotProps) {
            if (!states.has(name)) states.set(name, [])
            states.get(name).push(snapshot(term, snapshotProps))
        }
    }
    for (const name of listen) {
        if (name === 'onDispose') continue
        if (name === 'onBufferChange') term.buffer.onBufferChange(b => record(name, b.type))
        else term[name](value => record(name, value))
    }
    const tagged = [], handlers = []
    let queued = 0
    const wait = () => new Promise(resolve => setTimeout(resolve, 0))
    const side = { crash: undefined }
    // Written without waiting: what follows runs before the data is parsed.
    function post(data) {
        const id = queued++
        const pending = { write: true, reject(error) { side.crash ??= error } }
        writing.run(pending, () => term.write(data, () => {
            log.push(['callback', id])
        }))
    }
    function dispose() {
        if (!side.disposed) log.push(['disposed'])
        side.disposed = true
        term.dispose()
    }
    function act(name, self) {
        switch (name) {
            case 'add': on(self.event, 'none'); break
            case 'disposeSelf': self.disposable?.dispose(); break
            case 'disposeOther': tagged.find(t => t !== self && !t.gone)?.off(); break
            case 'input': term.input('z', false); break
            case 'resize':
                if (self.event === 'onScroll' && writing.getStore()?.write) side.printing = true
                term.resize(term.cols === 7 ? 9 : 7, term.rows); break
            case 'scroll': term.scrollLines(-1); break
            case 'write': post('w'); break
            case 'dispose': dispose()
        }
    }
    function on(event, name) {
        const id = tagged.length, self = { event, uses: 0, off() { self.gone = true; self.disposable?.dispose() } }
        tagged.push(self)
        const source = event === 'onBufferChange' ? term.buffer : term
        self.disposable = source[event](value => {
            log.push(['reentry', event, id, event === 'onBufferChange' ? value.type : value])
            // Twice, so that a nested event meets the listener again, but ends.
            if (self.uses++ < 2) act(name, self)
            log.push(['reentry', event, id, 'end'])
        })
    }
    function hook(index, answer) {
        const [kind, id] = targets[index], self = {}, number = handlers.length
        handlers.push(self)
        self.disposable = term.parser[`register${kind}Handler`](id, (...data) => {
            log.push(['parser', number, term.buffer.active.cursorX, structuredClone(data)])
            if (answer === 'register' && handlers.length < 8) hook(index, 'false')
            else act(answer, self)
            const result = answer.endsWith('true')
            const done = () => { log.push(['parser', number, 'done']); return result }
            if (answer.startsWith('async')) return Promise.resolve().then(done)
            if (answer.startsWith('timer')) return new Promise(resolve => setTimeout(() => resolve(done()), 0))
            return result
        })
    }
    return {
        side,
        log, states, hooks,
        markers() {
            // IDs are process-global. Compare identity and creation order within this terminal.
            return [term.markers.map(m => [registered.indexOf(m), m.line, m.isDisposed]), registered.map(m => m && [m.line, m.isDisposed])]
        },
        async apply(op) {
            if (!Array.isArray(op) || op[0] === 'writeln') return this.call(op)
            try {
                // xterm.js throws the error of an event listener of its own again from a timer.
                const pending = { reject(error) { log.push(['throws', `later: ${String(error).split('\n')[0]}`]) } }
                return await writing.run(pending, () => this.call(op))
            } catch (error) {
                log.push(['throws', String(error)])
            }
        },
        async call(op) {
            const [method, ...args] = Array.isArray(op) ? op : ['write', op]
            switch (method) {
                case 'write': case 'writeln': return write(term, method, args)
                case 'unicode':
                    term.loadAddon(new unicode11.Unicode11Addon())
                    term.unicode.activeVersion = args[0]
                    break
                case 'parser': {
                    const [async, consume] = args
                    for (const [kind, id] of [['Csi', { final: 'm' }], ['Dcs', { intermediates: '$', final: 'q' }],
                        ['Esc', { final: 'D' }], ['Osc', 2]]) {
                        term.parser[`register${kind}Handler`](id, (...data) => {
                            const { cursorX, cursorY } = term.buffer.active
                            hooks.push([kind, cursorX, cursorY, ...data])
                            return async ? Promise.resolve(consume) : consume
                        })
                    }
                    break
                }
                case 'options': term.options = structuredClone(args[0]); return wait()
                case 'windowOption': if (options.windowOptions) term.options.windowOptions[args[0]] = args[1]; break
                case 'quiet': break
                case 'dispose': dispose(); break
                case 'post': post(args[0]); break
                case 'on': on(...args); break
                case 'off': tagged[args[0]]?.off(); break
                case 'hook': hook(...args); break
                case 'unhook': handlers[args[0]]?.disposable.dispose(); break
                case 'timerRace': {
                    const order = []
                    const timer = wait().then(() => order.push('timer'))
                    const callback = write(term, 'write', [''], () => order.push('callback'))
                    queueMicrotask(() => order.push('microtask'))
                    await Promise.all([timer, callback])
                    return order.join(' ')
                }
                case 'settle':
                    // Done once nothing has happened for some turns of the timers.
                    for (let still = 0; still < 6; still++) {
                        const before = log.length
                        await wait()
                        if (log.length !== before) still = 0
                    }
                    break
                case 'registerMarker': {
                    const marker = term.registerMarker(...args)
                    const id = registered.push(marker) - 1
                    if (listen.includes('onDispose')) marker?.onDispose(() => record('onDispose', id))
                    break
                }
                case 'disposeMarker': registered.find(m => m && !m.isDisposed)?.dispose(); break
                default: term[method](...args)
            }
        }
    }
}

// Without scrollback, xterm.js can come out of a resize with its screen reaching past the end of its buffer.
// What it shows then means nothing, so a difference found in that state ends the case and is counted apart.
const broken = term => [term.buffer.active, term.buffer.normal].some(b => b.baseY + term.rows > b.length)

export async function run({ options, ops }, { reference = ops, only, skip = [], listeners = false, missing = new Set(), accepted = new Set() } = {}) {
    const opts = { allowProposedApi: true, logLevel: 'off', ...options }
    const ref = new xterm.Terminal(structuredClone(opts)), kvt = new Terminal(structuredClone(opts))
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
    // Also of a resize that a listener does.
    ref.onResize(() => rememberUncut(ref))
    void ref.buffer // Made at the first look, which warns if that is after dispose().
    let difference, buffer, sides = []
    const accept = name => accepted.add(name)
    function check(key, expected, actual, y, x) {
        if (expected === actual || !enabled(key) || isDeepStrictEqual(expected, actual)) return
        difference = { key, buffer, y, x, expected, actual }
        throw difference
    }
    try {
        const quiet = ops[0]?.[0] === 'quiet'
        const listen = quiet ? [] : events.filter(name => (name === 'onDispose' || available(name, name === 'onBufferChange' ? kvt.buffer : kvt))
            && !skip.includes('events') && !skip.includes(name) && (listeners || enabled('events') || enabled(name)))
        const props = ['cols', 'rows', 'modes'].filter(name => available(name))
        const capture = listeners && enabled('listeners') ? props : undefined
        const a = observe(ref, listen, capture, opts), b = observe(kvt, listen, capture, opts)
        sides = [a.side, b.side]
        const keys = available('options') ? Object.keys(ref.options).filter(key => available(key, kvt.options)) : []
        const buffers = !screen.some(enabled) ? [] : ['active', 'normal', 'alternate'].filter(name => available(name, kvt.buffer))
        // A look at the markers makes ours keep track of lines.
        const text = ops.map(op => Array.isArray(op) ? '' : op.toString()).join('')
        const markers = (text.includes(']8;') || ops.some(op => op[0] === 'registerMarker')) && available('markers')
        const unicode = available('unicode')
        let scrollback = kvt.options.scrollback
        for (const [index, op] of ops.entries()) {
            if (Array.isArray(op) && op[0] in xterm.Terminal.prototype && !available(op[0])) continue
            const [left, right] = await Promise.allSettled([a.apply(reference[index]), b.apply(op)])
            if (op[0] === 'timerRace') {
                check('callback', 'microtask timer callback', left.value)
                check('callback', left.value, right.value)
            }
            const silent = [left, right].filter(result => result.reason === noCallback).length
            if (silent === 1) check('callback', left.reason, right.reason)
            if (right.status === 'rejected' && silent !== 2) return { key: 'kvt crashes', actual: String(right.reason) }
            if (left.status === 'rejected' && silent !== 2) return { key: 'xterm.js crashes', expected: String(left.reason) }
            if (b.side.crash) return { key: 'kvt crashes', actual: String(b.side.crash) }
            if (a.side.crash) return { key: 'xterm.js crashes', expected: String(a.side.crash) }
            if (quiet && index < ops.length - 1) continue
            // Ours refuses a scrollback with a fraction at once and keeps the old one. xterm.js takes it, and its
            // buffer fails later.
            if (op[0] === 'options' && op[1].scrollback % 1 && b.log.some(e => e[0] === 'throws')
                && !a.log.some(e => e[0] === 'throws' && !e[1].startsWith('later: '))) {
                check('options', scrollback, kvt.options.scrollback)
                accept('fractional scrollback')
                return
            }
            if (op[0] === 'options') scrollback = kvt.options.scrollback
            // What a disposed terminal still shows is not compared, only that it calls nobody and doesn't throw.
            // What came before in the same step is compared as ever.
            if (a.side.disposed && b.side.disposed) {
                const before = side => side.log.slice(0, side.gone ? 0 : side.log.findIndex(e => e[0] === 'disposed'))
                check('events', before(a), before(b))
                const after = side => side.log.slice(before(side).length)
                    .filter(e => e[0] !== 'disposed' && e[0] !== 'callback' && !['end', 'done'].includes(e.at(-1)))
                const known = after(a).map(e => e[0])
                for (const e of after(b)) {
                    const at = known.indexOf(e[0])
                    if (at < 0) check('disposed', 'nothing', e)
                    known.splice(at, 1)
                }
                a.gone = b.gone = true
                a.log.length = b.log.length = 0
                accept('after dispose')
                continue
            }
            if (a.hooks.length || b.hooks.length) {
                check('parser', a.hooks, b.hooks)
                a.hooks.length = b.hooks.length = 0
            }
            if (unicode) {
                check('unicode', ref.unicode.activeVersion, kvt.unicode.activeVersion)
                check('unicode', ref.unicode.versions, kvt.unicode.versions)
            }
            // Compare matching occurrences separately from event counts and order.
            for (const [event, states] of a.states) {
                const other = b.states.get(event) ?? []
                for (let i = 0; i < Math.min(states.length, other.length); i++) {
                    for (const key of Object.keys(states[i])) {
                        if (key === 'cursorX' && pastEdge(states[i][key], other[i][key], ref.cols)) {
                            accept('cursor past edge')
                            continue
                        }
                        check('listeners', [event, key, states[i][key]], [event, key, other[i][key]])
                    }
                }
            }
            a.states.clear()
            b.states.clear()
            for (const key of props) check(key, ref[key], kvt[key])
            for (const key of keys) if (ref.options[key] !== kvt.options[key]) check('options', [key, ref.options[key]], [key, kvt.options[key]])
            if (markers) {
                // xterm.js also lists the markers of its own hyperlinks.
                const [list, registered] = a.markers()
                const own = list.filter(([id]) => id >= 0)
                if (own.length < list.length) accept('link markers')
                check('markers', [own, registered], b.markers())
            }
            if (!isDeepStrictEqual(a.log, b.log)) {
                const move = a.log.findIndex(e => e[0] === 'onCursorMove')
                if (move >= 0 && !b.log.some(e => e[0] === 'onCursorMove')
                    && pastEdge(ref.buffer.active.cursorX, kvt.buffer.active.cursorX, ref.cols)) {
                    accept('cursor past edge')
                    a.log.splice(move, 1)
                }
                const replies = b.log.filter(e => e[0] === 'onData')
                for (const [i, reply] of a.log.filter(e => e[0] === 'onData').entries()) {
                    if (!replies[i] || !pastEdgeReport(reply[1], replies[i][1], ref.cols)) continue
                    accept('cursor past edge')
                    reply[1] = replies[i][1]
                }
                for (const name of new Set([...a.log, ...b.log].map(e => e[0]))) {
                    const matches = e => e[0] === name
                    check(name, a.log.filter(matches), b.log.filter(matches))
                }
                check('events', a.log, b.log)
            }
            a.log.length = b.log.length = 0
            for (const name of buffers) {
                if (name !== 'active' && ref.buffer[name] === ref.buffer.active && kvt.buffer[name] === kvt.buffer.active) continue
                buffer = name
                compareBuffer(ref.buffer[name], kvt.buffer[name], ref.cols, check, accept)
                buffer = undefined
            }
        }
    } catch (error) {
        // Reading a disposed terminal can throw.
        if (error !== difference) return { key: 'kvt crashes', actual: String(error.stack).slice(0, 300) }
        // xterm.js prints on to the end of the run with the width it had, even past the end of the row.
        if (sides.length && sides.every(side => side.printing)) {
            accept('resize while printing')
            return
        }
        return broken(ref) ? { ...difference, key: 'xterm.js breaks its buffer', field: difference.key } : difference
    } finally {
        ref.dispose()
        kvt.dispose()
    }
}

// Delete contiguous chunks down to single operations, then single code points or bytes.
async function shrink(items, fails) {
    for (let n = items.length; n; n = Math.floor(n / 2)) {
        for (let i = 0; i < items.length;) {
            const less = items.slice(0, i).concat(items.slice(i + n))
            if (await fails(less)) items = less
            else i += n
        }
    }
    return items
}

export async function reduce({ options, ops }, key, skip) {
    // Order failures require equal per-event streams. Don't reduce them to a
    // missing event or changed payload. Crashes may need a listener installed.
    const only = key.endsWith(' crashes') ? undefined : key === 'events' ? [key, ...events] : [key]
    const filter = { only, skip, listeners: key === 'listeners' }
    const fails = async (ops, opts = options) => (await run({ options: opts, ops }, filter))?.key === key
    ops = await shrink(ops, fails)
    if (await fails(ops, {})) options = {}
    else options = Object.fromEntries(await shrink(Object.entries(options), entries => fails(ops, Object.fromEntries(entries))))
    // Prefer a readable string if the bug survives a change of decoder. Keep
    // byte boundaries where the cut itself is essential to the reproduction.
    for (let i = 0; i < ops.length; i++) {
        if (Buffer.isBuffer(ops[i]) && isUtf8(ops[i])) {
            const text = ops.with(i, ops[i].toString())
            if (await fails(text)) ops = text
        }
    }
    let before
    do {
        before = ops
        for (let i = 1; i < ops.length;) {
            if (typeof ops[i - 1] === 'string' && typeof ops[i] === 'string') {
                const joined = ops.toSpliced(i - 1, 2, ops[i - 1] + ops[i])
                if (await fails(joined)) {
                    ops = joined
                    continue
                }
            }
            i++
        }
        for (let i = 0; i < ops.length; i++) {
            if (Array.isArray(ops[i])) continue
            const pack = typeof ops[i] === 'string' ? chars => chars.join('') : bytes => Buffer.from(bytes)
            const chars = [...ops[i]]
            const less = await shrink(chars, part => fails(ops.with(i, pack(part))))
            if (less !== chars) ops = ops.with(i, pack(less))
        }
        ops = await shrink(ops, fails)
    } while (before !== ops)
    return { options, ops }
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

// xterm.js 6 mistakes a held-back continuation with zero payload for a
// missing byte. Verify the exact split in isolation and move ONLY the oracle's
// cut before the character. The full original kvt run must then agree too.
export async function lostText({ options, ops }, filter) {
    let witness
    const reference = ops.slice()
    for (let i = 1; i < ops.length; i++) {
        const a = reference[i - 1], b = ops[i]
        if (!(a instanceof Uint8Array && b instanceof Uint8Array) || a.at(-1) !== 0x80) continue
        const held = a.at(-2) >= 0xe0 ? 2 : 3
        const prefix = a.slice(-held)
        if (prefix.length !== held || prefix[0] < 0xe0) continue
        const length = prefix[0] < 0xf0 ? 3 : 4
        if (held >= length || b.length < length - held) continue
        const suffix = b.slice(0, length - held)
        if (!isUtf8(Buffer.concat([prefix, suffix]))) continue
        const small = { options: {}, ops: [prefix, suffix] }
        const diff = await run(small, { only: ['cursorX'] })
        if (diff?.expected !== 0 || diff.actual <= 0) continue
        witness ??= small
        reference[i - 1] = a.slice(0, -held)
        reference[i] = Buffer.concat([prefix, b])
    }
    if (witness && !await run({ options, ops }, { ...filter, reference })) return witness
}

// Overlap independent write timers, never operations on the same terminal.
// Report in seed order even when a shorter case finishes first.
async function* results(inputs, filter, batchSize) {
    let pending = []
    for (const [id, input] of inputs) {
        const accepted = new Set()
        pending.push(run(input, { ...filter, accepted }).then(diff => [id, input, diff, accepted]))
        if (pending.length === batchSize) {
            yield* await Promise.all(pending)
            pending = []
        }
    }
    yield* await Promise.all(pending)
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
    --skip events   exclude event comparisons; observations: ${fields}
    --only listeners   compare state during callbacks (enabled by default for --class listeners)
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
        if (!values.files && !classes.includes(kind)) throw Error(`Unknown class ${kind}`)
        filter.listeners = kind === 'listeners' || !!filter.only?.includes('listeners')
        const failures = new Map()
        const repros = new Map()
        const intended = { uncut: 0, 'link markers': 0, 'cursor past edge': 0, 'fractional scrollback': 0, 'after dispose': 0, 'resize while printing': 0 }
        let total = 0, crashes = 0, lost = 0, breaks = 0
        const inputs = values.files ? files(values.files, seed) : cases(kind)
        const batchSize = values.files || count < 8 ? 1 : 8
        for await (const [id, input, diff, accepted] of results(inputs, filter, batchSize)) {
            total++
            for (const name of accepted) intended[name]++
            if (!diff) continue
            if (diff.key === 'xterm.js breaks its buffer') {
                if (!breaks++) console.log(kind, id, JSON.stringify(diff).slice(0, 500))
                continue
            }
            if (diff.key === 'xterm.js crashes') {
                crashes++
                if (crashes > 1 && !values.all) continue
            } else {
                const split = diff.key === 'kvt crashes' ? undefined : await lostText(input, filter)
                if (split) {
                    if (!lost || values.all) console.log(kind, id, 'xterm.js loses text', JSON.stringify(split))
                    lost++
                    continue
                }
                process.exitCode = 1
            }
            if (!failures.has(diff.key)) console.log(kind, id, JSON.stringify(diff).slice(0, 500))
            if (diff.key !== 'xterm.js crashes') failures.set(diff.key, (failures.get(diff.key) ?? 0) + 1)
            if (values.survey && !diff.key.endsWith(' crashes')) continue
            const small = await reduce(input, diff.key, filter.skip)
            const label = JSON.stringify(small) + ' ' + JSON.stringify(await run(small, { ...filter, only: [diff.key] }))
            repros.set(label, (repros.get(label) ?? 0) + 1)
            if (!values.all && !values.survey && diff.key !== 'xterm.js crashes') break
        }
        for (const [label, hits] of repros) console.log(`${hits}×`, label)
        console.log(kind, total, 'cases,', crashes, 'xterm.js crashes, xterm.js loses text:', lost, 'breaks its buffer:', breaks,
            'kept on purpose:', intended, 'failures:', Object.fromEntries(failures))
    }
    if (missing.size) console.log('Not available (skipped):', [...missing].sort().join(', '))
}

if (import.meta.main) {
    process.on('uncaughtException', error => {
        const pending = writing.getStore()
        if (!pending?.reject) throw error
        pending.reject(error)
    })
    await main()
}
