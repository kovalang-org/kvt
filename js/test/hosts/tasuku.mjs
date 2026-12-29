import { describe } from 'manten'

await describe('tasuku', ({ runTestSuite }) => {
    runTestSuite(import('./tests/specs/terminal.spec.ts'))
    runTestSuite(import('./tests/specs/pty.spec.ts'))
}, { parallel: false })
