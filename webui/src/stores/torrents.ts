import {defineStore} from 'pinia'
import {computed, ref} from 'vue'
import * as api from '@shared/api'
import type {TorrentsInfo} from '@shared/types'

/** 总览、筛选计数和行配色采用同一口径。排队、暂停和停止只在「全部」显示。 */
export function transferGroup(state?: string) {
    switch (state) {
        case 'downloading': case 'forcedDL': case 'metaDL': case 'forcedMetaDL': return 'downloading'
        case 'uploading': case 'forcedUP': case 'stalledUP': return 'seeding'
        default: return 'all'
    }
}

export function transferTarget(group: unknown, search: unknown) {
    if (group === 'all' || group === 'downloading' || group === 'seeding') {
        return {group, search: typeof search === 'string' ? search : ''} as const
    }
}

// 4.1.7 的进度精度为百分比小数点后两位。99.5% 不能提前显示已完成。
export function transferProgress(value?: number) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
    if (value >= 100) return 100
    return Math.max(0, Math.min(99.99, Number(value.toFixed(2))))
}

export function transferPercent(value?: number) {
    const progress = transferProgress(value)
    return progress === undefined ? '—' : progress + '%'
}

export type Transfer = TorrentsInfo & {rowKey: string}

export function transferKey(task: TorrentsInfo) {
    if ('rowKey' in task && typeof task.rowKey === 'string') return task.rowKey
    if (task.hash) return 'hash:' + task.hash
    if (task.id != null && task.id !== '') return 'id:' + task.id
    return 'name:' + JSON.stringify([task.name, task.savePath])
}

function validTask(task: TorrentsInfo) {
    if (!task || typeof task !== 'object' || Array.isArray(task)) return false
    return [task.name, task.hash, task.savePath, task.category, task.state].every(v => v == null || typeof v === 'string')
        && [task.size, task.completed].every(v => v == null || Number.isFinite(v))
        && (task.tagList == null || (Array.isArray(task.tagList) && task.tagList.every(v => typeof v === 'string')))
}

export const useTorrentsStore = defineStore('torrents', () => {
    const items = ref<Transfer[]>([])
    const loading = ref(false)
    const loaded = ref(false)
    const error = ref('')
    let timer: number | undefined
    let generation = 0
    let pending: Promise<void> | undefined

    // 相同任务保留对象和展开状态。没有唯一标识、甚至同名同目录时也不能共享同一对象。
    function merge(next: TorrentsInfo[]) {
        const old = new Map(items.value.map(t => [t.rowKey, t]))
        const counts = new Map<string, number>()
        items.value = next.map(task => {
            const key = transferKey(task)
            const count = counts.get(key) ?? 0
            counts.set(key, count + 1)
            const rowKey = JSON.stringify([key, count])
            const row = {...task, rowKey, progress: transferProgress(task.progress)}
            const cur = old.get(rowKey)
            if (!cur) return row
            // 新快照可能省略已移除的标签、路径等可选字段。
            for (const field of Object.keys(cur) as (keyof TorrentsInfo)[]) {
                if (!(field in row)) delete cur[field]
            }
            return Object.assign(cur, row)
        })
    }

    async function read(current: number) {
        loading.value = true
        try {
            const next = await api.torrentsInfos()
            if (current !== generation) return
            if (!Array.isArray(next) || !next.every(validTask)) {
                throw new Error('下载器未返回任务列表')
            }
            merge(next)
            error.value = ''
            loaded.value = true
        } catch (e) {
            if (current !== generation) return
            error.value = e instanceof Error && e.message ? e.message : '连接失败，请稍后重试。'
        } finally {
            if (current === generation) {
                loading.value = false
                pending = undefined
            }
        }
    }

    // 手动刷新如果恰好落在自动刷新期间，等待同一个请求。
    function reload() {
        return pending ??= read(generation)
    }

    function cancelRead() {
        generation++
        pending = undefined
        loading.value = false
    }

    function refreshVisible() {
        if (document.visibilityState === 'visible') void reload()
        else if (pending) cancelRead()
    }

    function startPolling(ms = 3000) {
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

    const downloading = computed(() => items.value.filter(t => transferGroup(t.state) === 'downloading'))
    const seeding = computed(() => items.value.filter(t => transferGroup(t.state) === 'seeding'))
    const totalSize = computed(() => items.value.reduce((sum, t) => sum + (t.size ?? 0), 0))

    function invalidate() {
        stopPolling()
        items.value = []
        loaded.value = false
        error.value = ''
    }

    return {items, loading, loaded, error, reload, invalidate, startPolling, stopPolling, downloading, seeding, totalSize}
})
