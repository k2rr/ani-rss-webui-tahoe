import type {Ani, CollectionInfo, Item} from './types'
import {episodeRuleIssue, subjectAddress} from './subscription.ts'

type Resolver = (ani: Ani) => Promise<{downloadPath: string}>
interface CollectionReader {
    downloadPath: Resolver
    previewCollection(input: CollectionInfo): Promise<Item[]>
}

function checkInteger(n: number | undefined, min = 0) {
    return n !== undefined && Number.isInteger(n) && n >= min && n <= 2147483647
}

export function collectionPath(path: string) {
    if (typeof path !== 'string' || !path.trim() || /\$\{|[\x00-\x1f]/.test(path)) {
        throw new Error('下载位置未解析，请检查路径模板')
    }
    return path
}

/** 解析服务器路径时保留命名用的原始模板。实际提交只使用同一次快照的结果。 */
export async function collectionRequest(draft: CollectionInfo, resolve: Resolver) {
    if (!draft.torrent?.trim()) throw new Error('请先选择种子文件')
    // 大体积的种子内容是不可变字符串，不用来回序列化。
    const {torrent, ...metadata} = draft
    const snapshot: CollectionInfo = JSON.parse(JSON.stringify(metadata))
    const ani = snapshot.ani
    if (!ani?.title?.trim()) throw new Error('请先填写合集标题')
    if (/[\r\n]/.test(ani.title)) throw new Error('请将合集标题合并成一行')
    ani.bgmUrl = subjectAddress(ani.bgmUrl)
    if (!ani.bgmUrl) throw new Error('请先选择 Bangumi 条目')
    ani.season ??= 1
    ani.offset ??= 0
    if (!checkInteger(ani.season)) throw new Error('季数应为非负整数')
    if (!checkInteger(ani.offset, -2147483648)) throw new Error('集数偏移应为整数，无偏移时填 0')
    const rule = episodeRuleIssue(ani)
    if (rule) throw new Error(rule.message)
    if (ani.customDownloadPath && !ani.customDownloadPathTemplate?.trim()) {
        throw new Error('请填写自定义路径，或关闭自定义下载位置')
    }
    if (!ani.customDownloadPath) ani.customDownloadPathTemplate = ''
    const {downloadPath} = await resolve(ani)
    // CollectionService 直接把这个字段作为 qBittorrent 的 savepath。
    return {...snapshot, torrent, ani: {...ani, customDownloadPathTemplate: collectionPath(downloadPath)}}
}

const basename = (path: string) => path.split(/[\\/]/).pop() ?? ''

/** ItemsUtil.getSubgroup 先查完整路径的前缀，再查末级文件名。 */
export function collectionSubgroup(items: Item[]) {
    for (const {title = ''} of items) {
        const pattern = /^\[(.+?)]/
        const group = pattern.exec(title) ?? pattern.exec(basename(title))
        if (group) return group[1]
    }
    return ''
}

/** 4.1.7 先添加任务，再用文件名末段和长度匹配 qBittorrent 的文件。不能把冲突留到添加之后。 */
export function collectionIssue(items: Item[]) {
    if (!items.length) return '没有匹配的文件'
    const targets = new Set<string>()
    const sources = new Set<string>()
    for (const item of items) {
        if (!item.title?.trim() || !item.reName?.trim() || item.reName.includes('${')) {
            return '有文件缺少原名或目标名未解析，请检查重命名模板。'
        }
        const target = item.reName.normalize()
        if (targets.has(target)) return '多个文件将重命名为「' + target + '」。请调整匹配条件或命名模板。'
        targets.add(target)
        const name = basename(item.title)
        const key = JSON.stringify([name, item.length])
        if (sources.has(key)) return '多个同名文件无法按大小区分「' + name + '」。请按目录筛选后再预览。'
        sources.add(key)
    }
    return ''
}

function metadataKey({ani, bgmInfo}: CollectionInfo) {
    return JSON.stringify([ani, bgmInfo])
}

export type CollectionReview = Awaited<ReturnType<typeof reviewCollection>>

export function currentCollection(draft: CollectionInfo, review: CollectionReview) {
    return draft.torrent === review.payload.torrent && metadataKey(draft) === review.key
}

export async function reviewCollection(api: CollectionReader, draft: CollectionInfo, active = () => true) {
    const key = metadataKey(draft)
    const payload = await collectionRequest(draft, api.downloadPath)
    if (!active()) throw new Error('已停止预览')
    const items = await api.previewCollection(payload)
    if (!Array.isArray(items) || items.some(it => !it || typeof it !== 'object' || Array.isArray(it))) {
        throw new Error('服务器未返回有效的文件列表')
    }
    return {
        key, payload, items, issue: collectionIssue(items),
        episodes: new Set(items.map(it => it.episode).filter(Number.isFinite)).size,
        files: JSON.stringify(items.map(it => [it.title, it.length, it.episode, it.reName])),
    }
}

/** 预览后全局路径、命名或排除规则可能已变。重新核对，避免将未展示过的范围提交给下载器。 */
export async function verifyCollection(api: CollectionReader, draft: CollectionInfo, review: CollectionReview, active = () => true) {
    const changed = '下载位置或匹配结果有变化，请重新预览后再下载。'
    if (review.issue) throw new Error(review.issue)
    if (!active() || !currentCollection(draft, review)) throw new Error(changed)
    const checked = await reviewCollection(api, draft, active)
    if (checked.issue) throw new Error(checked.issue)
    if (!active() || !currentCollection(draft, review) || checked.files !== review.files ||
        checked.payload.ani.customDownloadPathTemplate !== review.payload.ani.customDownloadPathTemplate) {
        throw new Error(changed)
    }
    return checked.payload
}
