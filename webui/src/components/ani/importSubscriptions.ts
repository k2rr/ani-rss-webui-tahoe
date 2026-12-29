import type {Ani} from '../../../shared/types'
import {subscriptionSignature} from '../../../shared/pathPreflight.ts'
import {releaseInput, subjectAddress, subscriptionIssue} from '../../../shared/subscription.ts'

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const key = (a: Ani) => JSON.stringify([a.title, a.season])

/** 在浏览器内核对整个文件。不能把坏行过滤掉后，静默提交剩下的部分。 */
export function parseSubscriptions(text: string): Ani[] {
    const parsed: unknown = JSON.parse(text.replace(/^\uFEFF/, ''))
    const rows: unknown = object(parsed) ? parsed.aniList : parsed
    if (!Array.isArray(rows) || !rows.length) throw Error('文件中没有订阅，请选择 ANI-RSS 导出的 JSON 文件。')
    const seen = new Map<string, number>()
    const problems: string[] = []
    const result: Ani[] = []
    for (const [i, value] of rows.entries()) {
        const message = validationError(value)
        if (message) {
            problems.push('第 ' + (i + 1) + ' 项：' + message)
            continue
        }
        const item = value as Ani
        const name = key(item)
        const first = seen.get(name)
        if (first != null) problems.push('第 ' + (i + 1) + ' 项与第 ' + (first + 1) + ' 项同名同季，请先合并。')
        else seen.set(name, i)
        // 不补默认字段，避免 REPLACE 把文件中未提供的规则写成空值。
        result.push({...item, bgmUrl: subjectAddress(item.bgmUrl), releaseDate: releaseInput(item.releaseDate)})
    }
    if (problems.length) throw Error(problems.join('\n'))
    return result
}

function validationError(value: unknown): string | undefined {
    if (!object(value)) return '订阅应为对象'
    if (typeof value.season !== 'number') return '缺少有效季数'
    for (const name of ['title', 'url', 'releaseDate', 'bgmUrl', 'subgroup', 'image', 'customDownloadPathTemplate']) {
        if (value[name] != null && typeof value[name] !== 'string') return name + ' 应为文本'
    }
    for (const name of ['match', 'exclude', 'customPriorityKeywords', 'customTags']) {
        const list = value[name]
        if (list != null && (!Array.isArray(list) || list.some(v => typeof v !== 'string'))) return name + ' 应为文本数组'
    }
    const standby = value.standbyRssList
    if (standby != null && (!Array.isArray(standby) || standby.some(row =>
        !object(row) || typeof row.url !== 'string' || !row.url.trim() ||
        (row.label != null && typeof row.label !== 'string')))) return '备用源格式错误'
    return subscriptionIssue(value as Ani)?.message
}

/** 4.1.7 只按标题、季数匹配。必须同时校验已有内容和目标集合，新出现的同名订阅也会被覆盖。 */
export function replacementScope(items: Ani[], library: Ani[]) {
    const index = new Map(items.map((item, i) => [key(item), i]))
    const affected = new Set<number>()
    const signatures: string[] = []
    for (const current of library) {
        const row = index.get(key(current))
        if (row == null) continue
        if (affected.has(row)) throw Error('同名同季的已有订阅不止一项，无法确定替换目标。请先整理订阅列表。')
        affected.add(row)
        signatures.push(subscriptionSignature(current))
    }
    return {affected, signature: JSON.stringify(signatures.sort())}
}
