import assert from 'node:assert/strict'
import {APP_FILENAME, APP_ID, APP_TAGLINE, buildMarker, conflictingPlugin, distribution, ownPlugin, storeEntry} from './appProfile.ts'
import {authorizeBgm, callbackUri, callbackFields, recoverBgm, validRedirect} from './bgmOAuth.ts'
const local = distribution({ANI_RSS_CHANNEL: 'acceptance'})!
assert.equal(local.filename, 'ani-rss-webui-appui.jar')
assert.equal(local.id, 'ani-rss-webui-appui')
assert.equal(local.owner, '')
assert.throws(() => storeEntry(local))
const base = {ANI_RSS_CHANNEL: 'store', ANI_RSS_RELEASE_VERSION: '1.0.0'}
for (const name of ['', 'owner/repo', 'zzzwannasleep/ASSP', '../repo', 'editor/../a', 'A/B.git', 'https://github.com/a/b']) {
    assert.throws(() => distribution({...base, ANI_RSS_REPOSITORY: name}))
}
const release = distribution({...base, ANI_RSS_REPOSITORY: 'fixture-only/ui-test'})!
assert.equal(APP_ID, 'ani-rss-plugin-webui-tahoe')
assert.equal(APP_FILENAME, 'ani-rss-plugin-webui-tahoe.jar')
assert.equal(storeEntry(release).filename, APP_FILENAME)
assert.equal(release.filename, release.id + '.jar')
assert.equal(local.name, 'Tahoe WebUI')
assert.equal(storeEntry(release).name, local.name)
assert.equal(storeEntry(release).description, local.description)
assert.ok(local.description.startsWith(APP_TAGLINE) && local.description.length > APP_TAGLINE.length)
assert.match(local.description, /ANI-RSS.*macOS/)
assert.doesNotMatch(local.description, /玻璃|Liquid Glass|[\r\n]/)
assert.ok(ownPlugin(local, {...local, name: 'Apple WebUI', installed: true}))
assert.notEqual(buildMarker(local), buildMarker(release))
assert.equal(release.id, APP_ID)
assert.ok(ownPlugin(release, {...release, installed: true}))
assert.ok(!conflictingPlugin(null, release))
assert.ok(!conflictingPlugin(local, local))
assert.ok(!conflictingPlugin(release, {...release, owner: release.owner.toUpperCase()}))
assert.ok(!conflictingPlugin(release, {type: 'notification', filename: 'other.jar'}))
assert.ok(!conflictingPlugin(local, release))
assert.ok(!conflictingPlugin(release, local))
assert.ok(!ownPlugin(release, {...local, installed: true}))
assert.ok(!ownPlugin(local, {...release, installed: true}))
assert.ok(conflictingPlugin(release, {...local, filename: APP_FILENAME}))
assert.ok(conflictingPlugin(release, {...release, owner:'wrong'}))
assert.ok(conflictingPlugin(release, {filename:APP_FILENAME.toUpperCase()}))
assert.ok(conflictingPlugin(release, {id:APP_ID, filename:'other.jar'}))
for (const patch of [{id:'ani-rss-plugin-webui-apple'}, {filename:'ani-rss-plugin-webui-apple-local.jar'},
    {type:'download'}, {installed:false}, {owner:'another'}, {repo:'different'}]) {
    assert.equal(ownPlugin(release, {...release, installed: true, ...patch}), false)
}
assert.throws(() => distribution({...base, ANI_RSS_REPOSITORY: 'fixture-only/ui-test', ANI_RSS_RELEASE_VERSION: '1.0.5+local.3'}))
assert.ok(!('channel' in storeEntry(release)))
const url = 'https://lab.invalid/ani/'
const redirect = callbackUri(url)
assert.ok(validRedirect(url, redirect))
assert.ok(!validRedirect(url, 'https://different.invalid/ani/bgm-oauth-callback'))
const cache = new Map<string,string>()
const storage = {getItem:(k: string)=>cache.get(k)??null,setItem:(k: string,v: string)=>cache.set(k,v), removeItem:(k: string)=>cache.delete(k)}
for (const path of [redirect, url+'index.html', url]) {
    const link = new URL(authorizeBgm(url, 'mock-app', path, storage))
    assert.equal(link.origin, 'https://bgm.tv')
    assert.equal(link.searchParams.get('redirect_uri'), path)
    const state = link.searchParams.get('state')!
    assert.ok(state.length > 30)
    const suffix = 'code=a%2Bb%26c&state=' + state
    const href = path === redirect ? path+'?'+suffix : path+'#/bgm-callback?'+suffix
    assert.deepEqual(callbackFields(href).code, ['a+b&c'])
    assert.ok(!recoverBgm(url, href.replace(state, 'wrong'), storage).code)
    assert.ok(!recoverBgm(url, href+'&code=another', storage).code)
    assert.equal(recoverBgm(url, href, storage).code, 'a+b&c')
    assert.ok(!recoverBgm(url, href, storage).code)
}
assert.deepEqual(callbackFields(url+'?code=outer#/bgm-callback').code, ['outer'])
console.log('✓ 发行身份隔离、版本限制、授权回调路径、一次性状态和子路径')
