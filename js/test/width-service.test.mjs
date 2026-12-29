import assert from 'node:assert/strict'
import test from 'node:test'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { Terminal } from '@kovalang/kvt-headless'

test('the width service follows the active provider', () => {
    const term = new Terminal({ allowProposedApi: true })
    const service = term._core.unicodeService
    term.loadAddon(new Unicode11Addon())
    assert.equal(service.getStringCellWidth('🤣'), 1)
    term.unicode.activeVersion = '11'
    assert.equal(service.getStringCellWidth('🤣'), 2)
    term.dispose()
})
