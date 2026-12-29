// Compares the package with @xterm/headless: `node bench/run.mjs [--rows REGEX] [FOLDER of .bin inputs]`, after
// `npm run build`; REGEX says which rows to measure.
// Each runs in processes of its own, three times by turns; shown is the best of each. `RUNTIME=bun` runs it in Bun.
import { execFileSync } from 'node:child_process'
import { MEMORY } from './log.mjs'

const root = new URL('..', import.meta.url).pathname
const runtime = process.env.RUNTIME ?? process.execPath
const engines = { xterm: '@xterm/headless', ours: `${root}dist/headless.cjs`, ...JSON.parse(process.env.ENGINES ?? '{}') }
const args = process.argv.slice(2)
const rows = args[0] === '--rows' ? args.splice(0, 2)[1] : ''
const scripts = [['one.mjs', rows, ...args]]
for (const [kind, what] of Object.entries(MEMORY)) if (new RegExp(rows).test(what)) scripts.push(['memory.mjs', kind])
const best = {}
for (let i = 0; i < Number(process.env.ROUNDS ?? 3); i++) {
    for (const [engine, name] of Object.entries(engines)) {
        for (const [script, ...rest] of scripts) {
            const out = execFileSync(runtime, ['--expose-gc', `${root}bench/${script}`, name, ...rest], { cwd: root, encoding: 'utf8' })
            for (const [what, value] of Object.entries(JSON.parse(out.trim().split('\n').pop()))) {
                const row = best[what] ??= {}
                row[engine] = Math.min(row[engine] ?? Infinity, value)
            }
        }
    }
}
const show = (n) => n < 10 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : n.toFixed(0)
console.log(['', ...Object.keys(engines), 'times faster'].join(' | '))
for (const [what, row] of Object.entries(best)) {
    const ratio = row.xterm / row.ours
    console.log([what, ...Object.keys(engines).map((e) => show(row[e])), `${ratio.toFixed(2)}${ratio < 1 ? '  <-- slower' : ''}`].join(' | '))
}
