import type {Ani, Item} from './types'
import {cachedHashes} from './subscription.ts'

export type PreviewItem = Item & {local?: boolean; cacheRequested?: boolean}
export const localResource = (item: PreviewItem) => !item.cacheRequested && (item.local ?? item.hasDownloaded ?? false)

/** 旧缓存目录由标题、是否剧场版、季数组成，新目录使用 ID。两种定位方式都要相符。 */
export function sameCacheDirectory(draft: Ani, saved?: Ani) {
    return !!saved?.id && draft.id === saved.id && !!draft.title && draft.title === saved.title &&
        draft.season === saved.season && !!draft.ova === !!saved.ova
}

export function selectedHashes(rows: PreviewItem[]) {
    return cachedHashes(rows.filter(localResource))
}

export function applyDownloadRule(ani: Ani, episodes: number[], block: boolean) {
    const list = new Set(ani.notDownload ?? [])
    for (const ep of episodes) {
        if (!Number.isFinite(ep)) continue
        if (block) list.add(ep)
        else list.delete(ep)
    }
    return [...list].sort((a, b) => a - b)
}
