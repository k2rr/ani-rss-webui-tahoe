import assert from 'node:assert/strict'
import type {Ani, CollectionInfo, Item} from './types'
import {collectionIssue, collectionPath, collectionRequest, collectionSubgroup, currentCollection, reviewCollection, verifyCollection} from './collection.ts'
import {applyDownloadRule, sameCacheDirectory, selectedHashes} from './previewSelection.ts'
import {matchingResources} from '../src/presets/apple/preview.ts'

const ani: Ani = {
    id: 'subject', title: '测试', season: 1, offset: 0, bgmUrl: 'https://bgm.tv/subject/123?share=1',
    customDownloadPath: true, customDownloadPathTemplate: '/media/${title}', match: [], exclude: [],
}
const draft = {ani, torrent: btoa('d4:infod6:lengthi100e4:name6:01.mkvee')}
const rows: Item[] = [
    {title: '第一季/[甲] 测试 - 01.mkv', length: 100, reName: '测试 S01E01.mkv', episode: 1},
    {title: '字幕/测试 - 01.chs.ass', length: 10, reName: '测试 S01E01.chs.ass', episode: 1},
    {title: '第二集.mkv', length: 101, reName: '测试 S01E01.5.mkv', episode: 1.5},
]
const folder = '/media/测试'
let reads = 0
const api = {
    async downloadPath(input: Ani) {
        reads++
        assert.equal(input.bgmUrl, 'https://bgm.tv/subject/123')
        assert.equal(input.customDownloadPathTemplate, '/media/${title}')
        return {downloadPath: folder}
    },
    async previewCollection(input: CollectionInfo) {
        assert.equal(input.ani?.customDownloadPathTemplate, folder)
        return rows
    },
}
const review = await reviewCollection(api, draft)
assert.equal(review.items.length, 3)
assert.equal(review.episodes, 2)
assert.equal(review.issue, '')
assert.ok(currentCollection(draft, review))
const payload = await verifyCollection(api, draft, review)
assert.equal(reads, 2)
assert.equal(payload.ani.customDownloadPathTemplate, folder)
assert.equal(draft.ani.customDownloadPathTemplate, '/media/${title}')
assert.equal(collectionSubgroup(rows), '甲')
assert.equal(collectionSubgroup([{title: '[乙] 文件夹/[甲] A.mkv'}]), '乙')
assert.equal(collectionSubgroup([{title: 'A\\[甲] A.mkv'}]), '甲')

for (const change of [
    {title: '已修改'}, {customDownloadPathTemplate: '/新目录'}, {customRenameTemplate: '新模板'}, {season: 2}, {offset: 1},
    {match: ['1080']}, {exclude: ['无字幕']}, {customEpisode: true}, {globalExclude: true}, {subgroup: '乙'},
]) {
    const changed = {...draft, ani: {...ani, ...change}}
    assert.equal(currentCollection(changed, review), false)
    await assert.rejects(verifyCollection(api, changed, review), /有变化/)
}
await assert.rejects(verifyCollection(api, {...draft, torrent: 'B'}, review), /有变化/)
assert.equal(reads, 2)

const empty = await reviewCollection({...api, previewCollection: async () => []}, draft)
await assert.rejects(verifyCollection(api, draft, empty), /没有匹配/)
await assert.rejects(reviewCollection({...api, previewCollection: async () => { throw Error('断网') }}, draft), /断网/)
await assert.rejects(reviewCollection({...api, previewCollection: async () => null as unknown as Item[]}, draft), /文件列表/)
await assert.rejects(verifyCollection({...api, previewCollection: async () => rows.slice(0, 2)}, draft, review), /有变化/)
await assert.rejects(verifyCollection({...api, previewCollection: async () => []}, draft, review), /没有匹配/)
await assert.rejects(verifyCollection({
    downloadPath: async () => ({downloadPath: '/修改后'}),
    previewCollection: async () => rows,
}, draft, review), /有变化/)
let active = true
await assert.rejects(verifyCollection({
    downloadPath: async () => { active = false; return {downloadPath: folder} },
    previewCollection: async () => assert.fail('关闭后不应继续预览'),
}, draft, review, () => active), /停止/)
assert.match(collectionIssue([rows[0], {...rows[1], reName: rows[0].reName}]), /多个文件/)
assert.match(collectionIssue([rows[0], {...rows[0], title: '其它目录/[甲] 测试 - 01.mkv', reName: '其他.mkv'}]), /同名/)
assert.match(collectionIssue([{title: '文件', reName: '${title}.mkv'}]), /未解析/)
for (const path of ['', '   ', '/a/\n', '/a/${title']) assert.throws(() => collectionPath(path), /未解析/)
for (const issue of [
    {title: '一\n二'}, {season: -1}, {offset: 1.5}, {customEpisode: true, customEpisodeStr: ' '},
    {customEpisode: true, customEpisodeStr: '(1)', customEpisodeGroupIndex: -1},
]) await assert.rejects(collectionRequest({...draft, ani: {...ani, ...issue}}, async () => assert.fail('无效合集不能解析路径')))

assert.ok(sameCacheDirectory(ani, {...ani, match: ['新匹配']}))
for (const moved of [{id: 'other'}, {title: '新名称'}, {season: 2}, {ova: true}]) {
    assert.equal(sameCacheDirectory(ani, {...ani, ...moved}), false)
}
assert.equal(sameCacheDirectory(ani, undefined), false)
const cache = {hasDownloaded: true, torrentPath: '/cache/a.torrent', infoHash: 'a'}
const pending = {...cache, cacheRequested: true}
assert.deepEqual(selectedHashes([cache, cache, {...cache, infoHash: 'x,y'}, {hasDownloaded: true, infoHash: 'b'},
    {...cache, local: false, infoHash: 'c'}]), ['a'])
assert.deepEqual(selectedHashes([pending]), [])
for (const filter of ['missing', 'local'] as const) assert.deepEqual(matchingResources([pending], filter, ''), [])
assert.equal(matchingResources([pending], 'all', '').length, 1)
assert.deepEqual(applyDownloadRule({notDownload: [3, 1]}, [1, 1, 1.5], true), [1, 1.5, 3])
assert.deepEqual(applyDownloadRule({notDownload: [3, 1, 1.5]}, [1, 1, 1.5], false), [3])

console.log('✓ 合集路径、文件与集数核对、提交前复查、过期结果及预览缓存范围测试通过')
