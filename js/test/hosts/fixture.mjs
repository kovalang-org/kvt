import pkg from '@xterm/headless'

// No renderer, document or workbench. The shell integration addon, prompt
// model, command detection, recorded I/O and assertions all come from VS Code.
export async function importAMDNodeModule(name) {
    if (name !== '@xterm/xterm') throw Error(`Unexpected AMD dependency: ${name}`)
    return { Terminal: class extends pkg.Terminal {
        open() {}
        focus() {}
    } }
}
export const ITerminalConfigurationService = Symbol()
export const workbenchInstantiationService = () => ({ get: () => ({ setConfig() {} }) })
export const getActiveDocument = () => globalThis.document
globalThis.document = { createElement: () => ({}), body: { append() {} } }
