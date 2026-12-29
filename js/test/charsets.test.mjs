import assert from 'node:assert/strict'
import test from 'node:test'
import { run, screen } from '../tools/differential.mjs'

const same = async (...ops) => assert.equal(await run({ options: { cols: 100, rows: 4 }, ops }, { only: screen }), undefined, JSON.stringify(ops))

test('every national character set, in each of G0 to G3', async () => {
    const ascii = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('')
    for (const name of '0AB4C5RQKYE6ZH7=@z') {
        await same(`\x1b(${name}${ascii}`)
        for (const [designate, shift] of [[')', '\x0e'], ['-', '\x1b~'], ['*', '\x1bn'], ['.', '\x1b}'], ['+', '\x1bo'], ['/', '\x1b|']]) {
            await same(`\x1b${designate}${name}${shift}${ascii}\x0f#`)
        }
    }
})

test('the cursor is restored with the set in use alone, and resets go back to ASCII', async () => {
    await same('\x1b(0\x1b7\x1b(Bq\x1b8q\x0e\x0fq')
    await same('\x1b)0\x0eq\x1b7\x0fq\x1b8q\x1b)Bq')
    for (const reset of ['\x1bc', '\x1b[!p', '\x1b%G', '\x1b%@', '\x1b[?2h']) await same(`\x1b)0\x0eq${reset}q\x0eq\x1b8q`)
})

test('each screen has margins and tab stops of its own', async () => {
    await same('\x1b[2;3r\x1b[?1049h\n\n\n\n\nx\x1b[?1049l\n\n\nY')
    await same('\x1b[3g\x1b[?47h\tx\x1b[5G\x1bH\r\tb\x1b[?47l\r\tc\x1b[?47h\r\td')
    await same('\x1b[44mab\x1b[?1049hc\x1b[?1049l\x1b[?1049hd')
})
