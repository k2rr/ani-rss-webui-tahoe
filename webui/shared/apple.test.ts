import assert from 'node:assert/strict'
import {readFileSync, readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {instanceFromPing} from './ping.ts'
import {applyDefaults, chooseChannel, chooseTool, loadedPlugins, pluginFields, supportsChannel} from './pluginFields.ts'
import type {Config, NotificationConfig} from './types'
import {collectionRequest} from './collection.ts'
import {cachedHashes, releaseInput, subjectAddress, subscriptionIssue, subscriptionPayload, validFeedAddress} from './subscription.ts'
import {mediaFileUrl} from './mediaRoute.ts'
import {splitHeading} from '../src/presets/apple/headings.ts'
import {calendarMonth, followingMonths, monthLabel} from '../src/presets/apple/libraryCalendar.ts'
import {episodeNumber, fitText, localResource, matchingResources, mediaFormat, releaseDate} from '../src/presets/apple/preview.ts'
import {groupPicked} from '../src/components/ani/batch.ts'
import {LOCAL_PLAYER_DIR} from '../src/presets/ids.ts'
import {localPlayer} from '../tools/local-player.mjs'

// 最近十二个自然月，包括当月。跨年、闰日、空日期、未来月份与停用条目分别覆盖。
{
    const anchor = calendarMonth(new Date(2025, 0, 31, 23, 30))
    const row = (releaseDate: string, cover?: string, enable = true) => ({releaseDate, cover, enable})
    const fixture = [
        row('2024-01-31', 'outside'), row('2024-02-29', 'leap'), row('2024-02-30', 'invalid'),
        row('2024-12-10'), row('2025-01-18', 'first'), row('2025-01-01', 'second'),
        row('2025-01-05', 'off', false), row('2025-02-01', 'future'), row('2024-05', 'skip', false),
        row('', 'empty'), row('2025', 'unknown'), row('2024-00', 'bad'), row('2024-11', '   '),
    ]
    const result = followingMonths(fixture, anchor, [], () => 0.99)
    assert.deepEqual(result.map(({key, count, cover}) => [key, count, cover]), [
        ['2025-01', 2, 'second'], ['2024-12', 1, undefined], ['2024-11', 1, undefined], ['2024-02', 1, 'leap'],
    ])
    assert.equal(result[0].label, '2025年1月')
    assert.equal(monthLabel('2024-12'), '2024年12月')
    assert.equal(monthLabel('2026-00'), '2026-00')
    assert.equal(monthLabel('2025'), '2025')
    assert.equal(monthLabel(''), '')
    assert.equal(followingMonths(fixture, anchor, [], () => 0)[0].cover, 'first')
    assert.deepEqual(followingMonths(fixture.slice().reverse(), anchor, result, () => 0), result)
    fixture[5].enable = false
    assert.equal(followingMonths(fixture, anchor, result)[0].cover, 'first')
    assert.deepEqual(followingMonths(fixture, anchor + 1).map(g => g.key), ['2025-02', '2025-01', '2024-12', '2024-11'])
    assert.deepEqual(followingMonths([], anchor), [])
}

// 两代后端的 ping 信封。一般成功文案不能误判成重启。
const uuid = '73ab8555-11ee-44aa-903f-000000000012'
assert.equal(instanceFromPing({message: uuid, data: null}), uuid)
assert.equal(instanceFromPing({message: '成功', data: 'instance-2'}), 'instance-2')
assert.equal(instanceFromPing({message: 'success'}), '')
assert.equal(instanceFromPing({message: '000-000'}), '')
assert.equal(instanceFromPing({data: {}}), '')
assert.equal(instanceFromPing(), '')

// URL 校验允许用户自己的服务域名、局域网和代理端口。
for (const url of ['https://example.org/mikan?a=b&c=d', ' http://nas:8989/RSS ', 'https://[::1]/一.xml']) {
    assert.ok(validFeedAddress(url))
}
for (const bad of ['', undefined, '/RSS', 'rss://example.org', 'https://', 'http:///', 'https://a\nhttps://b']) {
    assert.equal(validFeedAddress(bad), false)
}

// 订阅校验尊重年和年月，保留正在填写的原稿，忽略完全空白的备用行。
for (const date of ['2026', '2026-01', '2024-02-29']) assert.equal(releaseInput(date), date)
for (const date of ['', '   ', undefined, '2026-13', '2025-02-29', '2026-02-31', '2026-2-0']) assert.equal(releaseInput(date), undefined)
assert.equal(releaseInput(' 2026/3/8 '), '2026-03-08')
const bgmUrl = 'https://bgm.tv/subject/1234'
assert.equal(subjectAddress(bgmUrl + '?from=test#comment'), bgmUrl)
assert.equal(subjectAddress('http://host:8080/subject/1234/'), 'http://host:8080/subject/1234/')
for (const value of ['', undefined, 'https://example.org/name', 'https://example.org/foo?id=9', 'javascript://x/1']) {
    assert.equal(subjectAddress(value), '')
}
const draft = {bgmUrl, title: ' 例 ', url: ' http://nas/rss ', releaseDate: '2026-02', standbyRssList: [{url: ' ', label: ''}]}
assert.equal(subscriptionIssue(draft), undefined)
assert.equal(subscriptionIssue({...draft, releaseDate: ' '})?.field, 'releaseDate')
assert.equal(subscriptionIssue({...draft, url: ''})?.field, 'url')
assert.equal(subscriptionIssue({...draft, standbyRssList: [{label: '乙'}]})?.index, 0)
assert.equal(subscriptionIssue({...draft, standbyRssList: [{url: 'https://nas/feed'}]}), undefined)
assert.equal(subscriptionIssue({...draft, bgmUrl: ''})?.field, 'bgm')
assert.equal(subscriptionIssue({...draft, bgmUrl: '', type: 'mikan'})?.field, 'bgm')
assert.equal(subscriptionIssue({...draft, bgmUrl: 'https://bgm.tv/subject/a', type: 'mikan'})?.field, 'bgm')
assert.equal(subscriptionPayload({...draft, bgmUrl: bgmUrl + '?from=test#comment'}).bgmUrl, bgmUrl)
assert.deepEqual(subscriptionPayload(draft), {bgmUrl, title: '例', url: 'http://nas/rss', releaseDate: '2026-02', standbyRssList: []})
assert.equal(draft.standbyRssList.length, 1)
assert.deepEqual(cachedHashes([{infoHash: 'a', hasDownloaded: true}, {infoHash: 'b', torrentPath: '/cache/b.torrent'},
    {infoHash: 'b', torrentPath: '/cache/b.torrent'}, {infoHash: 'x,y', torrentPath: '/cache/x.torrent'}]), ['b'])

// 合集提交在本次快照上解析路径，不把模板原样传给下载器，不写回草稿。
const collectionTemplate = '/anime/$' + '{title}/Season 2'
const collection = {torrent: 'fixture', ani: {title: '示例', bgmUrl, customDownloadPath: true, customDownloadPathTemplate: collectionTemplate}}
const resolvedFolder = '/anime/示例/Season 2'
const prepared = await collectionRequest(collection, async ani => {
    assert.equal(ani.customDownloadPathTemplate, collectionTemplate)
    collection.ani.title = '新草稿'
    return {downloadPath: resolvedFolder}
})
assert.equal(prepared.ani.title, '示例')
assert.equal(prepared.ani.customDownloadPathTemplate, resolvedFolder)
assert.equal(collection.ani.customDownloadPathTemplate, collectionTemplate)
const plain = await collectionRequest({...collection, ani: {...collection.ani, customDownloadPath: false}}, async ani => {
    assert.equal(ani.customDownloadPathTemplate, '')
    return {downloadPath: '/default'}
})
assert.equal(plain.ani.customDownloadPathTemplate, '/default')
for (const downloadPath of ['', '  ', collectionTemplate]) {
    await assert.rejects(collectionRequest(collection, async () => ({downloadPath})), /未解析/)
}
for (const [bad, reason] of [[{...collection, torrent: ''}, /种子/], [{...collection, ani: {title: 'x'}}, /Bangumi/],
    [{...collection, ani: {...collection.ani, customDownloadPathTemplate: ' '}}, /自定义/]] as const) {
    await assert.rejects(collectionRequest(bad, async () => assert.fail('无效合集不应请求解析路径')), reason)
}

// 插件元数据仅用来生成控件。相同参数名不会让不同插件共用凭证。
{
    const plugins = loadedPlugins([{}, null, {id: 'p', params: {fields: [
        {key: 'key', label: '令牌', type: 'password'},
        {key: 'port', type: 'number', default: 1234},
        {key: 'flag', type: 'switch', default: true},
        {key: '__proto__', default: 'x'}, {key: 'constructor'}, {key: 'key'},
        {key: 'option', type: 'select', options: [1, {label: '高', value: 2}]},
    ]}}, {id: 'p'}])
    assert.equal(plugins.length, 1)
    const fields = pluginFields(plugins[0])
    assert.deepEqual(fields.map(f => f.key), ['key', 'port', 'flag', 'option'])
    assert.deepEqual(fields[3].items, [{title: '1', value: 1}, {title: '高', value: 2}])
    const values = {flag: false, key: 'placeholder', extra: 'old'}
    applyDefaults(values, fields)
    assert.deepEqual(values, {flag: false, key: 'placeholder', extra: 'old', port: 1234})
    const settings: Config = {downloadToolType: 'p', downloadPluginParams: values}
    chooseTool(settings, 'q')
    assert.deepEqual(settings.downloadPluginParams, {})
    chooseTool(settings, 'p')
    assert.deepEqual(settings.downloadPluginParams, values)
    const notify: NotificationConfig = {notificationType: 'PLUGIN', pluginName: 'p', pluginParams: values}
    chooseChannel(notify, 'PLUGIN:q')
    assert.equal(notify.pluginName, 'q')
    assert.deepEqual(notify.pluginParams, {})
    chooseChannel(notify, 'TELEGRAM')
    assert.equal(notify.notificationType, 'TELEGRAM')
    chooseChannel(notify, 'PLUGIN:p')
    assert.equal(notify.notificationType, 'PLUGIN')
    assert.deepEqual(notify.pluginParams, values)
    assert.ok(supportsChannel('WEB_HOOK', 'v4.1.7'))
    for (const old of ['SHELL', 'FILE_MOVE', 'OPEN_LIST_UPLOAD']) {
        assert.ok(supportsChannel(old, '4.0.9'))
        assert.equal(supportsChannel(old, '4.1.7'), false)
    }
    assert.equal(supportsChannel('SYSTEM', '4.0.6'), false)
}

// 同一番剧的第二个字幕组变为备用源。两部同名番剧依靠键区分。
const first = {animeKey: 'a', animeTitle: '测试', url: 'http://nas/1', subgroup: '甲组', match: ['{{甲组}}:1080']}
const fallback = {...first, subgroup: '乙组', url: 'http://nas/3', match: ['{{乙组}}:简中']}
const picked = [first, {...first, animeKey: 'b', url: 'http://nas/2'}, fallback]
const batch = groupPicked(picked)
assert.equal(batch.length, 2)
assert.deepEqual(batch[0].match, [...first.match, ...fallback.match])
assert.deepEqual(batch[1].match, first.match)
assert.deepEqual(groupPicked([{...first, match: []}, fallback])[0].match, fallback.match)
assert.equal(batch[0].dto?.url, first.url)
assert.deepEqual(batch[0].standby, [{label: '乙组', url: 'http://nas/3', offset: 0}])
assert.equal(batch[1].standby?.length, 0)
assert.deepEqual(groupPicked([]), [])
assert.deepEqual(splitHeading('繁星 第2季 ～春之旅～'), {primary: '繁星 第2季', secondary: '～春之旅～'})
assert.equal(splitHeading('夜幕 - Part 2').secondary, '- Part 2')
assert.equal(splitHeading('STAR-BRIGHT 第 3 季').secondary, '')
assert.equal(splitHeading('休日の旅 〜はじまり〜').primary, '休日の旅')

// 改动只适用于本服务同目录的文件请求。播放器邀请、字幕和视频分别使用各自的访问者会话。
const endpoint = 'https://example.invalid/ani/api/file'
const file = endpoint + '?filename=film'
const linked = file + '&s=local-example'
assert.equal(mediaFileUrl(linked, endpoint), file)
assert.equal(mediaFileUrl(file, endpoint, 'local-example'), linked)
for (const url of ['https://other.invalid/api/file?filename=film', endpoint + '2?filename=film',
    'https://example.invalid/other/api/file?filename=film', endpoint + '?q=foo']) {
    assert.equal(mediaFileUrl(url, endpoint, 'local-example'), url)
}
const template = [
    'const P = new URLSearchParams(location.search);',
    "const WANT = {url:P.get('url'), suburl:P.get('suburl')};",
    'if (!WANT.series || !WANT.ep) {}',
    'return {P,WANT};',
].join('\n')
const run = new Function('location', 'history', 'localStorage', localPlayer(template))
const params = new URLSearchParams({url: linked, suburl: linked.replace('film', 'sub')})
assert.notEqual(LOCAL_PLAYER_DIR, 'player')
const address = new URL('https://example.invalid/ani/' + LOCAL_PLAYER_DIR + '/play.html?' + params + '#room')
let rewritten = ''
const result = run(address, {replaceState(_state: unknown, _title: string, url: string) {rewritten = url}},
    {getItem: (k: string) => k === 'authorization' ? 'own-session' : ''})
assert.equal(result.P.get('url'), file)
assert.equal(result.P.get('suburl'), file.replace('film', 'sub'))
assert.equal(result.WANT.url, file + '&s=own-session')
assert.equal(result.WANT.suburl, file.replace('film', 'sub') + '&s=own-session')
assert.ok(rewritten.endsWith('#room') && !rewritten.includes('local-example') && !rewritten.includes('own-session'))
assert.throws(() => localPlayer(''), /播放器入口/)

// 预览优先保留资源名的辨识部分，不能从组合字形中间截断。
const units = new Intl.Segmenter('zh', {granularity: 'grapheme'})
const length = (s: string) => Array.from(units.segment(s)).length
assert.equal(fitText('短标题', 5, length), '短标题')
assert.equal(fitText('标题超过行宽', 3, length, 'label'), '标题…')
assert.equal(fitText('A👩‍👩‍👧‍👧e\u0301文件非常长', 4, length, 'label'), 'A👩‍👩‍👧‍👧e\u0301…')
assert.equal(fitText('很长很长的番剧 第二季 S02E01.mkv', 17, length), '很长很长的番…S02E01.mkv')
const path = '/downloads/anime/夜空と雨 第二季 放送中/Season 2'
assert.equal(fitText(path, 21, length, 'path'), '/downloads/…/Season 2')
assert.equal(fitText(path, 12, length, 'path'), '/…/Season 2')
assert.equal(fitText('这个片名也很长 S02E10.mkv', 12, length), '这…S02E10.mkv')
assert.equal(fitText('这个片名也很长 S02E10.mkv', 11, length), '这个片名也很….mkv')
const rawTitle = '[小组] 骸骨骑士大人异世界冒险中 第二季 - 10 [1080p][简繁内封].mkv'
assert.ok(fitText(rawTitle, 36, length).endsWith('…10 [1080p][简繁内封].mkv'))
for (let width = 7; width < length(rawTitle); width++) {
    const short = fitText(rawTitle, width, length)
    const end = short.slice(short.indexOf('…') + 1)
    assert.ok(end.endsWith('.mkv'))
    assert.ok(!end.startsWith('0 '))
    assert.equal(end.match(/\[/g)?.length, end.match(/\]/g)?.length)
}
for (const mark of ['S03E01', 'S03E01-03v2', '第 12 話', 'EP 122', '10v2']) {
    const tagged = '非常长的测试片名 第三季 - ' + mark + ' [BDRip][HEVC][10bit][Dual Audio][FLAC][CHS].mkv'
    for (let width = 7; width < length(tagged); width++) {
        const label = fitText(tagged, width, length)
        assert.ok(length(label) <= width)
        assert.ok(label.endsWith('.mkv'))
        assert.equal(label.split('…').length, 2, label)
        if (width >= length(mark) + 7) assert.ok(label.includes(mark), label)
    }
}
for (const value of [path, '【繁體組】長いタイトル - S01E02.mkv', '家庭👩‍👧标题___続編😃.mp4']) {
    for (let width = 1; width < length(value); width++) {
        const short = fitText(value, width, length)
        assert.ok(length(short) <= width)
        assert.ok(short.includes('…'))
        if (width >= 7 && value.endsWith('.mkv')) assert.ok(short.endsWith('.mkv'))
    }
}
assert.equal(mediaFormat('[组] 1080P [简繁内封].mkv'), '1080p · 简繁内封')
assert.equal(mediaFormat('EP 480 [1920×1080] [CHS]'), '1080p · CHS')
assert.equal(mediaFormat('第 720 集'), '')
assert.equal(mediaFormat('[4k]'), '4K')
assert.equal(episodeNumber(0), '00')
assert.equal(episodeNumber(13.5), '13.5')
assert.equal(episodeNumber(), '—')
assert.equal(releaseDate('2026-1-2 09:13:22'), '2026-01-02')
assert.equal(releaseDate('未提供'), '')
const dateSample = new Date(2026, 5, 18, 12, 0, 0).getTime()
assert.equal(releaseDate(dateSample), '2026-06-18')
assert.equal(releaseDate(String(dateSample / 1000)), '2026-06-18')
const previews = [{episode: 4, subgroup: 'ＡＡ', local: false, hasDownloaded: true, reName: 'S01E04.mkv'},
    {episode: 4, subgroup: '乙组', hasDownloaded: true, infoHash: 'fc5a'}, {title: '特别篇'}]
assert.equal(localResource(previews[0]), false)
assert.deepEqual(matchingResources(previews, 'all', '第4集').map(x => x.i), [0, 1])
assert.deepEqual(matchingResources(previews, 'missing', 'aa 04').map(x => x.i), [0])
assert.deepEqual(matchingResources(previews, 'local', '乙组 FC').map(x => x.i), [1])
assert.equal(matchingResources(previews, 'all', '不存在').length, 0)

// 静态分析只覆盖字面量引用。动态名称仍需在浏览器核对。
const dir = new URL('../src/presets/apple/', import.meta.url)
const read = (name: string) => readFileSync(new URL(name, dir), 'utf8')
// 侧栏和登录页共用 ANI-RSS 4.0.6 原始图，不添加圆角底板或改色。
assert.equal(createHash('sha256').update(read('ani-rss.svg')).digest('hex'),
    'd3731ab26777dbdd2902d2421a9d1594138cab3129fee3b478ef54bd04331eb8')
const sprite = read('symbols.svg')
const ids = [...sprite.matchAll(/<symbol\b[^>]*\bid="([^"]+)"/g)].map(m => m[1])
const unique = new Set(ids)
assert.ok(unique.size > 0)
assert.equal(ids.length, unique.size)
for (const credit of ['Ionic', 'Phosphor Icons']) assert.ok(sprite.includes(credit))
const refs = new Set<string>()
for (const name of readdirSync(dir).filter(f => f.endsWith('.vue') || f === 'icons.ts')) {
    for (const [, id] of read(name).matchAll(/(?:<(?:AppleSymbol|SymbolIcon)\s+name="|symbolHref\('|icon:\s*')([\w-]+)/g)) {
        if (id.startsWith('mdi-')) continue
        refs.add(id === 'more' ? 'ellipsis' : id)
    }
}
for (const name of ['home', 'library', 'downloads', 'logs', 'settings']) {
    refs.add(name)
    refs.add(name + '-filled')
}
for (const id of refs) assert.ok(unique.has(id), '缺少图标 ' + id)
console.log('✓ Apple 订阅、排版、播放器、重启识别及图标测试通过（' + refs.size + ' 个静态引用）')
