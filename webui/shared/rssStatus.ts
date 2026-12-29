/** ANI-RSS 4.1.7 的 RssTask 在任务结束后把整个状态重置为空。 */
export type RssStatus = {running: boolean, total: number, completed: number, currentTitle: string}
export const idleRss = (): RssStatus => ({running: false, total: 0, completed: 0, currentTitle: ''})

export function normalizeRss(value: unknown): RssStatus {
    if (!value || typeof value !== 'object' || typeof (value as RssStatus).running !== 'boolean')
        throw new Error('无法读取 RSS 进度')
    const state = value as RssStatus
    if (!state.running) return idleRss()
    const count = (n: number) => Number.isSafeInteger(n) && n > 0 ? n : 0
    const total = count(state.total)
    return {
        running: true, total, completed: Math.min(count(state.completed), total),
        currentTitle: typeof state.currentTitle === 'string' ? state.currentTitle.trim() : '',
    }
}

type Observer = {
    read: () => Promise<unknown>
    changed: (s: RssStatus) => void
    refresh: () => void
    hidden: () => boolean
    defer: (run: () => void, delay: number) => () => void
}

/** 同一窗口仅有一个轮询器。任务可能在两次查询之间就结束，也可能在提交后才异步启动。 */
export function rssObserver({read, changed, refresh, hidden, defer}: Observer) {
    let active = false, unsupported = false, running = false
    let session = 0, request = 0, inFlight = false
    let waiting = 0, failures = 0
    let cancel: (() => void) | undefined
    function schedule(after: number) {
        cancel?.()
        cancel = undefined
        if (active && !hidden() && !unsupported && !inFlight) cancel = defer(() => void poll(), after)
    }
    function settle() {
        const missed = running || !!waiting
        waiting = 0
        running = false
        changed(idleRss())
        if (missed) refresh()
    }
    async function poll() {
        if (!active || hidden() || unsupported || inFlight) return
        const started = session
        const submitted = request
        inFlight = true
        try {
            const next = normalizeRss(await read())
            if (started !== session || submitted !== request) return
            failures = 0
            if (next.running) {
                running = true
                waiting = 0
                changed(next)
            } else if (running || (waiting && --waiting === 0)) {
                // 若两次都读到空闲，短作业已经结束，仍需要同步订阅。
                running = true
                settle()
            }
        } catch (e) {
            if (started !== session || submitted !== request) return
            const code = (e as {code?: number})?.code
            if (code === 404 || code === 405) unsupported = true
            if (unsupported || ++failures === 3) settle()
        } finally {
            if (started === session) {
                inFlight = false
                schedule(submitted !== request ? 200 : failures ? Math.min(60000, 2000 * 2 ** Math.min(failures, 5))
                    : running ? 1000 : waiting ? 800 : 20000)
            }
        }
    }
    function stop() {
        session++
        cancel?.()
        cancel = undefined
        active = inFlight = unsupported = running = false
        waiting = failures = 0
        changed(idleRss())
    }
    return {
        start() { if (!active) { active = true; schedule(0) } },
        stop,
        visible() { schedule(0) },
        submitted() {
            if (!active || unsupported) return refresh()
            request++
            waiting = 2
            failures = 0
            changed({...idleRss(), running: true})
            schedule(220)
        },
    }
}
