import type {Ani} from '@shared/types'
import {pathsOverlap, type PathScope} from '../../../shared/pathPreflight.ts'

export interface AniTask {
    kind: 'scrape' | 'episodes' | 'export'
    items: Ani[]
    force: boolean
    batch: boolean
    draft?: boolean
}

export function titleWithSeason(item: Ani) {
    const title = item.title || '未命名订阅'
    if (item.ova) return title + ' · 剧场版 / OVA' + (item.season == null ? '' : ' · 季数 ' + item.season)
    return item.season == null ? title : title + ' · 第 ' + item.season + ' 季'
}

/** 删除按整目录执行。即便两条订阅都已勾选，目录相同或互相包含也不能安全地逐条删除。 */
export function deletionIssue(result: PathScope, previous?: PathScope) {
    if (!result.selected.length) return '请重新选择订阅。'
    if (result.conflicts.length || result.selected.some(({path}, index, all) =>
        all.some((other, i) => i < index && pathsOverlap(path, other.path)))) {
        return '订阅共用目录，或目录互相包含。请取消勾选，只删除订阅。'
    }
    if (previous && previous.signature !== result.signature) return '下载目录已变化，已停止删除。请重新核对。'
    return ''
}
