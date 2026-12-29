const privates = [1, 2, 3, 6, 7, 9, 12, 25, 45, 47, 66, 1000, 1002, 1003, 1004, 1005, 1006,
    1015, 1016, 1047, 1048, 1049, 2004, 2026]
const sgr = ['', 0, 1, 2, 3, 4, '4:3', 5, 7, 8, 9, 21, 22, 23, 24, 25, 27, 28, 29, 31, 39, 45, 49,
    53, 55, 59, 93, 106, '38;5;1', '38:2::4:5:6', '48;2;1;2;3', '48;2;;2;3', '58;5;9']
const osc = ['0;one', '1;two', '2;three', '4;1;?', '4;2;#fed', '8;id=x;https://example.org', '8;;',
    '10;?', '11;#123456', '12;?', '104;2', '110', '111', '112']
const text = ['a', ' xy', 'ABCD', '0123456789', '\r\n']
const unicode = ['漢', '가', '😀', 'é', '\u0301', '🇵🇱', '❤️', '👩‍💻', '가', '\u200d', 'Ａ', '界界界']

const groups = ['ascii', 'widths', 'sequences', 'resize', 'colors', 'modes', 'events', 'listeners', 'markers', 'options']
export const classes = [...groups, 'mixed', 'widths11', 'parser',
    'viewport', 'reentry', 'windowops', 'badoptions', 'payloads', 'async', 'dispose', 'waiting']

// Not what a program would set. What is refused must be refused with the same error and leave the old value.
const odd = [{ scrollback: 1.5 }, { scrollback: -1 }, { scrollback: 3 }, { tabStopWidth: 2.5 }, { tabStopWidth: 0 }, { tabStopWidth: 4 },
    { lineHeight: 0.5 }, { lineHeight: 1.5 }, { fontSize: 12.5 }, { cursorWidth: 1.7 }, { cursorWidth: 0 }, { cursorStyle: 'x' },
    { cursorStyle: null }, { cursorStyle: 'bar' }, { minimumContrastRatio: 30 }, { minimumContrastRatio: 4.56 }, { scrollSensitivity: 0 },
    { fastScrollSensitivity: -1 }, { fontWeight: 1.5 }, { fontWeight: 'x' }, { fontWeight: 1001 }, { cols: 5 }, { rows: 5.5 },
    { wordSeparator: null }, { windowsPty: null }, { theme: null }, { convertEol: 1 }, { scrollback: '4' }]
const reports = [11, 13, 14, '14;2', 15, 16, 18, 19, 20, 21, 22, '22;1', 23, '23;2']
const windowOption = ['getWinSizeChars', 'getWinSizePixels', 'getCellSizePixels', 'getWinPosition', 'getWinState',
    'getScreenSizeChars', 'getScreenSizePixels', 'getIconTitle', 'getWinTitle', 'pushTitle', 'popTitle', 'setWinLines']
const listened = ['onBell', 'onData', 'onLineFeed', 'onScroll', 'onResize', 'onTitleChange', 'onCursorMove', 'onWriteParsed', 'onBufferChange']
const acts = ['none', 'none', 'add', 'disposeSelf', 'disposeOther', 'input', 'resize', 'scroll', 'write']
const answers = ['true', 'false', 'async true', 'async false', 'timer true', 'timer false']
const payload = ['abc', 'x;y', '\x7f', '\ud83d', '\udc00', '😀', 'é', '漢', '\x80', '1']
const malformed = [[0xff], [0xc3], [0xe2, 0x82], [0xed, 0xa0, 0x80], [0xc0, 0x80], [0xf5, 0x80], [0x80], [0xf0, 0x9f]]

// What handlers are registered for: kind, identifier, and a sequence that reaches them.
export const targets = [['Csi', { final: 'm' }, '\x1b[1;4:3m'], ['Csi', { prefix: '?', final: 'h' }, '\x1b[?2004h'], ['Esc', { final: 'D' }, '\x1bD'],
    ['Osc', 2, '\x1b]2;title\x07'], ['Osc', 777, '\x1b]777;a;b\x1b\\'], ['Dcs', { intermediates: '$', final: 'q' }, '\x1bP$qm\x1b\\'],
    ['Dcs', { intermediates: '+', final: 'q' }, '\x1bP1;2+qx\x1b\\']]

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
    const on = list => ['on', pick(listened), pick(list)]
    const hook = list => ['hook', rand(targets.length), pick(list)]
    const target = () => pick(targets)[2]
    const fire = () => pick(['\x07', '\x07\x07', '\n\n\n', '\x1b[5n', '\x1b[6n', '\x1b]2;t\x07', '\x1b[?1049h', '\x1b[?1049l', 'ab'])
    // One sequence cut into several writes, with handlers registered and disposed between them.
    function sequencePieces() {
        const [start, end] = pick([['\x1b]2;', '\x07'], ['\x1b]777;', '\x1b\\'], ['\x1bP$q', '\x1b\\'], ['\x1bP1;2+q', '\x1b\\'],
            ['\x1b]777;', '\x18'], ['\x1b[1;', '3m'], ['\x1b_', '\x1b\\']])
        const bytes = !!rand(2), list = [start]
        for (let n = rand(4); n; n--) list.push(bytes && rand(2) ? Buffer.from(pick(malformed)) : pick(payload))
        list.push(end, 'z')
        const whole = bytes ? Buffer.concat(list.map(item => Buffer.from(item))) : list.join('')
        const out = []
        for (let i = 0; i < whole.length;) {
            const next = rand(3) ? whole.length : i + 1 + rand(whole.length - i)
            out.push(whole.slice(i, next))
            i = next
            if (i < whole.length && rand(2)) out.push(rand(2) ? hook(['true', 'false']) : ['unhook', rand(4)])
        }
        return { list: out }
    }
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
            case 'viewport': return pick(['\n\n\n', '\n', '\x1bc', '\x1b[!p', '\x1b[?1049h', '\x1b[?1049l', '\x1b[3J', ['scrollLines', -1],
                ['scrollToTop'], ['scrollToBottom'], ['scrollToLine', rand(4)], ['clear'], ['reset'], ['input', 'a'], ['resize', ...size()]])
            case 'reentry': return pick([on(acts), on(acts), ['off', rand(4)], fire(), fire(), fire(), ['input', 'a'], ['resize', ...size()]])
            case 'windowops': return pick(['\x1b[?3h', '\x1b[?3l', '\x1b[?3$p', `\x1b[${pick(reports)}t`, `\x1b[${pick(reports)}t`, '\x1b]2;t\x07',
                ['windowOption', pick(windowOption), !!rand(3)],
                ['options', { windowOptions: { [pick(windowOption)]: true, [pick(windowOption)]: true } }]])
            case 'badoptions': return pick([['options', pick(odd)], ['options', pick(odd)], ['resize', pick([5, 5.5, 0, -1]), pick([3, 3.5, 0])],
                ['scrollLines', 0.5], ['registerMarker', 0.5], '\t', '\n\n', '\x1b[H\t\x1bH', ['reset']])
            case 'waiting': return pick([...Array(4)].map(() => (pick(['line', color(), unicode.join(''), '\xff']) + '\r\n').repeat(rand(400)))
                .concat(report(), report() + 'é\x9b6n' + mode() + report(), '\x1b[?1049h', '\x1b[?1049l', target(), [hook(['true', 'false'])], [['unhook', rand(4)]]))
            case 'payloads': return rand(4) ? sequencePieces() : pick([hook(['true', 'false', 'register', 'disposeSelf']), ['unhook', rand(4)]])
            case 'async': return pick([hook(answers), ['unhook', rand(4)], ['post', pick(['a', '\n', '漢'])], ['post', target()],
                ['post', target() + 'b' + target()], ['settle']])
            case 'dispose': return pick([on([...acts, 'dispose']), hook([...answers, 'dispose']), ['post', target()], ['post', fire()],
                ['post', 'abc'], ['dispose'], ['settle'], ['input', 'a'], ['resize', ...size()]])
            case 'mixed': return action(pick(groups))
            case 'parser': return pick(['\x1b[1;4:3;31m', '\x1b[m', '\x1b]2;漢\x07', '\x1bD', '\x1bP1:2;3$qhello\x1b\\'])
            default: throw Error(`Unknown class ${group}`)
        }
    }
    const ops = []
    // Without a listener or a look at anything until the end, other paths run.
    if (kind === 'viewport' && rand(2)) ops.push(['quiet'])
    // With these listeners alone output can still wait.
    if (kind === 'waiting') options.scrollback = rand(8)
    if (kind === 'waiting') ops.push(['quiet', 'onBell', 'onData', 'onTitleChange', 'onBufferChange'].filter((_, i) => !i || rand(4)))
    if (kind === 'viewport') options.scrollback = 1 + rand(8)
    // The default object belongs to all terminals of xterm.js.
    if (kind === 'windowops') options.windowOptions = { setWinLines: !!rand(2) }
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
        else if (op.list) {
            flush()
            ops.push(...op.list)
        }
        else {
            flush()
            ops.push(op)
        }
        if (!rand(6)) flush()
    }
    flush()
    if (kind === 'async') ops.unshift(['timerRace'])
    if (['reentry', 'async', 'dispose'].includes(kind)) ops.push(['settle'])
    // Nobody can wait for a write that dispose() may have dropped.
    if (kind === 'dispose') return { options, ops: ops.flatMap(op => Array.isArray(op) ? [op] : [['post', op], ['settle']]) }
    return { options, ops }
}
