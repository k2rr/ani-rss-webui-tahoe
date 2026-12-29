import type {Config, PluginInfo} from '@shared/types'
import {globalTemplateIssue} from '../../../shared/configGuard.ts'
import {downloadBuiltins, pluginFields, type Parameter} from '../../../shared/pluginFields.ts'
import {
    BASIC_SECTIONS, BACKUP_SECTION, DOWNLOAD_SECTIONS, EXCLUDE_SECTION, LOGIN_SECTIONS, PROXY_SECTION,
    type FieldDef, type SectionDef,
} from './schema.ts'

/** 同一服务只存一份连接。各工具的临时输入跟随这份配置，重新读取或退出后一起失效。 */
type Connection = Pick<Config, 'downloadToolHost' | 'downloadToolUsername' | 'downloadToolPassword' | 'downloadPluginParams'>
const connections = new WeakMap<Config, Map<string, Connection>>()

export function switchConnection(config: Config, tool: string) {
    const previous = config.downloadToolType || ''
    if (!tool || previous === tool) return
    const drafts = connections.get(config) ?? new Map<string, Connection>()
    connections.set(config, drafts)
    const {downloadToolHost, downloadToolUsername, downloadToolPassword, downloadPluginParams} = config
    drafts.set(previous, {downloadToolHost, downloadToolUsername, downloadToolPassword, downloadPluginParams})
    config.downloadToolType = tool
    Object.assign(config, drafts.get(tool) ?? {
        downloadToolHost: '', downloadToolUsername: '', downloadToolPassword: '', downloadPluginParams: {},
    })
}

const downloaderKeys = ['downloadToolType', 'downloadToolHost', 'downloadToolUsername',
    'downloadToolPassword', 'downloadPluginParams'] as const
const proxyKeys = ['proxyHost', 'proxyType', 'proxyPort', 'proxyUsername', 'proxyPassword'] as const

export function changed(a: Config, b: Config, keys: readonly string[]) {
    return keys.some(key => JSON.stringify(a[key as keyof Config]) !== JSON.stringify(b[key as keyof Config]))
}

export function sameDownloader(a: Config, b?: Config) {
    return !!b && !changed(a, b, downloaderKeys)
}

export function sameProxy(a: Config, b?: Config) {
    return !!b && !changed(a, b, proxyKeys)
}

export function proxyMatches(c: Config, host: string) {
    return c.proxy && c.proxyList?.split('\n').some(line => {
        const rule = line.trim()
        return !!rule && (host === rule || host.endsWith('.' + rule))
    })
}

export const basicSections = [...BASIC_SECTIONS, BACKUP_SECTION]
export function preferenceSections(download: SectionDef[]): Record<string, SectionDef[]> {
    return {download, basic: basicSections, exclude: [EXCLUDE_SECTION], proxy: [PROXY_SECTION], login: LOGIN_SECTIONS}
}

const categories = Object.entries(preferenceSections(DOWNLOAD_SECTIONS)).map(([id, sections]) => ({
    id, keys: [...new Set(sections.flatMap(s => s.fields.map(f => f.key as string)))],
}))
categories.find(c => c.id === 'download')!.keys.push('downloadPluginParams')
categories.find(c => c.id === 'login')!.keys.push('login')
categories.push({id: 'notification', keys: ['notificationConfigList', 'notificationTemplate']})

export function changedCategories(c: Config, saved?: Config) {
    return saved ? categories.filter(({keys}) => changed(c, saved, keys)).map(item => item.id) : []
}

export function saveWarnings(c: Config, saved: Config) {
    const warnings: string[] = []
    if (c.login && (c.login.username?.trim() !== saved.login?.username || c.login.password?.trim())) {
        warnings.push('将修改登录账号或密码，所有设备可能需要重新登录。')
    }
    if (c.delete && c.standbyRss && !c.coexist && (!saved.delete || !saved.standbyRss || saved.coexist)) {
        warnings.push('自动删除与备用 RSS 同时开启且关闭共存时，下载前可能删除同季同集的任务、视频、字幕和目录。请核对下载路径。')
    }
    if (c.innerIP && !saved.innerIP) warnings.push('仅允许内网访问后，当前设备也可能无法连接。')
    if (c.ipWhitelist && changed(c, saved, ['ipWhitelist', 'ipWhitelistStr'])) {
        warnings.push('白名单中匹配的地址可以免登录访问。')
    }
    if (c.reverseProxyTrustIpListEnabled && changed(c, saved, ['reverseProxyTrustIpListEnabled', 'reverseProxyTrustIpList'])) {
        warnings.push('反向代理的来源设置会影响客户端 IP 判断，请确认只信任受控的代理。')
    }
    if (changed(c, saved, ['apiKey'])) warnings.push('更换密钥后，原来的日历、Emby 和其他 API 集成需要重新配置。')
    if (c.downloadToolType !== saved.downloadToolType) warnings.push('只保存当前下载器的连接和插件参数，原下载器的配置将被替换。')
    if (c.configBackupDay && saved.configBackupDay && c.configBackupDay < saved.configBackupDay) {
        warnings.push('保留天数缩短后，超期备份会在下次备份时被清理。')
    }
    return warnings
}

export function trackerIssue(c: Config) {
    if (!c.trackersUpdateUrls?.trim()) return '请填写 Trackers 更新地址'
    for (const [index, line] of c.trackersUpdateUrls.split('\n').entries()) {
        if (!line.trim()) continue
        try {
            if (/^https?:\/\/[^\s]+$/i.test(line) && new URL(line).host) continue
        } catch { /* 统一指出出错行 */ }
        return '第 ' + (index + 1) + ' 行请填写完整的 HTTP 或 HTTPS 地址'
    }
    return ''
}

// 不在浏览器执行用户正则。用空分支读取捕获组数，遇到 Java 特有语法留给服务端预览核对。
function captureCount(pattern: string) {
    try {
        return new RegExp('|(?:' + pattern + ')').exec('')!.length - 1
    } catch {
        return /\(\?[idmsuxU-]+[):]|\(\?>|\\[QE]|\+\+|\*\+|\?\+/.test(pattern) ? undefined : -1
    }
}

export function fieldIssue(field: FieldDef, c: Config): string {
    const key = field.key as keyof Config
    const value = c[key]
    if (field.type === 'number') {
        // 无此键的旧服务不强制补写。用户清空输入时键仍存在，不能悄悄丢掉这次编辑。
        if (!(key in c) && !(key === 'proxyPort' && c.proxy) && !(key === 'configBackupDay' && c.configBackup)
            && !(key === 'customEpisodeGroupIndex' && c.customEpisode)) return ''
        if (typeof value !== 'number' || !Number.isSafeInteger(value)) return '请输入整数'
        if (field.min != null && value < field.min) return '不能小于 ' + field.min
        if (value > (field.max ?? 2147483647)) return '不能大于 ' + (field.max ?? 2147483647)
    }
    if (key === 'proxyHost' && c.proxy && !c.proxyHost?.trim()) return '请填写代理服务器地址'
    if (key === 'downloadPathTemplate' && key in c && !c.downloadPathTemplate?.trim()) return '请填写保存位置'
    if (key === 'completedPathTemplate' && c.completed && !c.completedPathTemplate?.trim()) return '请填写完结迁移位置'
    if (key === 'importExclude' && c.enabledExclude && c.importExclude) return '默认启用和默认导入只能选择一项'
    if (key === 'trackersUpdateUrls' && c.autoTrackersUpdate) return trackerIssue(c)
    if (c.customEpisode && key === 'customEpisodeStr') {
        if (!c.customEpisodeStr?.trim()) return '请填写集数正则'
        if (captureCount(c.customEpisodeStr) === -1) return '请检查集数正则的括号、转义和量词'
    }
    if (c.customEpisode && key === 'customEpisodeGroupIndex' && c.customEpisodeStr) {
        const count = captureCount(c.customEpisodeStr)
        if (count != null && count >= 0 && Number(value) > count) return '当前表达式最多可选第 ' + count + ' 组'
    }
    if (key === 'exclude' && Array.isArray(c.exclude)) {
        const index = c.exclude.findIndex(pattern => captureCount(pattern.replace(/^\{\{.+}}:(.+)$/, '$1')) === -1)
        if (index >= 0) return '请检查第 ' + (index + 1) + ' 条规则的正则语法'
    }
    return ''
}

export interface Issue {tab: string; section: string; target: string; message: string}

export function pluginTarget(field: Parameter) {
    return 'param-' + field.key
}

function pluginIssue(c: Config, plugin: PluginInfo) {
    const raw = plugin.params?.fields
    const fields = pluginFields(plugin)
    for (const field of fields) {
        const value = c.downloadPluginParams?.[field.key]
        const missing = value == null || (typeof value === 'string' && !value.trim())
        const required = Array.isArray(raw) && raw.some(item => item && typeof item === 'object'
            && 'key' in item && item.key === field.key && 'required' in item && item.required)
        const invalidNumber = !missing && field.type === 'number' && (!Number.isFinite(Number(value))
            || (field.min != null && Number(value) < field.min) || (field.max != null && Number(value) > field.max))
        const invalidOption = !missing && field.type === 'select' && !field.items?.some(it => it.value === value)
        if ((required && missing) || invalidNumber || invalidOption) {
            return {target: pluginTarget(field), message: '请检查下载器插件的「' + field.label + '」'}
        }
    }
}

export function connectionIssue(c: Config, section: SectionDef): Issue | undefined {
    const tool = c.downloadToolType
    const common = {tab: 'download', section: section.title}
    const problem = (target: string, message: string) => ({...common, target, message})
    if (section.unavailable || !tool || !section.fields[0].items?.some(it => it.value === tool)) {
        return problem('downloadToolType', section.unavailable?.message || '请选择可用的下载器')
    }
    if (!downloadBuiltins.includes(tool)) {
        const plugin = section.plugins?.find(p => p.id === tool)
        if (!plugin) return problem('downloadToolType', '请重新读取插件信息')
        const issue = pluginIssue(c, plugin)
        if (issue) return {...common, ...issue}
    } else if (!c.downloadToolHost?.trim()) {
        return problem('downloadToolHost', '请填写下载器服务地址')
    } else if (tool === 'Transmission' && !c.downloadToolUsername?.trim()) {
        return problem('downloadToolUsername', '请填写 Transmission 用户名')
    } else if (tool === 'qBittorrent' && !c.downloadToolPassword?.startsWith('qbt_')) {
        return problem('downloadToolPassword', '请使用以 qbt_ 开头的 qBittorrent API Key')
    } else if (!c.downloadToolPassword?.trim()) {
        return problem('downloadToolPassword', '请填写下载器的密码或密钥')
    }
}

export function firstIssue(c: Config, saved: Config, downloads: SectionDef[]): Issue | undefined {
    const template = globalTemplateIssue(c.notificationTemplate)
    if (template) return {tab: 'notification', section: '通知', target: 'notificationTemplate', message: template}
    if (c.login && !c.login.username?.trim()) {
        return {tab: 'login', section: '账号', target: 'username', message: '请填写登录用户名'}
    }
    if (!sameDownloader(c, saved) || downloads[0].plugins?.some(p => p.id === c.downloadToolType)) {
        const issue = connectionIssue(c, downloads[0])
        if (issue) return issue
    }
    for (const [tab, sections] of Object.entries(preferenceSections(downloads))) {
        for (const section of sections) {
            for (const field of section.fields) {
                if (field.when && !field.when(c)) continue
                const message = fieldIssue(field, c)
                if (message) return {tab, section: section.title, target: field.key, message: field.label + ' · ' + message}
            }
        }
    }
}
