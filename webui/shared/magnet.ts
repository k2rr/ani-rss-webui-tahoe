interface Magnet {
    source: string
    v1?: string
    v2?: string
    name?: string
}

function checkLength(link: string) {
    if (link.length > 16384 || new TextEncoder().encode(link).length > 16384) {
        throw new Error('磁力链接过长，请控制在 16384 字节以内')
    }
}

function decode(raw: string) {
    let value: string
    try {
        value = decodeURIComponent(raw.replace(/\+/g, ' '))
    } catch {
        throw new Error('磁力链接的编码无效，请重新复制完整链接')
    }
    if (/[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(value) || /%(?:25)*(?:[01][\da-f]|7f)/i.test(value)) {
        throw new Error('磁力链接中不能包含换行或控制字符')
    }
    if (/magnet(?::|%(?:25)*3a)/i.test(value)) throw new Error('请一次只粘贴一条磁力链接')
    return value
}

function btih(hash: string) {
    if (/^[a-f\d]{40}$/i.test(hash)) return hash.toLowerCase()
    if (!/^[a-z2-7]{32}$/i.test(hash)) throw new Error('磁力链接的 btih 哈希无效')
    // 32 个 Base32 字符正好是 160 位，转成十六进制时保留前导零。
    let number = 0n
    for (const c of hash.toUpperCase()) number = number * 32n + BigInt('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c))
    return number.toString(16).padStart(40, '0')
}

/** source 可能含私有 tracker 的凭据，只用于请求体，不写入日志或本地存储。 */
export function parseMagnet(input: string): Magnet {
    const link = input.trim()
    checkLength(link)
    if (!/^magnet:\?/i.test(link) || link.includes('#')) throw new Error('请粘贴完整的 magnet:? 磁力链接')
    const result: Magnet = {source: ''}
    const params: string[] = []
    for (const field of link.slice(8).split('&')) {
        if (!field) continue
        const split = field.indexOf('=')
        if (split <= 0) throw new Error('磁力链接的参数不完整')
        const key = decode(field.slice(0, split)).toLowerCase()
        if (!/^[\w.-]+$/.test(key)) throw new Error('磁力链接的参数名无效')
        const raw = field.slice(split + 1)
        const value = decode(raw)
        if (key !== 'xt') {
            if (key === 'dn' && value.trim()) result.name ??= value.trim()
            // 保留 tracker 等参数的原始转义和顺序，避免二次编码。
            params.push(key + '=' + raw.replace(/ /g, '%20'))
            continue
        }
        const v1 = /^urn:btih:(.*)$/i.exec(value)
        const v2 = /^urn:btmh:1220([a-f\d]{64})$/i.exec(value)
        if (v1) {
            const hash = btih(v1[1])
            if (result.v1 && result.v1 !== hash) throw new Error('磁力链接中有多个不同的 btih 哈希')
            result.v1 = hash
        } else if (v2) {
            const hash = v2[1].toLowerCase()
            if (result.v2 && result.v2 !== hash) throw new Error('磁力链接中有多个不同的 btmh 哈希')
            result.v2 = hash
        } else {
            throw new Error('磁力链接的 xt 参数无效，仅支持 btih 或 btmh:1220')
        }
    }
    if (!result.v1 && !result.v2) throw new Error('磁力链接缺少 btih 或 btmh 哈希')
    if (result.v2) params.unshift('xt=urn:btmh:1220' + result.v2)
    if (result.v1) params.unshift('xt=urn:btih:' + result.v1)
    result.source = 'magnet:?' + params.join('&')
    checkLength(result.source)
    return result
}
