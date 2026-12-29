// What programs read of xterm.js's private state, under its names: a public API that they use for want of another.
// It can't be written to: `../../docs/js.md` says what is missing.
import type { IDisposable } from '@xterm/headless'
import { watchColors, type ColorRequest } from './colors.ts'
import { Emitter } from './events.ts'
import { Mouse } from './mouse.ts'
import type { Buffer } from './buffer.ts'
import type { Core } from './core.ts'
import type { Markers } from './markers.ts'
import type { Options } from './options.ts'
import type { Terminal } from './headless.ts'

// The class Buffer of xterm.js, for one of the screens.
function screen(core: Core, view: Buffer, lines: (alternate: boolean) => Markers['lines']) {
    const alternate = view.type === 'alternate'
    return {
        get lines() { return lines(alternate) },
        get x() { return view.cursorX },
        get y() { return view.cursorY },
        get ybase() { return view.baseY },
        get ydisp() { return view.viewportY },
        // SerializeAddon 0.15 (VS Code) includes DECSTBM in replay data.
        get scrollTop() { return core.screen(alternate)[0] },
        get scrollBottom() { return core.screen(alternate)[1] },
        get savedY() { return core.screen(alternate)[2] },
        get savedX() { return core.screen(alternate)[3] },
        get savedCurAttrData() { return core.pen(core.screen(alternate)[4]) },
        get tabs() { return Object.fromEntries(Array.from(core.tabs(alternate), column => [column, true])) }
    }
}

// A class, as some tests replace a getter of its prototype.
export class Internals {
    readonly coreService
    readonly coreMouseService: Mouse
    // Its name in 6.1.
    readonly mouseStateService: Mouse
    readonly optionsService
    readonly buffers
    readonly unicodeService
    readonly _bufferService
    readonly _oscLinkService
    readonly _inputHandler
    readonly _writeBuffer
    readonly _onData
    readonly _store
    readonly writeSync: (data: string | Uint8Array, limit?: number) => void
    private terminal: Terminal

    constructor(terminal: Terminal, core: Core, events: { data: Emitter<string>, binary: Emitter<string> },
        rawOptions: Options, views: { normal: Buffer, alternate: Buffer },
        sync: (data: string | Uint8Array, limit?: number, warn?: boolean) => void,
        lines: (alternate: boolean) => Markers['lines'], input: (data: string, wasUserInput: boolean) => void) {
        this.terminal = terminal
        const mode = (bit: number) => !!(core.modes & 1 << bit)
        const triggerBinaryEvent = (data: string) => { if (!rawOptions.disableStdin) events.binary.fire(data) }
        this.coreService = {
            get isCursorHidden() { return !mode(7) },
            modes: { get insertMode() { return mode(0) } },
            decPrivateModes: {
                get applicationCursorKeys() { return mode(8) },
                get applicationKeypad() { return mode(6) },
                get bracketedPasteMode() { return mode(19) },
                get cursorBlink() { const shape = core.cursorShape; return shape ? !!(shape % 2) : undefined },
                get cursorStyle() { return [undefined, 'block', 'block', 'underline', 'underline', 'bar', 'bar'][core.cursorShape] },
                get origin() { return mode(3) },
                get reverseWraparound() { return mode(4) },
                get sendFocus() { return mode(15) },
                get synchronizedOutput() { return mode(20) },
                get wraparound() { return mode(2) }
            },
            // Of 6.1: on once a program sets `optionsService.rawOptions.vtExtensions.kittyKeyboard`.
            kittyKeyboard: { get flags() { return core.keyboardFlags } },
            triggerDataEvent: (data: string, wasUserInput = false) => input(data, wasUserInput),
            triggerBinaryEvent
        }
        this.coreMouseService = this.mouseStateService = new Mouse(core, report => input(report, true), triggerBinaryEvent)
        this.optionsService = { rawOptions, get options() { return terminal.options } }

        const normal = screen(core, views.normal, lines), alt = screen(core, views.alternate, lines)
        const buffers = this.buffers = { normal, alt, get active() { return core.isAlternate ? alt : normal } }
        this._bufferService = {
            buffers,
            get buffer() { return buffers.active },
            get cols() { return core.cols },
            get rows() { return core.rows },
            get isUserScrolling() { return views.normal.isPinned }
        }
        // Unicode11Addon tests the active provider via the core width service.
        this.unicodeService = core.unicode
        // The number is that of `extended.urlId` in a cell. kvt doesn't keep the `id=` of a link.
        this._oscLinkService = {
            getLinkData(id: number): { uri: string } | undefined {
                const uri = core.link(id)
                return uri ? { uri } : undefined
            }
        }
        let watching: IDisposable | undefined
        const colors = new Emitter<ColorRequest[]>(active => {
            watching?.dispose()
            watching = active ? watchColors(core, requests => colors.fire(requests)) : undefined
        })
        this._inputHandler = {
            _coreService: this.coreService,
            _parser: { get currentState() { return core.parserState } },
            // SerializeAddon restores the cursor style after the last cell. Headless has no _themeService.
            get _curAttrData() { return core.pen() },
            onColor: colors.event
        }
        // The underlying queue, unlike CoreTerminal.writeSync, doesn't log a deprecation warning.
        this._writeBuffer = { writeSync: (data: string | Uint8Array, limit?: number) => sync(data, limit, false) }
        this.writeSync = (data, limit) => sync(data, limit)
        // ProgressAddon borrows the constructor to create its own onChange event.
        this._onData = events.data
        this._store = { get isDisposed() { return core.isDisposed } }
    }
    get cols() { return this.terminal.cols }
    get rows() { return this.terminal.rows }
    get options() { return this.terminal.options }
    get buffer() { return this.buffers.active }
}
