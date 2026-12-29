import type {Ani, GroupRegexRegexItem} from '@shared/types'
import {subjectAddress, validFeedAddress} from '../../../shared/subscription.ts'

export type SourceId = 'mikan' | 'anibt' | 'garden'

// rssSource 的 source 和 rssToAni 的 type 是两组不同的值。
export function sourceType(source: SourceId) {
    return ({mikan: 'mikan', anibt: 'ani-bt', garden: 'anime-garden'} as const)[source]
}

/** 只作比较，不改实际请求。保留路径、参数值大小写以及同名参数的顺序。 */
export function normRss(url?: string): string {
    const raw = url?.trim() || ''
    try {
        const u = new URL(raw)
        u.hash = ''
        u.searchParams.sort()
        return u.href.replace(/\/+([?#]|$)/, '$1')
    } catch {
        return raw.replace(/\/+$/, '')
    }
}

export function subjectId(url?: string) {
    return /\/(\d+)\/?$/.exec(subjectAddress(url))?.[1] || ''
}

function feedIds(url?: string) {
    if (!url || !validFeedAddress(url)) return {}
    const params = new URL(url).searchParams
    return {
        mikan: params.get('bangumiId'),
        bgm: params.get('bgmId') || params.get('subject'),
    }
}

type Pick = {url: string; bgmUrl?: string}

/**
 * Mikan 的 bangumiId 是站内编号，与 Bangumi 条目编号不同。
 * 编号只在自己的命名空间内比较。标题相同不足以把两部作品合并。
 */
export function sourceConflict(preset: Ani, picked: Pick[]): string {
    const presetIds = feedIds(preset.url)
    const bgm = new Set([subjectId(preset.bgmUrl) || presetIds.bgm].filter(Boolean))
    const mikan = new Set([presetIds.mikan].filter(Boolean))
    const feeds = new Set<string>()
    for (const row of picked) {
        if (!validFeedAddress(row.url)) return '字幕组没有提供有效的 RSS 地址，请重新选择。'
        const key = normRss(row.url)
        if (feeds.has(key)) return '请不要重复选择同一个 RSS 地址。'
        feeds.add(key)
        const ids = feedIds(row.url)
        if (ids.mikan) mikan.add(ids.mikan)
        if (ids.bgm) bgm.add(ids.bgm)
        const id = subjectId(row.bgmUrl)
        if (id) bgm.add(id)
    }
    if (bgm.size > 1 || mikan.size > 1) return '番剧编号不一致，请核对当前订阅与所选番剧。'
    return ''
}

export function sameSubject(preset: Ani, row: Pick): boolean {
    const prev = feedIds(preset.url)
    const next = feedIds(row.url)
    const bgm = subjectId(preset.bgmUrl) || prev.bgm
    return !!((bgm && bgm === (subjectId(row.bgmUrl) || next.bgm))
        || (prev.mikan && prev.mikan === next.mikan))
}

export function catalogConflict(source: SourceId, item: {key: string; bgmUrl?: string}, row: Pick) {
    const id = source === 'mikan' ? /\/Bangumi\/(\d+)\/?$/i.exec(item.key)?.[1] : item.key
    const ids = feedIds(row.url)
    const rssId = source === 'mikan' ? ids.mikan : ids.bgm
    const bgm = source === 'mikan' ? subjectId(item.bgmUrl) : id
    if ((id && rssId && id !== rssId) || (bgm && row.bgmUrl && bgm !== subjectId(row.bgmUrl))) {
        return '字幕组与当前番剧的编号不一致，请重新载入字幕组。'
    }
    return ''
}

/** 无效或重复的组合不应与「全部版本」形成多个相同的单选值。 */
export function uniqueVersions(versions: GroupRegexRegexItem[][] = []) {
    const seen = new Set<string>()
    return versions.filter(opt => {
        if (!opt?.length || opt.some(rule => !rule?.regex?.trim())) return false
        const key = JSON.stringify(opt.map(o => o.regex))
        if (seen.has(key)) return false
        seen.add(key)
        return true
    })
}

export function sourceTime(value?: string | number) {
    if (!value) return 0
    const raw = String(value)
    if (/^\d{10}(?:\d{3})?$/.test(raw)) return Number(raw) * (raw.length === 10 ? 1000 : 1)
    return /^\d+$/.test(raw) ? 0 : Date.parse(raw) || 0
}
