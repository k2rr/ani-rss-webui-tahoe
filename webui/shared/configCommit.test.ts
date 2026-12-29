import assert from 'node:assert/strict'
import {configChangeSet, staleSettings} from './configCommit.ts'
const start = {
    login: {username: 'test', password: ''}, tokenId: 'server', bgmToken: 'a', bgmRefreshToken: 'b',
    bgmTokenType: 'AUTO' as const, configBackupDay: 7, version: '4.1.7', downloadToolHost: 'x', customPluginSources: [],
}
const draft = {...start, configBackupDay: 15}
const renewed = {...start, bgmToken: 'renewed', bgmRefreshToken: 'new'}
assert.deepEqual(configChangeSet(draft, start), {login: start.login, configBackupDay: 15})
assert.equal(staleSettings(draft, start, renewed), false)
assert.equal(staleSettings(draft, start, {...renewed, downloadToolHost: 'y'}), true)
assert.equal(staleSettings(draft, start, {...renewed, login: {username: 'other'}}), true)
assert.equal(staleSettings(draft, start, {...renewed, customPluginSources:[1]} as typeof renewed), false)
const manual = {...draft, bgmTokenType:'INPUT' as const, bgmToken:'edited'}
assert.equal(staleSettings(manual, start, renewed), true)
assert.equal(configChangeSet(manual,start).bgmToken, 'edited')
assert.equal(configChangeSet({...manual,bgmToken:''},start).bgmToken, '')
assert.equal(configChangeSet({...manual,bgmTokenType:'AUTO'},start).bgmToken, undefined)
const compat = configChangeSet(draft,{...start,version:'4.0.6'})
assert.equal(compat.downloadToolHost, 'x')
assert.equal(compat.bgmRefreshToken, undefined)
assert.equal(compat.bgmToken, undefined)
assert.equal(start.bgmRefreshToken, 'b')
console.log('✓ 保存范围、跨窗口冲突、Bangumi 自动轮换和手动清除令牌')
