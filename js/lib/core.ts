// One kvt terminal, and where what is read of it lies.
//
// A call into the wasm costs far more than reading an array, so cells are read where they are in its memory. `version`
// counts the terminal's changes: whatever knows a place there compares it, and asks again. A line keeps its number here
// while it is kept: it is not a place in the buffer.
import { windowFlags, type Options } from './options.ts'
import { Cell, emptyExtended } from './cell.ts'
import { InputText, payloadText } from './text.ts'
import { Parser } from './parser.ts'
import { instantiate, type Input, type Term, type Library } from '#kvt'
import { Unicode } from './unicode.ts'

// `STATE` and `LINES` of src/headless.kova.
const STATE = 9
// Set by tools/build.mjs: whether this is the build for tests in which nearly all output waits to be read.
declare const WAIT_EARLY: boolean
const LINES = 32
const SHORT = 256
// Use the 64-bit line space here; wasm periodically subtracts LINE_SHIFT from a screen.
const ALTERNATE = 2 ** 48
const RAW_ALTERNATE = 2 ** 30
const LINE_SHIFT = 2 ** 29
// Numbers a style has in `styles`: xterm's `fg` and `bg`.
const STYLE = 2

// kvt clamps a side silently; that would give our cell arrays the wrong stride.
function checkSize(cols: number, rows: number): void {
    if (cols > 32767 || rows > 32767) throw new Error('Maximum terminal dimension is 32767')
}

// xterm.js adds the width repeatedly; only integer stop positions are reachable.
function tabInterval(width: number): number {
    width = Math.max(1, width)
    let stop = width
    while (stop < 32768 && !Number.isInteger(stop)) stop += width
    return stop <= 32767 ? stop : 32768
}

interface State {
    version: number
    oldest: number
    top: number
    cursorY: number
    cursorX: number
    isAlternate: boolean
}

export class Core {
    // A module of its own: a panic ends no other terminal, and the memory goes with this object.
    readonly unicode = new Unicode(this)
    readonly lib: Library
    failure?: Error
    readonly term: Term
    cols: number
    rows: number
    version = 0
    isDisposed = false

    private decoder = new InputText()
    private state: State = { version: -1, oldest: 0, top: 0, cursorY: 0, cursorX: 0, isAlternate: false }
    // All of the wasm's memory: another one after a call that made it larger, which leaves the one before empty.
    // Signed, as engines keep numbers from 2**31 on as doubles: `>>> 0` where one can be so large.
    memory!: Int32Array
    private bytes!: Uint8Array
    // Where `Term.short` starts in it.
    private short: number
    // Where in it `Term.seen` starts, and the first of the lines that it tells of.
    private seen: number
    private firstSeen = -1
    private styleCount = 0
    private sweeps = 0
    private normalOffset = 0
    private alternateOffset = ALTERNATE - RAW_ALTERNATE
    extended: (typeof emptyExtended)[] = []
    styles = new Int32Array(64 * STYLE)

    constructor(cols: number, rows: number, scrollback: number, cancel: () => void) {
        checkSize(cols, rows)
        if (!Number.isInteger(rows) || !Number.isInteger(scrollback)) throw new RangeError('Invalid array length')
        this.lib = instantiate((code, preceding) => this.unicode.charProperties(code, preceding), error => {
            this.failure = error
            this.version++ // invalidate held BufferLines as well as state
            cancel()
        }, memory => {
            this.memory = memory
            this.bytes = new Uint8Array(memory.buffer)
        }, () => this.windowFlags)
        this.cols = cols
        this.rows = rows
        this.term = this.lib.open(cols, rows, scrollback)
        if (WAIT_EARLY) this.lib.wait_early(this.term)
        this.seen = this.lib.seen(this.term) >>> 2
        this.short = this.lib.short(this.term)
    }

    private handlers?: Parser
    private pendingInput?: Input
    get parser(): Parser { return this.handlers ??= new Parser(this) }
    get input(): Input { return this.pendingInput ??= this.lib.input() }
    dispose(): void {
        this.isDisposed = true
        // Headless unregisters the control handlers but leaves printing and the queue alive.
        if (!this.failure) this.parser.dispose()
    }
    watchEvents = false
    watchHook(kind: number, id: number, enabled: boolean): boolean {
        return this.lib.watch_hook(this.term, this.input, kind, id, enabled)
    }
    get joined(): boolean { return this.lib.joined(this.input) }
    payload(): string { return payloadText(this.lib.payload(this.term, this.input)) }
    selectUnicode(version: number): void { this.lib.unicode(this.term, version); this.changed() }
    wcwidth(code: number): number { return this.lib.wcwidth6(code) }
    kvtWidth(text: string): number { return this.lib.kvt_width(text) }

    onEvents?: (mask: number) => void

    // A promise holds the write queue at this input until all its handlers have finished.
    feed(data: string | Uint8Array): void | Promise<boolean> {
        // DECCOLM needs a host stop even without listeners. windowOptions is mutable.
        const observe = this.handlers?.active || this.watchEvents || this.options?.windowOptions?.setWinLines
        if (data.length <= SHORT && !observe && this.decoder.isIdle && this.putShort(data)) {
            this.lib.feed_short(this.term, data.length)
            this.changed()
            return
        }
        // Only ill-formed strings become bytes that may encode lone surrogates.
        const fromString = typeof data === 'string'
        data = this.decoder.decode(data)
        if (observe) {
            const kind = typeof data === 'string' ? this.lib.watched_text(this.term, this.input, data)
                : this.lib.watched(this.term, this.input, data, fromString)
            return this.finishInput(kind)
        }
        if (typeof data === 'string') this.lib.feed_text(this.term, data)
        else this.lib.feed(this.term, data, fromString)
        this.changed()
    }

    private options?: Options
    get warnSlowHandlers(): boolean {
        const level = this.options?.logLevel
        return level !== 'off' && level !== 'error'
    }
    // Puts a short input where the wasm reads it, unless it isn't all ASCII.
    private putShort(data: string | Uint8Array): boolean {
        const { bytes, short } = this
        for (let i = 0; i < data.length; i++) {
            const c = typeof data === 'string' ? data.charCodeAt(i) : data[i]
            if (c > 127) return false
            bytes[short + i] = c
        }
        return true
    }

    get windowFlags(): number { return windowFlags(this.options!) }
    configure(o: Options): void {
        this.options = o
        const { backend, buildNumber } = o.windowsPty
        const conpty = backend === 'conpty'
        this.lib.screen_options(this.term,
            buildNumber !== undefined ? conpty && buildNumber < 21376 : !!o.windowsMode,
            !!o.windowsMode || backend !== undefined || buildNumber !== undefined,
            buildNumber ? conpty && buildNumber >= 21376 : !o.windowsMode,
            !!o.reflowCursorLine, !!o.scrollOnEraseInDisplay, !!o.convertEol, o.scrollback, tabInterval(o.tabStopWidth),
            !!o.cursorBlink, o.cursorStyle === 'bar' ? 6 : o.cursorStyle === 'underline' ? 4 : 2,
            ['xterm', 'rxvt-unicode', 'linux', 'screen'].findIndex(name => o.termName?.startsWith(name)) + 1)
        this.changed()
    }
    get resetSize(): number { return this.lib.reset_size(this.term) }
    takeOptionModes(): number { return this.lib.option_modes(this.term) }
    get cursorShape(): number { return this.lib.cursor_shape(this.term) }
    get modes(): number { return this.lib.modes(this.term) }
    clear(): void { this.lib.clear(this.term); this.changed() }
    reset(): void { this.lib.reset(this.term); this.changed() }
    watch(mask: number): void {
        this.watchEvents = !!mask
        this.lib.watch(this.term, mask)
        this.changed()
    }
    linkMarks(): Uint32Array { return this.lib.link_marks(this.term) }
    notification(): string { return payloadText(this.lib.notification(this.term)) }
    resume(done: boolean): void | Promise<boolean> {
        const handled = this.parser.resume(done)
        if (handled instanceof Promise) return handled
        return this.finishInput(this.lib.resume(this.term, this.input, handled))
    }
    private finishInput(kind: number): void | Promise<boolean> {
        this.changed()
        while (kind) {
            if (kind >= 256) this.onEvents?.(kind >>> 8)
            const handled = kind >= 256 || this.parser.dispatch(kind, this.lib.header(this.input),
                (kind === 3 || kind === 4 || kind === 7) ? this.payload() : '')
            if (handled instanceof Promise) return handled
            kind = this.lib.resume(this.term, this.input, handled)
            this.changed()
        }
    }

    get view(): number { return this.lib.view(this.term) }
    set view(line: number) { this.lib.set_view(this.term, line) }
    markerSplice(): Int32Array { return this.lib.splice_rows(this.term) }
    resizeChanges(): Int32Array { return this.lib.resize_changes(this.term) }
    resize(cols: number, rows: number): void {
        checkSize(cols, rows)
        this.lib.resize(this.term, cols, rows)
        this.cols = cols
        this.rows = rows
        this.changed()
    }

    // To be called after whatever may have changed the terminal. Nothing is read of it before it is asked for: most
    // writes are followed by another.
    private changed(): void {
        this.version++
    }

    // Where the terminal is now: see `state` in src/headless.kova.
    private current(): State {
        const state = this.state
        if (state.version !== this.version) {
            this.lib.look(this.term)
            const { memory, seen } = this
            state.version = this.version
            this.normalOffset = memory[seen + 7] * LINE_SHIFT
            this.alternateOffset = ALTERNATE - RAW_ALTERNATE + memory[seen + 8] * LINE_SHIFT
            state.oldest = this.line(memory[seen] >>> 0)
            state.top = this.line(memory[seen + 1] >>> 0)
            state.cursorY = memory[seen + 2]
            state.cursorX = memory[seen + 3]
            state.isAlternate = memory[seen + 4] !== 0
            const styles = memory[seen + 5], sweeps = memory[seen + 6]
            this.firstSeen = -1
            if (sweeps !== this.sweeps) {
                this.sweeps = sweeps
                this.styleCount = 0
            }
            if (styles !== this.styleCount) this.readStyles(styles)
        }
        return state
    }

    line(raw: number): number {
        this.current()
        return raw + (raw < RAW_ALTERNATE ? this.normalOffset : this.alternateOffset)
    }

    rawLine(line: number): number {
        const state = this.current()
        // CircularList recycles the oldest line in a full buffer. A retained line follows
        // that slot, while a cell already read from it remains a copy.
        if (line < state.oldest && (line >= ALTERNATE) === state.isAlternate) {
            const capacity = this.rows + (state.isAlternate ? 0 : this.options!.scrollback)
            if (state.top - state.oldest + this.rows === capacity) {
                line += Math.ceil((state.oldest - line) / capacity) * capacity
            }
        }
        const start = line < ALTERNATE ? this.normalOffset : this.alternateOffset + RAW_ALTERNATE
        // A stale handle must not address a line of the other screen.
        if (line < start) return 2 ** 31
        return line - (line < ALTERNATE ? this.normalOffset : this.alternateOffset)
    }

    // The oldest line kept, and the screen's top one.
    get oldest(): number { return this.current().oldest }
    get top(): number { return this.current().top }
    get cursorY(): number { return this.current().cursorY }
    get cursorX(): number { return this.current().cursorX }
    get isAlternate(): boolean { return this.current().isAlternate }

    private inactiveVersion = -1
    private inactiveState!: number[]
    get inactive(): number[] {
        if (this.inactiveVersion !== this.version) {
            const [oldest, top, y, x] = this.lib.inactive(this.term)
            this.inactiveState = [this.line(oldest), this.line(top), y, x]
            this.inactiveVersion = this.version
        }
        return this.inactiveState
    }
    wrapped(line: number): boolean { return this.lib.wrapped(this.term, this.rawLine(line)) }
    cluster(line: number, x: number): string {
        return String.fromCodePoint(...this.lib.cluster(this.term, this.rawLine(line), x))
    }

    // Of the normal or alternate screen: see `raw_screen` in ../../src/raw.kova.
    screen(alternate: boolean): Uint32Array { return this.lib.screen(this.term, alternate) }
    tabs(alternate: boolean): Uint32Array { return this.lib.tabs(this.term, alternate) }
    link(id: number): string { return payloadText(this.lib.link(this.term, id)) }
    get parserState(): number { return this.lib.parser_state(this.term) }
    get keyboardFlags(): number { return this.lib.keyboard_flags(this.term) }

    // The style of the next character, or of the cursor that a screen keeps.
    pen(number = this.lib.pen(this.term)): Cell {
        const at = this.styleOffset(number)
        const cell = new Cell()
        cell.fg = this.styles[at]
        cell.bg = this.styles[at + 1]
        cell.extended = this.extended[at / STYLE]
        return cell
    }
    private styleOffset(number: number): number {
        this.current()
        // Reading the pen can itself assign a new style number, without a write.
        if (number >= this.styleCount) this.readStyles(number + 1)
        return number * STYLE
    }

    private readStyles(count: number): void {
        const read = this.lib.styles(this.term, this.styleCount)
        if (count * STYLE > this.styles.length) {
            const larger = new Int32Array(count * STYLE * 2)
            larger.set(this.styles)
            this.styles = larger
        }
        for (let i = 0, at = this.styleCount * STYLE; i < read.length; i += 4, at += STYLE) {
            const attrs = read[i + 3]
            const urlId = attrs >>> 12 & 0x7ffff
            const kind = attrs >> 9 & 7
            // 7 is an underline whose style xterm.js forgot.
            const underlineStyle = urlId ? 5 : kind === 7 ? 0 : kind
            const underlineColor = color(read[i + 2])
            this.extended[at / STYLE] = underlineStyle ? {
                ext: underlineStyle << 26 | underlineColor, urlId, underlineStyle, underlineColor, underlineVariantOffset: 0
            } : emptyExtended
            this.styles[at] = color(read[i])
                | (attrs & 16) << 22 | (attrs & 1) << 27 | (attrs & 0xe00 ? 0x1000_0000 : 0)
                | (attrs & 8) << 26 | (attrs & 32) << 25 | (attrs & 64) << 25
            this.styles[at + 1] = color(read[i + 1])
                | (attrs & 4) << 24 | (attrs & 2) << 26 | (attrs & 128) << 23
                | (attrs & 256) << 21 | (underlineStyle || attrs >>> 31 ? 0x1000_0000 : 0)
        }
        this.styleCount = count
    }

    // Where in `memory` the place of the cells of `line` is, and after it their number, until the next call.
    find(line: number): number {
        const raw = this.rawLine(line)
        if (this.firstSeen < 0 || raw < this.firstSeen || raw >= this.firstSeen + LINES) {
            this.firstSeen = raw - raw % LINES
            this.lib.look_at_lines(this.term, this.firstSeen)
        }
        return this.seen + STATE + 2 * (raw - this.firstSeen)
    }
}

// kvt's RGB and P256 tags are the reverse of xterm.js's.
function color(kvt: number): number {
    if (kvt === 0) return 0
    const value = kvt & 0xff_ffff
    return kvt >>> 24 === 2 ? 0x300_0000 | value : kvt >>> 24 === 3 ? 0x200_0000 | value : kvt
}
