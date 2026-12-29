import pkg, { Terminal } from '@kovalang/kvt-headless'
import cjs = require('@kovalang/kvt-headless')
import { Terminal as Alias, IBufferLine } from '@xterm/headless'
import { SerializeAddon } from '@xterm/addon-serialize'
import { Unicode11Addon } from '@xterm/addon-unicode11'

const term: Alias = new Terminal({ allowProposedApi: true })
if (pkg !== cjs || Terminal !== cjs.Terminal || !(term instanceof cjs.Terminal)) throw Error('split exports')
term.loadAddon(new SerializeAddon())
term.loadAddon(new Unicode11Addon())
term.write('test', () => {
    const line: IBufferLine | undefined = term.buffer.active.getLine(0)
    if (line?.translateToString(true) !== 'test') throw Error('write')
    term.dispose()
})
