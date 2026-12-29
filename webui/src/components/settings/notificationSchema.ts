import type {NotificationConfig, NotificationStatusEnum, PluginInfo} from '@shared/types'
import {applyDefaults, parameterIssue, pluginFields} from '../../../shared/pluginFields.ts'
import {globalTemplateIssue} from '../../../shared/configGuard.ts'

export type NType =
    | 'TELEGRAM' | 'MAIL' | 'WEB_HOOK' | 'ASTRBOT' | 'BARK' | 'SERVER_CHAN'
    | 'SHELL' | 'SYSTEM' | 'FILE_MOVE' | 'EMBY_REFRESH' | 'OPEN_LIST_UPLOAD'

export interface NField {
    key: keyof NotificationConfig & string
    label: string
    type: 'text' | 'password' | 'number' | 'switch' | 'select' | 'textarea' | 'list'
    hint?: string
    min?: number
    max?: number
    required?: boolean
    url?: boolean
    items?: {title: string; value: string | number}[]
}

export const N_TYPES: {value: NType; title: string; icon: string}[] = [
    {value: 'TELEGRAM', title: 'Telegram', icon: 'mdi-send'},
    {value: 'MAIL', title: '邮件', icon: 'mdi-email-outline'},
    {value: 'WEB_HOOK', title: 'Webhook', icon: 'mdi-webhook'},
    {value: 'ASTRBOT', title: 'AstrBot', icon: 'mdi-robot-outline'},
    {value: 'BARK', title: 'Bark', icon: 'mdi-bell-outline'},
    {value: 'SERVER_CHAN', title: 'Server 酱', icon: 'mdi-message-badge-outline'},
    {value: 'SHELL', title: 'Shell', icon: 'mdi-console'},
    {value: 'SYSTEM', title: '系统通知', icon: 'mdi-monitor'},
    {value: 'FILE_MOVE', title: '文件移动', icon: 'mdi-folder-move-outline'},
    {value: 'EMBY_REFRESH', title: 'Emby 刷新', icon: 'mdi-play-network-outline'},
    {value: 'OPEN_LIST_UPLOAD', title: 'OpenList 上传', icon: 'mdi-cloud-upload-outline'},
]

/** 触发时机。后端 NotificationStatusEnum 的全部取值 */
export const N_STATUS: {value: NotificationStatusEnum; title: string}[] = [
    {value: 'DOWNLOAD_START', title: '开始下载'},
    {value: 'DOWNLOAD_END', title: '下载完成'},
    {value: 'OMIT', title: '缺少集数'},
    {value: 'ERROR', title: '发生错误'},
    {value: 'COMPLETED', title: '订阅完结'},
    {value: 'PROCRASTINATING', title: '疑似停更'},
]

export const N_FIELDS: Record<NType, NField[]> = {
    TELEGRAM: [
        {key: 'telegramBotToken', required: true, label: 'Bot Token', type: 'password'},
        {key: 'telegramChatId', required: true, label: 'Chat ID', type: 'text', hint: '也可以在下方获取会话后选择'},
        {key: 'telegramTopicId', label: '话题 ID', type: 'number', min: -1, hint: '仅用于群组话题，留空或填 -1 表示不指定'},
        {key: 'telegramApiHost', url: true, label: 'API 地址', type: 'text', hint: '留空连接 api.telegram.org'},
        {key: 'telegramFormat', label: '消息格式', type: 'select', items: [
            {title: '纯文本', value: ''},
            {title: 'Markdown', value: 'Markdown'},
            {title: 'MarkdownV2', value: 'MarkdownV2'},
            {title: 'HTML', value: 'HTML'},
        ]},
        {key: 'telegramImage', label: '附带封面图', type: 'switch'},
    ],
    MAIL: [
        {key: 'mailSMTPHost', required: true, label: 'SMTP 服务器', type: 'text'},
        {key: 'mailSMTPPort', required: true, label: 'SMTP 端口', min: 1, max: 65535, type: 'number'},
        {key: 'mailFrom', required: true, label: '发件地址', type: 'text'},
        {key: 'mailPassword', required: true, label: '密码 / 授权码', type: 'password'},
        {key: 'mailAddressee', required: true, label: '收件地址', type: 'text'},
        {key: 'mailSSLEnable', label: '启用 SSL', type: 'switch'},
        {key: 'mailTLSEnable', label: '启用 STARTTLS', type: 'switch'},
        {key: 'mailImage', label: '附带封面图', type: 'switch'},
    ],
    WEB_HOOK: [
        {key: 'webHookUrl', url: true, required: true, label: '地址', type: 'text'},
        {key: 'webHookMethod', required: true, label: '请求方法', type: 'select', items: [
            {title: 'POST', value: 'POST'},
            {title: 'GET', value: 'GET'},
            {title: 'PUT', value: 'PUT'},
        ]},
        {key: 'webHookHeader', label: '请求头', type: 'textarea', hint: '每行一组 Key: Value，值中不能有冒号'},
        {key: 'webHookBody', label: '请求体', type: 'textarea', hint: '${message} 使用已保存的全局消息模板'},
    ],
    ASTRBOT: [
        {key: 'astrBotHost', url: true, required: true, label: '服务地址', type: 'text', hint: '形如 http://astrbot:6185'},
        {key: 'astrBotApiKey', required: true, label: 'API Key', type: 'password', hint: '发送需要 im 权限，附带封面还需 file 权限'},
        {key: 'astrBotUmo', required: true, label: '目标 UMO', type: 'text', hint: '在目标会话里发 /sid 获取'},
        {key: 'astrBotImage', label: '附带封面图', type: 'switch'},
    ],
    BARK: [
        {key: 'barkServerUrl', url: true, required: true, label: '服务器地址', type: 'text'},
        {key: 'barkDeviceKeys', required: true, label: '设备 Key', type: 'list'},
        {key: 'barkGroup', label: '分组', type: 'text'},
        {key: 'barkLevel', label: '提醒级别', type: 'select', items: [
            {title: '主动', value: 'active'},
            {title: '时效性', value: 'timeSensitive'},
            {title: '被动', value: 'passive'},
            {title: '重要警告', value: 'critical'},
        ]},
        {key: 'barkVolume', required: true, label: '音量', type: 'number', min: 0, max: 10, hint: '0 至 10 的整数'},
        {key: 'barkUseMarkdown', label: '使用 Markdown', type: 'switch'},
    ],
    SERVER_CHAN: [
        {key: 'serverChanType', required: true, label: '版本', type: 'select', items: [
            {title: 'Server 酱', value: 'SERVER_CHAN'},
            {title: 'Server 酱³', value: 'SERVER_CHAN_3'},
        ]},
        {key: 'serverChanSendKey', required: true, label: 'SendKey', type: 'password'},
        {key: 'serverChan3ApiUrl', url: true, required: true, label: 'API 地址', type: 'password', hint: '包含密钥的完整推送地址'},
        {key: 'serverChanTitleAction', label: '标题携带动作', type: 'switch'},
    ],
    SHELL: [
        {key: 'shell', label: '脚本', type: 'textarea', hint: '消息内容通过环境变量传入'},
        {key: 'aliveLimit', label: '最长执行时间', type: 'number', hint: '秒，超时后强制结束'},
    ],
    SYSTEM: [],
    FILE_MOVE: [
        {key: 'fileMoveTarget', label: '目标位置', type: 'text'},
        {key: 'fileMoveOvaTarget', label: '剧场版目标位置', type: 'text'},
        {key: 'fileMoveCopyModel', label: '复制而非移动', type: 'switch'},
        {key: 'fileMoveDeleteOldEpisode', label: '删除旧集', type: 'switch'},
    ],
    EMBY_REFRESH: [
        {key: 'embyHost', url: true, required: true, label: 'Emby 地址', type: 'text'},
        {key: 'embyApiKey', required: true, label: 'API Key', type: 'password'},
        {key: 'embyRefreshViewIds', required: true, label: '媒体库 ID', type: 'list', hint: '仅刷新选中的媒体库。可手填 ID 或在下方获取列表'},
        {key: 'embyDelayed', required: true, label: '延迟刷新', type: 'number', min: 0, hint: '单位为秒，填 0 立即刷新'},
    ],
    OPEN_LIST_UPLOAD: [
        {key: 'openListUploadHost', label: 'OpenList 地址', type: 'text'},
        {key: 'openListUploadApiKey', label: 'API Key', type: 'password'},
        {key: 'openListUploadPath', label: '上传路径', type: 'text'},
        {key: 'openListUploadOvaPath', label: '剧场版上传路径', type: 'text'},
        {key: 'openListUploadDeleteLocalFile', label: '上传后删除本地文件', type: 'switch'},
        {key: 'openListUploadDeleteOldEpisode', label: '删除旧集', type: 'switch'},
    ],
}

export const GLOBAL_REFERENCE = '${notification}'

// 4.1.7 给新渠道提供完整默认值。早期配置和演示数据可能只有一种渠道的字段。
const defaults: NotificationConfig = {
    retry: 3, sort: 10, enable: true, notificationTemplate: GLOBAL_REFERENCE,
    telegramFormat: '', telegramTopicId: -1, telegramImage: true,
    mailSMTPPort: 465, mailSSLEnable: true, mailTLSEnable: false, mailImage: true,
    webHookMethod: 'POST', webHookHeader: '', webHookBody: '', astrBotImage: true,
    barkLevel: 'active', barkVolume: 5, barkUseMarkdown: false,
    serverChanType: 'SERVER_CHAN', serverChanTitleAction: true, embyDelayed: 0,
}

export function eventList(n: NotificationConfig) {
    return N_STATUS.filter(event => n.statusList?.includes(event.value))
}

export function channelFields(n: NotificationConfig): NField[] {
    const type = n.notificationType
    if (!type || type === 'PLUGIN' || !Object.hasOwn(N_FIELDS, type)) return []
    return N_FIELDS[type].filter(({key}) => {
        if (key === 'barkVolume') return n.barkLevel === 'critical'
        if (key === 'serverChan3ApiUrl') return n.serverChanType === 'SERVER_CHAN_3'
        if (key === 'serverChanSendKey') return n.serverChanType === 'SERVER_CHAN'
        return true
    })
}

export function usesTemplate(n: NotificationConfig, plugin?: PluginInfo) {
    return n.notificationType !== 'WEB_HOOK' && n.notificationType !== 'EMBY_REFRESH' &&
        (n.notificationType !== 'PLUGIN' || plugin?.params?.template !== false)
}

export function channelDraft(source: NotificationConfig, plugin?: PluginInfo): NotificationConfig {
    const draft: NotificationConfig = JSON.parse(JSON.stringify(source))
    for (const [key, value] of Object.entries(defaults)) {
        if (draft[key as keyof NotificationConfig] == null) Object.assign(draft, {[key]: value})
    }
    draft.statusList = eventList(draft).map(event => event.value)
    if (draft.notificationType === 'PLUGIN' && plugin && plugin.id === draft.pluginName) {
        if (!draft.pluginParams || typeof draft.pluginParams !== 'object' || Array.isArray(draft.pluginParams)) {
            draft.pluginParams = {}
        }
        applyDefaults(draft.pluginParams, pluginFields(plugin))
    }
    return draft
}

// 发送和保留时只取本次选择的渠道，防止把切换前填写的密钥交给另一个插件。
// 编辑同一类型仍保留原配置中的扩展字段，以及该类型暂时隐藏的选项。
export function channelPayload(n: NotificationConfig, original?: NotificationConfig): NotificationConfig {
    const {notificationType, pluginName, pluginParams, enable, sort, retry, comment, notificationTemplate, statusList} = n
    const same = original?.notificationType === notificationType &&
        (notificationType !== 'PLUGIN' || original?.pluginName === pluginName)
    const payload: NotificationConfig = {...(same && original), notificationType, enable, sort, retry,
        comment, notificationTemplate, statusList}
    if (notificationType === 'PLUGIN') {
        Object.assign(payload, {pluginName, pluginParams: pluginParams ?? {}})
    } else {
        const fields = original && notificationType && Object.hasOwn(N_FIELDS, notificationType)
            ? N_FIELDS[notificationType] : channelFields(n)
        for (const {key} of fields) Object.assign(payload, {[key]: n[key]})
        if (notificationType === 'TELEGRAM') payload.telegramTopicId ??= -1
    }
    return JSON.parse(JSON.stringify(payload))
}

function addressValid(value: string) {
    try {
        return /^https?:\/\/\S+$/i.test(value) && !!new URL(value).host
    } catch { return false }
}

export interface ChannelIssue {key: string; message: string}

export function channelIssue(n: NotificationConfig, plugin?: PluginInfo, global?: string, lookup = false): ChannelIssue | undefined {
    if (!n.notificationType || n.notificationType === 'SYSTEM' ||
        (n.notificationType === 'PLUGIN' ? !plugin || plugin.id !== n.pluginName : !Object.hasOwn(N_FIELDS, n.notificationType))) {
        return {key: 'type', message: '请选择可用的通知类型'}
    }
    for (const field of channelFields(n)) {
        const {key, label, type, required, url, items, min = 0, max = 2147483647} = field
        if (lookup && !['telegramBotToken', 'telegramApiHost', 'embyHost', 'embyApiKey'].includes(key)) continue
        const value = n[key]
        if (type === 'list' && required && (!Array.isArray(value) || !value.some(v => String(v ?? '').trim()))) {
            return {key, message: '请至少添加一个' + label}
        }
        if (value == null || (typeof value === 'string' && !value.trim())) {
            if (required) return {key, message: '请填写' + label}
            continue
        }
        if (url && !addressValid(String(value))) return {key, message: label + '需要完整的 HTTP 或 HTTPS 地址'}
        if (type === 'number' && (!Number.isSafeInteger(value) || Number(value) < min || Number(value) > max)) {
            return {key, message: label + '应为' + (field.max ? min + ' 至 ' + max + ' 的整数' : '不小于 ' + min + ' 的整数')}
        }
        if (items && !items.some(option => option.value === value)) return {key, message: '请重新选择' + label}
        if (key === 'webHookHeader') {
            const invalid = String(value).split('\n').findIndex(line => {
                const parts = line.split(':')
                return line.trim() && (parts.length !== 2 || parts.some(str => !str.trim()))
            })
            if (invalid >= 0) return {key, message: '请求头第 ' + (invalid + 1) + ' 行需要一组键和值，且只能有一个冒号'}
        }
    }
    if (lookup) return
    if (n.notificationType === 'PLUGIN') {
        for (const field of pluginFields(plugin)) {
            const problem = parameterIssue(field, n.pluginParams)
            if (problem) return {key: field.key, message: field.label + ' · ' + problem}
        }
    }
    if (!Number.isInteger(n.retry) || Number(n.retry) < 0 || Number(n.retry) > 2147483647) {
        return {key: 'retry', message: '发送尝试次数应为非负整数'}
    }
    if (!Number.isSafeInteger(n.sort)) return {key: 'sort', message: '发送顺序应为整数'}
    if (usesTemplate(n, plugin)) {
        if (!n.notificationTemplate?.trim()) {
            return {key: 'template', message: '请填写消息模板，或使用 ' + GLOBAL_REFERENCE + ' 引用全局模板'}
        }
        if (global != null && n.notificationTemplate.split(GLOBAL_REFERENCE).join(global).trim() === '') {
            return {key: 'template', message: '全局模板为空，请填写模板后再试'}
        }
    }
    const issue = globalTemplateIssue(global)
    if (issue) return {key: 'template', message: issue}
}
