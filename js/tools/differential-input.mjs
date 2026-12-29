const privates = [1, 2, 3, 6, 7, 9, 12, 25, 45, 47, 66, 1000, 1002, 1003, 1004, 1005, 1006,
    1015, 1016, 1047, 1048, 1049, 2004, 2026]
const sgr = ['', 0, 1, 2, 3, 4, '4:3', 5, 7, 8, 9, 21, 22, 23, 24, 25, 27, 28, 29, 31, 39, 45, 49,
    53, 55, 59, 93, 106, '38;5;1', '38:2::4:5:6', '48;2;1;2;3', '48;2;;2;3', '58;5;9']
const osc = ['0;one', '1;two', '2;three', '4;1;?', '4;2;#fed', '8;id=x;https://example.org', '8;;',
    '10;?', '11;#123456', '12;?', '104;2', '110', '111', '112']
const text = ['a', ' xy', 'ABCD', '0123456789', '\r\n']
const unicode = ['漢', '가', '😀', 'é', '\u0301', '🇵🇱', '❤️', '👩‍💻', '가', '\u200d', 'Ａ', '界界界']

const groups = ['ascii', 'widths', 'sequences', 'resize', 'colors', 'modes', 'events', 'listeners', 'markers', 'options']
export const classes = [...groups, 'mixed', 'widths11', 'parser']

export function random(seed) {
    return n => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        // Mix the high bits too: adjacent seeds should not all pick the same terminal geometry.
        return Math.floor(((seed ^ seed << 16) >>> 0) * n / 2 ** 32)
    }
}

// One seed per case, independent of how many choices earlier cases made.
export function generate(kind, seed) {
    const rand = random(seed)
    const pick = list => list[rand(list.length)]
    const size = () => [4 + rand(13), 2 + rand(5)]
    const [cols, rows] = size()
    const options = { cols, rows }
    const mode = () => `\x1b[${pick([4, 20, '?' + pick(privates)])}${pick('hl')}`
    const color = () => `\x1b[${pick(sgr)};${pick(sgr)}mX`
    const report = () => pick([
        '\x07', '\n', '\x1b[' + pick(['c', '>c', '5n', '6n', '?6n', '4$p', `?${pick(privates)}$p`, '18t', '22;0t', '23;0t']),
        '\x1b]' + pick(osc) + pick(['\x07', '\x1b\\']), '\x1bP$q' + pick(['"q', '"p', 'r', 'm', ' q', 'x']) + '\x1b\\'
    ])
    function sequence() {
        const n = pick(['', 0, 1, 2, 3, 4, cols, rows + 1])
        const final = pick(['@', ' @', ' A', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'I', 'J', 'K', 'L', 'M', 'P',
            'S', 'T', 'X', 'Z', '`', 'a', 'b', 'd', 'e', 'g', '!p', ' q', 's', 'u', "'}", "'~", '"q'])
        return pick([
            `\x1b[${n}${final}`, `\x1b[${n};${rand(rows + 1)}${pick('Hfr')}`, `\x1b[?${n}${pick('JK')}`,
            pick('\x07\n\v\f\r\b\t\x0e\x0f\x1a\x84\x85\x88'),
            '\x1b' + pick([...'78DEHM=>cno|}~', '%@', '%G', '#8', pick('()*+-./') + pick('0AB4C5RQKYE6ZH7=')]),
            `\x9b${n}${final}`
        ])
    }
    const option = () => pick([
        { scrollback: rand(8) }, { convertEol: !!rand(2) }, { windowsMode: !!rand(2) },
        { windowsPty: { backend: pick(['conpty', 'winpty']), buildNumber: pick([19041, 22621]) } },
        { cursorStyle: pick(['bar', 'block', 'underline']), cursorBlink: !!rand(2) }
    ])
    if (kind === 'options' || kind === 'mixed') Object.assign(options, option())
    if (kind === 'markers') options.scrollback = rand(8)
    function action(group) {
        switch (group) {
            case 'ascii': return pick(['\r', '\n', ' ', 'ab', 'CD'])
            case 'widths11': case 'widths': return pick(unicode)
            case 'colors': return color()
            case 'resize': return rand(3) ? pick(['\r', '\n', 'ab', 'CD']) : ['resize', ...size()]
            case 'sequences': return sequence()
            case 'modes': return rand(3) ? mode() : pick(['\x1b=', '\x1b>', '\x1b[?1049h', '\x1b[?1049l', '\x1b[!p'])
            case 'markers': return pick([['registerMarker', rand(3) - 1], ['registerMarker'], ['disposeMarker'],
                ['scrollLines', -1], ['scrollPages', 1], ['scrollToTop'], ['scrollToLine', rand(4)], ['scrollToBottom'],
                '\n\n\n', '\x1b[L', '\x1b[M', '\x1b[3J', ['clear'], ['reset']])
            case 'listeners': return pick([report(), '\x07b', '\x1b[6nc', '\x1b]2;title\x07d', '\x1b[?1049hA', '\x1b[?1049lB', '\ne'])
            case 'events': return rand(4) ? report() : pick([['input', 'a'], ['writeln', 'hi'], ['resize', ...size()]])
            case 'options': return pick([['options', option()], ['resize', ...size()], ['clear'], ['reset'], '\n', '\x1b[5 q'])
            case 'mixed': return action(pick(groups))
            case 'parser': return pick(['\x1b[1;4:3;31m', '\x1b[m', '\x1b]2;漢\x07', '\x1bD', '\x1bP1:2;3$qhello\x1b\\'])
            default: throw Error(`Unknown class ${group}`)
        }
    }
    const ops = []
    if (kind === 'widths11') ops.push(['unicode', '11'])
    if (kind === 'parser') ops.push(['parser', !!rand(2), !!rand(2)])
    let pending = ''
    function flush() {
        if (!pending) return
        // Keep one encoding across a cut, including cuts inside UTF-8 and surrogate pairs.
        const data = rand(2) ? pending : Buffer.from(pending)
        const cut = rand(data.length)
        if (cut && !rand(3)) ops.push(data.slice(0, cut), data.slice(cut))
        else ops.push(data)
        pending = ''
    }
    for (let n = 5 + rand(30); n; n--) {
        const op = rand(2) ? pick(text) : action(kind)
        if (typeof op === 'string') pending += op
        else {
            flush()
            ops.push(op)
        }
        if (!rand(6)) flush()
    }
    flush()
    return { options, ops }
}
