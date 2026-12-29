// ParserApi and identifier rules from xterm.js. Copyright (c) 2019-2021 The xterm.js authors. MIT.
import type { IFunctionIdentifier, IParser, IDisposable } from '@xterm/headless'
import type { Core } from './core.ts'

const ESC = 1, CSI = 2, DCS = 3, OSC = 4, LONG_OSC = 7
// InputHandler already owns lists for these identifiers before the first user hook.
const builtins = new Set([0, 1, 2, 4, 8, 10, 11, 12, 104, 110, 111, 112])
const LIMIT = 10_000_000 // UTF-16 code units, not bytes

type Result = boolean | Promise<boolean>
type Params = (number | number[])[]
type Handler = (header: Uint32Array, data: string) => Result

function identifier(id: IFunctionIdentifier, min = 64): number {
    let n = 0
    if (id.prefix) {
        if (id.prefix.length > 1) throw new Error('only one byte as prefix supported')
        n = id.prefix.charCodeAt(0)
        if (n && (n < 60 || n > 63)) throw new Error('prefix must be in range 0x3c .. 0x3f')
    }
    if (id.intermediates) {
        if (id.intermediates.length > 2) throw new Error('only two bytes as intermediates are supported')
        for (let i = 0; i < id.intermediates.length; i++) {
            const c = id.intermediates.charCodeAt(i)
            if (c < 32 || c > 47) throw new Error('intermediate must be in range 0x20 .. 0x2f')
            n = n << 8 | c
        }
    }
    if (id.final.length !== 1) throw new Error('final must be a single byte')
    const c = id.final.charCodeAt(0)
    if (c < min || c > 126) throw new Error(`final must be in range ${min} .. 126`)
    return n << 8 | c
}

// Each callback sees its own arrays, even if the previous callback mutated them.
function params(header: Uint32Array): Params {
    const out: Params = []
    for (let i = 1; i < header.length;) {
        out.push(header[i++])
        if (header[i] !== 0x80000000) continue
        const sub: number[] = []
        while (header[i] === 0x80000000) {
            sub.push(header[i + 1] | 0)
            i += 2
        }
        out.push(sub)
    }
    return out
}

export class Parser implements IParser {
    private core: Core
    private handlers = new Map<number, Handler[]>()
    constructor(core: Core) { this.core = core }
    // xterm.js selects a live list at the end of the header. An empty list is
    // still live after disposing its last handler, unlike an absent list.
    private joined?: { active: boolean }
    private watched = 0
    private longOsc = 0
    get active(): boolean { return !!this.diagnostic || this.watched !== 0 || !!this.currentList() }
    private currentList() {
        if (this.joined && !this.core.joined) this.joined = undefined
        return this.joined
    }

    dispose(): void {
        this.handlers.clear()
        this.core.watchHook(0, 0, true)
        this.watched = 1
        this.joined = undefined
    }

    registerCsiHandler(id: IFunctionIdentifier, callback: (params: Params) => Result): IDisposable {
        const key = identifier(id)
        return this.register(CSI, key, header => {
            if (key === 116 && !(this.core.windowFlags & 1 << Math.min(24, header[1]))) return true
            return callback(params(header))
        })
    }
    registerEscHandler(id: IFunctionIdentifier, callback: () => Result): IDisposable {
        return this.register(ESC, identifier(id, 48), () => callback())
    }
    registerDcsHandler(id: IFunctionIdentifier, callback: (data: string, params: Params) => Result): IDisposable {
        return this.register(DCS, identifier(id), (header, data) => callback(data, params(header)))
    }
    registerOscHandler(id: number, callback: (data: string) => Result): IDisposable {
        return this.register(OSC, id, (_, data) => callback(data))
    }
    // Called where xterm.js's own handler would be: after all others, unless one of them returned true.
    observeOsc(id: number, callback: (data: string) => void): IDisposable {
        return this.register(OSC, id, (_, data) => {
            callback(data)
            return false
        }, true)
    }

    addCsiHandler = this.registerCsiHandler
    addDcsHandler = this.registerDcsHandler
    addEscHandler = this.registerEscHandler
    addOscHandler = this.registerOscHandler

    private diagnostic?: (kind: number, id: number, values: Params, data: string) => void
    logUnknown(diagnostic: NonNullable<Parser['diagnostic']>): IDisposable {
        this.diagnostic = diagnostic
        this.core.watchHook(0, 0, true)
        return { dispose: () => {
            this.diagnostic = undefined
            if (!this.core.isDisposed) this.core.watchHook(0, 0, false)
        } }
    }

    private register(kind: number, id: number, callback: Handler, last = false): IDisposable {
        const long = kind === OSC && id > 0xffffffff
        if (!long && id !== (id >>> 0)) return { dispose() {} }
        const key = long ? -id : kind * 0x100000000 + id
        let list = this.handlers.get(key)
        const current = this.currentList()
        if (long) {
            if (!list?.length && !this.longOsc++) this.core.watchHook(LONG_OSC, 0, true)
        } else if (this.core.watchHook(kind, id, true)) {
            const joined = this.joined = current ?? {
                active: !!list || (kind === OSC ? builtins.has(id) : id === 0x2471) // DCS $q
            }
            const offset = joined.active ? this.core.payload().length : 0
            const handler = callback
            callback = (header, data) => {
                if (this.currentList() !== joined) return handler(header, data)
                return joined.active && handler(Uint32Array.of(id, 0), data.slice(offset))
            }
        }
        if (!list) this.handlers.set(key, list = [])
        if (!list.length) this.watched++
        if (last) list.unshift(callback)
        else list.push(callback)
        return { dispose: () => {
            const at = list.indexOf(callback)
            if (at === -1) return
            list.splice(at, 1)
            if (!list.length && this.handlers.get(key) === list) {
                this.watched--
                if (kind === ESC || kind === CSI) this.handlers.delete(key)
                if (long) {
                    if (!--this.longOsc) this.core.watchHook(LONG_OSC, 0, false)
                    return
                }
                const current = this.currentList()
                if (this.core.watchHook(kind, id, false)) this.joined = current ?? { active: true }
            }
        } }
    }

    dispatch(kind: number, header: Uint32Array, data: string): Result {
        let id = header[0]
        if (kind === LONG_OSC) {
            kind = OSC
            id = -1
            let i = 0
            for (; i < data.length && data[i] !== ';'; i++) {
                const code = data.charCodeAt(i)
                if (code < 48 || code > 57) return true
                id = Math.max(id, 0) * 10 + code - 48
            }
            data = data.slice(i + 1)
        }
        if (data.length > LIMIT) return true
        const list = this.handlers.get(id > 0xffffffff ? -id : kind * 0x100000000 + id)
        const payload = kind === OSC || kind === DCS
        // OSC and DCS select their fallback at the header, not when a handler declines.
        if (this.diagnostic && (!payload || (!list?.length && !this.core.isDisposed &&
            !(kind === OSC ? builtins.has(id) : id === 0x2471)))) {
            const log = () => this.diagnostic?.(kind, id, params(header), data)
            if (list?.length) return this.call(list, list.length - 1, header, data, payload, this.core.isDisposed, log)
            log()
        }
        if (!list) return this.core.isDisposed
        return this.call(list, list.length - 1, header, data, payload, this.core.isDisposed)
    }

    private fallback?: () => Result
    resume(done: boolean): Result {
        const next = this.fallback
        this.fallback = undefined
        return done || (next?.() ?? this.core.isDisposed)
    }

    private call(list: Handler[], i: number, header: Uint32Array, data: string, payload: boolean, disposed: boolean, log?: () => void): Result {
        for (; i >= 0; i--) {
            const result = list[i](header, data)
            if (result === true) return true
            if (result instanceof Promise) {
                const timer = this.core.warnSlowHandlers
                    ? setTimeout(() => console.warn('async parser handler taking longer than 5000 ms'), 5000)
                    : undefined
                // Disposal clears the active OSC/DCS list. ESC and CSI resume
                // from a saved reference to their list even after disposal.
                this.fallback = () => (payload && !disposed && this.core.isDisposed) || this.call(list, i - 1, header, data, payload, disposed, log)
                // Only OSC and DCS release their payload in a promise continuation.
                const waiting = payload ? result.then(done => done) : result
                return waiting.then(done => {
                    clearTimeout(timer)
                    return done !== false
                }, error => {
                    clearTimeout(timer)
                    queueMicrotask(() => { throw error })
                    // WriteBuffer adopts a fresh promise before resuming the fallback.
                    return Promise.resolve(false)
                })
            }
        }
        log?.()
        return disposed
    }
}
