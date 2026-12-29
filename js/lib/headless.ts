import { Buffer } from './buffer.ts'
import { Core } from './core.ts'

export class Terminal {
    private core: Core
    readonly buffer: { active: Buffer }
    constructor(options: { cols?: number, rows?: number, scrollback?: number } = {}) {
        this.core = new Core(options.cols ?? 80, options.rows ?? 24, options.scrollback ?? 1000)
        this.buffer = { active: new Buffer(this.core) }
    }
    write(data: string | Uint8Array, done?: () => void): void {
        this.core.feed(data)
        if (done) queueMicrotask(done)
    }
    resize(cols: number, rows: number): void { this.core.resize(cols, rows) }
    dispose(): void {}
}
