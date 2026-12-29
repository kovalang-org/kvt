// A cell as xterm.js keeps it: the same fields with the same bits, which addons read past the API.
import type { IBufferCell } from '@xterm/headless'

export const CODE_POINT = 0x1f_ffff
export const COMBINED = 0x20_0000
export const SHOWN = COMBINED | CODE_POINT
export const WIDTH_SHIFT = 22
// In `Cell.bg`: only then does `Cell.extended` count.
export const HAS_EXTENDED = 0x1000_0000
// The `content` of an empty cell.
export const EMPTY = 1 << WIDTH_SHIFT

// The bits of kvt's cells that nearly all have as 0: all but those of one narrow character.
export const SPECIAL = 0xf000_0000 | 0

// The `content` of a cell from the lower half of kvt's: `Cell` in ../../src/cell.kova.
export function content(kvt: number): number {
    if ((kvt & SPECIAL) === 0) return kvt | EMPTY
    // Bits 29 and 30, and bit 31 for a mark with nothing before it, which has no width.
    const part = kvt >>> 29
    const width = part === 1 ? 2 : part === 0 || part === 3 ? 1 : 0
    return width << WIDTH_SHIFT | (kvt & 0x1000_0000 ? COMBINED : kvt & CODE_POINT)
}

export const emptyExtended = { ext: 0, urlId: 0, underlineStyle: 0, underlineColor: 0, underlineVariantOffset: 0 }

export class Cell implements IBufferCell {
    fg = 0
    bg = 0
    extended = emptyExtended
    content = 0
    combinedData = ''

    isCombined(): number { return this.content & COMBINED }
    getAsCharData(): [number, string, number, number] {
        return [this.fg, this.getChars(), this.getWidth(), this.getCode()]
    }
    setFromCharData([fg, text, width]: [number, string, number, number]): void {
        this.fg = fg
        this.bg = 0
        const code = text.codePointAt(0) ?? 0
        const combined = text.length > (code > 0xffff ? 2 : 1)
        if (combined) this.combinedData = text
        this.content = width << WIDTH_SHIFT | (combined ? COMBINED : code)
    }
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
    isUnderline(): number { return this.bg & HAS_EXTENDED && this.extended.underlineStyle ? 1 : this.fg & 0x1000_0000 }
    isProtected(): number { return this.bg & 0x2000_0000 }
    hasExtendedAttrs(): number { return this.bg & HAS_EXTENDED }
    getUnderlineStyle(): number { return this.fg & 0x1000_0000 ? (this.bg & HAS_EXTENDED ? this.extended.underlineStyle : 1) : 0 }
    getUnderlineColor(): number { return this.bg & HAS_EXTENDED && this.extended.underlineColor ? color(this.extended.underlineColor) : this.getFgColor() }
    getUnderlineColorMode(): number { return this.hasExtendedAttrs() ? this.extended.underlineColor & 0x300_0000 : this.getFgColorMode() }
    isUnderlineColorDefault(): boolean { return !this.getUnderlineColorMode() }
    isUnderlineColorRGB(): boolean { return this.getUnderlineColorMode() === 0x300_0000 }
    isUnderlineColorPalette(): boolean { return !this.isUnderlineColorDefault() && !this.isUnderlineColorRGB() }
    getUnderlineVariantOffset(): number { return 0 }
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
