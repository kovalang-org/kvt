import { debugLog } from './log.ts'
import { Internals } from './internals.ts'
import type { Terminal as ITerminal, ITerminalOptions, ITerminalInitOnlyOptions, IBuffer, IBufferNamespace,
    IMarker, IModes, IParser, IUnicodeHandling, ITerminalAddon } from '@xterm/headless'
import { UnicodeApi } from './unicode.ts'
import { Buffer } from './buffer.ts'
import { Core } from './core.ts'
import { Links, Markers } from './markers.ts'
import { Emitter } from './events.ts'
import { options, type Options } from './options.ts'

function integers(...values: number[]): void {
    for (const v of values) if (isNaN(v) || v % 1 !== 0) throw new Error('This API only accepts integers')
}

// Yield to I/O between slices without a timer's minimum delay. A replaced timer
// belongs to the caller's clock, including when only setTimeout is mocked.
// A clock installed before import may be a bound function (node:test), a
// Sinon clock (Vitest and modern Jest), or a Jest mock.
const timer = globalThis.setTimeout
const clearTimer = globalThis.clearTimeout
const initialTimer = timer?.name === 'setTimeout' && !('clock' in timer) && !('_isMockFunction' in timer) ? timer : undefined
function schedule(run: () => void): void {
    if (globalThis.setTimeout !== initialTimer) {
        setTimeout(run)
        return
    }
    // Whichever comes first runs the write. Timers fire in order, so with one of our own
    // a zero-delay timer that a program starts after write() always finds the text there.
    const late = initialTimer(() => {
        cancel()
        run()
    })
    const soon = () => {
        clearTimer(late)
        run()
    }
    let cancel: () => void
    if (typeof setImmediate === 'function') {
        const immediate = setImmediate(soon)
        cancel = () => clearImmediate(immediate)
    } else if (typeof MessageChannel === 'function') {
        const { port1, port2 } = new MessageChannel()
        cancel = () => {
            port1.close()
            port2.close()
        }
        port1.onmessage = () => {
            cancel()
            soon()
        }
        port2.postMessage(null)
    } else cancel = () => {}
}

let warnedSync = false

export class Terminal implements ITerminal {
    #core: Core
    #internal?: Internals
    get _core(): Internals {
        return this.#internal ??= new Internals(this, this.#core, this.#events, this.#settings, this.#namespace,
            (data, limit, warn) => this.#writeSync(data, limit, warn), alternate => this.#marksOf(alternate).lines,
            (data, wasUserInput) => this.#input(data, wasUserInput))
    }
    #settings: Options
    #publicOptions: () => Options
    #buffers?: { active: Buffer, normal: Buffer, alternate: Buffer, onBufferChange: IBufferNamespace['onBufferChange'] }
    #events = {
        bell: this.#watched<void>(1), binary: new Emitter<string>(), data: this.#watched<string>(4),
        cursorMove: new Emitter<void>(), lineFeed: this.#watched<void>(8), scroll: this.#watched<number>(16),
        resize: new Emitter<{ cols: number, rows: number, colsChanged: boolean, rowsChanged: boolean }>(), title: this.#watched<string>(2),
        writeParsed: new Emitter<void>(), buffer: this.#watched<IBuffer>(32)
    }
    get onBell() { return this.#events.bell.event }
    get onBinary() { return this.#events.binary.event }
    get onData() { return this.#events.data.event }
    get onCursorMove() { return this.#events.cursorMove.event }
    get onLineFeed() { return this.#events.lineFeed.event }
    get onScroll() { return this.#events.scroll.event }
    get onResize() { return this.#events.resize.event }
    get onTitleChange() { return this.#events.title.event }
    get onWriteParsed() { return this.#events.writeParsed.event }

    constructor(initial?: ITerminalOptions & ITerminalInitOnlyOptions) {
        const { publicOptions, values } = options(initial ?? {}, key => {
            if (['windowsPty', 'windowsMode', 'convertEol', 'scrollback', 'reflowCursorLine',
                'scrollOnEraseInDisplay', 'tabStopWidth', 'cursorBlink', 'cursorStyle',
                'termName'].includes(key)) this.#keepViewport(() => this.#core.configure(values))
            if (key === 'logLevel') this.#logging()
            if (key === 'scrollback') this.#marks?.trim()
        }, key => {
            if (key === 'cols' || key === 'rows') {
                const size = this.#core.resetSize
                if (size) {
                    values.cols = size & 0xffff
                    values.rows = size >>> 16
                }
                return
            }
            // Preserve the supplied JS value (even a non-boolean) until a sequence replaces it.
            const modes = this.#core.takeOptionModes()
            const changed = modes >>> 16
            if (changed & 2) values.convertEol = !!(modes & 2)
            if (changed & 1024) values.cursorBlink = !!(modes & 1024)
        })
        this.#settings = values
        this.#publicOptions = publicOptions
        this.#core = new Core(Math.max(values.cols, 2), Math.max(values.rows, 1), values.scrollback, () => {
            this.#queue.length = this.#pending = 0
        })
        this.#core.onEvents = events => this.#flush(events)
        this.#core.configure(values)
        this.#logging()
    }
    #stopLogging?: () => void
    #logging(): void {
        const level = this.#settings.logLevel
        const enabled = level === 'debug' || level === 'trace'
        if (enabled === !!this.#stopLogging) return
        this.#stopLogging?.()
        this.#stopLogging = enabled ? debugLog(this.#settings, this.#core, this.#events.data) : undefined
        this.#watch(4, this.#events.data.active)
    }
    #mask = 0
    #watched<T>(kind: number): Emitter<T> {
        return new Emitter(active => this.#watch(kind, active))
    }
    #watch(kind: number, active: boolean): void {
        this.#mask = active ? this.#mask | kind : this.#mask & ~kind
        let mask = this.#mask
        if (mask & (128 | 1024)) mask |= 64 | 32
        if (this.#stopLogging) mask |= 4
        if (!this.#core.failure) this.#core.watch(mask)
    }
    #flush(mask: number): void {
        if (mask & 1024) this.#readLinks()
        if (mask & 2048) this.#links?.mark(this.#core.top - this.#core.oldest + this.#core.cursorY, () => this.#addMarker(0))
        if (mask & (256 | 512)) {
            this.#resize(mask & 256 ? 132 : 80, this.rows)
            this.reset()
        }
        if (mask & 1) this.#events.bell.fire()
        if (mask & 2) this.#events.title.fire(this.#core.notification())
        if (mask & 4) this.#input(this.#core.notification(), false)
        if (mask & 64) this.#forgetBuffer()
        if (mask & 128) this.#activeMarks.splice()
        if (mask & 16) this.#events.scroll.fire(this.#namespace.active.viewportY)
        if (mask & 32) {
            if (this.#mask & 1024) this.#readLinks()
            if (!this.#core.isAlternate && this.#altMarks) {
                for (const marker of this.#altMarks.list.slice()) marker.dispose()
            }
            if (this.#core.isAlternate) this.#altMarks?.rebase()
            this.#events.buffer.fire(this.#namespace.active)
        }
        if (mask & 8) this.#events.lineFeed.fire()
    }
    get cols(): number { return this.#core.cols }
    get rows(): number { return this.#core.rows }
    get options(): Options { return this.#publicOptions() }
    set options(value: ITerminalOptions) {
        const options = this.#publicOptions() as Record<string, unknown>
        for (const key in value) options[key] = value[key as keyof ITerminalOptions]
    }

    #checkProposedApi(): void {
        if (!this.#settings.allowProposedApi) throw new Error('You must set the allowProposedApi option to true to use proposed API')
    }
    get parser(): IParser { this.#checkProposedApi(); return this.#core.parser }
    get unicode(): IUnicodeHandling { this.#checkProposedApi(); return new UnicodeApi(this.#core) }
    get buffer(): IBufferNamespace {
        this.#checkProposedApi()
        return this.#namespace
    }
    get #namespace() {
        const core = this.#core
        return this.#buffers ??= {
            normal: new Buffer(core, 'normal'), alternate: new Buffer(core, 'alternate'),
            get active() { return core.isAlternate ? this.alternate : this.normal },
            onBufferChange: this.#events.buffer.event
        }
    }

    #queue: { data: string | Uint8Array, done?: () => void }[] = []
    #pending = 0
    #startX = 0
    #startY = 0
    #userInput = false
    write(data: string | Uint8Array, done?: () => void): void { this.#write(data, done) }
    #write(data: string | Uint8Array, done?: () => void): void {
        if (this.#core.failure) throw this.#core.failure
        if (this.#pending > 50_000_000) throw new Error('write data discarded, use flow control to avoid losing data')
        this.#pending += data.length
        if (this.#queue.push({ data, done }) !== 1) return
        if (this.#userInput) {
            this.#userInput = false
            this.#drain()
        } else schedule(this.#run)
    }
    writeln(data: string | Uint8Array, done?: () => void): void {
        this.#write(data)
        this.#write('\r\n', done)
    }
    #run = () => this.#drain()
    #draining = false
    #syncCalls = 0
    #writeSync(data: string | Uint8Array, limit?: number, warn = true): void {
        if (this.#core.failure) throw this.#core.failure
        if (warn && !warnedSync && this.#core.warnSlowHandlers) {
            warnedSync = true
            const message = 'writeSync is unreliable and will be removed soon.'
            if (this.#settings.logger) this.#settings.logger.warn(message)
            else console.warn('xterm.js: ' + message)
        }
        if (limit !== undefined && this.#syncCalls > limit) {
            this.#syncCalls = 0
            return
        }
        this.#syncCalls++
        this.#pending += data.length
        this.#queue.push({ data })
        // Finish pending writes in order. Never reenter a parser or replay its current chunk.
        if (!this.#draining) this.#drain(0, Infinity)
    }
    // Keep the current write queued through its callback: more writes can arrive from there or
    // from a parser handler. Only an asynchronous handler yields within one write.
    #drain(count = 0, start = performance.now(), resume?: boolean): void {
        if (this.#draining && resume === undefined) return
        this.#draining = true
        while (count < this.#queue.length) {
            const { data, done } = this.#queue[count++]
            if (resume === undefined && this.#events.cursorMove.active) {
                this.#startX = this.#core.cursorX
                this.#startY = this.#core.cursorY
            }
            const waiting = resume === undefined ? this.#core.feed(data) : this.#core.resume(resume)
            if (waiting) {
                waiting.then(result => {
                    if (this.#core.failure) return
                    if (performance.now() - start >= 12) {
                        schedule(() => this.#drain(count - 1, undefined, result))
                    } else this.#drain(count - 1, start, result)
                }).catch(error => {
                    if (error !== this.#core.failure) throw error
                    // A trap on resume, or in the next queued write, is still a
                    // parser exception. There is no promise on the public API.
                    queueMicrotask(() => { throw error })
                })
                return
            }
            resume = undefined
            if (this.#events.cursorMove.active &&
                (this.#core.cursorX !== this.#startX || this.#core.cursorY !== this.#startY)) this.#events.cursorMove.fire()
            done?.()
            this.#pending -= data.length
            if (count < this.#queue.length && performance.now() - start >= 12) break
        }
        if (count < this.#queue.length) {
            this.#queue = this.#queue.slice(count)
            schedule(this.#run)
        } else this.#queue.length = 0
        this.#draining = false
        this.#syncCalls = 0
        if (start !== Infinity) this.#events.writeParsed.fire()
    }
    input(data: string, wasUserInput = true): void { this.#input(data, wasUserInput) }
    #input(data: string, wasUserInput = true): void {
        if (this.#settings.disableStdin) return
        if (wasUserInput && !this.#core.isDisposed) {
            if (this.#settings.scrollOnUserInput && this.#buffers) {
                const b = this.#buffers.active
                if (b.viewportY !== b.baseY) this.#scrollToBottom()
            }
            this.#userInput = true
        }
        this.#events.data.fire(data)
    }
    #keepViewport(change: () => void): void {
        if (this.#buffers) this.#buffers.normal.keepViewport(change)
        else change()
    }
    resize(cols: number, rows: number): void {
        integers(cols, rows)
        if (cols === this.#core.cols && rows === this.#core.rows) return
        this.#resize(Math.max(cols, 2), Math.max(rows, 1))
    }
    #resize(cols: number, rows: number): void {
        const event = { cols, rows, colsChanged: cols !== this.#core.cols, rowsChanged: rows !== this.#core.rows }
        if (!(this.#mask & 1024)) this.#readLinks()
        // The alternate buffer never reflows. Shrinking it pops rows below the cursor, and growing it
        // with the cursor at the bottom takes back rows that scrolled off. The rest above is trimmed.
        let trim = 0
        if (this.#altMarks && this.#core.isAlternate) {
            const { top, oldest, cursorY, rows: old } = this.#core
            const above = top - oldest
            trim = rows < old ? above + Math.max(0, cursorY + 1 - rows)
                : above - (cursorY === old - 1 ? Math.min(above, rows - old) : 0)
        }
        this.#keepViewport(() => this.#marks ? this.#marks.resize(cols, rows) : this.#core.resize(cols, rows))
        this.#altMarks?.rebase()
        if (trim > 0) this.#altMarks?.change(-1, trim)
        this.#events.resize.fire(event)
    }
    #resetModes?: number
    get modes(): IModes {
        // Bits of Terminal.modes in mode.kova.
        const m = this.#resetModes ?? this.#core.modes
        const on = (n: number) => !!(m & 1 << n)
        const modes: IModes = {
            applicationCursorKeysMode: on(8), applicationKeypadMode: on(6), bracketedPasteMode: on(19),
            insertMode: on(0), mouseTrackingMode: on(22) ? 'x10' : on(11) ? 'vt200' : on(13) ? 'drag' : on(14) ? 'any' : 'none',
            originMode: on(3), reverseWraparoundMode: on(4), sendFocusMode: on(15), synchronizedOutputMode: on(20),
            wraparoundMode: on(2)
        }
        // Of xterm.js 6.1, whose SerializeAddon hides the cursor where this is missing. Not listed, as 6.0 has no such mode.
        return Object.defineProperty(modes, 'showCursor', { value: on(7) })
    }
    #links?: Links
    #altMarks?: Markers
    #marks?: Markers
    get #activeMarks() { return this.#marksOf(this.#core.isAlternate) }
    #marksOf(alternate: boolean): Markers {
        const { normal, alternate: other } = this.#namespace
        return alternate ? this.#altMarks ??= new Markers(this.#core, other, () => this.#watchMarkers())
            : this.#marks ??= new Markers(this.#core, normal, () => this.#watchMarkers())
    }
    get markers(): readonly IMarker[] {
        this.#checkProposedApi()
        this.#observeLinks()
        return this.#activeMarks.list
    }
    registerMarker(offset = 0): IMarker | undefined {
        this.#checkProposedApi()
        integers(offset)
        if (this.#core.isAlternate) return undefined
        this.#observeLinks()
        return this.#addMarker(offset)
    }
    #observeLinks(): void {
        if (this.#mask & 1024) return
        this.#watch(1024, true)
        this.#readLinks()
    }
    #readLinks(): void {
        const data = this.#core.linkMarks()
        if (!data.length) return
        const links = this.#links ??= new Links(this.#core)
        const cursor = this.#core.top - this.#core.oldest + this.#core.cursorY
        for (let i = 0; i < data.length; i += 4) {
            const key = data[i + 2] || data[i + 3] ? `${data[i + 2]}:${data[i + 3]}` : undefined
            if (!data[i + 1]) links.open(key)
            if (data[i] === 0xffffffff) continue
            const line = this.#core.line(data[i]) - this.#core.oldest
            if (line < 0) continue
            // Not for links that are gone: whether those were read at all depends on when somebody looked.
            if (!(this.#mask & 1024)) this.#watch(1024, true)
            links.mark(line, () => this.#addMarker(line - cursor))
        }
        links.finish()
    }
    #watchMarkers(): void {
        this.#watch(128, !!(this.#marks?.active || this.#altMarks?.active))
    }
    #addMarker(offset: number) { return this.#activeMarks.add(offset) }
    addMarker(offset: number): IMarker | undefined { return this.registerMarker(offset) }
    scrollLines(amount: number): void { this.#scrollLines(amount) }
    #scrollLines(amount: number): void {
        integers(amount)
        const buffers = this.#namespace
        const b = buffers.active
        const from = b.viewportY
        if (amount < 0 && !from) return
        b.scrollTo(from + amount, b === buffers.normal ? buffers.alternate : buffers.normal)
        // A pinned viewport needs RIS notifications even without marker tracking.
        this.#watch(64, buffers.normal.isPinned)
        if (b.viewportY !== from) this.#events.scroll.fire(b.viewportY)
    }
    scrollPages(amount: number): void { integers(amount); this.#scrollLines(amount * (this.#core.rows - 1)) }
    scrollToLine(line: number): void {
        integers(line)
        const amount = line - this.#namespace.active.viewportY
        if (amount) this.#scrollLines(amount)
    }
    scrollToTop(): void { this.#scrollLines(-this.#namespace.active.viewportY) }
    scrollToBottom(): void { this.#scrollToBottom() }
    #scrollToBottom(): void {
        const b = this.#namespace.active
        this.#scrollLines(b.baseY - b.viewportY)
    }
    clear(): void {
        const b = this.#namespace.active
        if (!b.baseY && !b.cursorY) return
        if (!(this.#mask & 1024)) this.#readLinks()
        this.#core.clear()
        this.#marks?.rebase()
        this.#altMarks?.rebase()
        // clear leaves user scrolling enabled; the pinned line is now at or above the top.
        this.#events.scroll.fire(0)
    }
    #forgetBuffer(): void {
        // Reset replaces the buffer. Old markers remain valid objects, but no longer track output.
        if (this.#marks || this.#altMarks) {
            this.#links = this.#altMarks = this.#marks = undefined
            this.#watch(128, false)
        }
        if (this.#mask & 64) this.#watch(64, false)
        this.#buffers?.normal.unpin()
        this.#buffers?.alternate.unpin()
    }
    reset(): void {
        // Buffer activation fires synchronously before xterm.js resets its mode service.
        const previous = this.#resetModes
        this.#resetModes = previous ?? this.#core.modes
        try {
            this.#core.reset()
            this.#forgetBuffer()
            this.#events.scroll.fire(0)
            if (this.#buffers) this.#events.buffer.fire(this.#buffers.normal)
        } finally {
            this.#resetModes = previous
        }
    }
    #addons: ITerminalAddon[] = []
    loadAddon(addon: ITerminalAddon): void {
        const dispose = addon.dispose
        this.#addons.push(addon)
        addon.dispose = () => {
            const at = this.#addons.indexOf(addon)
            if (at < 0) return
            this.#addons.splice(at, 1)
            dispose.apply(addon)
        }
        if (typeof addon.activate !== 'function') throw new TypeError('t.activate is not a function')
        addon.activate(this)
    }
    dispose(): void {
        if (this.#core.isDisposed) return
        this.#core.dispose()
        // xterm.js lets go of what could keep the host's objects alive.
        Object.assign(this.#settings, { linkHandler: null, documentOverride: null })
        for (const emitter of Object.values(this.#events)) emitter.dispose()
        for (const addon of this.#addons.slice().reverse()) addon.dispose()
    }
}
