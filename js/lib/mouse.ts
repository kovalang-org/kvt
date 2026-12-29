// Mouse reports as in xterm.js's CoreMouseService, Copyright (c) 2019 The xterm.js authors. MIT.
import type { Core } from './core.ts'

interface MouseEvent {
    col: number, row: number, x: number, y: number
    button: number // 0 to 2, 3 for none, 4 for the wheel, and up from 8
    action: number // 0 up, 1 down, 2 left, 3 right, 32 move
    ctrl?: boolean, alt?: boolean, shift?: boolean
}
const NONE = 3, WHEEL = 4, UP = 0, DOWN = 1, LEFT = 2, RIGHT = 3, MOVE = 32

function code(e: MouseEvent, sgr: boolean): number {
    const modifiers = (e.ctrl ? 16 : 0) | (e.shift ? 4 : 0) | (e.alt ? 8 : 0)
    if (e.button === WHEEL) return modifiers | 64 | e.action
    return modifiers | e.button & 3 | (e.button & 4 ? 64 : 0) | (e.button & 8 ? 128 : 0)
        | (e.action === MOVE ? MOVE : e.action === UP && !sgr ? NONE : 0)
}

export class Mouse {
    private core: Core
    private data: (report: string) => void
    private binary: (report: string) => void
    private last?: MouseEvent
    constructor(core: Core, data: (report: string) => void, binary: (report: string) => void) {
        this.core = core
        this.data = data
        this.binary = binary
    }
    get activeProtocol(): string {
        const m = this.core.modes
        return m & 1 << 22 ? 'X10' : m & 1 << 11 ? 'VT200' : m & 1 << 13 ? 'DRAG' : m & 1 << 14 ? 'ANY' : 'NONE'
    }
    get activeEncoding(): string {
        const m = this.core.modes
        return m & 1 << 25 ? 'SGR_PIXELS' : m & 1 << 17 ? 'SGR' : 'DEFAULT'
    }
    get areMouseEventsActive(): boolean { return this.activeProtocol !== 'NONE' }

    encodeMouseEvent(e: MouseEvent): string {
        const encoding = this.activeEncoding
        if (encoding === 'DEFAULT') {
            const bytes = [code(e, false) + 32, e.col + 32, e.row + 32]
            return bytes.some(b => b > 255) ? '' : '\x1b[M' + String.fromCharCode(...bytes)
        }
        const [x, y] = encoding === 'SGR' ? [e.col, e.row] : [e.x, e.y]
        return `\x1b[<${code(e, true)};${x};${y}${e.action === UP && e.button !== WHEEL ? 'm' : 'M'}`
    }

    // Changes the event as xterm.js does. Whether the program asked for such an event.
    triggerMouseEvent(e: MouseEvent): boolean {
        const { cols, rows } = this.core
        if (e.col < 0 || e.col >= cols || e.row < 0 || e.row >= rows) return false
        if (e.button === WHEEL ? e.action === MOVE : e.action === LEFT || e.action === RIGHT) return false
        if (e.button === NONE && e.action !== MOVE) return false
        e.col++
        e.row++
        const { activeProtocol, activeEncoding, last } = this
        if (e.action === MOVE && last && (activeEncoding === 'SGR_PIXELS' ? last.x === e.x && last.y === e.y
            : last.col === e.col && last.row === e.row) && last.button === e.button && last.action === e.action
            && last.ctrl === e.ctrl && last.alt === e.alt && last.shift === e.shift) return false
        switch (activeProtocol) {
            case 'NONE': return false
            case 'X10':
                if (e.button === WHEEL || e.action !== DOWN) return false
                e.ctrl = e.alt = e.shift = false
                break
            case 'VT200':
                if (e.action === MOVE) return false
                break
            case 'DRAG':
                if (e.action === MOVE && e.button === NONE) return false
        }
        const report = this.encodeMouseEvent(e)
        if (report) (activeEncoding === 'DEFAULT' ? this.binary : this.data)(report)
        this.last = e
        return true
    }
}
