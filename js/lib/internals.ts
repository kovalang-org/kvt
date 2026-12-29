import { Cell } from './cell.ts'
import type { Options } from './options.ts'
import type { Markers } from './markers.ts'
import type { Core } from './core.ts'
import type { Emitter } from './events.ts'

export function internals(core: Core, data: Emitter<string>, rawOptions: Options,
    sync: (data: string | Uint8Array, limit?: number, warn?: boolean) => void, lines: () => Markers['lines']) {
    const buffer = {
        get lines() { return lines() },
        get scrollTop() { return core.scrollRegion()[0] },
        get scrollBottom() { return core.scrollRegion()[1] }
    }
    const coreService = {
        get isCursorHidden() { return !(core.modes & 128) },
        decPrivateModes: {
            get applicationCursorKeys() { return !!(core.modes & 1 << 8) },
            get bracketedPasteMode() { return !!(core.modes & 1 << 19) },
            get cursorStyle() { return [undefined, 'block', 'block', 'underline', 'underline', 'bar', 'bar'][core.cursorShape] },
            get cursorBlink() { const shape = core.cursorShape; return shape ? !!(shape % 2) : undefined }
        }
    }
    return {
        coreService,
        coreMouseService: {
            get activeEncoding() { return core.modes & 1 << 25 ? 'SGR_PIXELS' : core.modes & 1 << 17 ? 'SGR' : 'DEFAULT' }
        },
        optionsService: { rawOptions },
        // The underlying queue, unlike CoreTerminal.writeSync, doesn't log a deprecation warning.
        _writeBuffer: { writeSync: (data: string | Uint8Array, limit?: number) => sync(data, limit, false) },
        // ProgressAddon borrows the constructor to create its own onChange event.
        _onData: data,
        writeSync: (data: string | Uint8Array, limit?: number) => sync(data, limit),
        _store: { get isDisposed() { return core.isDisposed } },
        // Unicode11Addon tests the active provider via the core width service.
        unicodeService: core.unicode,
        // SerializeAddon 0.15 (VS Code) includes DECSTBM in replay data.
        buffer,
        _bufferService: { buffer },
        // SerializeAddon restores the cursor style after the last cell. Headless has no _themeService.
        _inputHandler: {
            _coreService: coreService,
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
