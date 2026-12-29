import type { IBuffer, IBufferCell, IBufferLine } from '@xterm/headless'
import { Cell, content, CODE_POINT, COMBINED, EMPTY, HAS_EXTENDED, SHOWN, SPECIAL, WIDTH_SHIFT } from './cell.ts'
import type { Core } from './core.ts'

// A run of Latin-1 characters of a text, which costs much less to make a string of at once than one by one.
const LATIN = 1024
const latin = new Uint8Array(LATIN)
const buffer = globalThis.Buffer?.from(latin.buffer)
function taken(count: number): string {
    return buffer ? buffer.toString('latin1', 0, count) : String.fromCharCode.apply(null, latin.subarray(0, count) as unknown as number[])
}

export class BufferLine implements IBufferLine {
    private version = -1
    // The first cell in `core.memory`, and how many there are: the columns after them are empty.
    private at = 0
    private used = 0
    private core: Core
    private line: number

    constructor(core: Core, line: number) {
        this.core = core
        this.line = line
    }

    get isWrapped(): boolean { return this.core.wrapped(this.line) }
    get length(): number {
        if (this.version !== this.core.version) this.read()
        return Math.max(this.core.cols, this.used)
    }

    // Small enough that engines put it into the caller's loop: `special` has all that is rare.
    getCell(x: number, cell?: IBufferCell): IBufferCell | undefined {
        const core = this.core
        if (this.version !== core.version) this.read()
        if (!(x >= 0 && x < this.used)) return this.empty(x, cell)
        const into = (cell as Cell | undefined) ?? new Cell()
        const at = this.at + 2 * x
        const low = core.memory[at], style = 2 * core.memory[at + 1]
        into.content = low | EMPTY
        into.fg = core.styles[style]
        const bg = into.bg = core.styles[style + 1]
        if ((low & SPECIAL | bg & HAS_EXTENDED) !== 0) this.special(x, into, low, style)
        return into
    }

    // What xterm.js's private lines call it.
    loadCell(x: number, cell: IBufferCell): IBufferCell { return this.getCell(x, cell)! }

    private empty(x: number, cell?: IBufferCell): Cell | undefined {
        if (x < 0 || x >= this.core.cols) return undefined
        const into = (cell as Cell | undefined) ?? new Cell()
        into.content = EMPTY
        into.fg = into.bg = 0
        return into
    }

    // As in xterm.js, `combinedData` and `extended` keep what they were for a cell without.
    private special(x: number, into: Cell, low: number, style: number): void {
        into.content = content(low)
        if (into.content & COMBINED) into.combinedData = this.core.cluster(this.line, x)
        if (into.bg & HAS_EXTENDED) into.extended = this.core.extended[style / 2]
    }

    translateToString(trimRight = false, start = 0, end = this.length): string {
        const core = this.core
        if (this.version !== core.version) this.read()
        const { at, used } = this
        // xterm.js shows blanks past the last column too, and never returns from an infinite one.
        if (end === Infinity) end = this.length
        if (trimRight) {
            // xterm.js trims the whole line before slicing. Its last character contributes its
            // actual width, even for a leading mark (zero) or a wide character (two).
            let x = used, last = 0
            while (x > 0) {
                last = content(core.memory[at + 2 * --x])
                if (last & SHOWN) break
            }
            end = last & SHOWN ? Math.min(end, x + (last >> WIDTH_SHIFT)) : 0
        }
        // Columns before the first are blanks too; here other lines lie there.
        let text = start < 0 ? ' '.repeat(Math.max(0, Math.min(0, end) - start)) : ''
        const stop = Math.min(end, used)
        let x = Math.max(0, start)
        while (x < stop) {
            const memory = core.memory
            // In the common case a single tight loop copies the entire line.
            const limit = Math.min(stop - x, LATIN)
            const first = at + 2 * x
            let count = 0
            while (count < limit) {
                const low = memory[first + 2 * count]
                if (low & ~0xff) break
                latin[count++] = low || 32
            }
            if (count) {
                text += taken(count)
                x += count
                if (count >= limit) continue
            }
            const shown = content(memory[at + 2 * x])
            const code = shown & CODE_POINT
            text += shown & COMBINED ? core.cluster(this.line, x) : code === 0 ? ' ' : String.fromCodePoint(code)
            x += (shown >> WIDTH_SHIFT) || 1
        }
        return x < end ? text + ' '.repeat(end - x) : text
    }

    private read(): void {
        const core = this.core
        const found = core.find(this.line)
        this.at = core.memory[found] >>> 2
        this.used = core.memory[found + 1]
        this.version = core.version
    }
}

export class Buffer implements IBuffer {
    readonly type: 'normal' | 'alternate'
    private core: Core
    constructor(core: Core, type: 'normal' | 'alternate') {
        this.core = core
        this.type = type
    }
    private get active(): boolean { return this.core.isAlternate === (this.type === 'alternate') }
    private get top(): number { return this.active ? this.core.top : this.core.inactive[1] }
    private get oldest(): number { return this.active ? this.core.oldest : this.core.inactive[0] }
    get cursorY(): number { return this.active ? this.core.cursorY : this.core.inactive[2] }
    get cursorX(): number { return this.active ? this.core.cursorX : this.core.inactive[3] }
    // While the user scrolls, pin the viewport to the line, not its changing buffer index.
    private pinned?: number
    private followAfter?: number
    get viewportY(): number {
        if (this.followAfter !== undefined && this.top !== this.followAfter) this.unpin()
        return this.pinned === undefined ? this.baseY : Math.min(this.baseY, Math.max(0, this.pinned - this.oldest))
    }
    get isPinned(): boolean { return this.pinned !== undefined }
    unpin(): void { this.pinned = this.followAfter = undefined }
    // User scrolling is shared, but the two buffers keep their own display positions.
    scrollTo(y: number, other: Buffer): void {
        if (y < this.baseY) {
            this.pinned = this.oldest + Math.max(0, y)
            other.pinned = other.oldest + other.viewportY
            this.followAfter = other.followAfter = undefined
        } else {
            this.unpin()
            // Returning to the bottom on the alternate screen doesn't move the normal
            // viewport until the next scroll there. The alternate is cleared on exit.
            if (other.type === 'normal' && other.pinned !== undefined) other.followAfter = this.core.inactive[1]
            else other.unpin()
        }
    }
    // Does what may resize the terminal, where the viewport moves as xterm.js moves it.
    keepViewport(change: () => void): void {
        if (this.pinned === undefined) return change()
        this.core.view = this.viewportY
        change()
        if (this.pinned !== undefined) this.pinned = this.oldest + this.core.view
        // Reflow can move the top without scrolling the normal screen.
        if (this.followAfter !== undefined) this.followAfter = this.top
    }
    get baseY(): number { return this.top - this.oldest }
    get length(): number {
        return this.type === 'alternate' && !this.active ? 0 : this.baseY + this.core.rows
    }
    getLine(y: number): IBufferLine | undefined {
        return y >= 0 && y < this.length ? new BufferLine(this.core, this.oldest + y) : undefined
    }
    getNullCell(): IBufferCell { return new Cell() }
}
