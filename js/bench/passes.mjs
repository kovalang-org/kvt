// Feeds the agent log a number of times, for bench/run.mjs to count instructions: PACKAGE PASSES.
import { createRequire } from 'node:module'
import { agentLog } from './log.mjs'

const [name, passes] = process.argv.slice(2)
const { Terminal } = createRequire(import.meta.url)(name)
const t = new Terminal({ cols: 80, rows: 24, scrollback: 1000, allowProposedApi: true })
for (let pass = 0; pass < Number(passes); pass++) {
    for (let i = 0; i < agentLog.length; i += 65536) t.write(agentLog.slice(i, i + 65536))
    await new Promise((done) => t.write('', done))
}
