import {verifyArchive} from './archive.ts'
import {retentionIssue} from './configGuard.ts'
import type {Config} from './types'

const roots = new Set(['config.v2.json', 'ani.v2.json', 'passkeys.json'])
const wrong = '未识别为 ANI-RSS 配置备份，请使用「导出设置」生成的 ZIP'
const filled = (value: unknown): value is string => typeof value === 'string' && !!value.trim()
export interface BackupSummary {
    subscriptions?: number
    passkeys?: number
    plugins: number
    torrents: number
}

export async function checkBackup(file: File, active?: () => boolean, progress?: (done: number, total: number) => void) {
    if (!file.name.endsWith('.zip')) throw new Error('请选择后缀为 .zip 的 ANI-RSS 备份文件')
    const summary: BackupSummary = {plugins: 0, torrents: 0}
    const metadata = await verifyArchive(file, {
        active, onProgress: progress,
        keep({name, directory}) {
            if (!directory && roots.has(name)) return true
            if (!/^(files|torrents|plugins)\//.test(name)) throw new Error(wrong)
            if (!directory && name.startsWith('plugins/') && /\.jar$/i.test(name)) summary.plugins++
            if (!directory && name.startsWith('torrents/')) summary.torrents++
            return false
        },
    })
    function readJson(key: string): unknown {
        const data = metadata.get(key)
        if (!data) throw new Error(wrong)
        try { return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(data)) }
        catch { throw new Error('备份内的 ' + key + ' 无法读取，请重新导出') }
    }
    const c = readJson('config.v2.json')
    if (!c || typeof c !== 'object' || Array.isArray(c) ||
        !['login', 'downloadToolType', 'downloadPathTemplate', 'rssSleepMinutes'].some(k => k in c)) throw new Error(wrong)
    const cfg = c as Config
    if (retentionIssue(cfg)) throw new Error('备份中的保留天数无效，恢复后可能清除历史备份')
    if ('login' in cfg && (!filled(cfg.login?.username) || !filled(cfg.login?.password)))
        throw new Error('备份中的登录信息为空或不完整，恢复后可能无法登录')
    for (const [name, key] of [['ani.v2.json', 'subscriptions'], ['passkeys.json', 'passkeys']] as const) {
        if (!metadata.has(name)) continue
        const records = readJson(name)
        if (!Array.isArray(records) || records.some(r => !r || typeof r !== 'object' || Array.isArray(r)))
            throw new Error('备份内的 ' + name + ' 结构不完整')
        // 4.1.7 加载旧订阅时会补齐日期等字段。旧备份允许缺文件，存在的记录要有可辨识的内容。
        const invalid = records.findIndex(r => key === 'subscriptions'
            ? !filled(r.title) || !filled(r.id)
            : !filled(r.credentialId) || !filled(r.rpId) || !filled(r.attestedCredentialData))
        if (invalid >= 0) throw new Error('备份内的 ' + name + ' 第 ' + (invalid + 1) + ' 条记录不完整')
        // 4.1.7 会保留重复的订阅 ID，随后编辑、移动和删除都无法唯一定位条目。
        if (key === 'subscriptions') {
            const first = new Map<string, number>()
            for (const [index, row] of records.entries()) {
                const previous = first.get(row.id)
                if (previous !== undefined)
                    throw new Error('备份内的 ani.v2.json 第 ' + previous + ' 条和第 ' + (index + 1) + ' 条订阅 ID 重复，请核对后重新导出')
                first.set(row.id, index + 1)
            }
        }
        summary[key] = records.length
    }
    return summary
}
