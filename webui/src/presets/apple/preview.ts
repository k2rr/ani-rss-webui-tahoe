import {localResource, type PreviewItem} from '../../../shared/previewSelection.ts'

export {localResource, type PreviewItem}
export type FitKind = 'file' | 'path' | 'label'

const graphemes = typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, {granularity: 'grapheme'}) : undefined
const split = (text: string) => graphemes ? Array.from(graphemes.segment(text), g => g.segment) : Array.from(text)

/** 格式标签可能比片名更长。先找到完整的集号和版本，避免在尾部任意截取几十个字符。 */
function fileEpisode(text: string, ext: string) {
    const stem = ext ? text.slice(0, -ext.length) : text
    const numbered = [...stem.matchAll(/(?:^|[^\da-z])((?:s\d{1,3}e|ep?\s*)\d{1,4}(?:\.\d+)?(?:[-~+](?:e|s\d{1,3}e)?\d{1,4})?(?:v\d+)?|第\s*\d+(?:[-~]\d+)?\s*[集话話])(?=$|[^\da-z])/gi)].at(-1)
    const numeric = numbered ?? [...stem.matchAll(/(?:^|\s[-–—]\s*)(\d{1,4}(?:\.\d+)?(?:v\d+)?)(?=\s*(?:$|[\[【(]))/gi)].at(-1)
    if (!numeric) return
    const token = numeric[1]
    const offset = numeric.index! + numeric[0].length - token.length
    return {token, offset, rest: text.slice(offset)}
}

/** 按实际字宽截断。文件名优先露出集号和扩展名，目录优先露出最后一级，普通标签留开头。 */
export function fitText(text: string, width: number, measure: (value: string) => number, kind: FitKind = 'file'): string {
    if (!text || width <= 0 || measure(text) <= width) return text
    const ellipsis = '…'
    if (width <= measure(ellipsis)) return ellipsis
    if (kind === 'path') {
        // 按目录层级折叠，优先显示 /资料库/…/Season 2，而不是分割中间的某个片名。
        const separators = [...text.matchAll(/[\\/]/g)].map(m => m.index)
        const last = separators.at(-1)
        if (last !== undefined && last < text.length - 1) {
            const end = text.slice(last)
            for (const slash of separators.slice(0, -1).reverse()) {
                const prefix = text.slice(0, slash + 1)
                if (!prefix) break
                const candidate = prefix + ellipsis + end
                if (measure(candidate) <= width) return candidate
            }
        }
    }
    const chars = split(text)
    const fitCount = (limit: number, fits: (count: number) => boolean) => {
        let lo = 0, hi = limit
        while (lo < hi) {
            const count = Math.ceil((lo + hi) / 2)
            if (fits(count)) lo = count
            else hi = count - 1
        }
        return lo
    }
    let tail = ''
    let tailCount = 0
    if (kind !== 'label') {
        // 至少留下首个字形。短扩展名之前的集号与版本也是区分同名文件的关键信息。
        const available = width - measure(ellipsis)
        const room = Math.max(0, width - measure(chars[0] + ellipsis))
        const ext = kind === 'file' ? text.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? '' : ''
        const episode = kind === 'file' ? fileEpisode(text, ext) : undefined
        const suffix = kind === 'path' ? text.match(/[\\/][^\\/]+[\\/]?$/)?.[0] : episode?.rest
        const target = Math.min(room, Math.max(measure(ext), available * (kind === 'path' ? .52 : .4)))
        // 短集号是一整段。若后面还有数个格式标签，至少给开头的片名留约三分之一。
        const grouped = suffix && /[【[(]/.test(suffix)
        const limit = grouped || kind === 'path' ? Math.min(room, available * .68) : room
        if (episode && ext && episode.rest !== episode.token + ext && measure(episode.rest) > limit) {
            // 片名足够短时只收起格式信息。窄行以片名前缀、完整集号和扩展名组成摘要。
            const taggedEnd = episode.token + ellipsis + ' ' + ext
            const before = text.slice(0, episode.offset).trimEnd()
            const tagged = (before ? before + ' ' : '') + taggedEnd
            if (measure(tagged) <= width) return tagged
            const end = ellipsis + ' ' + episode.token + ext
            if (before && measure(end) <= width) {
                const max = split(before).length
                const count = fitCount(max, n => measure(chars.slice(0, n).join('') + end) <= width)
                return chars.slice(0, count).join('').trimEnd() + end
            }
        }
        if (suffix && measure(suffix) <= limit && (kind === 'file' || measure(suffix) >= target)) {
            tail = suffix
        } else if (measure(ext) <= room) {
            const count = fitCount(Math.max(0, chars.length - 2), n => measure(chars.slice(-n).join('')) <= target)
            tail = count ? chars.slice(-count).join('').trimStart() : ''
            if (kind === 'file') {
                // 第 10 集不能看起来像第 0 集。格式标签从完整的左括号开始，余量不够则只保留扩展名。
                const incompleteEpisode = suffix && suffix !== tail && suffix.endsWith(tail)
                const insideTag = /^[^\[【(]*[\]】)]/.test(tail)
                if (incompleteEpisode || insideTag) {
                    const boundary = tail.search(/[【[(]/)
                    tail = boundary < 0 ? ext : tail.slice(boundary)
                }
            }
        }
        tailCount = split(tail).length
    }
    const end = ellipsis + tail
    const start = fitCount(Math.max(0, chars.length - tailCount - 1),
        n => measure(chars.slice(0, n).join('') + end) <= width)
    return chars.slice(0, start).join('').trimEnd() + end
}

export function episodeNumber(ep?: number): string {
    if (ep == null || !Number.isFinite(ep)) return '—'
    return String(ep).padStart(2, '0')
}

export function releaseDate(raw?: string | number): string {
    if (!raw) return ''
    const date = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(String(raw))
    if (date) return [date[1], date[2].padStart(2, '0'), date[3].padStart(2, '0')].join('-')
    const value = String(raw)
    if (!/^\d{10}$|^\d{13}$/.test(value)) return ''
    const dt = new Date(Number(value) * (value.length === 10 ? 1000 : 1))
    return [dt.getFullYear(), String(dt.getMonth() + 1).padStart(2, '0'), String(dt.getDate()).padStart(2, '0')].join('-')
}

/** 仅提取资源名中明确出现的标签。原文在展开行中完整保留。 */
export function mediaFormat(title = ''): string {
    if (!title) return ''
    const resolution = title.match(/(?:^|\D)(2160|1440|1080|720|576|480)([pi])/i)
    const pixels = title.match(/\d{3,4}\s*[x×]\s*(2160|1440|1080|720|576|480)(?!\d)/i)
    const quality = resolution ? resolution[1] + resolution[2].toLowerCase()
        : pixels ? pixels[1] + 'p' : title.match(/\b[48]K\b/i)?.[0].toUpperCase() ?? ''
    const lang = title.match(/(?:简繁|繁简|簡繁|繁簡|简[体中]?|簡[體中]?|繁[体體中]?)(?:日双语|日雙語|内封|內封|内嵌|內嵌|外挂|外掛)|\b(?:CHS|CHT|GB_BIG5|BIG5|CHS_CHT|SC_TC)\b/i)?.[0]
    return [quality, lang].filter(Boolean).join(' · ')
}

/** 全选和批量操作都按当前可见的原始下标，重复集数的不同资源可独立选择。 */
export function matchingResources(items: PreviewItem[], filter: 'all' | 'local' | 'missing', search: string) {
    const words = search.normalize('NFKC').toLowerCase().trim().split(/\s+/).filter(Boolean)
    return items.map((it, i) => ({it, i})).filter(({it}) => {
        if (filter !== 'all' && (it.cacheRequested || localResource(it) !== (filter === 'local'))) return false
        if (!words.length) return true
        const haystack = [it.title, it.reName, it.subgroup, it.infoHash, episodeNumber(it.episode),
            it.episode == null ? '' : '第' + it.episode + '集'].join(' ').normalize('NFKC').toLowerCase()
        return words.every(word => haystack.includes(word))
    })
}

/** 只移动弹窗内的列表。展开过长内容时保留触发按钮和表头，收起时确保焦点仍在可见区。 */
export function showPreviewRow(button: HTMLElement | undefined, expand = true) {
    const pane = button?.closest('.resource-scroll, .collection-scroll')
    const area = expand ? button?.parentElement : button
    if (!button || !pane || !area) return
    const {top, bottom} = pane.getBoundingClientRect()
    const sticky = pane.querySelector('.column-bar')?.getBoundingClientRect().height ?? 0
    const bounds = area.getBoundingClientRect()
    const above = bounds.top - top - sticky
    if (expand && bounds.top < top) return
    const by = above < 0 ? above : Math.min(above, bounds.bottom - bottom + 10)
    if (above >= 0 && by <= 0) return
    pane.scrollBy({top: by, behavior: !expand || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'})
}
