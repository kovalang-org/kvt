// Copied into the temporary npm project so bare imports resolve there.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const cols = 80, rows = 24, scrollback = Number(process.env.SCROLLBACK ?? 10000)

export async function load(name, ours) {
    if (name === 'xterm' || name === 'kvt') {
        const { Terminal } = (await import(name === 'xterm' ? '@xterm/headless' : ours)).default
        return () => {
            const t = new Terminal({ cols, rows, scrollback, allowProposedApi: true })
            function text(history) {
                const b = t.buffer.active
                let s = ''
                for (let y = history ? 0 : b.baseY, end = b.length; y < end; y++) s += b.getLine(y).translateToString(true) + '\n'
                return s
            }
            return {
                write: data => t.write(data), last: data => new Promise(resolve => t.write(data, resolve)),
                line: () => t.buffer.active.getLine(0).translateToString(true), screen: () => text(false), history: () => text(true),
                resize: n => t.resize(n, rows), close: () => t.dispose()
            }
        }
    }
    if (name === 'vtjs') {
        const { loadEngine } = await import('@gkoreli/ghostty-vt-js/headless')
        const engine = await loadEngine()
        const line = { range: { start: { x: 0, y: 0 }, end: { x: cols - 1, y: 0 }, rectangle: false } }
        return () => {
            const t = engine.createTerminal({ columns: cols, rows, scrollback })
            return { write: b => t.write(b), line: () => t.format(line), screen: () => t.format(),
                history: () => t.format({ scrollback }), resize: n => t.resize(n, rows), close: () => t.dispose() }
        }
    }
    if (name === 'wongtty') {
        const m = await import('wongtty')
        await m.init()
        return () => {
            const t = new m.Terminal({ cols, rows, scrollback })
            return { write: b => t.write(b), line: () => t.rowText(0), screen: () => t.textRows(0),
                history: () => t.textRows(), resize: n => t.resize(n, rows), close: () => t.dispose() }
        }
    }
    if (name === 'coder') {
        const { createTerminal, getNativeInfo } = await import('@coder/libghostty-vt-node')
        getNativeInfo() // Force lazy addon loading here so an unavailable prebuild can be reported.
        return () => {
            // Bytes, not rows: enough for them, 16 MiB for 10,000. The addon has no line limit.
            const t = createTerminal({ cols, rows, scrollbackLimit: Math.ceil(scrollback / 10000 * (16 << 20)) })
            return { write: b => t.feed(b), line: () => t.formatPlain().split('\n', 1)[0], screen: () => t.getVisibleText(),
                // No history in a redraw. The native formatter can do the whole job here.
                redraw: () => t.formatPlain(), history: () => t.formatPlain(), resize: n => t.resize(n, rows), close: () => t.dispose() }
        }
    }
    if (name === 'kitty') {
        const { KittyTerminal } = await import('kitty-vt-wasm')
        await KittyTerminal.create()
        return async () => {
            const t = await KittyTerminal.create({ columns: cols, rows, scrollback })
            return { write: b => t.write(b), line: () => t.line(0), screen: () => t.text(),
                history: () => t.dump({ scrollback: true }), resize: n => t.resize(n, rows), close: () => t.dispose() }
        }
    }
    if (name === 'opentui') {
        // The scrollback can't be set. Read a screen from the end.
        const { PersistentTerminal } = await import('ghostty-opentui')
        return () => {
            const t = new PersistentTerminal({ cols, rows })
            const text = lines => lines.map(l => l.spans.map(s => s.text).join('')).join('\n')
            const screen = () => text(t.getJson({ offset: Math.max(0, t.getJson({ limit: 1 }).totalLines - rows), limit: rows }).lines)
            return { write: b => t.feed(b), line: () => screen().split('\n', 1)[0], screen,
                history: () => t.getText(), resize: n => t.resize(n, rows), close: () => t.destroy() }
        }
    }
    async function ghosttyCore() {
        // It fetches its module, and Node's fetch takes no file: URL.
        const wasm = readFileSync(createRequire(import.meta.url).resolve('@wterm/ghostty/ghostty-vt.wasm'))
        const wasmPath = 'data:application/wasm;base64,' + wasm.toString('base64')
        const { GhosttyCore } = await import('@wterm/ghostty')
        return { load: () => GhosttyCore.load({ wasmPath, scrollbackLines: scrollback }) }
    }
    const WasmBridge = name === 'wterm' ? (await import('@wterm/core')).WasmBridge : await ghosttyCore()
    return async () => {
        const t = await WasmBridge.load()
        t.init(cols, rows)
        if (name === 'wterm') t.setScrollbackLines(scrollback)
        function row(y) {
            let s = ''
            const end = y < 0 ? t.getScrollbackLineLen(-y - 1) : cols
            for (let x = 0; x < end; x++) {
                const c = y < 0 ? t.getScrollbackCell(-y - 1, x) : t.getCell(y, x)
                if (c.width !== 0) s += c.chars ?? String.fromCodePoint(c.char || 32)
            }
            return s.trimEnd()
        }
        function text(first) {
            let s = ''
            for (let y = first; y < rows; y++) s += row(y) + '\n'
            return s
        }
        return { write: b => t.writeRaw(b), line: () => row(0), screen: () => text(0),
            history: () => text(-t.getScrollbackCount()), resize: n => t.resize(n, rows), close() {} }
    }
}
