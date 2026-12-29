// Screen-visible text-attribute and colon-notation cases from xterm.js's InputHandler tests.
// Copyright (c) The xterm.js authors. MIT, see LICENSE.
import assert from 'node:assert/strict'
import test from 'node:test'
import { run, screen } from '../tools/differential.mjs'

test('SGR transitions and partial colours, including colon subparameters', async () => {
    const attrs = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '21', '22', '23', '24', '25', '27', '28', '29',
        '38;2;1;2;3;48;2;4;5;6', '38;5;255;48;5;255', '37;47', '38;5;7;48;5;7', '39;49', '38;2;5',
        '38:2::50:100:150', '38:2::50:100:', '38:2::50::', '38:2::::', '38;2::50:100:150', '38;2;50:100:150',
        '38;2;50;100:150', '38:5:50', '38:5:', '38;5:50', '38:2', '38:5', '1;38:2::50:100:150;4',
        '1;38:2::50:100:;4', '1;38:2::50:100;4', '1;38:2::;4', '1;38;2::;4']
    const ops = [attrs.map(s => `\x1b[${s}mX`).join('')]
    assert.deepEqual(await run({ options: { cols: 60, rows: 2 }, ops }, { only: screen }), undefined)
})
