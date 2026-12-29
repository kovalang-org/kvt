import type { Core } from './core.ts'
import type { IUnicodeHandling, IUnicodeVersionProvider } from '@xterm/headless'

export class Unicode implements IUnicodeHandling {
    private providers: Record<string, IUnicodeVersionProvider | null> = Object.create(null)
    private active = '6'
    private provider?: IUnicodeVersionProvider
    private core: Core

    constructor(core: Core) {
        this.providers['6'] = null
        this.core = core
    }

    register(provider: IUnicodeVersionProvider): void { this.providers[provider.version] = provider }
    get versions(): string[] { return Object.keys(this.providers) }
    get activeVersion(): string { return this.active }
    set activeVersion(version: string) {
        const provider = this.providers[version]
        if (provider === undefined && version !== 'kvt') throw new Error(`unknown Unicode version "${version}"`)
        this.core.selectUnicode(version === '11' ? 11 : provider === null ? 6 : provider ? 1 : 0)
        this.active = version
        this.provider = provider ?? undefined
    }

    // Called by the wasm only for a provider without a built-in table. The grapheme addon uses
    // the high bits of the preceding result for its own state, even across writes.
    charProperties(code: number, preceding: number): number {
        const provider = this.provider
        if (provider?.charProperties) return provider.charProperties(code, preceding) >>> 0
        const width = this.wcwidth(code)
        return width === 0 && (preceding & 6) ? (preceding & 6) | 1 : width << 1
    }

    wcwidth(code: number): number {
        return this.provider ? this.provider.wcwidth(code) : this.core.wcwidth(code)
    }

    getStringCellWidth(text: string): number {
        if (this.active === 'kvt' && !this.provider) return this.core.kvtWidth(text)
        let width = 0, previous = 0
        for (let i = 0; i < text.length; i++) {
            const code = text.codePointAt(i)!
            if (code > 0xffff) i++
            else if (code >= 0xd800 && code <= 0xdbff) {
                if (++i === text.length) return width + this.wcwidth(code)
                width += this.wcwidth(text.charCodeAt(i))
            }
            const info = this.charProperties(code, previous)
            width += ((info >> 1) & 3) - (info & 1 ? (previous >> 1) & 3 : 0)
            previous = info
        }
        return width
    }
}

// Each access returns a new facade over the same width service.
export class UnicodeApi implements IUnicodeHandling {
    private _core: Core
    constructor(core: Core) { this._core = core }
    register(provider: IUnicodeVersionProvider): void { this._core.unicode.register(provider) }
    get versions(): string[] { return this._core.unicode.versions }
    get activeVersion(): string { return this._core.unicode.activeVersion }
    set activeVersion(version: string) { this._core.unicode.activeVersion = version }
}
