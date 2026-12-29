import type { Core } from './core.ts'
import type { Emitter } from './events.ts'
import type { Options } from './options.ts'

// Install only for debug/trace. Neither normal writes nor data events test the log level.
export function debugLog(options: Options, core: Core, data: Emitter<string>): () => void {
    function debug(message: string, ...args: unknown[]) {
        if (options.logger) options.logger.debug(message, ...args)
        else console.log('xterm.js: ' + message, ...args)
    }
    function trace(message: string, value: string | Uint8Array) {
        if (options.logLevel !== 'trace') return
        const codes = typeof value === 'string' ? value.split('').map(c => c.charCodeAt(0)) : value
        if (options.logger) options.logger.trace(message, codes)
        else console.log('xterm.js: ' + message, codes)
    }
    const unknown = core.parser.logUnknown((kind, id, values, data) => {
        const identifier = String.fromCharCode(id >>> 24, id >>> 16 & 255, id >>> 8 & 255, id & 255).replace(/^\0+/, '')
        const keypad = (on: boolean) => debug(on ? 'Serial port requested application keypad.' : 'Switching back to normal keypad.')
        switch (kind) {
            case 1:
                if (core.isDisposed || !esc.test(identifier)) debug('Unknown ESC code: ', { identifier })
                else if (identifier === '=' || identifier === '>') keypad(identifier === '=')
                break
            case 2:
                if (core.isDisposed || !csi.test(identifier)) debug('Unknown CSI code: ', { identifier, params: values })
                else if (identifier === 'm') {
                    for (let i = 0; i < values.length; i++) {
                        const p = values[i]
                        if (typeof p !== 'number') continue
                        if (p === 38 || p === 48 || p === 58) {
                            if (values[i + 1] === 2) i += 4
                            else if (values[i + 1] === 5) i += 2
                        } else if (!sgr.has(p)) debug('Unknown SGR attribute: %d.', p)
                    }
                } else if (identifier === '?h' || identifier === '?l') {
                    const on = identifier === '?h'
                    for (const p of values) {
                        if (p === 66) keypad(on)
                        if (p === 1005 || p === 1015) debug(`${on ? 'DECSET' : 'DECRST'} ${p} not supported (see #2507)`)
                    }
                }
                break
            case 3:
                debug('Unknown DCS code: ', { identifier, action: 'HOOK', payload: values })
                if (data) debug('Unknown DCS code: ', { identifier, action: 'PUT', payload: data })
                debug('Unknown DCS code: ', { identifier, action: 'UNHOOK', payload: true })
                break
            case 4:
                debug('Unknown OSC code: ', { identifier: id, action: 'START', data: undefined })
                if (data) debug('Unknown OSC code: ', { identifier: id, action: 'PUT', data })
                debug('Unknown OSC code: ', { identifier: id, action: 'END', data: true })
                break
            case 6:
                if (core.isDisposed || id < 7 || id > 15) debug('Unknown EXECUTE code: ', { code: id })
        }
    })
    const feed = core.feed, resume = core.resume, fire = data.fire
    let paused: string | Uint8Array | undefined
    function input(value: string | Uint8Array) {
        const text = typeof value === 'string' ? value : Array.from(value, c => String.fromCharCode(c)).join('')
        debug(`parsing data  "${text}"`)
        trace('parsing data (codes)', value)
    }
    core.feed = value => {
        input(value)
        const waiting = feed.call(core, value)
        if (waiting) paused = value
        return waiting
    }
    core.resume = result => {
        const waiting = resume.call(core, result)
        if (!waiting && paused !== undefined) {
            input(paused)
            paused = undefined
        }
        return waiting
    }
    data.fire = value => {
        debug(`sending data "${value}"`)
        trace('sending data (codes)', value)
        fire.call(data, value)
    }
    return () => {
        core.feed = feed
        core.resume = resume
        data.fire = fire
        unknown.dispose()
    }
}

// Identifiers with built-in handlers in InputHandler 6.0.0.
const esc = /^(?:[78DEHM=>cno|}~\\]|%[@G]|#8|[()*+./-][0AB4C5RQKYE6ZH7=])$/
const csi = /^(?:[@ABCDEFGHIJKLMPSTXZ`abcdefghlmnrstu]| [@Aq]|\?[JKhln]|>c|!p|'[}~]|"q|\??\$p)$/
const sgr = new Set([0, 1, 2, 3, 4, 5, 7, 8, 9, 21, 22, 23, 24, 25, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 39,
    40, 41, 42, 43, 44, 45, 46, 47, 49, 53, 55, 59, 90, 91, 92, 93, 94, 95, 96, 97, 100, 101, 102, 103, 104, 105, 106, 107])
