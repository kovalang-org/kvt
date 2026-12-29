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
    // Follows the lines as xterm.js's markers do: each change counts from the lines the one before it left.
    resize(cols: number, rows: number): void {
        this.core.resize(cols, rows)
        this.rebase()
        const changes = this.core.resizeChanges()
        for (let i = 0; i < changes.length; i += 2) {
            const at = changes[i], count = changes[i + 1]
            for (const m of this.list.slice()) {
                if (at < 0) {
                    m.line -= count
                    if (m.line < 0) m.dispose()
                } else if (m.line >= at) {
                    if (count < 0 && m.line < at - count) m.dispose()
                    else m.line += count
                }
            }
        }
    }
}
