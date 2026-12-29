import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { buildSync } from 'esbuild'

test('the packed package works by itself and installed as @xterm/headless', t => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'headless-'))
    t.after(() => fs.rmSync(cwd, { recursive: true, force: true }))
    const archive = execFileSync('npm', ['pack', '--offline', '--silent', '--pack-destination', cwd], { encoding: 'utf8' }).trim()
    const file = `file:./${archive}`
    fs.writeFileSync(`${cwd}/package.json`, JSON.stringify({ dependencies: { '@kovalang/kvt-headless': file, '@xterm/headless': file } }))
    execFileSync('npm', ['install', '--offline', '--ignore-scripts', '--no-audit'], { cwd })
    for (const name of ['LICENSE', 'NOTICES', 'README.md']) {
        assert.deepEqual(fs.readFileSync(`${cwd}/node_modules/@kovalang/kvt-headless/${name}`), fs.readFileSync(`../${name}`))
    }

    // Both addons import @xterm/xterm's types, not the headless package's.
    for (const name of ['addon-serialize', 'addon-unicode11', 'xterm']) {
        fs.cpSync(`node_modules/@xterm/${name}`, `${cwd}/node_modules/@xterm/${name}`, { recursive: true })
    }
    const run = (...args) => execFileSync(process.execPath, args, { cwd, stdio: 'inherit' })
    for (const [resolution, module] of [['node', 'commonjs'], ['node16', 'node16'], ['bundler', 'preserve']]) {
        const extension = module === 'node16' ? 'mts' : 'ts'
        const file = `consumer.${extension}`
        fs.copyFileSync('test/consumer.ts', `${cwd}/${file}`)
        run(path.resolve('node_modules/typescript/bin/tsc'), '--strict', '--esModuleInterop',
            '--moduleResolution', resolution, '--module', module, file)
        if (module === 'commonjs') run('consumer.js')
        if (module === 'node16') run('consumer.mjs')
    }

    const bundle = contents => buildSync({
        stdin: { contents, resolveDir: cwd }, bundle: true, platform: 'browser', write: false
    }).outputFiles[0].text
    const imports = "import pkg, { Terminal } from '@kovalang/kvt-headless';"
    assert.doesNotMatch(bundle(imports), /WebAssembly/)
    const browser = bundle(`${imports} if (pkg.Terminal !== Terminal) throw Error(); new Terminal().dispose()`)
    runInNewContext(browser, { atob, TextEncoder, TextDecoder, performance, setTimeout, clearTimeout })
})
