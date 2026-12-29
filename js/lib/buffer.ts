import type { IBuffer, IBufferCell, IBufferLine } from '@xterm/headless'
import { Cell } from './cell.ts'
import type { Core } from './core.ts'

export class BufferLine implements IBufferLine {
    private version = -1
    private cells!: Uint32Array
    private at = 0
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
        const at = this.at + 2 * x
        const style = this.cells[at + 1] * 2
        into.content = this.cells[at]
        if (into.content & 0x20_0000) into.combinedData = core.cluster(this.line, x)
        into.fg = core.styles[style]
        into.bg = core.styles[style + 1]
        into.extended = core.extended[style / 2]
        return into
    }

    translateToString(trimRight = false, start = 0, end = this.core.cols): string {
        if (this.version !== this.core.version) this.read()
        const { cells, at } = this
        end = Math.min(end, this.core.cols)
        if (trimRight) {
            // xterm.js trims the whole line before slicing. Its last character contributes its
            // actual width, even for a leading mark (zero) or a wide character (two).
            let x = this.core.cols, content = 0
            while (x > 0) {
                content = cells[at + 2 * --x]
                if (content & 0x3f_ffff) break
            }
            end = content & 0x3f_ffff ? Math.min(end, x + (content >> 22)) : 0
        }
        let text = ''
        for (let x = start; x < end;) {
            const content = cells[at + 2 * x]
            const code = content & 0x1f_ffff
            text += content & 0x20_0000 ? this.core.cluster(this.line, x) : code === 0 ? ' ' : String.fromCodePoint(code)
            x += (content >> 22) || 1
        }
        return text
    }

    private read(): void {
        this.cells = this.core.block(this.line)
        this.at = this.core.offset(this.line)
        this.version = this.core.version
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
