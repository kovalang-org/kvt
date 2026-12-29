import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const [mode, status] = process.argv.slice(2)
function results(name) {
    const report = JSON.parse(readFileSync(`${name}.json`, 'utf8'))
    return {
        passed: report.passes.map(t => t.fullTitle),
        pending: report.pending.map(t => t.fullTitle),
        failed: report.failures.map(t => [t.fullTitle, t.err.message])
    }
}
const actual = results(mode)
console.log(`${actual.passed.length} passing, ${actual.pending.length} pending, ${actual.failed.length} failing`)
for (const [title, message] of actual.failed) console.log(title, message)
assert.equal(Number(status), actual.failed.length)
assert.equal(actual.passed.length + actual.pending.length + actual.failed.length, 143)
// `modes.showCursor` of 6.1, which this package has too, is what the replay test needs.
if (mode === 'candidate') assert.deepEqual(actual, results('pinned'))
else {
    assert.equal(actual.failed.length, mode === 'pinned' ? 0 : 1)
    if (mode === 'six') {
        const [[title, error]] = actual.failed
        assert.equal(title, 'XtermSerializer releases each replay addon without changing the serialized screen')
        assert.match(error, /replay-ready.*25l/)
    }
}
