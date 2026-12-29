// Port the upstream tests at run time: replace the browser fixtures, not the test bodies.
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { build, transformSync } from 'esbuild'

const read = path => readFileSync(`xt/addons/addon-${path}.test.ts`, 'utf8')
const compile = (suite, source) => transformSync(source, {
    banner: suite.slice(0, suite.indexOf('*/') + 2), loader: 'ts', format: 'cjs'
}).code
const unit = read('serialize/src/SerializeAddon')
// Keep xterm's real theme and selection model for the HTML tests. Headless itself
// provides neither selection nor a theme service. The fixture uses one linear selection.
await build({
    stdin: { contents: `export { ThemeService } from 'browser/services/ThemeService'
        export { OptionsService } from 'common/services/OptionsService'
        export { SelectionModel } from 'browser/selection/SelectionModel'`, resolveDir: process.cwd() },
    bundle: true, platform: 'node', nodePaths: [resolve('xt/src')], outfile: 'browser.cjs',
    tsconfigRaw: { compilerOptions: { experimentalDecorators: true } }
})
writeFileSync('html.cjs', compile(unit, `
    const assert = require('node:assert')
    const { Terminal } = require('@xterm/headless')
    const { SerializeAddon } = require('@xterm/addon-serialize')
    const { ThemeService, OptionsService, SelectionModel } = require('./browser.cjs')
    ${unit.slice(unit.indexOf('function sgr'), unit.indexOf('  beforeEach('))}
    beforeEach(() => {
        terminal = new Terminal({ cols: 10, rows: 2, allowProposedApi: true })
        terminal.loadAddon(serializeAddon)
        const selection = new TestSelectionService(terminal)
        terminal.select = selection.setSelection.bind(selection)
        terminal.getSelectionPosition = () => {
            if (!selection.hasSelection) return undefined
            const [x, y] = selection.selectionStart
            const [endX, endY] = selection.selectionEnd
            return { start: {x, y}, end: {x: endX, y: endY} }
        }
        terminal._core._themeService = {
            get colors() { return new ThemeService(new OptionsService({ theme: terminal.options.theme })).colors }
        }
    })
    afterEach(() => terminal.dispose())
    ${unit.slice(unit.indexOf("  describe('text'"))}
`))

for (const [name, addon] of [['serialize', 'SerializeAddon'], ['unicode11', 'Unicode11Addon']]) {
    const suite = read(`${name}/test/${addon}`)
    // The Playwright tests compare snapshots of private BufferLines. Compare their
    // actual wrap flags and cell contents/attributes, not implementation-specific storage.
    const tests = suite.slice(suite.indexOf('test.describe('))
        .replace('buffer.getLine(i)._line', 'snapshot(buffer.getLine(i))')
    const helpers = name === 'serialize' ? suite.slice(suite.indexOf('const testNormal'), suite.indexOf('let ctx:')) : ''
    writeFileSync(`${name}.cjs`, compile(suite, `
        const { deepStrictEqual, notDeepStrictEqual, strictEqual } = require('node:assert')
        const { Terminal } = require('@xterm/headless')
        const term = new Terminal({ cols: 10, rows: 10, allowProposedApi: true })
        const window = { term, ...require('@xterm/addon-${name}'), snapshot(line) {
            return [line.isWrapped, Array.from({length: line.length}, (_, i) => {
                const c = line.getCell(i)
                return [c.getChars(), c.getWidth(), c.fg, c.bg, c.extended.ext, c.extended.urlId]
            })]
        }}
        window.window = window
        const page = require('node:vm').createContext(window)
        const ctx = { page: { evaluate: code => require('node:vm').runInContext(code, page) },
            proxy: { reset: () => term.reset(), write: text => new Promise(done => term.write(text, done)) } }
        const writeRawSync = (_, text) => ctx.proxy.write(text)
        const test = Object.assign((...args) => it(...args), { describe, beforeEach })
        after(() => term.dispose())
        ${helpers}
        ${tests}
    `))
}
