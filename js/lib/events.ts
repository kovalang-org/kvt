import type { IEvent } from '@xterm/headless'

export class Emitter<T> {
    private listeners?: ((value: T) => void)[]
    private disposed = false
    private change?: (active: boolean) => void
    constructor(change?: (active: boolean) => void) { this.change = change }
    get active(): boolean { return !!this.listeners?.length }
    readonly event: IEvent<T> = (listener) => {
        if (!this.disposed && (this.listeners ??= []).push(listener) === 1) this.change?.(true)
        let live = true
        return { dispose: () => {
            if (!live || !this.listeners) return
            live = false
            this.listeners.splice(this.listeners.indexOf(listener), 1)
            if (!this.active) this.change?.(false)
        } }
    }
    fire(value: T): void {
        const list = this.listeners
        if (!list) return
        for (const listener of list.length > 1 ? list.slice() : list) {
            try { listener(value) } catch (error) { setTimeout(() => { throw error }) }
        }
    }
    dispose(): void {
        this.disposed = true
        if (this.active) this.change?.(false)
        this.listeners = undefined
    }
}
