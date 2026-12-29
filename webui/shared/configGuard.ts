import type {Config} from './types'

/** 后端备份前会按该值先清理历史。限制提交值，不能只依赖 HTML min。 */
export function retentionIssue(config: Config): string {
    if (!('configBackupDay' in config)) return ''
    const days = config.configBackupDay
    return typeof days !== 'number' || !Number.isSafeInteger(days) || days < 1 || days > 2147483647
        ? '请在「基本设置」将备份保留天数设为至少 1 天的整数' : ''
}

/** 4.1.7 恢复前先按服务器现值清理历史。此处不能用备份内的值或设置草稿代替。 */
export function restoreRetentionIssue(saved?: Config): string {
    if (!saved || typeof saved !== 'object' || saved.configBackupDay == null)
        return '未能核实服务器的备份保留天数。请先记下草稿，重新读取设置，确认保留天数已保存后再恢复。'
    return retentionIssue(saved)
        ? '服务器的备份保留天数无效，继续恢复可能清除历史备份。页面可能仍显示旧值。请先记下草稿，重新读取设置，再到「基本设置」保存至少 1 天的整数。' : ''
}

// BaseNotification 会递归展开全局模板。这个占位符只能用于单个渠道。
export function globalTemplateIssue(template?: string) {
    return template?.includes('${notification}') ? '全局消息模板不能引用自身，请移除 ${notification}' : ''
}

export function configIssue(config: Config): string {
    const issue = retentionIssue(config) || globalTemplateIssue(config.notificationTemplate)
    if (issue) return issue
    for (const key of ['maxFileNameBytes', 'maxFileNameLength'] as const) {
        if (!(key in config)) continue
        const n = config[key]
        if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0 || n > 2147483647) {
            return '请将最大文件名长度设为非负整数，0 表示不限'
        }
    }
    if (config.login && !config.login.username?.trim()) return '请在「安全」中填写用户名'
    if (config.proxy && (!config.proxyHost?.trim() || !Number.isInteger(config.proxyPort)
        || Number(config.proxyPort) < 1 || Number(config.proxyPort) > 65535)) {
        return '请在「代理」中填写地址和 1 到 65535 之间的端口'
    }
    return ''
}

/** 代理检测只读取代理开关、地址和规则，和登录或下载器凭据无关。 */
export function proxyRequest(c: Config): Config {
    const {proxy, proxyHost, proxyPort, proxyType, proxyList, proxyUsername, proxyPassword} = c
    return {proxy, proxyHost, proxyPort, proxyType, proxyList, proxyUsername, proxyPassword}
}

/**
 * Tracker 更新也需要登录下载器，外部插件可能依赖扩展字段。
 * 保留下载器配置和 ConfigUtil.format 需要的路径、模板、空列表，排除无关账号信息。
 */
export function downloaderRequest(c: Config): Config {
    const data: Config & Record<string, unknown> = {...c, notificationConfigList: []}
    for (const key of ['login', 'jwtKey', 'tokenId', 'customPluginSources', 'outTradeNo',
        'bgmToken', 'bgmAccessToken', 'bgmRefreshToken', 'bgmAppSecret', 'proxyPassword', 'proxyUsername',
        'tmdbApiKey', 'githubToken', 'apiKey']) delete data[key]
    return data
}

/** 4.1.7 的 Aria2.rpc 采用服务端保存的主机，即使登录测试提交了其他地址。 */
export function aria2Issue(draft: Config, saved?: Config): string {
    if (draft.downloadToolType !== 'Aria2') return ''
    const host = draft.downloadToolHost?.trim()
    return !host || saved?.downloadToolType !== 'Aria2' || host !== saved.downloadToolHost?.trim()
        ? 'Aria2 会连接已保存的地址。请先保存下载器设置，重新读取后再试。' : ''
}
