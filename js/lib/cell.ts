// A cell as xterm.js keeps it: the same fields with the same bits, which addons read past the API.
import type { IBufferCell } from '@xterm/headless'

const CODE_POINT = 0x1f_ffff
const COMBINED = 0x20_0000
const WIDTH_SHIFT = 22

export class Cell implements IBufferCell {
    content = 0
    fg = 0
    bg = 0
    extended = { ext: 0, urlId: 0 }
    combinedData = ''

    getWidth(): number { return this.content >> WIDTH_SHIFT }
    getChars(): string {
        if (this.content & COMBINED) return this.combinedData
        const code = this.content & CODE_POINT
        return code === 0 ? '' : code < 0x10000 ? String.fromCharCode(code) : String.fromCodePoint(code)
    }
    getCode(): number {
        return this.content & COMBINED
            ? this.combinedData.charCodeAt(this.combinedData.length - 1) : this.content & CODE_POINT
    }

    getFgColorMode(): number { return this.fg & 0x300_0000 }
    getBgColorMode(): number { return this.bg & 0x300_0000 }
    getFgColor(): number { return color(this.fg) }
    getBgColor(): number { return color(this.bg) }
    isFgRGB(): boolean { return (this.fg & 0x300_0000) === 0x300_0000 }
    isBgRGB(): boolean { return (this.bg & 0x300_0000) === 0x300_0000 }
    isFgPalette(): boolean { const mode = this.fg & 0x300_0000; return mode === 0x100_0000 || mode === 0x200_0000 }
    isBgPalette(): boolean { const mode = this.bg & 0x300_0000; return mode === 0x100_0000 || mode === 0x200_0000 }
    isFgDefault(): boolean { return (this.fg & 0x300_0000) === 0 }
    isBgDefault(): boolean { return (this.bg & 0x300_0000) === 0 }
    isAttributeDefault(): boolean { return this.fg === 0 && this.bg === 0 }

    isInverse(): number { return this.fg & 0x400_0000 }
    isBold(): number { return this.fg & 0x800_0000 }
    isUnderline(): number { return this.fg & 0x1000_0000 }
    isBlink(): number { return this.fg & 0x2000_0000 }
    isInvisible(): number { return this.fg & 0x4000_0000 }
    isStrikethrough(): number { return this.fg & 0x8000_0000 }
    isItalic(): number { return this.bg & 0x400_0000 }
    isDim(): number { return this.bg & 0x800_0000 }
    isOverline(): number { return this.bg & 0x4000_0000 }
}

function color(bits: number): number {
    const mode = bits & 0x300_0000
    return mode === 0 ? -1 : mode === 0x300_0000 ? bits & 0xff_ffff : bits & 0xff
}
