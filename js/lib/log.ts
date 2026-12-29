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
    const unknown = core.parser.logUnknown(debug)
    const feed = core.feed, fire = data.fire
    core.feed = value => {
        const text = typeof value === 'string' ? value : Array.from(value, c => String.fromCharCode(c)).join('')
        debug(`parsing data  "${text}"`)
        trace('parsing data (codes)', value)
        return feed.call(core, value)
    }
    data.fire = value => {
        debug(`sending data "${value}"`)
        trace('sending data (codes)', value)
        fire.call(data, value)
    }
    return () => {
        core.feed = feed
        data.fire = fire
        unknown.dispose()
    }
}
