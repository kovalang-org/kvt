// Copied into the temporary npm project so bare imports resolve there.
const cols = 80, rows = 24, scrollback = 10000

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
            // Bytes, not rows. Enough for 10k rows; the addon has no line limit.
            const t = createTerminal({ cols, rows, scrollbackLimit: 16 << 20 })
            return { write: b => t.feed(b), line: () => t.formatPlain().split('\n', 1)[0], screen: () => t.getVisibleText(),
                // No history in a redraw. The native formatter can do the whole job here.
                redraw: () => t.formatPlain(), history: () => t.formatPlain(), resize: n => t.resize(n, rows), close: () => t.dispose() }
        }
    }
    const { WasmBridge } = await import('@wterm/core')
    return async () => {
        const t = await WasmBridge.load()
        t.init(cols, rows)
        t.setScrollbackLines(scrollback)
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
