import type { IMarker } from '@xterm/headless'
import { Emitter } from './events.ts'
import type { Core } from './core.ts'

let nextId = 1
export class Marker implements IMarker {
    readonly id = nextId++
    private disposed = new Emitter<void>()
    readonly onDispose = this.disposed.event
    isDisposed = false
    line: number
    constructor(line: number) { this.line = line }
    dispose(): void {
        if (this.isDisposed) return
        this.isDisposed = true
        this.line = -1
        this.disposed.fire()
        this.disposed.dispose()
    }
}

export class Markers {
    readonly list: Marker[] = []
    private core: Core
    private first: number
    constructor(core: Core) {
        this.core = core
        this.first = core.oldest
    }
    add(offset: number, empty: () => void): Marker {
        const m = new Marker(this.core.top - this.first + this.core.cursorY + offset)
        this.list.push(m)
        m.onDispose(() => {
            this.list.splice(this.list.indexOf(m), 1)
            if (!this.list.length) empty()
        })
        return m
    }
    rebase(): void { this.first = this.core.isAlternate ? this.core.inactive[0] : this.core.oldest }
    trim(): void {
        const first = this.first
        this.rebase()
        if (this.first !== first) for (const m of this.list.slice()) {
            m.line -= this.first - first
            if (m.line < 0) m.dispose()
        }
    }
    splice(): void {
        const [from, end, shift] = this.core.markerSplice()
        if (end === 0) return this.trim()
        for (const m of this.list.slice()) {
            if (m.line < from || m.line >= end) continue
            m.line += shift
            if (!shift || m.line < from || m.line >= end) m.dispose()
        }
    }
    resize(cols: number, rows: number): void {
        const lines = Uint32Array.from(this.list, m => this.core.rawLine(this.first + Math.max(m.line, 0)))
        const moved = this.core.resize(cols, rows, lines)!
        this.rebase()
        this.list.slice().forEach((m, i) => {
            if (m.line < 0) return
            m.line = moved[i] === 0xffff_ffff ? -1 : this.core.line(moved[i]) - this.first
            if (m.line < 0) m.dispose()
        })
    }
}
