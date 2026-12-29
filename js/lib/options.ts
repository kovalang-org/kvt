// Defaults and validation adapted from xterm.js, Copyright (c) 2019 The xterm.js authors. MIT.
import type { ITerminalOptions, ITerminalInitOnlyOptions } from '@xterm/headless'

export type Options = Required<ITerminalOptions & ITerminalInitOnlyOptions> & { scrollOnUserInput: boolean, termName: string,
    vtExtensions?: { kittyKeyboard?: boolean } }
const defaults: Record<string, unknown> = {
    cols: 80,
    rows: 24,
    cursorBlink: false,
    cursorStyle: 'block',
    cursorWidth: 1,
    cursorInactiveStyle: 'outline',
    customGlyphs: true,
    drawBoldTextInBrightColors: true,
    documentOverride: null,
    fastScrollModifier: 'alt',
    fastScrollSensitivity: 5,
    fontFamily: 'monospace',
    fontSize: 15,
    fontWeight: 'normal',
    fontWeightBold: 'bold',
    ignoreBracketedPasteMode: false,
    lineHeight: 1.0,
    letterSpacing: 0,
    linkHandler: null,
    logLevel: 'info',
    logger: null,
    scrollback: 1000,
    scrollOnEraseInDisplay: false,
    scrollOnUserInput: true,
    scrollSensitivity: 1,
    screenReaderMode: false,
    smoothScrollDuration: 0,
    macOptionIsMeta: false,
    macOptionClickForcesSelection: false,
    minimumContrastRatio: 1,
    disableStdin: false,
    allowProposedApi: false,
    allowTransparency: false,
    tabStopWidth: 8,
    theme: {},
    reflowCursorLine: false,
    rescaleOverlappingGlyphs: false,
    rightClickSelectsWord: typeof process !== 'undefined' && process.platform === 'darwin',
    windowOptions: {},
    windowsMode: false,
    windowsPty: {},
    wordSeparator: ' ()[]{}\',"`',
    altClickMovesCursor: true,
    convertEol: false,
    termName: 'xterm',
    cancelEvents: false,
    overviewRuler: {}
}

export function options(initial: ITerminalOptions & ITerminalInitOnlyOptions, changed: (key: string) => void, sync: (key?: string) => void) {
    const values = { ...defaults }
    for (const key in initial) {
        if (Object.hasOwn(values, key)) {
            try { values[key] = validate(key, initial[key as keyof typeof initial]) } catch (e) { console.error(e) }
        }
    }
    let settings: Options | undefined
    function publicOptions(): Options {
        if (settings) return settings
        settings = {} as Options
        for (const key of Object.keys(values)) Object.defineProperty(settings, key, {
            configurable: true, enumerable: true,
            get() {
                // CSI 20 and DECSET 12 update modes; RIS adopts the current size as the initial size.
                if (key === 'convertEol' || key === 'cursorBlink' || key === 'cols' || key === 'rows') sync(key)
                return values[key]
            },
            set(value) {
                if (key === 'cols' || key === 'rows') throw new Error(`Option "${key}" can only be set in the constructor`)
                value = validate(key, value)
                sync()
                const previous = values[key]
                if (previous === value) return
                values[key] = value
                // Configuration reads the whole set again on the next change.
                try { changed(key) } catch (error) {
                    values[key] = previous
                    throw error
                }
            }
        })
        return settings
    }
    return { publicOptions, values: values as Options }
}

function validate(key: string, value: any): unknown {
    switch (key) {
      case 'cursorStyle':
        if (!value) {
          value = defaults[key]
        }
        if (!['block', 'underline', 'bar'].includes(value)) {
          throw new Error(`"${value}" is not a valid value for ${key}`)
        }
        break
      case 'wordSeparator':
        if (!value) {
          value = defaults[key]
        }
        break
      case 'fontWeight':
      case 'fontWeightBold':
        if (typeof value === 'number' && 1 <= value && value <= 1000) {
          // already valid numeric value
          break
        }
        value = typeof value === 'string' && /^(normal|bold|[1-9]00)$/.test(value) ? value : defaults[key]
        break
      case 'cursorWidth':
        value = Math.floor(value)
        // Fall through for bounds check
      case 'lineHeight':
      case 'tabStopWidth':
        if (value < 1) {
          throw new Error(`${key} cannot be less than 1, value: ${value}`)
        }
        break
      case 'minimumContrastRatio':
        value = Math.max(1, Math.min(21, Math.round(value * 10) / 10))
        break
      case 'scrollback':
        value = Math.min(value, 4294967295)
        if (value < 0) {
          throw new Error(`${key} cannot be less than 0, value: ${value}`)
        }
        break
      case 'fastScrollSensitivity':
      case 'scrollSensitivity':
        if (value <= 0) {
          throw new Error(`${key} cannot be less than or equal to 0, value: ${value}`)
        }
        break
      case 'rows':
      case 'cols':
        if (!value && value !== 0) {
          throw new Error(`${key} must be numeric, value: ${value}`)
        }
        break
      case 'windowsPty':
        value = value ?? {}
        break
    }
    return value
}

// Indices are the first parameter of CSI t.
const windows: (keyof Options['windowOptions'] | null)[] = [
    null, 'restoreWin', 'minimizeWin', 'setWinPosition', 'setWinSizePixels', 'raiseWin', 'lowerWin',
    'refreshWin', 'setWinSizeChars', 'maximizeWin', 'fullscreenWin', 'getWinState', null, 'getWinPosition',
    'getWinSizePixels', 'getScreenSizePixels', 'getCellSizePixels', null, 'getWinSizeChars', 'getScreenSizeChars',
    'getIconTitle', 'getWinTitle', 'pushTitle', 'popTitle', 'setWinLines'
]
export function windowFlags(o: Options): number {
    // `KITTY_KEYBOARD` of keyboard.kova: an option of xterm.js 6.1, which its hosts set in rawOptions.
    return windows.reduce((flags, key, n) => key && o.windowOptions?.[key] ? flags | 1 << n : flags,
        o.vtExtensions?.kittyKeyboard ? 1 << 25 : 0)
}
