import type { IDisposable, IEvent } from '@xterm/headless'

type Subscription<T> = { listener: (value: T) => void }

export class Emitter<T> {
    private listeners?: Subscription<T>[]
    private disposed = false
    private change?: (active: boolean) => void
    private delivery?: { next: number, end: number, value: T }
    constructor(change?: (active: boolean) => void) { this.change = change }
    get active(): boolean { return !!this.listeners?.length }
    readonly event: IEvent<T> = (listener, context?: unknown, store?: IDisposable[] | { add(d: IDisposable): void }) => {
        const entry = { listener: context ? listener.bind(context) : listener }
        if (!this.disposed && (this.listeners ??= []).push(entry) === 1) this.change?.(true)
        const subscription = { dispose: () => {
            const list = this.listeners
            if (!list) return
            const at = list.indexOf(entry)
            if (at < 0) return
            list.splice(at, 1)
            const q = this.delivery
            if (q && at < q.end) {
                q.end--
                if (at < q.next) q.next--
            }
            if (!list.length) {
                this.listeners = undefined
                this.change?.(false)
            }
        } }
        if (Array.isArray(store)) store.push(subscription)
        else store?.add(subscription)
        return subscription
    }
    fire(value: T): void {
        const list = this.listeners
        if (!list) return
        if (this.delivery) {
            this.finish()
            return this.fire(value)
        }
        if (list.length === 1) return this.call(list[0], value)
        this.delivery = { next: 0, end: list.length, value }
        this.finish()
    }
    // A nested fire finishes the previous event synchronously. Advance before calling out,
    // and only visit subscriptions that were present when this delivery began.
    private finish(): void {
        const q = this.delivery!
        while (q.next < q.end) this.call(this.listeners![q.next++], q.value)
        this.delivery = undefined
    }
    private call({ listener }: Subscription<T>, value: T): void {
        try { listener(value) } catch (error) { setTimeout(() => { throw error }) }
    }
    dispose(): void {
        this.disposed = true
        if (this.active) this.change?.(false)
        if (this.delivery) this.delivery.end = 0
        this.listeners = undefined
    }
}
