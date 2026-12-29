// Bundle just the TypeScript used by these suites, without building Electron.
// Leave npm imports external so every test sees the same installed Terminal.
import { build } from 'esbuild'
import { resolve } from 'node:path'

const suites = [
    'platform/terminal/test/node/ptyService.test',
    'platform/terminal/test/node/ptyHostService.test',
    'platform/terminal/test/common/capabilities/commandDetection/promptInputModel.test',
    'platform/agentHost/test/node/agentHostHeadlessTerminal.test',
    'workbench/contrib/terminal/test/browser/xterm/shellIntegrationAddon.test',
    'workbench/contrib/terminal/test/browser/xterm/shellIntegrationAddon.integrationTest'
]
await build({
    stdin: {
        contents: suites.map(file => `import './repo/src/vs/${file}.ts'`).join('\n'),
        resolveDir: process.cwd()
    },
    bundle: true, platform: 'node', format: 'esm', packages: 'external', outfile: 'tests.mjs',
    plugins: [{ name: 'headless', setup(build) {
        // The browser tests load @xterm/xterm via AMD. Redirect that import to
        // headless too, replacing the DOM and workbench setup for the recordings.
        const fixture = () => ({ path: resolve('fixture.mjs') })
        build.onResolve({ filter: /\/amdX\.js$/ }, fixture)
        build.onResolve({ filter: /\/(browser\/dom|workbenchTestServices|terminal\/browser\/terminal)\.js$/ },
            args => args.importer.endsWith('shellIntegrationAddon.integrationTest.ts') ? fixture() : undefined)
    } }]
})
