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

    get isWrapped(): boolean { return false }
    get length(): number { return this.core.cols }

    getCell(x: number, cell?: IBufferCell): IBufferCell | undefined {
        const core = this.core
        if (x < 0 || x >= core.cols) return undefined
        if (this.version !== core.version) this.read()
        const into = (cell as Cell | undefined) ?? new Cell()
        const at = this.at + 2 * x
        const style = this.cells[at + 1] * 2
        into.content = this.cells[at]
        into.fg = core.styles[style]
        into.bg = core.styles[style + 1]
        return into
    }

    translateToString(trimRight = false, start = 0, end = this.core.cols): string {
        if (this.version !== this.core.version) this.read()
        const { cells, at } = this
        end = Math.min(end, this.core.cols)
        if (trimRight) while (end > start && (cells[at + 2 * end - 2] & 0x3f_ffff) === 0) end--
        let text = ''
        for (let x = start; x < end;) {
            const content = cells[at + 2 * x]
            const code = content & 0x1f_ffff
            text += code === 0 ? ' ' : String.fromCodePoint(code)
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
    readonly type = 'normal'
    private core: Core
    constructor(core: Core) { this.core = core }
    get cursorY(): number { return this.core.cursorY }
    get cursorX(): number { return this.core.cursorX }
    get viewportY(): number { return this.baseY }
    get baseY(): number { return this.core.top - this.core.oldest }
    get length(): number { return this.baseY + this.core.rows }
    getLine(y: number): IBufferLine | undefined {
        return y >= 0 && y < this.length ? new BufferLine(this.core, this.core.oldest + y) : undefined
    }
    getNullCell(): IBufferCell { return new Cell() }
}
