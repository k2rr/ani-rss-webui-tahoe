import assert from 'node:assert/strict'
import {ApiError, fetchCover, fetchPoster, getToken, http, setErrorHandler, setToken, setUnauthorizedHandler} from './http.ts'
import * as api from './api.ts'
import {aria2Issue, configIssue, restoreRetentionIssue} from './configGuard.ts'

assert.ok(restoreRetentionIssue())
assert.ok(restoreRetentionIssue({}))
for (const configBackupDay of [0, -1, 0.5, NaN, Infinity, 2147483648, null, '7']) {
    assert.ok(restoreRetentionIssue({configBackupDay: configBackupDay as number, configBackup: false}))
}
assert.equal(restoreRetentionIssue({configBackupDay: 7}), '')

const storage = new Map<string, string>()
Object.defineProperty(globalThis, 'location', {value: new URL('https://mock.invalid/media/index.html')})
Object.defineProperty(globalThis, 'localStorage', {value: {
    getItem: (k: string) => storage.get(k),
    setItem: (k: string, v: string) => storage.set(k, v),
    removeItem: (k: string) => storage.delete(k),
}})
const response = (code: number, status = 200) => Response.json({code, t: Date.now(), message: 'mock', data: null}, {status})
setToken('session-one')
let logouts = 0
const messages: string[] = []
setUnauthorizedHandler(() => logouts++)
setErrorHandler(msg => messages.push(msg))

globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://mock.invalid/media/api/testIpWhitelist')
    assert.equal(options?.method, 'POST')
    assert.equal(options?.credentials, 'omit')
    assert.equal(options?.cache, 'no-store')
    assert.equal(new Headers(options?.headers).has('Authorization'), false)
    return response(403)
}
assert.equal((await http.postProbe('api/testIpWhitelist')).code, 403)
assert.equal(getToken(), 'session-one')
assert.deepEqual(messages, [])
assert.equal(logouts, 0)
for (const invalid of [new Response('bad'), Response.json({}), response(200, 403), Response.json({code: '200'})]) {
    globalThis.fetch = async () => invalid
    await assert.rejects(() => http.postProbe('api/testIpWhitelist'), ApiError)
}
for (const request of [() => http.getQuiet('api/rssStatus'), () => http.fileRenamed(['api/exportBackup'])]) {
    const pending = Promise.withResolvers<Response>()
    globalThis.fetch = () => pending.promise
    const old = request()
    const changed = getToken() + '-changed'
    setToken(changed)
    pending.resolve(response(403))
    await assert.rejects(() => old, ApiError)
    assert.equal(getToken(), changed)
    assert.equal(logouts, 0)
}
globalThis.fetch = async () => response(403)
await assert.rejects(() => http.getQuiet('api/rssStatus'), ApiError)
assert.equal(logouts, 1)
assert.equal(getToken(), '')
assert.deepEqual(messages, [])

const draft = {
    login: {username: 'qa', password: 'draft-secret'},
    configBackupDay: 5, downloadToolPassword: 'downloader-secret', downloadToolType: 'Aria2',
    downloadToolHost: 'https://mock.invalid/aria', proxy: true, proxyHost: 'localhost', proxyPort: 10000,
    notificationConfigList: [{mailPassword: 'mail-secret'}],
    downloadPluginParams: {param: 'plugin-secret'}, githubToken: 'gh-secret',
}
const requests: Array<{name: string, json: Record<string, any>}> = []
globalThis.fetch = async (url, options) => {
    requests.push({name: new URL(String(url)).pathname.split('/').pop()!, json: JSON.parse(String(options?.body))})
    return response(200)
}
await api.testProxy('https://example.invalid/', draft)
await api.trackersUpdate(draft)
await api.downloadLoginTest(draft)
assert.deepEqual(requests.map(r => r.name), ['testProxy', 'trackersUpdate', 'downloadLoginTest'])
for (const {name, json} of requests) {
    assert.ok(!('login' in json))
    assert.doesNotMatch(JSON.stringify(json), /draft-secret|mail-secret|gh-secret/)
    if (name === 'testProxy') {
        assert.deepEqual(json, {proxy: true, proxyHost: 'localhost', proxyPort: 10000})
    } else {
        assert.equal(json.downloadToolPassword, 'downloader-secret')
        assert.deepEqual(json.downloadPluginParams, draft.downloadPluginParams)
    }
}
for (const n of [0, -1, NaN, Infinity, undefined, 1.5, 2147483648]) {
    await assert.rejects(async () => api.setConfig({...draft, configBackupDay: n}), /备份保留天数/)
}
assert.equal(requests.length, 3)
assert.equal(aria2Issue(draft, {...draft}), '')
assert.ok(aria2Issue(draft, {...draft, downloadToolHost: 'https://different.invalid'}))
assert.ok(aria2Issue(draft, {...draft, downloadToolType: 'Transmission'}))
assert.equal(aria2Issue({downloadToolType: 'qBittorrent'}), '')
assert.equal(configIssue({maxFileNameBytes: 0}), '')
assert.ok(configIssue({maxFileNameBytes: -1}))
await api.setConfig(draft)
assert.equal(requests.length, 4)
assert.match(requests[3].json.login.password, /^[0-9a-f]{32}$/)
assert.equal(draft.login.password, 'draft-secret')
assert.equal(draft.notificationConfigList.length, 1)
setToken('asset-session')
let path = ''
globalThis.fetch = async (input, options) => {
    const url = new URL(String(input))
    assert.equal(url.origin,'https://mock.invalid')
    assert.ok(!url.searchParams.has('s') && !url.href.includes('asset-session'))
    assert.equal(new Headers(options?.headers).get('Authorization'), 'asset-session')
    path = url.pathname
    return new Response(new Blob(['cover'],{type:'image/png'}))
}
const signal = new AbortController().signal
await fetchPoster('https://example.invalid/show.webp?width=300',signal)
assert.equal(path, '/media/api/proxyImage')
await fetchCover('/config/files/show.webp',signal)
assert.equal(path, '/media/api/file')
await assert.rejects(fetchCover('https://other.invalid/cover.png',signal))
await assert.rejects(fetchPoster('https://user:password@other.invalid/a.png',signal))
await api.downloadLogs()
assert.equal(path, '/media/api/downloadLogs')
console.log('✓ 匿名探测、过期响应、凭据隔离、配置校验和 Aria2 主机保护')
