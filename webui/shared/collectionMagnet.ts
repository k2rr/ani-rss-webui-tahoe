import {ApiError, getToken, http} from './http.ts'
import {parseMagnet} from './magnet.ts'
import {sourceName, type CollectionSource} from './collectionSources.ts'

const endpoint = 'api/collection-magnet/metadata'
const messages = {
    invalid: '磁力链接无效，请重新复制完整链接。',
    config: '请先在下载设置中连接内置 qBittorrent。',
    auth: 'qBittorrent 拒绝访问，请在下载设置中检查 API Key。',
    unsupported: '请使用 qBittorrent 5.2.0 或更高版本，并检查 WebUI 接口是否可用。',
    connection: '无法连接 qBittorrent，请在下载设置中测试连接。',
    unavailable: 'qBittorrent 暂时无法导出种子，请重试或改用种子文件。',
    metadata: '未能读取有效的种子信息，请重试或改用种子文件。',
    mismatch: '种子信息与磁力链接不符，已停止解析。请核对链接。',
    oversize: '种子信息过大，请改用种子文件。',
    duplicate: 'qBittorrent 中已有这个任务。为避免改动现有文件，本次不会重复添加。',
    busy: '正在处理其他解析请求，请稍后重试。',
}
export const magnetInstallTip = '无法访问解析接口。请检查「合集磁力解析」的安装状态及反向代理路径。'
const timeout = '等待种子信息超时。请检查是否有可用的做种者，或改用种子文件。'

export class TorrentFileRequired extends Error {
    constructor(reason: 'export' | 'sources') {
        super(reason === 'sources'
            ? 'qBittorrent 缓存的种子含有链接中未指定的下载来源。请改用原始 .torrent 文件。'
            : 'qBittorrent 已取得文件清单，但无法导出完整种子。请改用 .torrent 文件。')
    }
}

export interface ResolvedMagnet {
    state: 'ready'
    hash: string
    v1: string
    v2: string
    torrent: string
    name: string
    files: number
    size: number
    ambiguousFiles?: CollectionSource[]
}

function validTorrent(data: string) {
    if (typeof data !== 'string' || data.length < 8 || data.length > 4 * Math.ceil(16 * 1024 * 1024 / 3)
        || data.length % 4 || /[^a-zA-Z0-9+/]/.test(data.slice(0, -2))) return false
    try {
        return atob(data.slice(0, 4)).startsWith('d') && atob(data.slice(-4)).endsWith('e')
    } catch {
        return false
    }
}

export class MagnetServiceError extends Error {
    readonly issue: string
    constructor(error: unknown) {
        super(explain(error))
        const code = error instanceof ApiError ? error.code : 0
        this.issue = error instanceof ApiError && error.issue && Object.hasOwn(messages, error.issue)
            ? error.issue : code === 404 || code === 405 ? 'endpoint' : ''
    }
}

function explain(error: unknown) {
    if (error instanceof ApiError) {
        const issue = error.issue
        if (issue && Object.hasOwn(messages, issue)) return messages[issue as keyof typeof messages]
        if (error.code === 404 || error.code === 405) return magnetInstallTip
        if (error.code === 403) return '登录已失效，请重新登录后再试。'
    }
    // 反代错误正文或上游异常可能带上磁力链接，不能显示或记录。
    return '无法访问合集磁力解析插件，请检查服务连接后重试。'
}

function pause(signal: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
        signal.throwIfAborted()
        const timer = setTimeout(() => {
            signal.removeEventListener('abort', cancel)
            resolve()
        }, 1500)
        function cancel() {
            clearTimeout(timer)
            reject(signal.reason)
        }
        signal.addEventListener('abort', cancel, {once: true})
    })
}

async function request(body: {source: string} | {check: string}, signal: AbortSignal) {
    try {
        return await http.postPrivate<ResolvedMagnet | {state: 'pending' | 'clear'}>(endpoint, body, signal)
    } catch (error) {
        if (error instanceof ApiError && (error.issue === 'export' || error.issue === 'sources')) {
            throw new TorrentFileRequired(error.issue)
        }
        throw new MagnetServiceError(error)
    }
}

async function withDeadline<T>(parent: AbortSignal, ms: number, message: string, work: (signal: AbortSignal) => Promise<T>) {
    parent.throwIfAborted()
    const controller = new AbortController()
    const abort = () => controller.abort()
    const timer = setTimeout(abort, ms)
    parent.addEventListener('abort', abort, {once: true})
    try {
        const value = await work(controller.signal)
        controller.signal.throwIfAborted()
        return value
    } catch (error) {
        parent.throwIfAborted()
        if (controller.signal.aborted) throw new Error(message)
        throw error
    } finally {
        clearTimeout(timer)
        parent.removeEventListener('abort', abort)
    }
}

/** 仅在用户点解析后调用。qB 获取元数据不会把任务加入下载列表。 */
export async function resolveCollectionMagnet(input: string, parent: AbortSignal, sameSession?: () => boolean): Promise<ResolvedMagnet> {
    const link = parseMagnet(input)
    const token = getToken()
    const checkSession = () => {
        if (getToken() !== token || (sameSession && !sameSession())) throw new Error('登录状态已更改，请刷新页面后重新解析。')
    }
    return withDeadline(parent, 90000, timeout, async signal => {
        for (;;) {
            checkSession()
            const result = await request({source: link.source}, signal)
            signal.throwIfAborted()
            checkSession()
            if (result?.state === 'pending') {
                await pause(signal)
                continue
            }
            if (result?.state !== 'ready' || typeof result.name !== 'string' ||
                !Number.isSafeInteger(result.files) || result.files <= 0 ||
                !Number.isSafeInteger(result.size) || result.size <= 0 ||
                typeof result.hash !== 'string' || !/^[a-f0-9]{40}$/.test(result.hash) ||
                typeof result.v1 !== 'string' || !/^(?:[a-f0-9]{40})?$/.test(result.v1) ||
                typeof result.v2 !== 'string' || !/^(?:[a-f0-9]{64})?$/.test(result.v2) ||
                (result.ambiguousFiles !== undefined && (!Array.isArray(result.ambiguousFiles) ||
                    result.ambiguousFiles.some(file => !file || typeof file.name !== 'string' || !file.name ||
                        file.name !== sourceName(file.name) || !Number.isSafeInteger(file.length) || file.length < 0))) ||
                !validTorrent(result.torrent)) {
                throw new Error(messages.metadata)
            }
            // v1 链接也可能解析到 hybrid，此时实际任务 ID 是截断的 v2 哈希。
            const taskId = result.v2 ? result.v2.slice(0, 40) : result.v1
            if (result.hash !== taskId || (link.v1 && link.v1 !== result.v1) || (link.v2 && link.v2 !== result.v2)) {
                throw new Error(messages.mismatch)
            }
            return {...result, name: result.name.trim() || link.name || '合集种子'}
        }
    })
}

/** 复核结束后再确认一次。已有的同哈希任务不能交给 4.1.7 的改名流程。 */
export async function checkMagnetTask(hash: string, parent: AbortSignal) {
    if (!/^[a-f0-9]{40}$/.test(hash)) throw new Error(messages.metadata)
    const token = getToken()
    await withDeadline(parent, 15000, '核对下载任务超时，请检查 qBittorrent 连接后重新预览。', async signal => {
        const result = await request({check: hash}, signal)
        if (getToken() !== token) throw new Error('登录状态已更改，请重新解析。')
        if (result?.state !== 'clear') throw new Error('未能确认已有下载任务，请重新预览。')
    })
}
