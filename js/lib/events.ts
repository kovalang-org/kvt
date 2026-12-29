import type { IEvent } from '@xterm/headless'

export class Emitter<T> {
    private listeners?: ((value: T) => void)[]
    private disposed = false
    readonly event: IEvent<T> = (listener) => {
        if (!this.disposed) (this.listeners ??= []).push(listener)
        return { dispose: () => {
            const index = this.listeners?.indexOf(listener) ?? -1
            if (index >= 0) this.listeners!.splice(index, 1)
        } }
    }
    fire(value: T): void {
        if (this.listeners) for (const listener of this.listeners.slice()) listener(value)
    }
    dispose(): void {
        this.disposed = true
        this.listeners = undefined
    }
}
