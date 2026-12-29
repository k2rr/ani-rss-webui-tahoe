import assert from 'node:assert/strict'
import type {Ani} from './types'
import {inspectPaths} from './pathPreflight.ts'
import {deletionIssue} from '../src/components/ani/aniTasks.ts'
import {parseSubscriptions, replacementScope} from '../src/components/ani/importSubscriptions.ts'

const first: Ani = {
    title: '甲', season: 1, releaseDate: '2026-04-12', url: 'https://feeds.test/a',
    bgmUrl: 'https://bgm.tv/subject/1', id: 'a', match: ['1080P'],
}
const next = {...first, id: 'b', season: 2}
const list = [first, next]
assert.deepEqual(parseSubscriptions(JSON.stringify(list)), list)
assert.deepEqual(parseSubscriptions('\uFEFF' + JSON.stringify({aniList: [
    {...first, releaseDate: '2026/4/12', bgmUrl: first.bgmUrl + '?from=app#x'},
]})), [first])
for (const invalid of [null, [], {}, 'bad', {aniList: []}]) {
    assert.throws(() => parseSubscriptions(JSON.stringify(invalid)))
}
for (const invalid of [
    null, {}, {...first, title: '  '}, {...first, season: undefined}, {...first, season: -1},
    {...first, season: 1.5}, {...first, bgmUrl: 'https://bgm.tv/subject/x'}, {...first, title: 5},
    {...first, url: ''}, {...first, releaseDate: '2025-02-29'}, {...first, standbyRssList: [null]},
    {...first, standbyRssList: [{url: 'no'}]}, {...first, match: false},
]) assert.throws(() => parseSubscriptions(JSON.stringify([next, invalid])), /第 2 项/)
assert.throws(() => parseSubscriptions(JSON.stringify([first, next, {...first, id: 'other'}])), /同名同季/)
assert.throws(() => parseSubscriptions('[null,null]'), /第 1 项.*\n第 2 项/)

const current = {...next, id: 'existing'}
const plan = replacementScope(list, [current])
assert.deepEqual([...plan.affected], [1])
assert.throws(() => replacementScope(list, [current, next]), /不止一项/)
assert.equal(replacementScope(list, [{...current, currentEpisodeNumber: 6}]).signature, plan.signature)
for (const changed of [[], [current, first], [next], [{...current, match: []}]]) {
    assert.notEqual(replacementScope(list, changed).signature, plan.signature)
}

const paths = new Map([['a', '/anime/a'], ['b', '/anime/b']])
const reader = {
    async listAni() { return {total: list.length, weekList: [{items: structuredClone(list)}]} },
    async downloadPath(item: Ani) { return {downloadPath: paths.get(item.id!)!} },
}
const reviewed = await inspectPaths(reader, [first])
assert.equal(deletionIssue(await inspectPaths(reader, [first]), reviewed), '')
assert.equal(deletionIssue(await inspectPaths(reader, list)), '')
paths.set('a', '/anime/moved')
assert.match(deletionIssue(await inspectPaths(reader, [first]), reviewed), /变化/)
for (const overlap of ['/anime', '/anime/moved/', '/anime/moved/files']) {
    paths.set('b', overlap)
    // 既包括隐藏的订阅，也包括都已选中的条目。
    assert.match(deletionIssue(await inspectPaths(reader, [first])), /共用/)
    assert.match(deletionIssue(await inspectPaths(reader, list)), /共用/)
}
console.log('✓ 导入整批校验、同名同季替换范围、删除目录重叠和漂移保护')
