// Input like that of a coding agent's terminal: a build log, a diff, a progress line and a redrawn box.
let log = ''
for (let i = 0; i < 4000; i++) {
    log += `\x1b[32m   Compiling\x1b[0m package-${i} v1.${i % 90}.0 (/home/user/src/package-${i})\r\n`
    if (i % 3 === 0) log += `\x1b[31m-    const value${i} = await load(${i})\x1b[39m\r\n\x1b[32m+    const value${i} = load(${i}, { cache: true })\x1b[39m\r\n`
    if (i % 5 === 0) log += `\r\x1b[2K\x1b[38;5;${i % 256}m⠋\x1b[0m Building ${i}/4000 \x1b[1m\x1b[38;2;200;${i % 255};90m████\x1b[0m`
    if (i % 40 === 0) log += '\x1b[3A\x1b[2K│ > working… \x1b[2mesc to stop\x1b[22m │\x1b[3B\r\n'
}
export const agentLog = new TextEncoder().encode(log)

// The same as the output of commands in a shell with the integration scripts of VS Code: a prompt, a command and its
// result every 25 lines, marked by OSC 633 and, as other terminals' scripts do, by OSC 133.
const mark = (text) => `\x1b]633;${text}\x07`
let shell = mark('P;HasRichCommandDetection=True')
log.split('\r\n').forEach((line, i) => {
    shell += `${line}\r\n`
    if (i % 25 === 24) {
        shell += `${mark(`D;${i % 3 && 1}`)}\x1b]133;D;0\x07${mark('P;Cwd=/home/user/src')}${mark('A')}\x1b]133;A\x07\x1b[32muser@host\x1b[0m:~/src$ `
            + `${mark('B')}\x1b]133;B\x07cargo build -p package-${i}\r\n${mark(`E;cargo build -p package-${i};b1946ac9`)}${mark('C')}\x1b]133;C\x07`
    }
})
export const shellLog = new TextEncoder().encode(shell)

// The rows of bench/memory.mjs, by what it is asked for.
export const MEMORY = { idle: 'memory, idle terminal (KB)', long: 'memory, 10,000 lines (KB)' }
