import type {Ani, ListAni} from './types'

interface Reader {
    listAni(): Promise<ListAni>
}
interface Resolver extends Reader {
    downloadPath(item: Ani): Promise<{downloadPath: string}>
}
export type PathEntry = {item: Ani; path: string}
export interface PathScope {
    selected: PathEntry[]
    conflicts: PathEntry[]
    destination?: string
    signature: string
}

/** 不能用已筛选的列表做范围判断。缺项、重复 ID 和不完整响应都无法确定服务端将选中的记录。 */
export async function readSubscriptions(api: Reader): Promise<Ani[]> {
    const list = await api.listAni()
    const error = '无法核对完整订阅列表，请重新读取后再试。'
    if (!Array.isArray(list?.weekList) || list.weekList.some(w => !Array.isArray(w?.items))) throw Error(error)
    const items = list.weekList.flatMap(w => w.items!)
    if ((list.total != null && items.length !== list.total) || items.some(a => !a?.id?.trim())
        || new Set(items.map(a => a.id)).size !== items.length) throw Error(error)
    return items
}

// listAni 每次都会计算排序和拼音。后台下载独立更新的两个字段在 setAni 中也不会被覆盖。
export function subscriptionSignature(item: Ani) {
    const {sort, pinyin, pinyinInitials, weekLabel, currentEpisodeNumber, lastDownloadTime, ...value} = item
    return JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v)
}

function checkSelection(library: Ani[], selected: Ani[]): Ani[] {
    const byId = new Map(library.map(item => [item.id, item]))
    if (!selected.length || new Set(selected.map(item => item.id)).size !== selected.length) {
        throw Error('请重新选择订阅。')
    }
    return selected.map(before => {
        const item = byId.get(before.id)
        if (!item || subscriptionSignature(before) !== subscriptionSignature(item)) {
            throw Error('订阅已被修改或移除，请刷新列表并重新核对。')
        }
        return item
    })
}

export async function checkedSubscriptions(api: Reader, selected: Ani[]) {
    return checkSelection(await readSubscriptions(api), selected)
}

function absolutePath(value: string) {
    const raw = value?.replaceAll('\\', '/') || ''
    const path = raw.replace(/\/+$/, '')
    if (!path || raw !== raw.trim() || !/^(?:[a-z]:)?\//i.test(path)
        || /^\/\/[^/]+(?:\/[^/]+)?$/.test(path) || /\$\{|(?:^|\/)\.\.?(?:\/|$)|[\x00-\x1f]/.test(path)) {
        throw Error('无法确认安全的完整下载目录，请检查路径模板。')
    }
    return path
}

function pathKey(path: string) {
    const key = path.replace(/\/{2,}/g, '/').normalize()
    return /^([a-z]:|\/\/)/i.test(path) ? key.toLowerCase() : key
}

/** 整目录删除或移动也会影响子目录，父目录也可能正由另一订阅管理。 */
export function pathsOverlap(a: string, b: string) {
    const x = pathKey(a), y = pathKey(b)
    return x === y || x.startsWith(y + '/') || y.startsWith(x + '/')
}

type Options = {destination?: Ani; active?: () => boolean; progress?: (completed: number, total: number) => void}

/**
 * 4.1.7 会在执行时重新计算目录。确认前后分别调用并比较 signature。
 * 使用库中的原始订阅计算现有位置，目标单独解析，不使用 downloadPath.change
 * （该标志比较前已把原记录的季数换成了新季数）。
 */
export async function inspectPaths(api: Resolver, selected: Ani[],
    {destination, active = () => true, progress}: Options = {}): Promise<PathScope> {
    let stopped = false
    function check() {
        if (stopped || !active()) throw Error('已停止核对目录。')
    }
    check()
    const library = await readSubscriptions(api)
    check()
    const items = checkSelection(library, selected)
    const selection = new Set(items)
    const paths = new Map<Ani, string>()
    const tasks = destination ? [...library, destination] : library
    let index = 0
    progress?.(0, tasks.length)
    async function worker() {
        while (index < tasks.length) {
            check()
            const item = tasks[index++]
            try {
                const result = await api.downloadPath(item)
                paths.set(item, absolutePath(result?.downloadPath))
                if (!stopped && active()) progress?.(paths.size, tasks.length)
            } catch {
                stopped = true
                throw Error('无法确认「' + (item.title || '未命名订阅') + '」的下载目录，请检查路径和条目地址后重试。')
            }
        }
    }
    await Promise.all(Array.from({length: Math.min(3, tasks.length)}, worker))
    check()
    // 大型库逐项解析期间可能又增加了共用目录的记录。避免拿扫描前的列表直接执行。
    const fresh = await readSubscriptions(api)
    check()
    if (fresh.length !== library.length) throw Error('核对期间订阅列表已变化，请重新核对目录。')
    checkSelection(fresh, library)
    const target = destination && paths.get(destination)
    const entry = (item: Ani) => ({item, path: paths.get(item)!})
    const chosen = items.map(entry)
    const affected = [...new Set(chosen.map(e => e.path))]
    if (target) affected.push(target)
    const conflicts = library.filter(a => !selection.has(a)).map(entry)
        .filter(row => affected.some(path => pathsOverlap(path, row.path)))
    const signature = JSON.stringify([target, [...chosen, ...conflicts]
        .map(({item, path}) => JSON.stringify([item.id, path, subscriptionSignature(item)])).sort()])
    return {selected: chosen, conflicts, destination: target, signature}
}
