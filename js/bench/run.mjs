// Compares the package with @xterm/headless: `node bench/run.mjs [FOLDER of .bin inputs]`, after `npm run build`.
// Each runs in a process of its own, three times by turns; shown is the best of each.
import { execFileSync } from 'node:child_process'

const root = new URL('..', import.meta.url).pathname
const runtime = process.env.RUNTIME ?? process.execPath
const engines = { xterm: '@xterm/headless', ours: `${root}dist/headless.cjs`, ...JSON.parse(process.env.ENGINES ?? '{}') }
const best = {}
for (let i = 0; i < Number(process.env.ROUNDS ?? 3); i++) {
    for (const [engine, name] of Object.entries(engines)) {
        const out = execFileSync(runtime, ['--expose-gc', `${root}bench/one.mjs`, name, ...process.argv.slice(2)], { cwd: root, encoding: 'utf8' })
        for (const [what, value] of Object.entries(JSON.parse(out.trim().split('\n').pop()))) {
            const row = best[what] ??= {}
            row[engine] = Math.min(row[engine] ?? Infinity, value)
        }
    }
}
const show = (n) => n < 10 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : n.toFixed(0)
console.log(['', ...Object.keys(engines), 'times faster'].join(' | '))
for (const [what, row] of Object.entries(best)) {
    const ratio = row.xterm / row.ours
    console.log([what, ...Object.keys(engines).map((e) => show(row[e])), `${ratio.toFixed(2)}${ratio < 1 ? '  <-- slower' : ''}`].join(' | '))
}
