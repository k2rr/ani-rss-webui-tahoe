import type {Ani, Item, RssToAniDTO, StandbyRss} from './types'

/** 本地地址和自定义端口都可以订阅。内容、鉴权和资源归属由服务端验证。 */
export function validFeedAddress(value?: string): boolean {
    const raw = value?.trim()
    if (!raw || !/^https?:\/\/[^/\s]/i.test(raw) || /[\s\\\x00-\x1f]/.test(raw)) return false
    try {
        return !!new URL(raw).hostname
    } catch {
        return false
    }
}

/** Bangumi 分享链接常带查询串。仅在路径的最后一段是条目编号时去除查询串和锚点。 */
export function subjectAddress(value?: string) {
    if (!validFeedAddress(value)) return ''
    const url = new URL(value!.trim())
    if (!/\/\d+\/?$/.test(url.pathname)) return ''
    url.hash = ''
    url.search = ''
    return url.href
}

export type FormIssue = {
    field: 'title' | 'url' | 'releaseDate' | 'standby' | 'bgm' | 'season' | 'totalEpisodeNumber' | 'offset' | 'standbyOffset'
        | 'customEpisodeStr' | 'customEpisodeGroupIndex'
    message: string
    index?: number
}

/** DateAdapter 接受年、年月或完整日期。完整日期不允许二月三十日等自动进位。 */
export function releaseInput(value?: string): string | undefined {
    const raw = value?.trim()
    if (!raw) return
    if (/^(?:19|20)\d{2}(?:-(?:0[1-9]|1[0-2]))?$/.test(raw)) return raw
    const parts = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(raw)
    if (!parts) return
    const [year, month, day] = parts.slice(1).map(Number)
    const parsed = new Date(Date.UTC(year, month - 1, day))
    if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() + 1 !== month || parsed.getUTCDate() !== day) return
    return parsed.toISOString().slice(0, 10)
}

/** 侧栏和列表按同一放送月份过滤。缺月的年份、无效日期不猜测月份。 */
export function releaseMonth(value?: string): string {
    if (typeof value !== 'string') return ''
    const date = releaseInput(value)
    return date && date.length >= 7 ? date.slice(0, 7) : ''
}

function blankStandby(row: StandbyRss, offset?: number) {
    return !row.url?.trim() && !row.label?.trim() && (!row.offset || row.offset === offset)
}

function validInteger(value: unknown, min = 0) {
    return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= 2147483647
}

// 正则由服务器按 Java 语法解释。前端只校验是否缺失和捕获组编号的范围。
export function episodeRuleIssue(ani: Ani): FormIssue | undefined {
    if (ani.ova || !ani.customEpisode) return
    if (typeof ani.customEpisodeStr !== 'string' || !ani.customEpisodeStr.trim()) {
        return {field: 'customEpisodeStr', message: '请填写集数正则，或关闭自定义集数规则'}
    }
    if (!validInteger(ani.customEpisodeGroupIndex)) {
        return {field: 'customEpisodeGroupIndex', message: '集数捕获组应为非负整数'}
    }
}

export function subscriptionIssue(ani: Ani): FormIssue | undefined {
    if (!ani.title?.trim()) return {field: 'title', message: '请填写订阅标题'}
    if (/[\r\n]/.test(ani.title.trim())) return {field: 'title', message: '标题中含有换行，请合并成一行'}
    if (ani.season !== undefined && !validInteger(ani.season)) return {field: 'season', message: '季数应为非负整数'}
    if (ani.totalEpisodeNumber !== undefined && !validInteger(ani.totalEpisodeNumber)) {
        return {field: 'totalEpisodeNumber', message: '请输入非负整数，未知时填 0'}
    }
    if (!validFeedAddress(ani.url)) return {field: 'url', message: '请填写有效的主 RSS 地址，或选择字幕组'}
    for (const [index, row] of (ani.standbyRssList ?? []).entries()) {
        if (blankStandby(row, ani.offset)) continue
        if (!validFeedAddress(row.url)) {
            return {field: 'standby', index, message: '请填写备用源 ' + (index + 1) + ' 的 RSS 地址，或移除这一行'}
        }
        if (row.offset !== undefined && !validInteger(row.offset, -2147483648)) {
            return {field: 'standbyOffset', index, message: '请输入整数，无偏移时填 0'}
        }
    }
    if (!releaseInput(ani.releaseDate)) return {field: 'releaseDate', message: '请填写有效的年、年月或日期'}
    if (ani.offset !== undefined && !validInteger(ani.offset, -2147483648)) {
        return {field: 'offset', message: '请输入整数，无偏移时填 0'}
    }
    const rule = episodeRuleIssue(ani)
    if (rule) return rule
    if (!subjectAddress(ani.bgmUrl)) {
        return {field: 'bgm', message: '请填写以条目编号结尾的 Bangumi 地址，例如 https://bgm.tv/subject/12345'}
    }
}

export function canResolveMikan(ani: Ani) {
    if (ani.type !== 'mikan' || ani.bgmUrl?.trim() || !validFeedAddress(ani.url)) return false
    const ids = new URL(ani.url!).searchParams.getAll('bangumiId')
    return ids.length === 1 && /^\d+$/.test(ids[0])
}

type RssReader = {rssToAni(dto: RssToAniDTO): Promise<Ani>}

/** 4.1.7 的 BgmUtil 在补全后仍解析原 RSS。只取重新解析的条目地址，避免替换订阅 ID 和规则。 */
export async function resolveSubject(api: RssReader, ani: Ani) {
    if (!canResolveMikan(ani)) return subjectAddress(ani.bgmUrl)
    // 传 subgroup 会让 AniUtil 跳过 Mikan 查询。
    const result = await api.rssToAni({type: 'mikan', url: ani.url!.trim()})
    return subjectAddress(result?.bgmUrl)
}

export async function resolveSubscription(api: RssReader, ani: Ani): Promise<Ani> {
    const copy: Ani = JSON.parse(JSON.stringify(ani))
    let issue = subscriptionIssue(copy)
    if (issue?.field === 'bgm' && canResolveMikan(copy)) {
        copy.bgmUrl = await resolveSubject(api, copy)
        issue = subscriptionIssue(copy)
    }
    if (issue) throw Error(issue.message)
    return subscriptionPayload(copy)
}

/** 4.1.7 的 override 先按 ID 删除，再按标题及季数删除。只有单一的标题冲突可以确认替换。 */
export function additionConflict(library: Ani[], draft: Ani) {
    if (!draft.id?.trim() || !validInteger(draft.season)) throw Error('缺少订阅 ID 或有效季数，请重新解析订阅。')
    const hits = library.filter(a => a.id === draft.id || (a.title === draft.title && a.season === draft.season))
    if (hits.length > 1) throw Error('这次覆盖会影响多个订阅，已停止。请刷新列表，分别核对已添加的条目与同名同季的订阅。')
    if (!hits.length) return {kind: 'new'} as const
    const item = hits[0]
    return item.id === draft.id ? {kind: 'existing', item} as const : {kind: 'replace', item} as const
}

/** 只整理将要发送的副本，预览、切换队列或请求失败时保留原草稿。 */
export function subscriptionPayload(ani: Ani): Ani {
    const standbyRssList = (ani.standbyRssList ?? []).filter(r => !blankStandby(r, ani.offset))
        .map(r => ({...r, label: r.label?.trim(), url: r.url?.trim()}))
    return {
        ...ani,
        title: ani.title?.trim(),
        bgmUrl: subjectAddress(ani.bgmUrl) || ani.bgmUrl?.trim(),
        url: ani.url?.trim(),
        releaseDate: releaseInput(ani.releaseDate),
        standbyRssList,
    }
}

/** ANI-RSS 也会把只有视频文件的记录标为已下载。仅向服务器请求清理有缓存位置的资源。 */
export function cachedHashes(rows: Item[]) {
    const result = new Set<string>()
    for (const row of rows) {
        if (!row.torrentPath?.trim() || !row.infoHash?.trim() || row.infoHash.includes(',')) continue
        result.add(row.infoHash.trim())
    }
    return [...result]
}
