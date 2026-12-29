// Compares the package with @xterm/headless: `node bench/run.mjs [--rows REGEX] [FOLDER of .bin inputs]`, after
// `npm run build`; REGEX says which rows to measure. `RUNTIME=bun` measures in Bun, `ROUNDS=8` for longer than 4.
//
// What else a machine does moves a time by a third, and by more than most rows differ. So each part of the rows runs in
// short processes of its own, the engines right after each other and in turned order each round (A B, B A, ...). A
// round's ratio is of two times taken seconds apart; shown are its median and its range over the rounds, and of the
// times the medians. `cold` is the first half megabyte in a new process; all other rows but the load are measured once the
// code is compiled. For parsing there are also the instructions a byte, where `perf` can count them: load doesn't
// move those.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import { brotliCompressSync } from 'node:zlib'
import { agentLog, MEMORY } from './log.mjs'

const root = new URL('..', import.meta.url).pathname
const runtime = process.env.RUNTIME ?? process.execPath
const engines = { xterm: '@xterm/headless', ours: `${root}dist/headless.cjs`, ...JSON.parse(process.env.ENGINES ?? '{}') }
const args = process.argv.slice(2)
const rows = args[0] === '--rows' ? args.splice(0, 2)[1] : ''
const wanted = new RegExp(rows)
const load = os.loadavg()[0]

// The rows that are measured in one process.
const PARTS = ['^load', '^cold parse agent log .ns', '^cold parse agent log with onL', '^cold parse agent log with sh', '^parse', '^write', '^cells', '^text', '^resize', '^new']
const scripts = PARTS.map((part) => ['one.mjs', `(?=${part})(?=.*(?:${rows}))`, ...args])
for (const [kind, what] of Object.entries(MEMORY)) if (wanted.test(what)) scripts.push(['memory.mjs', kind])

const names = Object.keys(engines)
const table = {}
// What has to be the same in all: how often handlers were called, and with how much.
const same = {}
for (const [script, ...rest] of scripts) {
    for (let round = 0; round < Number(process.env.ROUNDS ?? 4); round++) {
        for (const engine of round % 2 ? names.toReversed() : names) {
            const out = execFileSync(runtime, ['--expose-gc', `${root}bench/${script}`, engines[engine], ...rest], { cwd: root, encoding: 'utf8' })
            for (const [what, value] of Object.entries(JSON.parse(out.trim().split('\n').pop()))) {
                if (what.startsWith('= ')) {
                    if ((same[what] ??= value) !== value) throw new Error(`${what}: ${value} in ${engine}, ${same[what]} in another`)
                } else ((table[what] ??= {})[engine] ??= []).push(value)
            }
        }
    }
}

const median = (list) => {
    const sorted = list.toSorted((a, b) => a - b), half = sorted.length >> 1
    return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2
}
const show = (n) => n < 10 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : n.toFixed(0)
const others = names.slice(1)
const compared = (first) => (n) => `${(first / n).toFixed(2)}${first < n ? '  <-- slower or larger' : ''}`
console.log(['', ...names, ...others.map((e) => `times faster, ${e}`)].join(' | '))
for (const [what, row] of Object.entries(table)) {
    console.log([what, ...names.map((e) => show(median(row[e]))), ...others.map((engine) => {
        const ratios = row.xterm.map((value, round) => value / row[engine][round])
        const ratio = median(ratios)
        return `${ratio.toFixed(2)} (${Math.min(...ratios).toFixed(2)} to ${Math.max(...ratios).toFixed(2)})${ratio < 1 ? '  <-- slower' : ''}`
    })].join(' | '))
}

// What a program loads: the bundle for `require`, and what is left of it on the way to a page.
const code = names.map((engine) => fs.readFileSync(createRequire(import.meta.url).resolve(engines[engine])))
for (const [what, sizes] of [['size (KB)', code.map((c) => c.length)], ['size, Brotli (KB)', code.map((c) => brotliCompressSync(c).length)]]) {
    if (wanted.test(what)) console.log([what, ...sizes.map((n) => show(n / 1024)), ...sizes.slice(1).map(compared(sizes[0]))].join(' | '))
}

// The passes after the first 20, by which the code is compiled.
function instructions(engine) {
    const count = (passes) => {
        const { stderr } = spawnSync('perf', ['stat', '-x,', '-e', 'instructions:u', runtime, `${root}bench/passes.mjs`, engines[engine], passes],
            { cwd: root, encoding: 'utf8' })
        return Number(/^(\d+),/m.exec(stderr ?? '')?.[1])
    }
    return (count(60) - count(20)) / 40 / agentLog.length
}
const counted = 'parse agent log (instructions/byte)'
if (wanted.test(counted)) {
    const counts = names.map(instructions)
    if (counts.every((n) => n > 0)) console.log([counted, ...counts.map(show), ...counts.slice(1).map(compared(counts[0]))].join(' | '))
}
for (const [what, value] of Object.entries(same)) console.log(`${what.slice(2)}: ${value} in each`)
console.log('cold: the first pass in a new process; the other rows but `load` are warm: measured after passes that count for nothing')
console.log(`\n${runtime.split('/').pop()}, ${os.cpus().length} threads; load average ${load.toFixed(1)} before, ${os.loadavg()[0].toFixed(1)} after`
    + (load > 1.5 ? ': the machine had other work' : ''))
