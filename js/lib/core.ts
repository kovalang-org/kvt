// One kvt terminal, and copies of what was read of it.
//
// A call into the wasm costs far more than reading an array, so cells are copied a block of lines at a time, and
// kept until the terminal changes. `version` counts its changes: whatever holds a copy compares it. Lines have
// kvt's numbers here, which a line keeps while it is kept, not places in the buffer.
import { windowFlags, type Options } from './options.ts'
import { emptyExtended } from './cell.ts'
import { InputText } from './text.ts'
import { Parser } from './parser.ts'
import { instantiate, type Input, type Term, type Library } from '#kvt'
import { Unicode } from './unicode.ts'

// Lines copied at once: about a screen.
const BLOCK = 32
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
    private blocks = new Map<number, Uint32Array>()
    private styleCount = 0
    private sweeps = 0
    private normalOffset = 0
    private alternateOffset = ALTERNATE - RAW_ALTERNATE
    extended: (typeof emptyExtended)[] = []
    styles = new Int32Array(64 * STYLE)

    constructor(cols: number, rows: number, scrollback: number, cancel: () => void) {
        checkSize(cols, rows)
        this.lib = instantiate((code, preceding) => this.unicode.charProperties(code, preceding), error => {
            this.failure = error
            this.version++ // invalidate held BufferLines as well as state
            cancel()
        })
        this.cols = cols
        this.rows = rows
        this.term = this.lib.open(cols, rows, scrollback)
    }

    private handlers?: Parser
    private pendingInput?: Input
    get parser(): Parser { return this.handlers ??= new Parser(this) }
    get input(): Input { return this.pendingInput ??= this.lib.input() }
    watchEvents = false
    watchHook(kind: number, id: number, enabled: boolean): void {
        this.lib.watch_hook(this.input, kind, id, enabled)
    }
    selectUnicode(version: number): void { this.lib.unicode(this.term, version) }
    wcwidth(code: number): number { return this.lib.wcwidth6(code) }
    kvtWidth(text: string): number { return this.lib.kvt_width(text) }

    onEvents?: (mask: number) => void

    // A promise holds the write queue at this input until all its handlers have finished.
    feed(data: string | Uint8Array): void | Promise<void> {
        data = this.decoder.decode(data)
        if (this.handlers?.active || this.watchEvents) {
            const kind = typeof data === 'string' ? this.lib.watched_text(this.term, this.input, data)
                : this.lib.watched(this.term, this.input, data)
            return this.finishInput(kind)
        }
        if (typeof data === 'string') this.lib.feed_text(this.term, data)
        else this.lib.feed(this.term, data)
        this.changed()
    }

    private options?: Options
    get warnSlowHandlers(): boolean {
        const level = this.options?.logLevel
        return level !== 'off' && level !== 'error'
    }
    windowFlags = 0
    configure(o: Options): void {
        this.options = o
        const { backend, buildNumber } = o.windowsPty
        const conpty = backend === 'conpty'
        this.windowFlags = windowFlags(o)
        this.lib.screen_options(this.term,
            buildNumber !== undefined ? conpty && buildNumber < 21376 : !!o.windowsMode,
            !!o.windowsMode || backend !== undefined || buildNumber !== undefined,
            buildNumber ? conpty && buildNumber >= 21376 : !o.windowsMode,
            o.reflowCursorLine, o.scrollOnEraseInDisplay, o.convertEol, o.scrollback, o.tabStopWidth, this.windowFlags)
        this.changed()
    }
    get modes(): number { return this.lib.modes(this.term) }
    clear(): void { this.lib.clear(this.term); this.changed() }
    reset(): void { this.lib.reset(this.term); this.changed() }
    watch(mask: number): void {
        this.watchEvents = !!mask
        this.lib.watch(this.term, mask)
    }
    notification(): string { return this.lib.notification(this.term) }
    private finishInput(kind: number): void | Promise<void> {
        this.changed()
        while (kind) {
            if (kind >= 256) this.onEvents?.(kind >>> 8)
            const handled = kind >= 256 || this.parser.dispatch(kind, this.lib.header(this.input),
                kind >= 3 ? this.lib.payload(this.term, this.input) : '')
            if (handled instanceof Promise) {
                return handled.then(done => this.finishInput(this.lib.resume(this.term, this.input, done)))
            }
            kind = this.lib.resume(this.term, this.input, handled)
            this.changed()
        }
    }

    markerSplice(): Int32Array { return this.lib.splice_rows(this.term) }
    resize(cols: number, rows: number, lines?: Uint32Array): Uint32Array | undefined {
        checkSize(cols, rows)
        let moved: Uint32Array | undefined
        if (lines) moved = this.lib.resize_marked(this.term, cols, rows, lines)
        else this.lib.resize(this.term, cols, rows)
        this.cols = cols
        this.rows = rows
        this.changed()
        return moved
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
            const [oldest, top, y, x, alternate, styles, sweeps, normal, alt] = this.lib.state(this.term)
            state.version = this.version
            this.normalOffset = normal * LINE_SHIFT
            this.alternateOffset = ALTERNATE - RAW_ALTERNATE + alt * LINE_SHIFT
            state.oldest = this.line(oldest)
            state.top = this.line(top)
            state.cursorY = y
            state.cursorX = x
            state.isAlternate = alternate !== 0
            this.blocks.clear()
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
        this.current()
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

    scrollRegion(): Uint32Array { return this.lib.scroll_region(this.term) }

    penOffset(): number {
        const number = this.lib.pen(this.term)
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
            const urlId = attrs >>> 12
            const underlineStyle = urlId ? 5 : attrs >> 9 & 7
            const underlineColor = color(read[i + 2])
            this.extended[at / STYLE] = underlineStyle ? {
                ext: underlineStyle << 26 | underlineColor, urlId, underlineStyle, underlineColor, underlineVariantOffset: 0
            } : emptyExtended
            this.styles[at] = color(read[i])
                | (attrs & 16) << 22 | (attrs & 1) << 27 | (attrs & 0xe00 ? 0x1000_0000 : 0)
                | (attrs & 8) << 26 | (attrs & 32) << 25 | (attrs & 64) << 25
            this.styles[at + 1] = color(read[i + 1])
                | (attrs & 4) << 24 | (attrs & 2) << 26 | (attrs & 128) << 23
                | (attrs & 256) << 21 | (underlineStyle ? 0x1000_0000 : 0)
        }
        this.styleCount = count
    }

    // The block of copied cells that has `line`, whose own start at `offset(line)`: two numbers a cell, what it shows
    // as in `Cell.content`, and its style's number.
    block(line: number): Uint32Array {
        this.current()
        const first = line - line % BLOCK
        let cells = this.blocks.get(first)
        if (cells === undefined) {
            cells = this.lib.cells(this.term, this.rawLine(first), BLOCK)
            this.blocks.set(first, cells)
        }
        return cells
    }

    offset(line: number): number { return (line % BLOCK) * this.cols * 2 }
}

// kvt's RGB and P256 tags are the reverse of xterm.js's.
function color(kvt: number): number {
    if (kvt === 0) return 0
    const value = kvt & 0xff_ffff
    return kvt >>> 24 === 2 ? 0x300_0000 | value : kvt >>> 24 === 3 ? 0x200_0000 | value : kvt
}
