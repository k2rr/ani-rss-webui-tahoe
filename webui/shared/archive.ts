/**
 * 按 ANI-RSS 导出格式读取 ZIP32。只接受普通文件，逐项流式验 CRC，
 * 对照 central directory 和后端 ZipInputStream 实际读取的 local headers。
 * 不将文件解压到磁盘，不执行包内代码。完整性检查不能证明来源可信。
 */
export type ArchiveItem = {name: string; size: number; directory: boolean}
type Entry = ArchiveItem & {offset: number; compressed: number; method: number; flags: number; crc: number}
const MiB = 1024 * 1024
const malformed = '压缩包已损坏，或不是受支持的 ANI-RSS 备份格式'
const utf8 = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})
const table = Uint32Array.from({length: 256}, (_, i) => {
    let n = i
    for (let bit = 0; bit < 8; bit++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1
    return n
})
function check(ok: boolean, message = malformed): asserts ok {
    if (!ok) throw new Error(message)
}
function u16(v: DataView, i: number) {
    check(i >= 0 && i + 2 <= v.byteLength)
    return v.getUint16(i, true)
}
function u32(v: DataView, i: number) {
    check(i >= 0 && i + 4 <= v.byteLength)
    return v.getUint32(i, true)
}
function nameAt(view: DataView, offset: number, len: number) {
    check(len > 0 && len <= 4096 && offset + len <= view.byteLength)
    const name = utf8.decode(new Uint8Array(view.buffer, view.byteOffset + offset, len))
    const parts = name.replace(/\/$/, '').split('/')
    check(!/[\x00-\x1f\\:]/.test(name) && !parts.some(s => !s || /^\.\.?$/.test(s)), '压缩包内有异常路径，已停止检查')
    return name
}
const view = async (file: Blob, offset: number, size: number) =>
    new DataView(await file.slice(offset, offset + size).arrayBuffer())

async function index(file: Blob) {
    check(file.size > 22)
    check(file.size < 200 * MiB, '文件过大，ANI-RSS 4.1.7 单次请求上限为 200 MB')
    const tailStart = Math.max(0, file.size - 65557)
    const tail = await view(file, tailStart, file.size)
    let e = tail.byteLength - 22
    while (e >= 0 && (u32(tail, e) !== 0x06054b50 || e + 22 + u16(tail, e + 20) !== tail.byteLength)) e--
    check(e >= 0 && u32(tail, e + 4) === 0)
    const count = u16(tail, e + 10)
    const length = u32(tail, e + 12)
    const start = u32(tail, e + 16)
    check(count > 0 && count < 65535 && count === u16(tail, e + 8) && start + length === tailStart + e)
    check(length <= 16 * MiB, '压缩包文件目录过大，无法在浏览器中校验')
    const catalog = await view(file, start, length)
    const entries: Entry[] = []
    const names = new Set<string>()
    let pos = 0, total = 0
    for (let i = 0; i < count; i++) {
        check(u32(catalog, pos) === 0x02014b50 && u16(catalog, pos + 34) === 0)
        const nameSize = u16(catalog, pos + 28)
        const name = nameAt(catalog, pos + 46, nameSize)
        const key = name.normalize('NFC').replace(/\/$/, '').toLowerCase()
        const directory = name.endsWith('/')
        check(!names.has(key), '压缩包内有重复文件')
        names.add(key)
        const flags = u16(catalog, pos + 8)
        const method = u16(catalog, pos + 10)
        const size = u32(catalog, pos + 24)
        const compressed = u32(catalog, pos + 20)
        const mode = (u32(catalog, pos + 38) >>> 28)
        check((flags & ~0x080e) === 0 && (method === 8 || method === 0),
            '仅支持未加密、使用标准压缩方式的 ANI-RSS 备份')
        check(mode === 0 || (directory ? mode === 4 : mode === 8))
        check((method !== 0 || (size === compressed && !(flags & 8))) && (!directory || size === 0))
        total += size
        check(total <= 512 * MiB, '解压后超过 512 MB，无法在浏览器中完成安全检查')
        entries.push({name, size, directory, offset: u32(catalog, pos + 42), compressed, method, flags, crc: u32(catalog, pos + 16)})
        pos += 46 + nameSize + u16(catalog, pos + 30) + u16(catalog, pos + 32)
    }
    check(pos === length)
    return {entries: entries.sort((a, b) => a.offset - b.offset), start}
}

type ArchiveOptions = {
    /** 返回 true 才在内存保留该文件，其余只检查 CRC。 */
    keep: (item: ArchiveItem) => boolean
    active?: () => boolean
    onProgress?: (done: number, total: number) => void
    maxKept?: number
}
export async function verifyArchive(file: Blob, options: ArchiveOptions) {
    const {entries, start} = await index(file)
    const retained = new Map<string, Uint8Array>()
    let expected = 0, kept = 0, done = 0
    function ensureActive() {
        if (options.active && !options.active()) throw new Error('已取消检查')
    }
    for (const item of entries) {
        ensureActive()
        const {name, offset, method, flags, size, compressed, crc} = item
        check(offset === expected)
        const local = await view(file, offset, 30 + 4096)
        check(u32(local, 0) === 0x04034b50 && flags === u16(local, 6) && method === u16(local, 8))
        const n = u16(local, 26)
        check(name === nameAt(local, 30, n))
        const dataStart = offset + 30 + n + u16(local, 28)
        expected = dataStart + compressed
        check(expected <= start)
        if (flags & 8) {
            const trailer = await view(file, expected, 16)
            const skip = u32(trailer, 0) === 0x08074b50 ? 4 : 0
            check(u32(trailer, skip) === crc && u32(trailer, skip + 4) === compressed && u32(trailer, skip + 8) === size)
            expected += 12 + skip
        } else check(u32(local, 14) === crc && u32(local, 18) === compressed && u32(local, 22) === size)
        const keep = options.keep(item)
        if (keep) kept += size
        check(kept <= (options.maxKept ?? 32 * MiB), '备份的配置或订阅数据过大，无法完成检查')
        const target = keep ? new Uint8Array(size) : null
        const source = file.slice(dataStart, dataStart + compressed).stream()
        let stream: ReadableStream<Uint8Array> = source
        if (method === 8) {
            try { stream = source.pipeThrough(new DecompressionStream('deflate-raw')) }
            catch { throw new Error('浏览器不支持 ZIP 校验，请升级浏览器后重试') }
        }
        let consumed = 0, digest = -1
        const reader = stream.getReader()
        try {
            for (;;) {
                ensureActive()
                const chunk = await reader.read().catch(() => { throw new Error(malformed) })
                if (chunk.done) break
                const bytes = chunk.value
                check(consumed + bytes.byteLength <= size)
                target?.set(bytes, consumed)
                consumed += bytes.byteLength
                for (let k = 0; k < bytes.length; k++) digest = (digest >>> 8) ^ table[(digest ^ bytes[k]) & 255]
            }
        } finally {
            await reader.cancel().catch(() => {})
        }
        check(consumed === size && ((~digest) >>> 0) === crc, '文件完整性检查失败，请使用未损坏的备份')
        if (target) retained.set(name, target)
        options.onProgress?.(++done, entries.length)
    }
    check(expected === start)
    ensureActive()
    return retained
}
