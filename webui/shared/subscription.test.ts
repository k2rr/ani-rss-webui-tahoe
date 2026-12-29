import assert from 'node:assert/strict'
import type {Ani, RssToAniDTO} from './types'
import {additionConflict, canResolveMikan, resolveSubscription, subscriptionIssue, validFeedAddress} from './subscription.ts'
import {checkedSubscriptions, inspectPaths, pathsOverlap, readSubscriptions, subscriptionSignature} from './pathPreflight.ts'
import {parseSubscriptions} from '../src/components/ani/importSubscriptions.ts'

const feed = 'https://mikan.test/RSS/Bangumi?bangumiId=12&subgroupid=7'
const bgmUrl = 'https://bgm.tv/subject/345'
const base: Ani = {
    id: 'draft', type: 'mikan', title: '测试', season: 1, releaseDate: '2026-04', url: feed,
    match: ['{{甲}}:1080'], subgroup: '甲', standbyRssList: [{url: 'http://nas/second', label: '乙', offset: -1}],
}

{
    const rule = {...base, bgmUrl, customEpisode: true, customEpisodeStr: '(01)', customEpisodeGroupIndex: 1}
    for (const invalid of [{customEpisodeStr: ' '}, {customEpisodeGroupIndex: -1}, {customEpisodeGroupIndex: 1.5},
        {customEpisodeGroupIndex: undefined}, {customEpisodeGroupIndex: 2147483648}]) {
        const entry = {...rule, ...invalid}
        assert.ok(subscriptionIssue(entry)?.field.startsWith('customEpisode'))
        assert.throws(() => parseSubscriptions(JSON.stringify([entry])), /集数/)
    }
    assert.equal(subscriptionIssue({...rule, customEpisodeGroupIndex: 0}), undefined)
    assert.equal(subscriptionIssue({...rule, ova: true, customEpisodeStr: ''}), undefined)
    assert.equal(parseSubscriptions(JSON.stringify([rule])).length, 1)
    const calls: RssToAniDTO[] = []
    const reader = {rssToAni: async (dto: RssToAniDTO) => {
        calls.push(dto)
        return {id: 'other', title: '另一个标题', bgmUrl: bgmUrl + '?ref=test', match: [], subgroup: '乙'}
    }}
    assert.equal(subscriptionIssue(base)?.field, 'bgm')
    assert.ok(canResolveMikan(base))
    const original = structuredClone(base)
    assert.deepEqual(await resolveSubscription(reader, base), {...base, bgmUrl})
    assert.deepEqual(base, original)
    assert.deepEqual(calls, [{type: 'mikan', url: feed}])
    assert.equal((await resolveSubscription(reader, {...base, bgmUrl: bgmUrl + '#abc'})).bgmUrl, bgmUrl)
    for (const invalid of [
        {bgmUrl: 'https://bgm.tv/subject/a'}, {type: 'other'}, {url: 'http://mikan.test/feed'},
        {url: feed + '&bangumiId=23'}, {releaseDate: '2025-02-29'}, {url: 'https://'},
        {season: -1}, {totalEpisodeNumber: 1.1}, {offset: 2 ** 31}, {standbyRssList: [{url: feed, offset: 1.5}]},
    ]) await assert.rejects(resolveSubscription(reader, {...base, ...invalid}))
    assert.equal(calls.length, 1)
    await assert.rejects(resolveSubscription({rssToAni: async () => ({bgmUrl: feed})}, base), /Bangumi/)
    assert.equal(validFeedAddress('https://mikan.test/\nfeed'), false)
}

{
    const existing = {...base, title: '已有'}
    const sameTitle = {...base, id: 'other'}
    assert.equal(additionConflict([{...sameTitle, season: 2}], base).kind, 'new')
    assert.equal(additionConflict([base], base).kind, 'existing')
    assert.equal(additionConflict([existing], base).kind, 'existing')
    assert.equal(additionConflict([sameTitle], base).kind, 'replace')
    assert.throws(() => additionConflict([existing, sameTitle], base), /多个订阅/)
    assert.throws(() => additionConflict([sameTitle, {...sameTitle, id: 'third'}], base), /多个订阅/)
    assert.throws(() => additionConflict([], {...base, id: ''}), /ID/)
    assert.equal(subscriptionSignature(base), subscriptionSignature({...base, sort: 9, lastDownloadTime: 8, currentEpisodeNumber: 12}))
    assert.notEqual(subscriptionSignature(base), subscriptionSignature({...base, notDownload: [1, 2]}))
}

{
    const source = {...base, bgmUrl, customDownloadPathTemplate: '/video/season1'}
    const destination = {...source, customDownloadPathTemplate: '/new/season1'}
    const library = [source, ...['/video/season10', '/video/season1/extras/', '/new', '/new/season1'].map((path, i) =>
        ({...base, id: String(i), customDownloadPathTemplate: path}))]
    let inflight = 0, peak = 0
    const reader = {
        async listAni() { return {total: library.length, weekList: [{items: structuredClone(library)}]} },
        async downloadPath(a: Ani) {
            inflight++
            peak = Math.max(peak, inflight)
            await Promise.resolve()
            inflight--
            return {downloadPath: a.customDownloadPathTemplate!}
        },
    }
    const progress: number[] = []
    const result = await inspectPaths(reader, [source], {destination, progress: n => progress.push(n)})
    assert.equal(result.selected[0].path, '/video/season1')
    assert.equal(result.destination, '/new/season1')
    assert.deepEqual(result.conflicts.map(row => row.item.id), ['1', '2', '3'])
    assert.equal(peak, 3)
    assert.deepEqual(progress, [0, 1, 2, 3, 4, 5, 6])
    assert.equal((await inspectPaths(reader, [source], {destination})).signature, result.signature)
    library[1].customDownloadPathTemplate = '/video/season1'
    assert.notEqual((await inspectPaths(reader, [source], {destination})).signature, result.signature)
    assert.ok(pathsOverlap('D:/TV', 'd:/tv/Season 01'))
    assert.ok(!pathsOverlap('/anime/TV', '/anime/TV2'))
    assert.ok(!pathsOverlap('/anime/TV', '/anime/tv'))
    for (const path of ['/', '', 'D:/', '../video', '/a/../video', '/a/${title}', '//server/share', 'video/season1']) {
        await assert.rejects(inspectPaths(reader, [source], {destination: {...destination, customDownloadPathTemplate: path}}), /目录/)
    }
    await assert.rejects(checkedSubscriptions(reader, [destination]), /被修改/)
    await assert.rejects(readSubscriptions({listAni: async () => ({weekList: [{items: [source, source]}]})}), /完整/)
    await assert.rejects(readSubscriptions({listAni: async () => ({total: 1, weekList: []})}), /完整/)
    let round = 0
    await assert.rejects(inspectPaths({...reader, listAni: async () => {
        const items = round++ ? [...library, {...source, id: 'new'}] : library
        return {weekList: [{items}], total: items.length}
    }}, [source]), /订阅列表已变化/)
    let active = true
    await assert.rejects(inspectPaths(reader, [source], {active: () => active, progress: () => { active = false }}), /停止/)
}

console.log('✓ Mikan 地址补全、草稿校验、重复订阅与移动目录范围检查通过')
