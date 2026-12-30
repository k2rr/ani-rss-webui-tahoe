import assert from 'node:assert/strict'
import {mock} from 'node:test'
import {checkMagnetTask, resolveCollectionMagnet} from './collectionMagnet.ts'
import {getToken, setToken, setErrorHandler, setUnauthorizedHandler} from './http.ts'
import {buildDownloadSections} from '../src/components/settings/schema.ts'

let token = 'testing'
let logouts = 0
const warnings: string[] = []
Object.defineProperty(globalThis, 'location', {value: new URL('https://example.invalid/ani/index.html')})
Object.defineProperty(globalThis, 'localStorage', {value: {
    getItem: () => token, setItem: (_: string, v: string) => { token = v }, removeItem: () => { token = '' },
}})
setUnauthorizedHandler(() => logouts++)
setErrorHandler(message => warnings.push(message))

const v1 = '0123456789'.repeat(4)
const v2 = 'abcdef01'.repeat(8)
const source = 'magnet:?xt=urn:btih:' + v1 + '&dn=合集&tr=https%3A%2F%2Fprivate.invalid%2Fsecret'
const hybrid = 'magnet:?xt=urn:btih:' + v1 + '&xt=urn:btmh:1220' + v2
const ready = {state: 'ready', hash: v1, v1, v2: '', torrent: btoa('d4:infod6:lengthi1e4:name1:aee'), name: ' ', size: 1, files: 1}
const ok = (data: unknown) => Response.json({code: 200, data, t: Date.now()})
const fail = (code: number, issue = '') => Response.json({code, message: source, data: {issue}, t: Date.now()})
const run = (link = source, signal = new AbortController().signal) => resolveCollectionMagnet(link, signal)
const check = (hash = v1) => checkMagnetTask(hash, new AbortController().signal)
const turn = () => new Promise(resolve => setImmediate(resolve))
const calls: unknown[] = []
let respond: (signal: AbortSignal) => Response | Promise<Response> = () => ok(ready)
globalThis.fetch = async (input, init) => {
    assert.equal(input, 'https://example.invalid/ani/api/collection-magnet/metadata')
    assert.equal(init?.method, 'POST')
    assert.equal(init?.mode, 'same-origin')
    assert.equal(init?.cache, 'no-store')
    assert.equal(init?.redirect, 'error')
    assert.equal(init?.referrerPolicy, 'strict-origin')
    assert.equal(new Headers(init?.headers).get('Authorization'), token)
    calls.push(JSON.parse(String(init?.body)))
    return respond(init!.signal!)
}

// 下载器仍然要选内置 qBittorrent，不能把解析插件列为可切换的下载工具。
const tools = ['qBittorrent', 'CollectionMagnet', 'Gopeed']
const sections = buildDownloadSections(tools, [{id: 'Gopeed'}, {id: 'CollectionMagnet'}])
const method = sections[0].fields.find(field => field.key === 'downloadToolType')
assert.deepEqual(method?.items?.map(item => item.value), ['qBittorrent', 'Gopeed'])
assert.deepEqual(sections[0].plugins?.map(p => p.id), ['Gopeed'])

await assert.rejects(run('https://private.invalid/a'), /磁力链接/)
await assert.rejects(check('all'), /种子信息/)
await assert.rejects(resolveCollectionMagnet(source, new AbortController().signal, () => false), /登录状态/)
assert.equal(calls.length, 0)
const result = await run()
assert.equal(result.name, '合集')
assert.equal(result.torrent, ready.torrent)
assert.equal(result.ambiguousFiles, undefined) // 旧版插件未提供时，预览仍会核对原始种子。
respond = () => ok({state: 'clear'})
await check()
assert.deepEqual(calls.splice(0), [{source}, {check: v1}])
const conflicts = [{name: '01.mkv', length: 100}]
respond = () => ok({...ready, ambiguousFiles: conflicts})
assert.deepEqual((await run()).ambiguousFiles, conflicts)
respond = () => ok({state: 'pending'})
await assert.rejects(check(), /重新预览/)

respond = () => ok({...ready, hash: v2.slice(0, 40), v2})
assert.equal((await run(hybrid)).v2, v2)
assert.equal((await run()).v2, v2) // 输入只有 v1，导出的是混合种子。
await assert.rejects(run(hybrid.slice(0, -1) + 'f'), /不符/)
respond = () => ok({...ready, hash: '0'.repeat(40), v1: '0'.repeat(40)})
await assert.rejects(run(), /不符/)
for (const invalid of [
    null, {}, {state: 'clear'}, {...ready, size: 0}, {...ready, files: 1.5}, {...ready, v2: null},
    {...ready, hash: 'all'}, {...ready, torrent: null}, {...ready, torrent: btoa('<html>')},
    {...ready, torrent: 'ZDE6!!!AAAAe'}, {...ready, torrent: 'ZA==ZQ=='},
    ...[null, {}, [null], [{name: 'SPs/01.mkv', length: 100}], [{name: 'a', length: -1}],
        [{name: 'a', length: 1.5}], [{name: 'a', length: '100'}]].map(ambiguousFiles => ({...ready, ambiguousFiles})),
]) {
    respond = () => ok(invalid)
    await assert.rejects(run(), /未能读取/)
}
for (const [code, issue, expected] of [
    [404, '', /安装/], [405, '', /安装/], [502, 'auth', /API Key/], [409, 'duplicate', /已有/],
    [422, 'unsupported', /5\.2\.0/], [422, 'config', /内置/], [413, 'oversize', /过大/],
    [422, 'export', /请改用 \.torrent 文件/], [422, 'sources', /请改用原始 \.torrent 文件/],
    [429, 'busy', /稍后/], [502, '__proto__', /无法访问/],
] as const) {
    respond = () => fail(code, issue)
    await assert.rejects(run(), (e: Error) => expected.test(e.message) && !/private|secret|magnet:/i.test(e.message))
    assert.equal(getToken(), 'testing')
}
respond = () => { throw new Error(source) }
await assert.rejects(run(), (e: Error) => !e.message.includes('secret') && e.message.includes('无法访问'))
assert.deepEqual(warnings, [])
assert.equal(logouts, 0)

mock.timers.enable({apis: ['setTimeout']})
try {
    calls.length = 0
    respond = () => calls.length === 1 ? ok({state: 'pending'}) : ok(ready)
    const poll = run()
    await turn()
    mock.timers.tick(1499)
    await turn()
    assert.equal(calls.length, 1)
    mock.timers.tick(1)
    assert.equal((await poll).hash, v1)
    assert.deepEqual(calls.splice(0), [{source}, {source}])

    respond = () => ok({state: 'pending'})
    const parent = new AbortController()
    const cancelled = run(source, parent.signal)
    await turn()
    parent.abort()
    await assert.rejects(cancelled, {name: 'AbortError'})
    mock.timers.tick(91000)
    await assert.rejects(run(source, parent.signal), {name: 'AbortError'})
    assert.equal(calls.length, 1)

    const changed = run()
    await turn()
    setToken('new')
    mock.timers.tick(1500)
    await assert.rejects(changed, /登录状态/)
    assert.equal(calls.length, 2)
    // 即使凭据相同，退出后重登也必须停止旧的轮询。
    let current = true
    const prior = resolveCollectionMagnet(source, new AbortController().signal, () => current)
    await turn()
    current = false
    mock.timers.tick(1500)
    await assert.rejects(prior, /登录状态/)
    assert.equal(calls.length, 3)
    respond = signal => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
    const timeout = run()
    mock.timers.tick(90000)
    await assert.rejects(timeout, /等待种子信息超时/)
    const slowCheck = check()
    mock.timers.tick(15000)
    await assert.rejects(slowCheck, /核对下载任务超时/)
} finally {
    mock.timers.reset()
}
respond = () => { setToken('changed'); return ok({state: 'clear'}) }
await assert.rejects(check(), /登录状态/)
respond = () => { setToken('fresh'); return fail(403) }
await assert.rejects(run(), /登录/)
assert.equal(getToken(), 'fresh')
assert.equal(logouts, 0)
respond = () => fail(403)
await assert.rejects(run(), /登录/)
assert.equal(getToken(), '')
assert.equal(logouts, 1)
assert.deepEqual(warnings, [])
console.log('✓ 合集磁力解析、哈希核对、等待与取消、会话切换、缺失提示和提交保护测试通过')
