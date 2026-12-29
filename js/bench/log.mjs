// Input like that of a coding agent's terminal: a build log, a diff, a progress line and a redrawn box.
let log = ''
for (let i = 0; i < 4000; i++) {
    log += `\x1b[32m   Compiling\x1b[0m package-${i} v1.${i % 90}.0 (/home/user/src/package-${i})\r\n`
    if (i % 3 === 0) log += `\x1b[31m-    const value${i} = await load(${i})\x1b[39m\r\n\x1b[32m+    const value${i} = load(${i}, { cache: true })\x1b[39m\r\n`
    if (i % 5 === 0) log += `\r\x1b[2K\x1b[38;5;${i % 256}m⠋\x1b[0m Building ${i}/4000 \x1b[1m\x1b[38;2;200;${i % 255};90m████\x1b[0m`
    if (i % 40 === 0) log += '\x1b[3A\x1b[2K│ > working… \x1b[2mesc to stop\x1b[22m │\x1b[3B\r\n'
}
export const agentLog = new TextEncoder().encode(log)

// The rows of bench/memory.mjs, by what it is asked for.
export const MEMORY = { idle: 'memory, idle terminal (KB)', long: 'memory, 10,000 lines (KB)' }
