import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import pkg, { Terminal } from '@kovalang/kvt-headless'
import * as ns from '@kovalang/kvt-headless'
import xterm from '@xterm/headless'

const require = createRequire(import.meta.url)

test('the default import has the CommonJS API, alongside named exports', () => {
    assert.deepEqual(Object.keys(pkg), Object.keys(xterm))
    assert.equal(pkg.Terminal, Terminal)
    assert.equal(ns.Terminal, Terminal)
    assert.equal(ns.default, pkg)
    const cjs = require('@kovalang/kvt-headless')
    assert.deepEqual(Object.keys(cjs), Object.keys(require('@xterm/headless')))
    for (const api of [pkg, cjs]) {
        const term = new api.Terminal()
        term.dispose()
    }
})
