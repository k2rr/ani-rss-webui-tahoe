import assert from 'node:assert/strict'
import {ApiError, setErrorHandler, setUnauthorizedHandler, toApiFile} from './http.ts'
import {episodeLabel, episodeMatches, playDetail, preferredSubtitle, subtitleKind, subtitles} from './playDetail.ts'
import {externalPlayers} from './externalPlayers.ts'
import {mediaFileUrl} from './mediaRoute.ts'

const origin = 'https://fixture.invalid'
const session = 'private-fixture'
Object.assign(globalThis, {__LOCAL_APPLE__: true, __PRESET__: 'apple', location: new URL(origin + '/ani/index.html')})
Object.defineProperty(globalThis, 'localStorage', {value: {
    getItem: (key: string) => key === 'authorization' ? session : null,
    removeItem() {},
}})
const {buildPlayUrl, playQuery, isPlayerDeployed, handOffList, takeList} = await import('./player.ts')

const ani = {id: 'A', title: '春 & 冬', season: 2, url: 'https://rss.invalid/private-feed'}
const episode = {
    filename: '/番剧/春 & 冬/第 2 集 +.mkv', episode: 2, episodeTitle: '旅途',
    name: '[字幕组] 春 & 冬 S02E02.mkv', runtime: '24', aired: '2026-06-02',
    subtitles: [{url: '/字幕/2.cht.srt', name: '繁體'}, {url: '/字幕/2.chs.ASS', name: '简体'}, {}],
}
const detail = {ani, title: '春与冬', items: [episode], playerInstalled: false}
const messages: string[] = []
let unauthorized = false
setErrorHandler(m => messages.push(m))
setUnauthorizedHandler(() => { unauthorized = true })
const calls: [string, unknown][] = []
function mock(...responses: Response[]) {
    calls.length = 0
    globalThis.fetch = async (address, options) => {
        assert.equal(options?.method, 'POST')
        assert.equal(new Headers(options?.headers).get('Authorization'), session)
        calls.push([new URL(String(address)).pathname, JSON.parse(String(options?.body))])
        return responses.shift() ?? assert.fail('出现额外请求')
    }
}
const result = (code: number, data?: unknown) => Response.json({code, data, t: Date.now()})
mock(result(200, detail))
assert.deepEqual(await playDetail(ani), detail)
assert.deepEqual(calls, [['/ani/api/playDetail', {id: 'A'}]])
mock(result(200, {ani, items: []}))
assert.equal((await playDetail({url: ani.url})).items.length, 0)
assert.deepEqual(calls, [['/ani/api/playDetail', {url: ani.url}]])
for (const missing of [result(404), new Response('Not Found', {status: 404}), result(405)]) {
    mock(missing, result(200, [episode]))
    assert.deepEqual(await playDetail(ani), {ani, items: [episode]})
    assert.deepEqual(calls, [['/ani/api/playDetail', {id: 'A'}], ['/ani/api/playList', {url: ani.url}]])
}
mock(result(404), result(500))
await assert.rejects(playDetail(ani), (e: ApiError) => e.code === 500)
mock(result(404))
await assert.rejects(playDetail({id: 'A'}), (e: ApiError) => e.code === 404)
for (const response of [result(500), result(403), result(200, null), result(200, {items: {}}), result(200, {items: [{}]}),
    result(200, {ani: {id: 'B'}, items: []}), new Response('<html/>')]) {
    mock(response)
    await assert.rejects(playDetail(ani))
    assert.equal(calls.length, 1)
}
assert.equal(unauthorized, true)
assert.deepEqual(messages, [])

assert.equal(episodeLabel({episode: 0}), '第 0 集')
assert.equal(episodeLabel({episode: 12.5}), '第 12.5 集')
assert.equal(episodeLabel({}), '')
assert.equal(episodeMatches(episode, '第０２集 旅途 s02e02'), true)
assert.equal(episodeMatches({episode: 12}, '第 2 集'), false)
assert.equal(episodeMatches(episode, '不存在'), false)
assert.equal(subtitles(episode).length, 2)
assert.equal(preferredSubtitle(episode)?.name, '简体')
assert.equal(subtitleKind(episode.subtitles[0]), 'text')
assert.equal(subtitleKind(episode.subtitles[1]), 'ass')
assert.equal(subtitleKind({type: 'ASS'}), 'ass')

for (const path of ['/', '/ani/', '/ani/index.html']) {
    globalThis.location = new URL(origin + path)
    const base = new URL('.', globalThis.location)
    const endpoint = new URL('api/file', base).href
    const query = playQuery(detail, episode, preferredSubtitle(episode))
    assert.equal(query.title, '春与冬 S02E02 · 旅途')
    assert.equal(query.aniId, 'A')
    assert.equal(query.subkind, 'ass')
    assert.equal(query.sublabel, '简体')
    assert.ok(!JSON.stringify(query).includes(session))
    assert.ok(!JSON.stringify(query).includes(ani.url))
    assert.equal(query.src, mediaFileUrl(toApiFile(episode.filename), endpoint))
    assert.equal(mediaFileUrl(query.src, endpoint, session), toApiFile(episode.filename))
    const external = externalPlayers(mediaFileUrl(query.src, endpoint, session), episode.name,
        mediaFileUrl(query.suburl!, endpoint, session)).find(p => p.label === 'Infuse')!
    assert.equal(new URL(external.url).searchParams.get('url'), toApiFile(episode.filename))
    assert.equal(new URL(external.url).searchParams.get('sub'), toApiFile(episode.subtitles[1].url!))
    const iframe = new URL(buildPlayUrl({...query, url: toApiFile(episode.filename),
        suburl: toApiFile(episode.subtitles[1].url!), t: 45, size: 300}))
    assert.equal(iframe.origin + iframe.pathname, new URL('apple-player/play.html', base).href)
    assert.equal(iframe.searchParams.get('url'), query.src)
    assert.equal(iframe.searchParams.get('suburl'), query.suburl)
    assert.equal(iframe.searchParams.get('subkind'), 'ass')
    assert.equal(iframe.searchParams.get('t'), '45')
    assert.equal(iframe.searchParams.get('size'), '300')
    assert.ok(!iframe.href.includes(session))
    assert.equal(playQuery(detail, episode, {}).suburl, undefined)
    assert.equal(playQuery({...detail, ani: {...ani, ova: true}}, {...episode, episodeTitle: detail.title}).title, detail.title)
    handOffList(query.src, detail)
    assert.equal(takeList('other'), undefined)
    handOffList(query.src, detail)
    assert.equal(takeList(query.src), detail)
    assert.equal(takeList(query.src), undefined)
}

globalThis.fetch = async () => new Response('<html>应用首页</html>')
assert.equal(await isPlayerDeployed(), false)
globalThis.fetch = async () => new Response('const aniFileEndpoint = new URL()')
assert.equal(await isPlayerDeployed(), true)
console.log('✓ 播放详情、旧版回退、选集、外挂字幕、子路径及播放凭据隔离测试通过')
