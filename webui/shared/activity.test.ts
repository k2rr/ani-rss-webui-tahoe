import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {createPinia, setActivePinia} from 'pinia'
import {logTimeFull} from './logs.ts'
import {setErrorHandler, setToken, setUnauthorizedHandler} from './http.ts'

// 在独立 Node 进程里按 Vite 的两个本地别名加载真实 Pinia store，所有 HTTP 和计时器均为内存模拟。
registerHooks({
    resolve(specifier, context, nextResolve) {
        const alias = specifier.startsWith('@shared/') ? './' + specifier.slice(8)
            : specifier.startsWith('@/') ? '../src/' + specifier.slice(2) : undefined
        return alias ? nextResolve(new URL(alias + '.ts', import.meta.url).href, context)
            : nextResolve(specifier, context)
    },
})
const {useTorrentsStore, transferProgress, transferPercent, transferKey, transferTarget} =
    await import('../src/stores/torrents.ts')
const {useLogsStore, logText, logArchive} = await import('../src/stores/logs.ts')
const timers = new Map<number, () => void>()
let tickId = 0
const doc = Object.assign(new EventTarget(), {visibilityState: 'hidden'})
const visibility = (state: string) => {
    doc.visibilityState = state
    doc.dispatchEvent(new Event('visibilitychange'))
}
const storage = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {value: {
    getItem: (key: string) => storage.get(key),
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
}})
Object.assign(globalThis, {
    location: new URL('https://fixture.invalid/ani/index.html'),
    document: doc,
    window: {
        setInterval(callback: () => void) { timers.set(++tickId, callback); return tickId },
        clearInterval(id: number) { timers.delete(id) },
    },
})
const tick = () => timers.forEach(callback => callback())
const session = 'fixture-private-session'
setToken(session)
const messages: string[] = []
let logouts = 0
setErrorHandler(message => messages.push(message))
setUnauthorizedHandler(() => logouts++)

const calls: {url: string; method: string; token: string | null}[] = []
const responses: Array<Response | Promise<Response>> = []
globalThis.fetch = async (address, options) => {
    calls.push({url: String(address), method: options?.method ?? 'GET',
        token: new Headers(options?.headers).get('Authorization')})
    return responses.shift() ?? assert.fail('出现计划外请求')
}
const flush = () => new Promise(resolve => setImmediate(resolve))
const result = (data: unknown, code = 200) => Response.json({data, code, message: 'fixture', t: Date.now()})
const read = async (store: {reload: () => unknown}, response: Response) => {
    responses.push(response)
    await store.reload()
}
setActivePinia(createPinia())
const downloads = useTorrentsStore()
const logs = useLogsStore()

for (const group of ['all', 'downloading', 'seeding']) {
    assert.deepEqual(transferTarget(group, undefined), {group, search: ''})
    assert.deepEqual(transferTarget(group, '哈希 / #1'), {group, search: '哈希 / #1'})
    assert.deepEqual(transferTarget(group, ['不采用']), {group, search: ''})
}
assert.equal(transferTarget('invalid', 'old'), undefined)
assert.equal(transferTarget(['all'], ''), undefined)
assert.deepEqual([undefined, NaN, Infinity, -1, 0, .3, 99.5, 99.999, 100, 101].map(transferPercent),
    ['—', '—', '—', '0%', '0%', '0.3%', '99.5%', '99.99%', '100%', '100%'])
assert.equal(transferProgress(1000), 100)
const states = ['downloading', 'forcedDL', 'metaDL', 'forcedMetaDL', 'uploading', 'forcedUP', 'stalledUP',
    'queuedDL', 'pausedDL', 'stoppedUP', 'error']
const tasks = states.map((state, i) => ({name: '同名', hash: '', state, id: String(i), progress: 70, size: 1024}))
const oldTransfer = Promise.withResolvers<Response>()
downloads.startPolling(8000)
tick()
assert.equal(calls.length, 0)
responses.push(oldTransfer.promise)
visibility('visible')
tick()
void downloads.reload()
assert.equal(calls.length, 1)
downloads.stopPolling()
responses.push(result(tasks))
downloads.startPolling(3000)
await flush()
oldTransfer.resolve(result([{...tasks[0], progress: 10}]))
await flush()
assert.equal(downloads.items[0].progress, 70)
assert.deepEqual(downloads.downloading.map(t => t.state), states.slice(0, 4))
assert.deepEqual(downloads.seeding.map(t => t.state), states.slice(4, 7))
assert.equal(downloads.totalSize, 1024 * states.length)
assert.equal(new Set(downloads.items.map(transferKey)).size, states.length)
const first = downloads.items[0]
await read(downloads, result([{...tasks[1], progress: 91}, {...tasks[0], progress: 81}, {name: 'X'}, {name: 'X'}]))
assert.equal(downloads.items[1], first)
assert.notEqual(downloads.items[0], first)
assert.equal(first.progress, 81)
assert.equal(downloads.items[0].progress, 91)
assert.equal(new Set(downloads.items.map(transferKey)).size, 4)
for (const invalid of [result(null, 500), result(null), result([{name: 42}]), result([{tagList: '错误类型'}])]) {
    await read(downloads, invalid)
    assert.ok(downloads.error && downloads.loaded)
    assert.equal(downloads.items.length, 4)
}
await read(downloads, result([]))
assert.equal(downloads.error, '')
assert.equal(downloads.items.length, 0)
const pendingTransfer = Promise.withResolvers<Response>()
responses.push(pendingTransfer.promise)
tick()
downloads.invalidate()
pendingTransfer.resolve(result(tasks))
await flush()
assert.equal(downloads.items.length, 0)
assert.equal(downloads.loaded, false)
assert.equal(timers.size, 0)
const transferCount = calls.length
assert.ok(calls.every(c => c.url.endsWith('/api/torrentsInfos') && c.method === 'POST'))

// 空列表、断网、错误信封、反代 HTML、轮换满队列与同毫秒重复日志。
for (const bad of [result(null), result(null, 500), new Response('<html/>'), result([null])]) {
    await read(logs, bad)
    assert.ok(logs.error && !logs.loaded)
}
responses.push(Promise.reject(new TypeError('offline')))
await logs.reload()
assert.ok(logs.error && !logs.loaded)
await read(logs, result([]))
assert.ok(!logs.error && logs.loaded)
const event = (i: number) => ({ts: 1700000000007 + i, message: 'Ｆｏｏ ' + i + '\ntrace',
    threadName: 'task', loggerName: i % 2 ? 'a.Source' : 'b.Source', level: i % 3 ? 'INFO' : 'WARN'})
const feed = Array.from({length: 512}, (_, i) => event(i))
responses.push(result(feed))
logs.startPolling(5000)
await flush()
const focused = logs.items[218]
assert.equal(logText(logs.items[0]), logTimeFull(logs.items[0].ts) + '.007 WARN [task] b.Source - Ｆｏｏ 0\ntrace')
await read(logs, result([...feed.slice(2), event(512), event(512)]))
assert.equal(logs.items[216], focused)
assert.equal(new Set(logs.items.map(l => l.rowKey)).size, 512)
logs.keyword = 'foo 218'
logs.level = ['INFO']
logs.loggerNames = ['b.Source']
assert.deepEqual(logs.filtered, [focused])
logs.keyword = 'b.Source'
assert.equal(logs.filtered.length, 0)
await read(logs, result(null, 503))
assert.ok(logs.error && logs.items.length === 512 && logs.loaded)
visibility('hidden')
tick()
const before = calls.length
const late = Promise.withResolvers<Response>()
responses.push(late.promise)
visibility('visible')
tick()
void logs.reload()
assert.equal(calls.length, before + 1)

// 清空阻止并发写和旧读。服务端清空后可能立即产生新记录。
const writing = Promise.withResolvers<Response>()
responses.push(writing.promise, result([{message: '清理日志'}]))
const clearing = logs.clear()
assert.ok(logs.clearing)
assert.equal(await logs.clear(), false)
tick()
assert.equal(calls.length, before + 2)
writing.resolve(result(null))
assert.equal(await clearing, true)
await flush()
late.resolve(result(feed))
await flush()
assert.deepEqual(logs.items.map(l => l.message), ['清理日志'])
assert.equal(logs.error, '')
assert.equal(logs.clearing, false)
responses.push(result(null, 500))
await assert.rejects(() => logs.clear())
assert.equal(logs.clearing, false)
assert.equal(logs.items.length, 1)
responses.push(result(null), new Response('<html/>'))
assert.equal(await logs.clear(), true)
await flush()
assert.ok(logs.error && !logs.loaded)
assert.equal(logs.items.length, 0)
const logoutClear = Promise.withResolvers<Response>()
responses.push(logoutClear.promise)
const closing = logs.clear()
logs.invalidate()
logoutClear.resolve(result(null))
assert.equal(await closing, false)
assert.equal(timers.size, 0)
assert.equal(logs.clearing, false)
assert.equal(logs.keyword, '')
assert.equal(logs.level.length + logs.loggerNames.length, 0)
visibility('hidden')
visibility('visible')
assert.equal(calls.filter(c => c.url.endsWith('/api/clearLogs')).length, 4)
assert.ok(calls.slice(transferCount).every(c => /\/api\/(logs|clearLogs)$/.test(c.url) && c.method === 'POST'))
assert.deepEqual(messages, [])

// 身份令牌只随请求头。空 ZIP 有效，HTML 兜底页不得作为日志保存，403 仍走鉴权失效回调。
const empty = new Uint8Array(22)
empty.set([0x50, 0x4b, 5, 6])
responses.push(new Response(empty), new Response('<html>proxy fallback</html>'), result(null, 403))
assert.equal((await logArchive()).size, 22)
await assert.rejects(logArchive, /压缩包/)
await assert.rejects(logArchive)
assert.equal(logouts, 1)
assert.ok(calls.slice(-3).every(c => c.url === 'https://fixture.invalid/ani/api/downloadLogs' && c.method === 'GET'))
assert.ok(calls.every(c => c.token === session && !c.url.includes(session)))
assert.equal(responses.length, 0)
console.log('✓ 下载分组、身份与进度，后台轮询、旧响应、日志轮换、清空互锁及 ZIP 鉴权')
