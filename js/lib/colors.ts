// The colour events of xterm.js's InputHandler, Copyright (c) 2014-2021 The xterm.js authors. MIT.
import type { IDisposable } from '@xterm/headless'
import type { Core } from './core.ts'

const REPORT = 0, SET = 1, RESTORE = 2
const FOREGROUND = 256, CURSOR = 258
type Color = [number, number, number]
export interface ColorRequest { type: number, index?: number, color?: Color }

// `rgb:` with 1 to 4 digits for each colour, or `#` with as many without the slashes.
function parse(text: string): Color | undefined {
    const m = /^(?:rgb:([\da-f]{1,4})\/([\da-f]{1,4})\/([\da-f]{1,4})|#((?:[\da-f]{3}){1,4}))$/i.exec(text)
    if (!m) return undefined
    if (m[4]) {
        const digits = m[4].length / 3
        return [0, 1, 2].map(i => {
            const value = parseInt(m[4].slice(digits * i, digits * (i + 1)), 16)
            return digits === 1 ? value << 4 : value >> 4 * (digits - 2)
        }) as Color
    }
    if (m[1].length !== m[2].length || m[1].length !== m[3].length) return undefined
    return m.slice(1, 4).map(value => Math.round(parseInt(value, 16) / (16 ** value.length - 1) * 255)) as Color
}

function request(index: number, value: string): ColorRequest[] {
    if (value === '?') return [{ type: REPORT, index }]
    const color = parse(value)
    return color ? [{ type: SET, index, color }] : []
}
const indexed = (text: string) => /^\d+$/.test(text) && parseInt(text) < FOREGROUND

// Each OSC sequence about colours, as long as it is listened to.
export function watchColors(core: Core, fire: (requests: ColorRequest[]) => void): IDisposable {
    const some = (requests: ColorRequest[]) => { if (requests.length) fire(requests) }
    const watched = [
        core.parser.observeOsc(4, data => {
            const parts = data.split(';')
            some(parts.flatMap((index, i) => i % 2 || i + 1 === parts.length || !indexed(index) ? []
                : request(parseInt(index), parts[i + 1])))
        }),
        core.parser.observeOsc(104, data => {
            if (!data) return fire([{ type: RESTORE }])
            some(data.split(';').filter(indexed).map(index => ({ type: RESTORE, index: parseInt(index) })))
        })
    ]
    for (let index = FOREGROUND; index <= CURSOR; index++) {
        watched.push(
            core.parser.observeOsc(index - 246, data => {
                data.split(';').slice(0, CURSOR + 1 - index).forEach((value, i) => some(request(index + i, value)))
            }),
            core.parser.observeOsc(index - 146, () => fire([{ type: RESTORE, index }])))
    }
    return { dispose() { for (const one of watched) one.dispose() } }
}
