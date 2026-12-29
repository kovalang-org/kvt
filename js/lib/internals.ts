import { Cell } from './cell.ts'
import type { Core } from './core.ts'
import type { Emitter } from './events.ts'

export function internals(core: Core, data: Emitter<string>, writeSync: (data: string | Uint8Array, limit?: number) => void) {
    return {
        // ProgressAddon borrows the constructor to create its own onChange event.
        _onData: data,
        writeSync,
        _store: { get isDisposed() { return core.isDisposed } },
        // Unicode11Addon tests the active provider via the core width service.
        unicodeService: core.unicode,
        // SerializeAddon 0.15 (VS Code) includes DECSTBM in replay data.
        get buffer() {
            const [scrollTop, scrollBottom] = core.scrollRegion()
            return { scrollTop, scrollBottom }
        },
        // SerializeAddon restores the cursor style after the last cell. Headless has no _themeService.
        _inputHandler: {
            get _curAttrData() {
                const at = core.penOffset()
                const cell = new Cell()
                cell.fg = core.styles[at]
                cell.bg = core.styles[at + 1]
                cell.extended = core.extended[at / 2]
                return cell
            }
        }
    }
}
