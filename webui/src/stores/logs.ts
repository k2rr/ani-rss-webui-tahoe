import {defineStore} from 'pinia'
import {computed, ref, shallowRef} from 'vue'
import {clearableText} from '@/composables/clearableText'
import * as api from '@shared/api'
import {logTimeFull, normalizeLog} from '@shared/logs'
import type {Log} from '@shared/types'

export type LogEntry = Log & {rowKey: number}

/** 日志没有服务端 ID。键只用本页序号，日志正文和敏感路径不进入 DOM 属性。 */
function identity(l: Log) {
    return JSON.stringify([l.ts, l.level, l.threadName, l.loggerName, l.message])
}

export function logText(log: Log) {
    const ms = log.ts && new Date(log.ts).getMilliseconds()
    const stamp = logTimeFull(log.ts) + (ms ? '.' + String(ms).padStart(3, '0') : '')
    const header = [stamp, log.level, log.threadName && '[' + log.threadName + ']', log.loggerName]
        .filter(Boolean).join(' ')
    return [header, log.message].filter(Boolean).join(' - ')
}

/** 排除反代的 HTML 兜底页和空响应。空日志目录也可以合法返回只有结束记录的 ZIP。 */
export async function logArchive() {
    const {blob} = await api.downloadLogs()
    const bytes = new Uint8Array(await blob.slice(0, 4).arrayBuffer())
    if (blob.size < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b ||
        !((bytes[2] === 3 && bytes[3] === 4) || (bytes[2] === 5 && bytes[3] === 6))) {
        throw new Error('服务未返回日志压缩包')
    }
    return blob
}

export const useLogsStore = defineStore('logs', () => {
    const items = shallowRef<LogEntry[]>([])
    const loading = ref(false)
    const loaded = ref(false)
    const error = ref('')
    const clearing = ref(false)
    const keyword = clearableText()
    const level = ref<string[]>([])
    const loggerNames = ref<string[]>([])
    let timer: number | undefined
    let generation = 0
    let sequence = 0
    let nextKey = 0
    let pending: Promise<void> | undefined

    function merge(result: Log[]) {
        // 同一毫秒内可能有多条完全一样的消息，每个旧键最多复用一次。
        const previous = new Map<string, LogEntry[]>()
        for (const row of items.value) {
            const key = identity(row)
            const copies = previous.get(key)
            if (copies) copies.push(row)
            else previous.set(key, [row])
        }
        const next = result.map(raw => {
            const row = normalizeLog(raw)
            return previous.get(identity(row))?.shift() ?? {...row, rowKey: ++nextKey}
        })
        if (next.length !== items.value.length || next.some((row, i) => row !== items.value[i])) items.value = next
    }

    async function read(current: number) {
        loading.value = true
        try {
            const result = await api.logs()
            if (current !== sequence) return
            if (!Array.isArray(result) || result.some(row => !row || typeof row !== 'object' || Array.isArray(row)
                || [row.message, row.level, row.loggerName, row.threadName].some(v => v != null && typeof v !== 'string'))) {
                throw new Error('服务未返回日志列表')
            }
            merge(result)
            loaded.value = true
            error.value = ''
        } catch {
            if (current === sequence) error.value = '无法读取日志，请检查服务连接后重试。'
        } finally {
            if (current === sequence) {
                loading.value = false
                pending = undefined
            }
        }
    }

    function reload() {
        if (clearing.value) return
        return pending ??= read(++sequence)
    }

    function cancelRead() {
        sequence++
        loading.value = false
        pending = undefined
    }

    function refreshVisible() {
        if (document.visibilityState === 'visible') void reload()
        else if (pending) cancelRead()
    }

    function startPolling(ms = 5000) {
        stopPolling()
        document.addEventListener('visibilitychange', refreshVisible)
        timer = window.setInterval(refreshVisible, ms)
        refreshVisible()
    }

    function stopPolling() {
        if (timer !== undefined) {
            window.clearInterval(timer)
            timer = undefined
            document.removeEventListener('visibilitychange', refreshVisible)
        }
        cancelRead()
    }

    async function clear() {
        if (clearing.value) return false
        const current = generation
        clearing.value = true
        cancelRead()
        try {
            await api.clearLogs()
            if (generation !== current) return false
            // 服务已清空，重读失败也不能再展示清空前的旧记录。
            items.value = []
            loaded.value = false
            error.value = ''
        } finally {
            if (generation === current) clearing.value = false
        }
        if (timer !== undefined) refreshVisible()
        return true
    }

    const uniq = (pick: (l: Log) => string | undefined) =>
        [...new Set(items.value.map(pick).filter(Boolean))].sort() as string[]

    const levels = computed(() => uniq(l => l.level))
    const allLoggers = computed(() => uniq(l => l.loggerName))

    const filtered = computed(() => {
        const k = keyword.value.trim().normalize('NFKC').toLowerCase()
        const lv = level.value, ln = loggerNames.value
        return items.value.filter(l =>
            (!lv.length || (l.level ? lv.includes(l.level) : false)) &&
            (!ln.length || (l.loggerName ? ln.includes(l.loggerName) : false)) &&
            (!k || (l.message || '').normalize('NFKC').toLowerCase().includes(k)),
        )
    })

    function invalidate() {
        generation++
        stopPolling()
        items.value = []
        level.value = []
        loggerNames.value = []
        keyword.value = error.value = ''
        loaded.value = clearing.value = false
    }

    return {
        items, loading, loaded, error, clearing, keyword, level, levels, loggerNames, allLoggers, filtered,
        reload, invalidate, startPolling, stopPolling, clear,
    }
})
