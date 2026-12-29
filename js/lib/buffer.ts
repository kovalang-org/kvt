import type { IBuffer, IBufferCell, IBufferLine } from '@xterm/headless'
import { Cell, content, CODE_POINT, COMBINED, EMPTY, emptyExtended, SHOWN, WIDTH_SHIFT } from './cell.ts'
import type { Core } from './core.ts'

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
    get length(): number { return this.core.cols }

    getCell(x: number, cell?: IBufferCell): IBufferCell | undefined {
        const core = this.core
        if (x < 0 || x >= core.cols) return undefined
        if (this.version !== core.version) this.read()
        const into = (cell as Cell | undefined) ?? new Cell()
        if (x >= this.used) {
            into.content = EMPTY
            into.fg = into.bg = 0
            into.extended = emptyExtended
            return into
        }
        const at = this.at + 2 * x
        // Before `cluster`, which may move the memory.
        const style = core.memory[at + 1] * 2
        into.content = content(core.memory[at])
        into.fg = core.styles[style]
        into.bg = core.styles[style + 1]
        into.extended = core.extended[style / 2]
        if (into.content & COMBINED) into.combinedData = core.cluster(this.line, x)
        return into
    }

    translateToString(trimRight = false, start = 0, end = this.core.cols): string {
        const core = this.core
        if (this.version !== core.version) this.read()
        const { at, used } = this
        // xterm.js shows blanks past the last column too, and never returns from an infinite one.
        if (end === Infinity) end = core.cols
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
        // xterm.js shows columns before the first as blanks; here other lines lie there.
        let text = start < 0 ? ' '.repeat(Math.max(0, Math.min(0, end) - start)) : ''
        for (let x = Math.max(0, start); x < end;) {
            if (x >= used) return text + ' '.repeat(end - x)
            const shown = content(core.memory[at + 2 * x])
            const code = shown & CODE_POINT
            text += shown & COMBINED ? core.cluster(this.line, x) : code === 0 ? ' ' : String.fromCodePoint(code)
            x += (shown >> WIDTH_SHIFT) || 1
        }
        return text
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
    private get oldest(): number { return this.active ? this.core.oldest : this.core.inactive[0] }
    get cursorY(): number { return this.active ? this.core.cursorY : this.core.inactive[2] }
    get cursorX(): number { return this.active ? this.core.cursorX : this.core.inactive[3] }
    // While the user scrolls, pin the viewport to the line, not its changing buffer index.
    private pinned?: number
    get viewportY(): number {
        return this.pinned === undefined ? this.baseY : Math.min(this.baseY, Math.max(0, this.pinned - this.oldest))
    }
    set viewportY(y: number) { this.pinned = y >= this.baseY ? undefined : this.oldest + Math.max(0, y) }
    get baseY(): number { return (this.active ? this.core.top : this.core.inactive[1]) - this.oldest }
    get length(): number {
        return this.type === 'alternate' && !this.active ? 0 : this.baseY + this.core.rows
    }
    getLine(y: number): IBufferLine | undefined {
        return y >= 0 && y < this.length ? new BufferLine(this.core, this.oldest + y) : undefined
    }
    getNullCell(): IBufferCell { return new Cell() }
}
