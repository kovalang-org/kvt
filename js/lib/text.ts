// String and byte writes have independent decoders. Neither completes the other's unfinished input.
export class InputText {
    private high = ''
    private tail?: Uint8Array

    decode(data: string | Uint8Array): string | Uint8Array {
        if (typeof data !== 'string') return this.bytes(data)
        if (this.high) {
            data = this.high + data
            this.high = ''
        }
        if ((data as string & { isWellFormed?(): boolean }).isWellFormed?.() ?? !/[\ud800-\udfff]/u.test(data)) return data
        // StringToUtf32 takes an unmatched high surrogate and its successor as two literal
        // code units. TextEncoder would substitute U+FFFD, so pass these through as WTF-8.
        const out = new Uint8Array(3 * data.length)
        let n = 0
        for (let i = 0; i < data.length; i++) {
            // Check the slice boundary before reading a pair. On V8 an optimized codePointAt
            // can otherwise take the low surrogate just beyond the end of a sliced string.
            let c = data.charCodeAt(i)
            if (c >= 0xd800 && c < 0xdc00) {
                if (++i === data.length) {
                    this.high = String.fromCharCode(c)
                    break
                }
                const next = data.charCodeAt(i)
                if (next >= 0xdc00 && next < 0xe000) {
                    c = 0x10000 + ((c - 0xd800) << 10) + next - 0xdc00
                    out[n++] = 0xf0 | c >> 18
                    out[n++] = 0x80 | c >> 12 & 63
                } else {
                    out[n++] = 0xed
                    out[n++] = 0x80 | c >> 6 & 63
                    out[n++] = 0x80 | c & 63
                    c = next
                }
            }
            if (c < 128) out[n++] = c
            else {
                if (c < 2048) out[n++] = 0xc0 | c >> 6
                else {
                    if (c < 65536) out[n++] = 0xe0 | c >> 12
                    out[n++] = 0x80 | c >> 6 & 63
                }
                out[n++] = 0x80 | c & 63
            }
        }
        return out.subarray(0, n)
    }

    private bytes(data: Uint8Array): Uint8Array {
        if (this.tail) {
            const joined = new Uint8Array(this.tail.length + data.length)
            joined.set(this.tail)
            joined.set(data, this.tail.length)
            this.tail = undefined
            data = joined
        }
        let i = data.length - 1
        while (i >= 0 && i >= data.length - 3 && (data[i] & 0xc0) === 0x80) i--
        const lead = data[i]
        if (lead >= 0xc2 && lead <= 0xf4 && data.length - i < (lead < 0xe0 ? 2 : lead < 0xf0 ? 3 : 4)) {
            this.tail = new Uint8Array(data.subarray(i))
            data = data.subarray(0, i)
        }
        // Only strings can contain surrogate code points. Make a surrogate in byte input
        // malformed like any other invalid UTF-8 sequence, without changing the caller's data.
        let copied = false
        for (let j = data.indexOf(0xed); j !== -1; j = data.indexOf(0xed, j + 1)) {
            if ((data[j + 1] & 0xe0) !== 0xa0) continue
            if (!copied) data = new Uint8Array(data)
            copied = true
            data[j] = 0xff
        }
        return data
    }
}
