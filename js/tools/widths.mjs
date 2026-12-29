// After npm run build: node tools/widths.mjs [path to an installed @xterm/addon-unicode-graphemes].
// Compare cells, not just wcwidth: a leading mark, a join and a wide wrap all treat the cursor differently.
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import xterm from '@xterm/headless'
import unicode11 from '@xterm/addon-unicode11'
import { Terminal } from '@kovalang/kvt-headless'

const graphemes = process.argv[2] && createRequire(import.meta.url)(resolve(process.argv[2]))
const custom = {
    version: 'test',
    wcwidth(code) { return code === 0x6f22 ? 2 : code < 128 ? 1 : code % 3 },
    charProperties(code, previous) {
        const width = this.wcwidth(code)
        return width === 0 && (previous & 6) ? previous | 1 : width << 1
    },
}
const write = (term, text) => new Promise(resolve => term.write(text, resolve))
const formats = ['6', '11', 'test']
if (graphemes) formats.push('15', '15-graphemes')
const total = 0x110000, batch = 4096, cols = 4
for (const version of formats) {
    let differences = 0
    const open = (Type, rows) => {
        const term = new Type({ rows, cols, allowProposedApi: true, scrollback: 0, logLevel: 'off' })
        if (version === '11') term.loadAddon(new unicode11.Unicode11Addon())
        if (version.startsWith('15')) term.loadAddon(new graphemes.UnicodeGraphemesAddon())
        if (version === 'test') term.unicode.register(custom)
        term.unicode.activeVersion = version
        return term
    }
    for (const prefix of ['', 'a', '漢', 'abc']) {
        // Controls can change the parser state. Give them their own terminals. For printable input,
        // two fresh rows per case suffice, including a wrap. CUP breaks any preceding join state.
        for (let start = 0; start < total;) {
            const count = start < 160 ? 1 : Math.min(batch, total - start)
            const a = open(xterm.Terminal, count * 2), b = open(Terminal, count * 2)
            let text = ''
            for (let i = 0; i < count; i++) {
                text += `\x1b[${2 * i + 1};1H${prefix}${String.fromCodePoint(start + i)}`
            }
            await Promise.all([write(a, text), write(b, text)])
            const ab = a.buffer.active, bb = b.buffer.active
            const ref = ab.getNullCell(), cell = bb.getNullCell()
            for (let y = 0; y < count * 2; y++) {
                const left = ab.getLine(y), right = bb.getLine(y)
                for (let x = 0; x < cols; x++) {
                    left.getCell(x, ref)
                    right.getCell(x, cell)
                    if (ref.getWidth() !== cell.getWidth() || ref.getCode() !== cell.getCode() || ref.getChars() !== cell.getChars()) {
                        const code = (start + (y >> 1)).toString(16)
                        if (++differences <= 10) console.error(version, prefix, `U+${code}`, x, y % 2,
                            [ref.getWidth(), ref.getChars()], [cell.getWidth(), cell.getChars()])
                    }
                }
            }
            a.dispose()
            b.dispose()
            start += count
        }
    }
    console.log(`${version}: ${total * 4} cases, ${differences} differing cells`)
    if (differences) process.exitCode = 1
}
