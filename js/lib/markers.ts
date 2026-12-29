import type { IDisposable, IMarker } from '@xterm/headless'
import { Emitter } from './events.ts'
import type { Core } from './core.ts'
import type { Buffer } from './buffer.ts'

let nextId = 1
export class Marker implements IMarker {
    private readonly _id = nextId++
    get id(): number { return this._id }
    private disposables?: IDisposable[]
    register<T extends IDisposable>(item: T): T {
        (this.disposables ??= []).push(item)
        return item
    }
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
        for (const item of this.disposables ?? []) item.dispose()
        this.disposables = undefined
    }
}

export class Markers {
    readonly list: Marker[] = []
    private core: Core
    private first!: number
    private alternate: boolean
    private changed: () => void
    private trimmed: Emitter<number>
    readonly lines
    get active(): boolean { return this.list.length > 0 || this.trimmed.active }
    constructor(core: Core, buffer: Buffer, changed: () => void) {
        this.changed = changed
        this.trimmed = new Emitter<number>(active => {
            if (active && !this.list.length) this.rebase()
            changed()
        })
        // Paseo tracks absolute rows from trims; VS Code corrects ConPTY markers after reprints.
        this.lines = {
            get length() { return buffer.length },
            get: (y: number) => buffer.getLine(y),
            onTrim: this.trimmed.event,
            onDeleteEmitter: { fire: ({ index, amount }: { index: number, amount: number }) => this.change(index, -amount) }
        }
        this.alternate = buffer.type === 'alternate'
        this.core = core
        this.rebase()
    }
    add(offset: number): Marker {
        if (!this.active) this.rebase()
        const m = new Marker(this.core.top - this.first + this.core.cursorY + offset)
        if (this.list.push(m) === 1) this.changed()
        m.onDispose(() => {
            this.list.splice(this.list.indexOf(m), 1)
            if (!this.list.length) this.changed()
        })
        return m
    }
    rebase(): void { this.first = this.core.isAlternate !== this.alternate ? this.core.inactive[0] : this.core.oldest }
    trim(): void {
        const first = this.first
        this.rebase()
        if (this.first !== first) this.change(-1, this.first - first)
    }
    splice(): void {
        const [from, end, shift] = this.core.markerSplice()
        const marks = this.list.slice()
        // ED 1 and 2 clear the rows from the last to the first. ED 0 starts below the cursor's row, so never at the top.
        if (!shift && end - from > 1) {
            const down = from === this.core.top - this.core.oldest ? -1 : 1
            marks.sort((a, b) => down * (a.line - b.line))
        }
        for (const m of marks) {
            if (m.line < from || m.line >= end) continue
            m.line += shift
            if (!shift || m.line < from || m.line >= end) m.dispose()
        }
        this.trim()
    }
    // Follows the lines as xterm.js's markers do: each change counts from the lines the one before it left.
    resize(cols: number, rows: number): void {
        this.core.resize(cols, rows)
        this.rebase()
        const changes = this.core.resizeChanges()
        for (let i = 0; i < changes.length; i += 2) this.change(changes[i], changes[i + 1])
    }
    change(at: number, count: number): void {
        if (at < 0 && count > 0) this.trimmed.fire(count)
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

// One marker per line per link. Only links with an explicit id can be reopened.
export class Links {
    private named = new Map<string, Set<Marker>>()
    private current?: Set<Marker>
    private key?: string
    private count = 0
    private core: Core
    constructor(core: Core) { this.core = core }
    finish(): void {
        if (!this.current?.size) this.current = undefined
    }
    open(key: string | undefined): void {
        this.key = key
        this.current = (this.key && this.named.get(this.key)) || new Set()
    }
    mark(line: number, create: () => Marker): void {
        // An unlimited stream of empty links need not advance the cursor or scroll.
        if (this.count >= 65536 && this.count >= 2 * (this.core.top - this.core.oldest + this.core.rows)) return
        const { current, key } = this
        if (!current) return
        for (const marker of current) if (marker.line === line) return
        const marker = create()
        current.add(marker)
        if (key) this.named.set(key, current)
        this.count++
        marker.onDispose(() => {
            this.count--
            current.delete(marker)
            if (!current.size && this.current === current) this.current = undefined
            if (!current.size && key) this.named.delete(key)
        })
    }
}
