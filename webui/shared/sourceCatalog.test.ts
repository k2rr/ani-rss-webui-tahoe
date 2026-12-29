import assert from 'node:assert/strict'
import {
    catalogConflict, normRss, sameSubject, sourceConflict, sourceTime, sourceType, subjectId, uniqueVersions,
} from '../src/components/ani/sourceCatalog.ts'

assert.equal(sourceType('anibt'), 'ani-bt')
assert.equal(sourceType('garden'), 'anime-garden')
assert.equal(sourceType('mikan'), 'mikan')
const bgm = 'https://bgm.tv/subject/427'
const first = {url: 'https://Mikan.test/RSS/Bangumi?bangumiId=12&subgroupid=33', bgmUrl: bgm + '/?from=share'}
const same = {url: 'https://mikan.test/RSS/Bangumi/?subgroupid=33&bangumiId=12#info'}
const other = {url: 'https://mikan.test/RSS/Bangumi?bangumiId=22&subgroupid=33'}
const garden = {url: 'https://garden.test/feed.xml?subject=427&fansub=Team%20A'}
const aniBT = {url: 'https://bt.test/rss/anime.xml?bgmId=427&groupSlug=anime'}
assert.equal(subjectId(first.bgmUrl), '427')
assert.equal(subjectId('https://bgm.tv/subject/no-id'), '')
assert.equal(normRss(first.url), normRss(same.url))
assert.notEqual(normRss(first.url), normRss(first.url.toLowerCase()))
assert.notEqual(normRss(garden.url), normRss(garden.url.toLowerCase()))
assert.equal(sameSubject(first, garden), true)
assert.equal(sameSubject(first, same), true)
assert.equal(sameSubject(first, other), false)
assert.equal(sameSubject(first, {url: 'https://rss.test/a'}), false)
assert.equal(sourceConflict(first, [garden, aniBT]), '')
assert.match(sourceConflict(first, [first, same]), /重复/)
assert.match(sourceConflict(first, [other]), /编号/)
assert.match(sourceConflict(first, [{...garden, bgmUrl: 'https://bgm.tv/subject/12'}]), /编号/)
assert.match(sourceConflict({}, [garden, {url: aniBT.url.replace('427', '123')}]), /编号/)
assert.match(sourceConflict({}, [{url: ''}]), /地址/)
const item = {key: 'https://mikan.test/Home/Bangumi/12', bgmUrl: bgm}
assert.equal(catalogConflict('mikan', item, first), '')
assert.match(catalogConflict('mikan', item, other), /编号/)
assert.equal(catalogConflict('anibt', {key: '427'}, aniBT), '')
assert.match(catalogConflict('garden', {key: '12'}, garden), /编号/)
const version = [{label: '简体', regex: 'CHS|简'}, {label: '1080P', regex: '1080'}]
assert.deepEqual(uniqueVersions([[], version, version, [{}], [{regex: ''}]]), [version])
assert.equal(sourceTime('1700000000'), 1700000000000)
assert.equal(sourceTime(1700000000000), 1700000000000)
assert.equal(sourceTime('2023-11-14T22:13:20Z'), 1700000000000)
assert.equal(sourceTime('0'), 0)
assert.equal(sourceTime('未提供'), 0)
console.log('来源类型、RSS 去重、跨番保护、版本和时间检查通过')
