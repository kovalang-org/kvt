import { Cell } from './cell.ts'
import type { Core } from './core.ts'

export function internals(core: Core) {
    return {
        // SerializeAddon restores the cursor style after the last cell. Headless has no _themeService.
        _inputHandler: {
            get _curAttrData() {
                const at = core.penOffset()
                const cell = new Cell()
                cell.fg = core.styles[at]
                cell.bg = core.styles[at + 1]
                return cell
            }
        }
    }
}
