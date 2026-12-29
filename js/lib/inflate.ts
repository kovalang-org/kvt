// Unpacks the wasm where the host has no zlib to call at once: browsers only have one that returns a promise.
// Raw DEFLATE (RFC 1951). The input is the build's own, so it isn't checked.

const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]

export function inflate(input: Uint8Array, size: number): Uint8Array {
    const output = new Uint8Array(size)
    let at = 0, end = 0, held = 0, count = 0

    function need(bits: number) {
        for (; count < bits; count += 8) held |= input[at++] << count
    }
    function take(bits: number): number {
        need(bits)
        const value = held & (1 << bits) - 1
        held >>>= bits
        count -= bits
        return value
    }
    // The symbol and the length of the code that any next bits start with.
    function table(lengths: number[]): Uint16Array {
        const most = Math.max(...lengths), entries = new Uint16Array(1 << most)
        for (let length = 1, code = 0; length <= most; length++, code <<= 1) {
            lengths.forEach((l, symbol) => {
                if (l !== length) return
                let first = 0
                for (let bit = 0; bit < length; bit++) first |= (code >> bit & 1) << length - 1 - bit
                for (let i = first; i < entries.length; i += 1 << length) entries[i] = symbol << 4 | length
                code++
            })
        }
        return entries
    }
    function symbol(entries: Uint16Array): number {
        need(31 - Math.clz32(entries.length))
        const entry = entries[held & entries.length - 1]
        take(entry & 15)
        return entry >> 4
    }

    for (let last = 0; !last;) {
        last = take(1)
        const kind = take(2)
        if (kind === 0) {
            at -= count >> 3
            held = count = 0
            const length = input[at] | input[at + 1] << 8
            output.set(input.subarray(at += 4, at += length), end)
            end += length
            continue
        }
        let literals: number[], distances: number[]
        if (kind === 1) {
            literals = Array.from({ length: 288 }, (_, i) => i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)
            distances = Array(30).fill(5)
        } else {
            const literal = take(5) + 257, all = literal + take(5) + 1, used = take(4) + 4
            const order: number[] = Array(19).fill(0)
            for (let i = 0; i < used; i++) order[ORDER[i]] = take(3)
            const codes = table(order), lengths: number[] = []
            while (lengths.length < all) {
                const s = symbol(codes)
                if (s < 16) lengths.push(s)
                else {
                    const value = s === 16 ? lengths[lengths.length - 1] : 0
                    for (let n = s === 16 ? 3 + take(2) : s === 17 ? 3 + take(3) : 11 + take(7); n; n--) lengths.push(value)
                }
            }
            literals = lengths.slice(0, literal)
            distances = lengths.slice(literal)
        }
        const text = table(literals), back = table(distances)
        for (let s; (s = symbol(text)) !== 256;) {
            if (s < 256) {
                output[end++] = s
                continue
            }
            // Four codes for each number of extra bits, after the first eight; for distances two, after four.
            s -= 257
            let bits = s < 8 || s === 28 ? 0 : (s >> 2) - 1
            let length = s === 28 ? 258 : s < 8 ? s + 3 : (4 + (s & 3) << bits) + 3 + take(bits)
            const d = symbol(back)
            bits = d < 4 ? 0 : (d >> 1) - 1
            const distance = d < 4 ? d + 1 : (2 + (d & 1) << bits) + 1 + take(bits)
            for (; length; length--, end++) output[end] = output[end - distance]
        }
    }
    return output
}
