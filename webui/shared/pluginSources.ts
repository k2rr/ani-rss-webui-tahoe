import {ApiError, http} from './http.ts'
import type {PluginInfo} from './types.ts'

export interface CustomPluginSource {
    name: string
    url: string
    enabled: boolean
}

export interface PluginSources {
    official: CustomPluginSource
    custom: CustomPluginSource[]
}

// 保存是整表替换。官方地址、条目顺序、禁用状态和未展示的地址部分都参与比较。
// 此字符串可能包含凭据，只用于当前对话框的内存比较，不显示也不持久化。
export function sourceSnapshot(sources: PluginSources) {
    return JSON.stringify([sources.official, ...sources.custom].map(row => [row.name, row.url, row.enabled]))
}

export interface MarketPlugin extends PluginInfo {
    sourceName?: string
    thirdParty?: boolean
}

/** 操作确认只对当时显示的版本、安装记录和来源生效。再次读取后不扩展原清单。 */
export function confirmedMarketItems(chosen: MarketPlugin[], market: MarketPlugin[]): MarketPlugin[] | null {
    const keys = ['id', 'name', 'owner', 'repo', 'type', 'version', 'minVersion', 'sourceName', 'thirdParty',
        'installed', 'installedVersion', 'compatible', 'hasUpdate'] as const
    const ready: MarketPlugin[] = []
    for (const item of chosen) {
        if (!item.filename || ready.some(p => p.filename === item.filename)) return null
        const candidates = market.filter(p => p.filename === item.filename)
        if (candidates.length !== 1 || keys.some(k => item[k] !== candidates[0][k])) return null
        ready.push(candidates[0])
    }
    return ready
}

export function unsupportedPluginApi(error: unknown): boolean {
    return error instanceof ApiError && (error.code === 404 || error.code === 405)
}

// 只接受带主机的 HTTP(S) 绝对地址。URL 构造器也接受 https:host、反斜杠等，服务端不一定认。
function parseAddress(value: string): URL | undefined {
    if (!/^https?:\/\/[^/\\\s]/i.test(value) || /[\\\s]/.test(value)) return
    try {
        const url = new URL(value)
        if (url.hostname) return url
    } catch { /* 无法解析的地址不能用于展示或提交 */ }
}

/** 列表、标题和确认框只显示主机。用户名、密码、路径参数和查询串可能包含凭证。 */
export function sourceHost(value: string): string {
    return parseAddress(value.trim())?.host || '地址无效'
}

export function pluginSourceLabel(plugin: MarketPlugin): string {
    const name = plugin.sourceName?.trim()
    if (plugin.thirdParty) return name ? '第三方 · ' + name : '第三方源'
    if (plugin.thirdParty === false) return name || '官方源'
    // 旧服务端不提供来源标记，不凭“已安装”推断为本地或官方。
    return name || (plugin.installed && !plugin.owner && !plugin.repo ? '本地安装' : '')
}

/** 第三方源提供的主页不一定是 Web 链接。没有安全的主页时，尽量回退到 GitHub 仓库。 */
export function pluginHomepage(plugin: MarketPlugin): string {
    const url = parseAddress(plugin.homepage?.trim() || '')
    if (url && !url.username && !url.password) return url.href
    if (plugin.owner && plugin.repo && /^[\w.-]+$/.test(plugin.owner) && /^[\w.-]+$/.test(plugin.repo)) {
        return 'https://github.com/' + plugin.owner + '/' + plugin.repo
    }
    return ''
}

export function normalizeSource(source: CustomPluginSource): CustomPluginSource {
    return {name: source.name.trim(), url: source.url.trim(), enabled: source.enabled === true}
}

// 4.1.7 PluginSourceUtil.normalizeSources 比较整个 URL（忽略大小写），禁用项也参与去重。
export function validateSource(source: CustomPluginSource, list: PluginSources, index = -1) {
    const {name, url} = normalizeSource(source)
    if (!name) return {field: 'name', message: '请输入插件源名称'}
    if (name.length > 32) return {field: 'name', message: '名称最多 32 个字符'}
    if (!parseAddress(url)) return {field: 'url', message: '请输入完整的 HTTP 或 HTTPS 地址'}
    const key = url.toLowerCase()
    if (key === list.official.url.trim().toLowerCase()) return {field: 'url', message: '此地址已用于官方源'}
    if (list.custom.some((row, i) => i !== index && row.url.trim().toLowerCase() === key)) {
        return {field: 'url', message: '该插件源地址已存在'}
    }
}

function readSource(value: unknown): CustomPluginSource {
    const source = value as Partial<CustomPluginSource> | null
    if (typeof source?.name !== 'string' || typeof source.url !== 'string'
        || (source.enabled != null && typeof source.enabled !== 'boolean')) {
        throw new Error('插件源格式异常')
    }
    return {name: source.name, url: source.url, enabled: source.enabled !== false}
}

// 服务端校验失败的 message 可能会回显原始地址。静默请求仍走统一鉴权，失败只传递错误码。
async function sourceRequest(path: string, body?: CustomPluginSource[]): Promise<unknown> {
    try {
        return await http.postQuiet(path, body)
    } catch (error) {
        throw new ApiError(error instanceof ApiError ? error.code : 0, '插件源请求失败')
    }
}

export async function getPluginSources(): Promise<PluginSources> {
    const data = await sourceRequest('api/plugins/sources') as Partial<PluginSources> | null
    if (!data?.official || (data.custom != null && !Array.isArray(data.custom))) {
        throw new Error('插件源配置不完整')
    }
    return {official: readSource(data.official), custom: (data.custom ?? []).map(readSource)}
}

/** 独立保存接口接收完整、有序的第三方源数组。只有明确删除最后一项时才会提交空数组。 */
export async function savePluginSources(list: PluginSources): Promise<CustomPluginSource[]> {
    const body = list.custom.map((source, index) => {
        const issue = validateSource(source, list, index)
        if (issue) throw new Error(issue.message)
        return normalizeSource(source)
    })
    const data = await sourceRequest('api/plugins/sources/save', body)
    if (!Array.isArray(data) || data.length !== body.length) throw new Error('插件源保存结果不完整')
    return data.map(readSource)
}
