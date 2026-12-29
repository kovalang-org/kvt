// Run after npm ci. Share equal blocks even across versions; four widths per byte.
import { writeFileSync } from 'node:fs'
import xterm from '@xterm/headless'
import unicode11 from '@xterm/addon-unicode11'

const terminal = new xterm.Terminal({ allowProposedApi: true })
terminal.loadAddon(new unicode11.Unicode11Addon())
const index = [], blocks = []
for (const version of ['6', '11']) {
    terminal.unicode.activeVersion = version
    const width = code => terminal._core.unicodeService.wcwidth(code)
    for (let start = 0; start < 0x20000; start += 128) {
        let block = ''
        for (let i = start; i < start + 128; i += 4) {
            block += String.fromCharCode(width(i) | width(i + 1) << 2 | width(i + 2) << 4 | width(i + 3) << 6)
        }
        if (!blocks.includes(block)) blocks.push(block)
        index.push(blocks.indexOf(block))
    }
}
if (blocks.length > 256) throw new Error('block index needs more than a byte')
const literal = s => s.replace(/[^ -~]|["$\\]/g, c => `\\x${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)
writeFileSync(new URL('../../src/width/xterm_table.kova', import.meta.url), `// Written by js/tools/width-table.mjs from @xterm/headless and @xterm/addon-unicode11. Copyright
// (c) The xterm.js authors. MIT.
const XTERM_INDEX: String = "${literal(String.fromCharCode(...index))}"

const XTERM_BLOCKS: String = "${literal(blocks.join(''))}"
`)
