// Run from js/ with `node test/robust/rebase.mjs`. Start both rings a short way from
// the end of their number spaces, without adding a test hook to the library.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kvt-lines-'))
try {
    for (const file of ['src', 'kova.toml', 'kova-version', 'tools/kova', 'js/js.js', 'js/src', 'js/lib', 'js/tools', 'js/kova.toml', 'js/package.json']) {
        fs.cpSync(`../${file}`, `${tmp}/${file}`, { recursive: true })
    }
    fs.symlinkSync(path.resolve('node_modules'), `${tmp}/js/node_modules`)
    fs.symlinkSync(path.resolve('../.kova'), `${tmp}/.kova`)
    const screen = `${tmp}/src/screen.kova`
    const source = fs.readFileSync(screen, 'utf8')
    assert.match(source, /screen.head = first\n/)
    fs.writeFileSync(screen, source.replace('screen.head = first\n', 'screen.head = first + ALTERNATE - 65_536\n'))
    execFileSync(process.execPath, ['tools/build.mjs'], { cwd: `${tmp}/js`, stdio: 'inherit' })
    const { Terminal } = await import(pathToFileURL(`${tmp}/js/dist/headless.mjs`))
    const t = new Terminal({ allowProposedApi: true, rows: 2, cols: 4, scrollback: 8 })
    const write = data => new Promise(resolve => t.write(data, resolve))
    await write('\x1b[?1049h\x1b[?1049l' + '\n'.repeat(32768) + 'abcdA\u0301')
    const b = t.buffer.active
    const mark = t.registerMarker()
    const held = b.getLine(b.length - 1)
    assert.equal(held.translateToString(true), 'A\u0301')
    await write('\r\n')
    assert.equal(mark.line, b.length - 2)
    assert.equal(mark.isDisposed, false)
    assert.equal(held.getCell(0).getChars(), 'A\u0301')
    assert.equal(held.isWrapped, true)
    await write('\n'.repeat(32768) + 'main')
    assert.equal(mark.isDisposed, true)
    assert.equal(t.buffer.active.type, 'normal')
    assert.equal(b.getLine(b.length - 1).translateToString(true), 'main')
    await write('\x1b[?1049h' + '\n'.repeat(65536) + '\ralt')
    assert.equal(t.buffer.active.getLine(1).translateToString(true), 'alt')
    assert.equal(b.getLine(b.length - 1).translateToString(true), 'main')
    t.resize(5, 3)
    await write('\x1b[?1049l')
    assert.equal(b.getLine(b.length - 1).translateToString(true), 'main')

    // A single resize can jump right over the boundary, not just up to it.
    const narrow = new Terminal({ allowProposedApi: true, rows: 2, cols: 300, scrollback: 100000 })
    await new Promise(done => narrow.write('x'.repeat(135000) + '\r\ny', done))
    narrow.resize(2, 2)
    assert.equal(narrow.buffer.active.type, 'normal')
    assert.equal(narrow.buffer.active.getLine(67500).translateToString(true), 'y')
} finally {
    fs.rmSync(tmp, { recursive: true, force: true })
}
