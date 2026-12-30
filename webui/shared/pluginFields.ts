import type {Config, NotificationConfig, PluginInfo} from './types'
import type {FieldDef} from '../src/components/settings/schema'

export const downloadBuiltins = ['qBittorrent', 'Transmission', 'Aria2']
// ANI-RSS 在运行时用实现类名标识下载器插件。
export const collectionMagnetPlugin = 'CollectionMagnet'
const supported = new Set(['number', 'password', 'switch', 'select', 'textarea', 'text'])
const reserved = new Set(['constructor', 'prototype', '__proto__'])
export type Parameter = Omit<FieldDef, 'key' | 'when' | 'disabledWhen' | 'warn'> & {
    key: string; initial?: unknown; required?: boolean
}

export function loadedPlugins(response: unknown): PluginInfo[] {
    if (!Array.isArray(response)) return []
    const ids = new Set<string>()
    return response.filter(p => {
        if (typeof p?.id !== 'string' || !p.id.trim() || reserved.has(p.id) || ids.has(p.id)) return false
        ids.add(p.id)
        return true
    })
}

function options(values: unknown) {
    if (!Array.isArray(values)) return []
    return values.flatMap(item => {
        const value = item !== null && typeof item === 'object' ? item.value : item
        if (!['string', 'number', 'boolean'].includes(typeof value)) return []
        return [{value, title: String(item?.label ?? value)}]
    })
}

// 参数限定在单独的 params 对象，声明只作表单数据。密钥不参与索引与字段描述。
export function pluginFields(plugin?: PluginInfo) {
    const entries = plugin?.params?.fields
    const fields: Parameter[] = []
    if (!Array.isArray(entries)) return fields
    const keys = new Set<string>()
    for (const raw of entries) {
        if (!raw || typeof raw !== 'object') continue
        const f = raw as Record<string, unknown>
        const key = f.key
        if (typeof key !== 'string' || !key.trim() || reserved.has(key) || keys.has(key)) continue
        keys.add(key)
        const type = typeof f.type === 'string' && supported.has(f.type) ? f.type as FieldDef['type'] : 'text'
        fields.push({
            required: !!f.required,
            key, type, label: String(f.label || key) + (f.required ? '（必填）' : ''),
            hint: typeof f.desc === 'string' ? f.desc : undefined,
            placeholder: typeof f.placeholder === 'string' ? f.placeholder : undefined,
            min: typeof f.min === 'number' ? f.min : undefined,
            max: typeof f.max === 'number' ? f.max : undefined,
            items: type === 'select' ? options(f.options) : undefined,
            initial: f.default,
        })
    }
    return fields
}

export function applyDefaults(values: Record<string, unknown>, fields: Parameter[]) {
    for (const field of fields) {
        if (!Object.hasOwn(values, field.key) && field.initial !== undefined) values[field.key] = field.initial
    }
}

// 用同一套字段描述渲染和验证。false、0 及未声明的旧参数必须保留。
export function parameterIssue(field: Parameter, values?: Record<string, unknown>) {
    const value = values?.[field.key]
    if (value == null || (typeof value === 'string' && !value.trim())) {
        return field.required ? '此项为必填项' : ''
    }
    if (field.type === 'number') {
        if (!Number.isFinite(Number(value))) return '请输入数字'
        if (field.min != null && Number(value) < field.min) return '不能小于 ' + field.min
        if (field.max != null && Number(value) > field.max) return '不能大于 ' + field.max
    }
    if (field.type === 'select' && !field.items?.some(option => option.value === value)) return '请选择列表中的选项'
    return ''
}

// 一个配置只有一份插件参数。不同插件不能复用彼此的密钥，临时切回时还原自己的草稿。
const drafts = new WeakMap<object, Map<string, Record<string, unknown>>>()
function switchParams(owner: object, previous: string, next: string, values?: Record<string, unknown>) {
    const byId = drafts.get(owner) || new Map()
    drafts.set(owner, byId)
    if (values) byId.set(previous, values)
    return byId.get(next) ?? {}
}

export function chooseTool(config: Config, tool: string) {
    const previous = config.downloadToolType || ''
    if (previous === tool) return
    if (downloadBuiltins.includes(tool) && downloadBuiltins.includes(previous)) {
        config.downloadToolType = tool
        return
    }
    config.downloadPluginParams = switchParams(config, previous, tool, config.downloadPluginParams)
    config.downloadToolType = tool
}

export function chooseChannel(item: NotificationConfig, channel: string) {
    const previous = item.notificationType === 'PLUGIN' ? item.pluginName || '' : ''
    const next = channel.startsWith('PLUGIN:') ? channel.slice(7) : ''
    if (previous !== next) {
        item.pluginParams = switchParams(item, previous, next, item.pluginParams)
        item.pluginName = next
    }
    item.notificationType = next ? 'PLUGIN' : channel as NotificationConfig['notificationType']
}

export function supportsChannel(type: string, version = '') {
    if (type === 'SYSTEM') return false
    if (!['SHELL', 'FILE_MOVE', 'OPEN_LIST_UPLOAD'].includes(type)) return true
    // 在 4.0.x 中仍有实现。未知版本不新增可能无法执行的旧渠道。
    return /^v?(?:3\.|4\.0\.)/.test(version)
}
