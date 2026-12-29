import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import test from 'node:test'
import { Terminal } from '../dist/headless.mjs'
import { classes } from '../tools/differential-input.mjs'

// Output that waits must leave what xterm.js has too, wherever it is read.
for (const kind of classes) {
    test(`${kind}: output that waits until it is read`, () => {
        execFileSync(process.execPath, ['tools/differential.mjs', '--early', '--class', kind, '--cases', '40', '--seed', '100'])
    })
}

// So little output never waits in the build that is published.
test('links have the same markers whether or not output waits', async () => {
    const { Terminal: Early } = createRequire(import.meta.url)('../kova-out/early.cjs')
    const open = (id, url) => `\x1b]8;${id};${url}\x07`
    const lines = (count, line) => Array.from({ length: count }, (_, i) => line(i) + '\r\n').join('')
    const outputs = {
        'one link over all': open('', 'a') + lines(2000, i => `line ${i}`),
        'a named link on every line': lines(2000, i => `${open('id=x', 'a')}${i}${open('', '')} no link`),
        'a named link opened again at the end': open('id=x', 'a') + 'x' + open('', '') + lines(2000, i => `line ${i}`) + open('id=x', 'a') + 'y',
        'a link that ends in what is skipped': open('', 'a') + lines(500, i => `a ${i}`) + open('', '') + lines(1500, i => `b ${i}`),
        'a link that starts in what is skipped': lines(500, i => `a ${i}`) + open('id=x', 'b') + lines(1500, i => `b ${i}`),
        'a link before SGR 0': lines(500, i => `a ${i}`) + open('', 'b') + '\x1b[4m\x1b[m' + lines(1500, i => `b ${i}`),
        'nothing written on the lines': open('', 'a') + lines(2000, () => ''),
        'a link whose lines are all gone before more is printed': open('id=x', 'a') + 'L' + '\r\n'.repeat(100) + lines(2000, i => `line ${i}`),
        'text that wraps': lines(1000, i => `${open(i % 3 ? 'id=x' : '', i % 2)}${'w'.repeat(i % 50)}`),
    }
    for (const [name, output] of Object.entries(outputs)) for (const start of ['', open('', 's') + 's', open('id=x', 'a') + 's\r\n']) {
        async function probe(Terminal) {
            const t = new Terminal({ allowProposedApi: true, cols: 20, rows: 5, scrollback: 7 })
            const seen = []
            for (const text of [start, output, 'after\r\n\x1b[Aup', output]) {
                await new Promise(done => t.write(text, done))
                // Asking for the markers ends all waiting: only the last text is read with a listener.
                if (text === output || seen.length) seen.push(t.markers.map(m => m.line))
            }
            return seen
        }
        assert.deepEqual(await probe(Early), await probe(Terminal), name)
    }
})

test('a link that was skipped does not change what the next one gets', async () => {
    const { Terminal: Early } = createRequire(import.meta.url)('../kova-out/early.cjs')
    const lines = 'line\r\n'.repeat(100)
    async function probe(Terminal) {
        const t = new Terminal({ allowProposedApi: true, cols: 20, rows: 5, scrollback: 7 })
        const write = text => new Promise(done => t.write(text, done))
        await write(lines + '\x1b]8;;a\x07q\x1b]8;;\x07\x1b[m\r\n' + lines)
        t.resize(25, 6)
        await write('\x1b]8;;b\x07k\x1b[?1049hx')
        return t.markers.map(m => m.line)
    }
    assert.deepEqual(await probe(Early), await probe(Terminal))
})
