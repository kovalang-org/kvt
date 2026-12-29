// Run after npm ci. Share equal pages and blocks across versions; four widths per byte.
import { writeFileSync } from 'node:fs'
import xterm from '@xterm/headless'
import unicode11 from '@xterm/addon-unicode11'

const terminal = new xterm.Terminal({ allowProposedApi: true })
terminal.loadAddon(new unicode11.Unicode11Addon())
function intern(table, entry) {
    if (!table.includes(entry)) table.push(entry)
    if (table.length > 256) throw new Error('index needs more than a byte')
    return String.fromCharCode(table.indexOf(entry))
}
let index = ''
const pages = [], blocks = []
for (const version of ['6', '11']) {
    terminal.unicode.activeVersion = version
    const width = code => terminal._core.unicodeService.wcwidth(code)
    for (let start = 0; start < 0x20000; start += 512) {
        let page = ''
        for (let block = start; block < start + 512; block += 32) {
            let data = ''
            for (let i = block; i < block + 32; i += 4) {
                data += String.fromCharCode(width(i) | width(i + 1) << 2 | width(i + 2) << 4 | width(i + 3) << 6)
            }
            page += intern(blocks, data)
        }
        index += intern(pages, page)
    }
}
const literal = s => s.replace(/[^ -~]|["$\\]/g, c => `\\x${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)
writeFileSync(new URL('../../src/width/xterm_table.kova', import.meta.url), `// Written by js/tools/width-table.mjs from @xterm/headless and @xterm/addon-unicode11. Copyright
// (c) The xterm.js authors. MIT.
const XTERM_INDEX: String = "${literal(index)}"

const XTERM_PAGES: String = "${literal(pages.join(''))}"

const XTERM_BLOCKS: String = "${literal(blocks.join(''))}"
`)
