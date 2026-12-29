/** 4.1.7 按末级文件名和字节数查找 qB 文件。目录、剧集和重命名结果均不参与匹配。 */
export interface CollectionSource {
    name: string
    length: number
}

export function sourceName(path: string) {
    let end = path.length
    while (end && (path[end - 1] === '/' || path[end - 1] === '\\')) end--
    return path.slice(Math.max(path.lastIndexOf('/', end - 1), path.lastIndexOf('\\', end - 1)) + 1, end)
}

export function sourceKey(name: string, length: number) {
    return JSON.stringify([name, length])
}

const invalid = () => { throw new Error('无法核对种子的完整文件清单，已停止提交。请检查种子文件。') }

// 本地上传与旧版解析插件也必须核对完整清单，不能只检查经匹配和排除后的预览。
// 只读取 bencode 中的目录项和长度，跳过二进制分片、tracker 等无关字段。
export function torrentConflicts(torrent: string): Set<string> {
    let raw: string
    try {
        raw = atob(torrent)
    } catch {
        return invalid()
    }
    let pos = 0
    const decoder = new TextDecoder('utf-8', {ignoreBOM: true})
    function expect(c: string) {
        if (raw[pos++] !== c) invalid()
    }
    function digits(end: string) {
        const start = pos
        while (raw[pos] >= '0' && raw[pos] <= '9') pos++
        if (pos === start) invalid()
        expect(end)
        return raw.slice(start, pos - 1)
    }
    function bytes() {
        const size = Number(digits(':'))
        const start = pos
        if (size > raw.length - pos) invalid()
        pos += size
        return raw.slice(start, pos)
    }
    function text(value: string) {
        const data = new Uint8Array(value.length)
        for (let i = 0; i < data.length; i++) data[i] = value.charCodeAt(i)
        return decoder.decode(data)
    }
    function list(visit: () => void) {
        expect('l')
        while (raw[pos] !== 'e') visit()
        pos++
    }
    function dictionary(visit: (key: string) => void) {
        expect('d')
        const keys = new Set<string>()
        while (raw[pos] !== 'e') {
            const key = bytes()
            if (keys.has(key)) invalid()
            keys.add(key)
            visit(key)
        }
        pos++
    }
    function skip(depth = 0) {
        if (depth > 128) invalid()
        switch (raw[pos]) {
            case 'd': return dictionary(() => skip(depth + 1))
            case 'l': return list(() => skip(depth + 1))
            case 'i':
                pos++
                if (raw[pos] === '-') pos++
                digits('e')
                return
            default: bytes()
        }
    }
    function length() {
        expect('i')
        const value = Number(digits('e'))
        if (!Number.isSafeInteger(value)) invalid()
        return value
    }
    // v1 和混合种子以 files 为准。路径的最后一段就是宿主使用的源文件名。
    const seen = new Set<string>()
    const conflicts = new Set<string>()
    function add(path?: string, size?: number, alias?: string) {
        const name = path && sourceName(path)
        if (!name || size == null) return invalid()
        const other = alias && sourceName(alias)
        // 同一文件可能同时有 path 与 path.utf-8。两种名称都与其他文件比较，不能与自己冲突。
        for (const candidate of other && other !== name ? [name, other] : [name]) {
            const key = sourceKey(candidate, size)
            if (seen.has(key)) conflicts.add(key)
            seen.add(key)
        }
    }
    function file() {
        let path: string | undefined, alias: string | undefined, size: number | undefined
        dictionary(key => {
            if (key === 'path') list(() => { path = text(bytes()) })
            else if (key === 'path.utf-8') list(() => { alias = text(bytes()) })
            else if (key === 'length') size = length()
            else skip()
        })
        add(path, size, alias)
    }
    function tree(name = '', depth = 0) {
        if (depth > 128) invalid()
        dictionary(key => {
            if (key) return tree(text(key), depth + 1)
            let size: number | undefined
            dictionary(field => {
                if (field === 'length') size = length()
                else skip()
            })
            add(name, size)
        })
    }
    dictionary(key => {
        if (key !== 'info') return skip()
        let singleName: string | undefined, singleSize: number | undefined
        let files = false
        let treeStart: number | undefined
        dictionary(field => {
            switch (field) {
                case 'name': singleName = text(bytes()); break
                case 'length': singleSize = length(); break
                case 'files': files = true; list(file); break
                case 'file tree': treeStart = pos; skip(); break
                default: skip()
            }
        })
        if (files) return
        if (treeStart == null) return add(singleName, singleSize)
        // 只有纯 v2 使用 file tree，混合种子不能把同一文件重复计数。
        const end = pos
        pos = treeStart
        tree()
        pos = end
    })
    if (pos !== raw.length || !seen.size) invalid()
    return conflicts
}
