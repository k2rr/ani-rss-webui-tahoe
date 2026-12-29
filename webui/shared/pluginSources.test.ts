// node --experimental-strip-types shared/pluginSources.test.ts
import assert from 'node:assert/strict'
import {ApiError, setErrorHandler, setUnauthorizedHandler} from './http.ts'
import {
    confirmedMarketItems, getPluginSources, pluginHomepage, pluginSourceLabel, savePluginSources,
    sourceHost, sourceSnapshot, unsupportedPluginApi, validateSource,
} from './pluginSources.ts'

const official = {name: '官方源', url: 'https://official.example/plugins.json', enabled: true}
const first = {name: '社区', url: 'https://user:pass@a.example:8080/key/items?token=private#part', enabled: true}
const second = {name: '备用', url: 'http://b.example/Source', enabled: false}
const list = {official, custom: [first, second]}
assert.equal(sourceSnapshot(list), sourceSnapshot(structuredClone(list)))
for (const custom of [[second, first], [first], [{...first, enabled: false}, second],
    [{...first, url: first.url + 'b'}, second], [first, {...second, name: '新名称'}]]) {
    assert.notEqual(sourceSnapshot(list), sourceSnapshot({official, custom}))
}
assert.notEqual(sourceSnapshot(list), sourceSnapshot({...list, official: {...official, url: 'https://new.example/'}}))
const chosen = {id: 'a', owner: 'first', version: '1.0.0', installedVersion: '0.9.0', filename: 'a.jar', name: 'A'}
const unrelated = {...chosen, filename: 'b.jar'}
assert.deepEqual(confirmedMarketItems([chosen], [unrelated, {...chosen}]), [chosen])
for (const change of [{thirdParty:true}, {sourceName:'new'}, {owner:'next'}, {version:'1.0.1'}, {installedVersion:'0.9.1'}]) {
    assert.equal(confirmedMarketItems([chosen], [{...chosen, ...change}]), null)
}
assert.equal(confirmedMarketItems([chosen], [chosen, chosen]), null)
assert.equal(confirmedMarketItems([chosen,chosen], [chosen]), null)
assert.equal(confirmedMarketItems([chosen], [unrelated]), null)

assert.equal(sourceHost(first.url), 'a.example:8080')
assert.equal(sourceHost('not a URL private'), '地址无效')
assert.equal(sourceHost('http://[::1]:8090/path'), '[::1]:8090')
assert.equal(validateSource(first, list, 0), undefined)
assert.equal(validateSource({...first, name: ' '.repeat(3)}, list, 0)?.field, 'name')
assert.equal(validateSource({...first, name: '源'.repeat(33)}, list, 0)?.field, 'name')
for (const url of ['https:foo', 'https:///', 'http://', 'http://a b', 'file:///tmp/x', '//x', 'ftp://f', 'https://bad:xxx']) {
    assert.equal(validateSource({...first, url}, list, 0)?.field, 'url')
}
assert.match(validateSource({...first, url: ' ' + official.url.toUpperCase()}, list)?.message || '', /官方/)
assert.match(validateSource({...first, url: second.url.toLowerCase()}, list)?.message || '', /已存在/)
assert.equal(validateSource({...second, name: '源'.repeat(32), url: ' http://localhost:8000/a?q=1 '}, list), undefined)
assert.equal(pluginSourceLabel({sourceName: '社区', thirdParty: true}), '第三方 · 社区')
assert.equal(pluginSourceLabel({sourceName: '官方源', thirdParty: true}), '第三方 · 官方源')
assert.equal(pluginSourceLabel({installed: true, owner: 'old'}), '')
assert.equal(pluginSourceLabel({installed: true}), '本地安装')
assert.equal(pluginHomepage({homepage: 'javascript:alert(1)'}), '')
assert.equal(pluginHomepage({homepage: first.url}), '')
assert.equal(pluginHomepage({owner: 'org', repo: 'project', homepage: 'data:text/html,x'}), 'https://github.com/org/project')
assert.equal(pluginHomepage({owner: 'org', repo: '../other'}), '')

let loggedOut = false
const errors: string[] = []
setErrorHandler(message => errors.push(message))
setUnauthorizedHandler(() => { loggedOut = true })
Object.defineProperty(globalThis, 'location', {value: new URL('https://host.example/ani/index.html')})
Object.defineProperty(globalThis, 'localStorage', {value: {getItem: () => 'test-token', removeItem: () => {}}})

const calls: {url: string, body: unknown}[] = []
let reply: unknown = list
let code = 200
let status = 200
globalThis.fetch = async (input, init) => {
    assert.equal(init?.method, 'POST')
    assert.equal(new Headers(init?.headers).get('Authorization'), 'test-token')
    calls.push({url: String(input), body: init?.body ? JSON.parse(String(init.body)) : null})
    if (status !== 200) return new Response('Not Found', {status})
    return Response.json({code, data: reply, message: '请求失败 ' + first.url, t: Date.now()})
}
assert.deepEqual(await getPluginSources(), list)
assert.deepEqual(calls[0], {url: 'https://host.example/ani/api/plugins/sources', body: null})
for (const custom of [null, undefined]) {
    reply = {official, custom}
    assert.deepEqual(await getPluginSources(), {official, custom: []})
}
for (const invalid of [null, {}, {official, custom: 'bad'}, {official, custom: [null]}]) {
    reply = invalid
    await assert.rejects(getPluginSources)
}

reply = [second, first]
const extra = {...first, name: ' 社区 ', url: ' ' + first.url + ' ', uiOnly: 2}
assert.deepEqual(await savePluginSources({official, custom: [second, extra]}), [second, first])
assert.deepEqual(calls.at(-1), {url: 'https://host.example/ani/api/plugins/sources/save', body: [second, first]})
const before = calls.length
await assert.rejects(() => savePluginSources({official, custom: [first, first]}))
await assert.rejects(() => savePluginSources({official, custom: [official]}))
assert.equal(calls.length, before)
reply = []
await savePluginSources({official, custom: []})
assert.deepEqual(calls.at(-1)?.body, [])
await assert.rejects(() => savePluginSources(list))
status = 404
await assert.rejects(getPluginSources, unsupportedPluginApi)
status = 200
for (code of [404, 405]) await assert.rejects(getPluginSources, unsupportedPluginApi)
for (code of [500, 403]) {
    await assert.rejects(() => savePluginSources(list),
        e => e instanceof ApiError && e.code === code && !e.message.includes('private') && !unsupportedPluginApi(e))
}
assert.equal(loggedOut, true)
assert.deepEqual(errors, [])
console.log('插件源校验、列表顺序、独立保存、敏感地址和旧服务兼容检查通过')
