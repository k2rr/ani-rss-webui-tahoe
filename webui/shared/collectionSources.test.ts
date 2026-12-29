import assert from 'node:assert/strict'
import {reviewCollection, verifyCollection} from './collection.ts'
import {sourceKey, torrentConflicts} from './collectionSources.ts'
import type {CollectionSource} from './collectionSources.ts'
import type {Item} from './types'

type Encodable = string | number | Buffer | Encodable[] | {[key: string]: Encodable}
function encode(value: Encodable): Buffer {
    if (typeof value === 'number') return Buffer.from('i' + value + 'e')
    if (typeof value === 'string' || Buffer.isBuffer(value)) {
        const data = Buffer.from(value)
        return Buffer.concat([Buffer.from(data.length + ':'), data])
    }
    const list = Array.isArray(value)
    const entries = list ? value : Object.keys(value).sort().flatMap(k => [k, value[k]])
    return Buffer.concat([Buffer.from(list ? 'l' : 'd'), ...entries.map(encode), Buffer.from('e')])
}
const torrent = (info: Encodable) => encode({info, comment: 'ignored', 'piece layers': {binary: Buffer.alloc(1000, 0xff)}}).toString('base64')
const main = {path: ['Main', '01.mkv'], length: 100}
const special = {path: ['SPs', '01.mkv'], length: 100}
const another = {path: ['Main', '02.mkv'], length: 100}
const fileTree = {
    SPs: {'01.mkv': {'': {length: 100}}},
    Main: {'01.mkv': {'': {length: 100}}, '02.mkv': {'': {length: 100}}},
}
const v1 = {files: [special, main, another], name: '测试', pieces: Buffer.alloc(20, 0xff)}
const v2 = {'file tree': fileTree, 'meta version': 2, name: '测试'}
const good = torrent({...v1, files: [{...special, length: 101}, main, another]})
const bad = torrent(v1)
const selected = {title: 'Main/01.mkv', length: 100, episode: 1, reName: 'S01E01.mkv'}
const other = {...selected, title: 'Main/02.mkv', episode: 2, reName: 'S01E02.mkv'}
const ani = {title: '测试', bgmUrl: 'https://bgm.tv/subject/123', exclude: ['^SPs/'], match: ['^Main/']}
const ambiguous = /01\.mkv.*同名且大小相同/
function reader(items: Item[], conflicts?: CollectionSource[]) {
    return {
        downloadPath: async () => ({downloadPath: '/media/测试'}),
        previewCollection: async () => items,
        ambiguousFiles: () => conflicts,
    }
}

for (const source of [bad, torrent({...v1, files: [main, special, another]}), torrent(v2), torrent({...v1, ...v2})]) {
    const draft = {ani, torrent: source}
    assert.deepEqual(torrentConflicts(source), new Set([sourceKey('01.mkv', 100)]))
    // 排除目录后宿主只显示 Main，实际 qB 列表中仍有同名同大小的 SPs。
    for (const hint of [undefined, [], [{name: '01.mkv', length: 100}]]) {
        const api = reader([selected], hint)
        const review = await reviewCollection(api, draft)
        assert.match(review.issue, ambiguous)
        assert.doesNotMatch(review.issue, /按目录筛选|\.torrent/)
        await assert.rejects(verifyCollection(api, draft, review), ambiguous)
        await assert.rejects(verifyCollection(api, draft, {...review, issue: ''}), ambiguous)
    }
    // 只有实际命中的冲突才应拦截。排除整个冲突组后其他剧集仍可提交。
    const api = reader([other], [{name: '01.mkv', length: 100}])
    const safe = await reviewCollection(api, draft)
    assert.equal(safe.issue, '')
    assert.equal((await verifyCollection(api, draft, safe)).torrent, source)
    await assert.rejects(verifyCollection(reader([selected]), draft, safe), ambiguous)
}
const draft = {ani, torrent: good}
const ok = await reviewCollection(reader([selected]), draft)
assert.equal(ok.issue, '')
assert.equal((await verifyCollection(reader([selected]), draft, ok)).torrent, good)
// qB 规范化路径后才产生的冲突也要在最后一刻拦截。
await assert.rejects(verifyCollection(reader([selected], [{name: '01.mkv', length: 100}]), draft, ok), ambiguous)
assert.equal(torrentConflicts(torrent({name: '单集.mkv', length: 100})).size, 0)
assert.equal(torrentConflicts(torrent({files: [main, {...special, path: ['SPs', '01.MKV']}]})).size, 0)
assert.equal(torrentConflicts(torrent({files: [{...main, 'path.utf-8': main.path}]})).size, 0)
const alias = {...special, path: ['SPs', 'alt.mkv'], 'path.utf-8': ['SPs', '01.mkv']}
assert.deepEqual(torrentConflicts(torrent({files: [alias, main]})), new Set([sourceKey('01.mkv', 100)]))
const size = 4_300_000_000
const unicode = torrent({files: [{path: ['SPs\\预告.简.ass'], length: size}, {path: ['字幕', '预告.简.ass'], length: size}]})
assert.deepEqual(torrentConflicts(unicode), new Set([sourceKey('预告.简.ass', size)]))
for (const broken of ['#', btoa('de'), btoa('d4:infode4:infodee'), btoa('d4:infod4:name30:01.mkv'),
    torrent({files: []}), torrent({files: [{path: [], length: 3}]}), torrent({files: [{path: ['01.mkv']}]}),
    torrent({name: 'a', length: -1}), torrent({name: 'a', length: Number.MAX_SAFE_INTEGER + 1}),
    btoa('d4:infod4:junk' + 'l'.repeat(200) + 'e'.repeat(202))]) {
    assert.throws(() => torrentConflicts(broken), /完整文件清单/)
}
console.log('✓ 合集完整清单、目录排除、同名同大小、大小差异、反向顺序、v2 与混合种子及提交复核')
