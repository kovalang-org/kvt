import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { Terminal } from 'headless'

// Isolate deliberate traps, memory measurements and the fixture's temporary build.
function run(script, ...args) {
    execFileSync(process.execPath, ['--expose-gc', `test/robust/${script}.mjs`, ...args], { timeout: 60000 })
}

test('a line keeps its identity across wasm renumbering', () => run('rebase'))
test('a failed memory.grow ends only its terminal', () => run('panic'))
test('100,000 lines of wide scrollback', () => run('history'))
test('a burst leaves reusable memory, not unbounded styles, links or marks', () => run('burst'))
test('dropping terminals releases their wasm memories without dispose', () => run('gc', '200'))
test('one seeded round on the wasm', () => run('fuzz', '0', '1'))

test('the JS and wasm sides must agree on the dimensions', () => {
    assert.throws(() => new Terminal({ cols: 32768 }), /32767/)
    const t = new Terminal({ cols: 32767, rows: 1 })
    assert.throws(() => t.resize(1, 32768), /32767/)
    assert.equal(t.cols, 32767)
    t.resize(2, 32767)
    assert.equal(t.rows, 32767)
})

test('erasing a cropped wide character does not write past the row', async () => {
    const t = new Terminal({ allowProposedApi: true, rows: 1, cols: 3, scrollback: 0 })
    await new Promise(done => t.write('a界', done))
    t.resize(2, 1)
    const line = t.buffer.active.getLine(0)
    assert.equal(line.getCell(1).getWidth(), 2)
    await new Promise(done => t.write('\x1b[41m\x1b[2K', done))
    assert.equal(line.translateToString(), '  ')
    assert.equal(line.getCell(1).getWidth(), 1)
})
