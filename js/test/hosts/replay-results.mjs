import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const [mode, status] = process.argv.slice(2)
function results(mode) {
    const report = JSON.parse(readFileSync(`${mode}.json`, 'utf8'))
    const tests = report.testResults.flatMap(file => file.assertionResults.map(test =>
        [test.fullName, test.status, test.failureMessages.map(message => message.split('\n')[0])]))
    return tests.sort(([a], [b]) => a.localeCompare(b))
}
const actual = results(mode)
const failed = actual.filter(([, status]) => status !== 'passed')
console.log(`${actual.length - failed.length} passing, ${failed.length} failing`)
for (const failure of failed) console.log(failure)
assert.equal(Number(status), Number(failed.length !== 0))
if (mode === 'candidate') {
    assert.deepEqual(actual.map(([name]) => name), results('six').map(([name]) => name))
    assert.deepEqual(failed, [])
}
