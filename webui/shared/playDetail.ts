import {ApiError, http} from './http.ts'
import type {Ani} from './types'
import type {LegacySubtitle, PlayableItem} from './api'

/** 4.1.7 读取本地 NFO。旧版只有文件信息，有些旧版本还会返回外挂字幕。 */
export type Episode = PlayableItem & {
    episodeTitle?: string
    overview?: string
    aired?: string
    runtime?: string
    thumb?: string
}

export interface PlayDetail {
    ani: Ani
    title?: string
    plot?: string
    rating?: number
    year?: number
    premiered?: string
    runtime?: number
    season?: number
    seasonTitle?: string
    genres?: string[]
    poster?: string
    backdrop?: string
    logo?: string
    /** 独立播放器插件的状态，与 WebUI 随包附带的播放器无关。 */
    playerInstalled?: boolean
    items: Episode[]
}

function episodes(value: unknown): Episode[] {
    if (!Array.isArray(value)) throw new Error('视频列表格式错误')
    const valid = value.filter(item => typeof item?.filename === 'string' && item.filename.trim())
    if (value.length && !valid.length) throw new Error('缺少视频文件名')
    return valid
}

export async function playDetail(ani: Ani): Promise<PlayDetail> {
    const {id, url} = ani
    if (!id && !url) throw new Error('缺少订阅标识')
    let result: PlayDetail
    try {
        result = await http.postQuiet<PlayDetail>('api/playDetail', id ? {id} : {url})
    } catch (e) {
        // 4.0.6 的 playList 用 RSS 地址查找，不能只交 id。权限、读盘等错误不能伪装成空列表。
        if (!(e instanceof ApiError) || ![404, 405].includes(e.code) || !url) throw e
        const items = await http.postQuiet<Episode[]>('api/playList', {url})
        return {ani, items: episodes(items)}
    }
    if (id && result?.ani?.id && result.ani.id !== id) throw new Error('订阅不匹配')
    return {...result, ani: result?.ani || ani, items: episodes(result?.items)}
}

export function showTitle(d: PlayDetail): string {
    return d.title || d.ani.title || d.ani.jpTitle || '未命名订阅'
}

export function episodeLabel(p: Episode): string {
    return Number.isFinite(p.episode) ? '第 ' + p.episode + ' 集' : ''
}

export function episodeName(p: Episode): string {
    return p.name || p.title || p.filename?.split(/[\\/]/).pop() || '未命名视频'
}

export function episodeMatches(p: Episode, query: string): boolean {
    const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s/g, '')
    const parts = [episodeLabel(p), p.episodeTitle, p.title, episodeName(p)]
    if (p.episode != null) parts.push('第' + String(p.episode).padStart(2, '0') + '集')
    const text = parts.map(s => normalize(s || '')).join('\n')
    const words = query.normalize('NFKC').replace(/第\s*(\d+(?:\.\d+)?)\s*集/g, '第$1集')
    return words.trim().split(/\s+/).every(q => text.includes(normalize(q)))
}

export function subtitles(p: Episode): LegacySubtitle[] {
    return Array.isArray(p.subtitles) ? p.subtitles.filter(s => s?.url?.trim()) : []
}

export function preferredSubtitle(p: Episode): LegacySubtitle | undefined {
    const list = subtitles(p)
    return list.find(s => /简|chs|\bsc\b|zh-?hans/i.test(s.name || s.html || '')) || list[0]
}

/** 文件接口隐藏了扩展名，需要明确告诉播放器如何渲染 ASS 字幕。 */
export function subtitleKind(s: LegacySubtitle): 'ass' | 'text' {
    return /^\.?ass$/i.test(s.type || '') || /\.ass([?#]|$)/i.test(s.url || '') ? 'ass' : 'text'
}
