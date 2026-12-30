import {
    ABOUT, ANI_LIST, CONFIG, demoPluginSource, EMBY_VIEWS, listAni, LOGS,
    playList, previewAni, rssSourceList, sourceGroups, TG_CHATS, TORRENTS, UPDATE_INFO, WEBUI_ABOUT,
} from './data'
import BANGUMI from './bangumi.json'
import type {Ani} from '@shared/types'
import {setToken} from '@shared/http'
import {parseMagnet} from '@shared/magnet'
import {resolverFilename, resolverId} from '@shared/magnetSetup'

/**
 * 演示模式：把 fetch 换成一个只认识 api/ 的假服务端。
 *
 * 为什么拦 fetch 而不是在接口层加分支：接口层是照着后端约定写的，
 * 掺进「如果是演示就返回假数据」的判断，正式产物里也会带着这坨死代码，
 * 而且以后每加一个接口都要记得同步改。拦在最外层，接口层一个字都不用动，
 * 封面图那种走 <img src> 不经过接口层的请求也一起被兜住。
 *
 * 只有 VITE_DEMO=1 的构建会调用它（GitHub Pages 预览），
 * 正式产物里 __DEMO__ 为 false，整个 demo/ 目录会被摇掉。
 */

/** 后端的统一信封 */
const ok = (data: unknown) =>
    new Response(JSON.stringify({code: 200, message: '', data, t: Date.now()}), {
        headers: {'Content-Type': 'application/json'},
    })

/** 现画一张海报占位图：不联网、不打包图片资源，颜色由文件名派生所以每张都不一样 */
function cover(name: string): Response {
    let h = 0
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) & 0xffff
    const hue = h % 360
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="428" viewBox="0 0 300 428">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
<stop offset="0" stop-color="hsl(${hue} 70% 62%)"/><stop offset="1" stop-color="hsl(${(hue + 60) % 360} 65% 42%)"/>
</linearGradient></defs>
<rect width="300" height="428" fill="url(#g)"/>
<circle cx="150" cy="170" r="52" fill="rgba(255,255,255,.28)"/>
<text x="150" y="330" fill="rgba(255,255,255,.85)" font-family="sans-serif" font-size="22"
 text-anchor="middle">演示封面</text></svg>`
    return new Response(svg, {headers: {'Content-Type': 'image/svg+xml'}})
}

/** 写操作统一这么回：演示站是只读的，但不能让界面报错 —— 报错看着像坏了 */
const NOOP_HINT = '演示模式：改动不会保存'

export function installDemo(): void {
    // 仅限演示构建。可直接复验单装、重启及连接异常，不改动宿主配置。
    const demo = new URLSearchParams(location.search)
    const resolver = demo.get('resolver')
    const glass = demo.get('glass')
    if (glass === 'on' || glass === 'off') {
        try { localStorage.setItem('ani-webui-tahoe-liquid-glass', String(glass === 'on')) } catch { /* 受限浏览器 */ }
    }
    const real = globalThis.fetch.bind(globalThis)
    let started = 0
    let draftId = 0
    const scores = new Map<string, number>()
    let count = 0
    let sources = [{name: '社区源', url: 'https://community.example.com/plugins.json', enabled: true}]

    globalThis.fetch = async (input, init) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        const path = url.split('?')[0].replace(/^.*\/(api\/)/, '$1')

        if (!path.startsWith('api/')) return real(input, init)

        switch (path) {
            case 'api/file':
            case 'api/proxyImage':
                return cover(url)
            case 'api/login':
                return ok('demo-token')
            case 'api/testIpWhitelist':
                return Response.json({code: 500, message: '当前 IP 不在白名单内', t: Date.now()})
            case 'api/passkey/status':
                return ok({available: true, hasPasskey: true})
            case 'api/passkey/list':
                return ok([{id: 'test-1', name: 'iPhone', rpId: 'example.test', transports: ['internal'],
                    backupState: true, createdAt: Date.now() - 86400000 * 60, lastUsedAt: Date.now() - 86400000}])
            case 'api/refreshAll':
            case 'api/refreshAni':
                started = Date.now()
                count = path.endsWith('All') ? Math.min(ANI_LIST.length, 12) : 1
                return ok(null)
            case 'api/rssStatus': {
                const step = Math.floor((Date.now() - started) / (count === 1 ? 2500 : 850))
                return ok(started && step < count
                    ? {running: true, total: count, completed: step, currentTitle: ANI_LIST[step]?.title || ''}
                    : {running: false, total: 0, completed: 0, currentTitle: ''})
            }
            case 'api/listAni':
                return ok(listAni())
            case 'api/config':
                return ok(resolver === 'other' ? {...CONFIG, downloadToolType: 'Transmission'} : CONFIG)
            case 'api/meBgm':
                return ok({id: 1, nickname: '演示用户', username: 'demo'})
            case 'api/rate':
            case 'api/setRate': {
                const item = JSON.parse(String(init?.body ?? '{}'))
                const id = item.bgmUrl || item.id
                if (path.endsWith('/setRate')) scores.set(id, Number(item.score ?? 0))
                return ok(scores.get(id) ?? 0)
            }
            case 'api/setAni': {
                const item = JSON.parse(String(init?.body ?? '{}'))
                const row = ANI_LIST.find(a => a.id === item.id)
                if (row) Object.assign(row, item)
                return ok(null)
            }
            case 'api/torrentsInfos':
                return ok(TORRENTS)
            case 'api/logs':
                return ok(LOGS)
            case 'api/about':
                return ok(ABOUT)
            case 'api/checkUpdate':
                return ok(UPDATE_INFO)
            case 'api/update':
            case 'api/service/restart':
            case 'api/service/stop':
                return new Response(
                    JSON.stringify({code: 400, message: NOOP_HINT, data: null, t: Date.now()}),
                    {headers: {'Content-Type': 'application/json'}})
            case 'api/downloadTools':
                return ok(['qBittorrent', 'Transmission', 'Aria2', 'Gopeed'])
            case 'api/downloadPlugins':
                if (resolver === 'failed') return new Response('', {status: 502})
                if (resolver === 'missing' || resolver === 'installed') return ok([{id: 'Gopeed', name: 'Gopeed'}])
                return ok([{id: 'CollectionMagnet', name: '合集磁力解析'}, {id: 'Gopeed', name: 'Gopeed', params: {fields: [
                    {key: 'host', label: '服务地址', placeholder: 'http://server:9999'},
                    {key: 'key', label: '访问令牌', type: 'password'},
                ]}}])
            case 'api/notificationPlugins':
                return ok([{id: 'demo-push', name: '示例推送', params: {fields: [
                    {key: 'endpoint', label: '接收地址', required: true, placeholder: 'https://notify.example.test'},
                    {key: 'secret', label: '访问令牌', type: 'password', required: true},
                    {key: 'format', label: '消息格式', type: 'select', default: 'plain',
                        options: [{label: '纯文本', value: 'plain'}, {label: 'Markdown', value: 'markdown'}]},
                ]}}])
            case 'api/plugins/sources':
                return ok({official: {name: '官方源', url: 'https://example.com/plugins.json', enabled: true}, custom: sources})
            case 'api/plugins/sources/save':
                sources = JSON.parse(String(init?.body ?? '[]'))
                return ok(sources)
            case 'api/plugins': {
                const catalog = demoPluginSource(__PRESET__, __VERSION__)
                if (__DISTRIBUTION__) {
                    Object.assign(catalog.plugins[0], {installedVersion: '0.9.0', hasUpdate: true})
                    Object.assign(catalog.plugins[1], __DISTRIBUTION__, {installedVersion: __DISTRIBUTION__.version})
                }
                const other = sources.find(s => s.enabled)
                if (resolver === 'installed') return ok({...catalog, plugins: [...catalog.plugins, {
                    name: '合集磁力解析', type: 'download', id: resolverId, filename: resolverFilename,
                    installed: true, installedVersion: '1.0.1', compatible: true, tags: ['本地'],
                }]})
                return ok({...catalog, plugins: catalog.plugins.map((p, index) => index === 1 && __DISTRIBUTION__ ? p : ({
                    ...p, sourceName: index === 2 && other ? other.name : '官方源', thirdParty: !!(index === 2 && other),
                }))})
            }
            case 'api/plugins/install':
            case 'api/plugins/updateAll':
            case 'api/plugins/upload':
            case 'api/plugins/delete':
                return new Response(
                    JSON.stringify({code: 400, message: NOOP_HINT, data: null, t: Date.now()}),
                    {headers: {'Content-Type': 'application/json'}})
            /* 关于页那块界面更新：不给它就会走到 default，
               回一句字符串当成 UpdateInfo，演示站上「已是最新」的判断就成了瞎猜 */
            case 'api/webui/getUpdate':
                return ok({...WEBUI_ABOUT, latest: __VERSION__})
            /* 换界面 / 还原：不能走 default 那条「成功但什么也没做」——
               界面收到成功就会卸掉 service worker 再刷新，演示站上看着像真换了一次。
               回一个失败包，照常弹「演示模式」那句 */
            case 'api/webui/upload':
            case 'api/webui/delete':
                return new Response(
                    JSON.stringify({code: 400, message: NOOP_HINT, data: null, t: Date.now()}),
                    {headers: {'Content-Type': 'application/json'}})
            case 'api/ping':
                return ok('demo-instance')
            case 'api/playList':
                return ok(playList(JSON.parse(String(init?.body ?? '{}'))))
            case 'api/playDetail': {
                const query = JSON.parse(String(init?.body ?? '{}'))
                const ani = ANI_LIST.find(a => a.id === query.id || a.url === query.url) ?? ANI_LIST[0]
                return ok({
                    ani, title: ani.title, plot: '每周的旅程从这里继续。选择一集查看文件、字幕与可用的播放方式。',
                    genres: ['动画', '冒险'], rating: ani.score, year: Number(ani.releaseDate?.slice(0, 4)),
                    season: ani.season, runtime: 24, premiered: ani.releaseDate, poster: ani.cover, playerInstalled: false,
                    items: playList(ani).map((item, index) => ({
                        ...item, episodeTitle: ['启程', '意外的来客', '在长夜尽头等待的消息', '海边的灯塔', '重逢', '明天见'][index],
                        overview: '这是演示条目，可以在此选择字幕或查看本地文件信息。', runtime: '24', aired: ani.releaseDate,
                    })),
                })
            }
            /* 这两个是「拉一下 → 出候选 → 点了填进去」的按钮，
               不给假数据的话演示站上点了永远是「没拉到」 */
            case 'api/getTgUpdates':
                return ok(TG_CHATS)
            case 'api/getEmbyViews':
                return ok(EMBY_VIEWS)
            case 'api/testNotification':
                return ok(null)
            case 'api/newNotification':
                return ok({
                    notificationType: 'TELEGRAM', name: '新通知', enable: true,
                    retry: 3, sort: 9, statusList: [],
                })
            case 'api/previewAni':
                // 预览要拿请求体里的那条订阅来编数据，才有集数、字幕组和下载位置可看
                return ok(previewAni(JSON.parse(String(init?.body ?? '{}'))))
            /* 合集：预览和字幕组识别。走 default 的话回的是一句字符串，
               预览窗里 v-for 会把它按字符铺开 —— 演示站上那一窗就是一列乱码 */
            case 'api/collection-magnet/metadata': {
                if (resolver === 'old') return Response.json({code: 422, data: {issue: 'unsupported'}})
                if (resolver === 'missing' || resolver === 'installed') return new Response('', {status: 404})
                const body = JSON.parse(String(init?.body ?? '{}'))
                if (body.check) return ok({state: 'clear'})
                const link = parseMagnet(body.source)
                await new Promise(resolve => setTimeout(resolve, 850))
                return ok({state: 'ready', name: '演示合集 · 仅供预览', files: 12, size: 6 * 1024 ** 3,
                    v1: link.v1 || '', v2: link.v2 || '',
                    hash: link.v2?.slice(0, 40) || link.v1, torrent: btoa('d4:infod6:lengthi18e4:name8:demo.mkvee')})
            }
            case 'api/previewCollection': {
                const ani = JSON.parse(String(init?.body ?? '{}')).ani ?? {}
                // 合集是整季打包，新建的那条 ani 集数还是 0，不兜一下预览窗就是空的
                return ok(previewAni({...ani, currentEpisodeNumber: ani.currentEpisodeNumber || 12}).items)
            }
            case 'api/getCollectionSubgroup':
                return ok('桜都字幕组')
            /* 番剧浏览器：统一 RSS 数据源接口（mikan / anibt / ag）。
               支持关键词搜索（兼容 Mikan 的 `id: 12345` 精确检索）与季度切换。 */
            case 'api/rssSource/list': {
                const body = JSON.parse(String(init?.body ?? '{}'))
                const catalog = rssSourceList(body.source)
                const rawText = String(body.text || '').trim()
                const rawSeason = String(body.season || '').trim()

                if (rawSeason && catalog.seasons?.length) {
                    catalog.currentSeason = rawSeason
                    catalog.seasons = catalog.seasons.map(s => ({
                        ...s,
                        selected: s.value === rawSeason,
                    }))
                }

                if (rawText) {
                    const idMatch = /^id:\s*(\d+)$/i.exec(rawText)
                    const kw = rawText.toLowerCase()
                    const jpMap = new Map(BANGUMI.map(b => [String(b.id), (b.jp || '').toLowerCase()]))
                    catalog.weeks = catalog.weeks
                        .map(w => ({
                            ...w,
                            items: w.items.filter(it => {
                                if (idMatch) {
                                    return it.bgmId === idMatch[1]
                                        || it.id.endsWith(`/${idMatch[1]}`)
                                        || it.id === idMatch[1]
                                }
                                const jp = jpMap.get(it.bgmId) || ''
                                return it.title.toLowerCase().includes(kw) || jp.includes(kw)
                            }),
                        }))
                        .filter(w => w.items.length > 0)
                    catalog.totalItem = catalog.weeks.reduce((sum, w) => sum + w.items.length, 0)
                }

                return ok(catalog)
            }
            case 'api/rssSource/groups': {
                const body = JSON.parse(String(init?.body ?? '{}'))
                return ok(sourceGroups(body.source, body.id ?? ''))
            }
            /* Bangumi 搜索：从内置当季番剧表按中/日文标题匹配，空词或泛词返回高分当季番 */
            case 'api/searchBgm': {
                const sp = new URL(url, 'http://localhost').searchParams
                const rawName = (sp.get('name') || '').trim()
                const kw = rawName.toLowerCase()
                const generic = !kw || /^(20\d{2}|新番|番剧|动画|动漫|anime|demo|测试|all|全部)$/.test(kw)
                const matched = generic
                    ? [...BANGUMI].sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 24)
                    : BANGUMI.filter(b =>
                        b.title.toLowerCase().includes(kw) || (b.jp || '').toLowerCase().includes(kw),
                    ).slice(0, 24)
                const aniById = new Map(ANI_LIST.map(a => [String(a.id), a]))
                const year = new Date().getFullYear()
                return ok(matched.map((b, idx) => {
                    const ani = aniById.get(String(b.id))
                    const date = ani?.releaseDate || `${year}-04-${String((idx % 28) + 1).padStart(2, '0')}`
                    return {
                        id: String(b.id),
                        url: `https://bgm.tv/subject/${b.id}`,
                        name: b.jp || b.title,
                        nameCn: b.title,
                        eps: ani?.totalEpisodeNumber || b.eps || 12,
                        date,
                        images: {
                            large: b.cover,
                            medium: b.cover,
                            common: b.cover,
                            grid: b.cover,
                            small: b.cover,
                        },
                        rating: {
                            score: b.score || 0,
                        },
                    }
                }))
            }
            /* Bangumi 选中条目直出新建订阅对象，交给 AniBatchDialog 确认 */
            case 'api/getAniBySubjectId': {
                const sp = new URL(url, 'http://localhost').searchParams
                const subjectId = (sp.get('id') || '').trim()
                const found = ANI_LIST.find(a => String(a.id) === subjectId) || ANI_LIST[0]
                const base = {...found, id: 'demo-draft-' + ++draftId}
                return ok(base)
            }
            case 'api/getThemoviedbGroup':
                // 剧集组挑错了整季集数会错位，演示里给三种典型分法看得出区别
                return ok([
                    {id: 'g1', name: 'Original Air Date', typeName: '播出顺序', groupCount: 1, episodeCount: 24},
                    {id: 'g2', name: 'DVD Order', typeName: 'DVD 顺序', groupCount: 2, episodeCount: 24},
                    {id: 'g3', name: 'Seasons (TMDB)', typeName: '剧集组', groupCount: 3, episodeCount: 36},
                ])
            /* 封面上传：真后端回的是 config/files 下的相对路径，取图时再走 api/file。
               演示这边取图那一跳是 <img src>，拦不住，所以直接回一个内联的图。 */
            case 'api/upload':
                return ok('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
                    '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="428">'
                    + '<rect width="300" height="428" fill="#7c5cd6"/>'
                    + '<text x="150" y="220" fill="#fff" font-family="sans-serif" font-size="20"'
                    + ' text-anchor="middle">已上传</text></svg>'))
            case 'api/refreshCover':
                return ok(ANI_LIST[0]?.cover ?? '')
            case 'api/downloadPath': {
                const entry: Ani = JSON.parse(String(init?.body ?? '{}'))
                const resolve = (ani: Ani) => {
                    const template = (ani.customDownloadPath && ani.customDownloadPathTemplate)
                        || (ani.ova ? CONFIG.ovaDownloadPathTemplate : CONFIG.downloadPathTemplate) || ''
                    return template.replaceAll('${title}', ani.title || '未命名')
                        .replaceAll('${season}', String(ani.season ?? 1))
                        .replaceAll('${themoviedbName}', ani.themoviedbName || ani.title || '')
                }
                const previous = ANI_LIST.find(a => a.id === entry.id)
                const downloadPath = resolve(entry)
                return ok({downloadPath, change: !!previous && resolve({...previous, season: entry.season}) !== downloadPath})
            }
            case 'api/getThemoviedbName':
                return ok({themoviedbName: '演示番剧 (2026)', tmdb: {id: '123456'}})
            case 'api/rssToAni': {
                // 新建草稿按所选番剧取元数据。手填地址即使不在演示日历里，也可以预览表单。
                const dto = JSON.parse(String(init?.body ?? '{}'))
                const id = /\/subject\/(\d+)/.exec(dto.bgmUrl || '')?.[1]
                    ?? /[?&](?:bangumiId|bgmId|subject)=(\d+)/i.exec(dto.url || '')?.[1]
                const base = {...(ANI_LIST.find(a => a.id === id) ?? ANI_LIST[0])}
                base.id = 'demo-draft-' + ++draftId
                return ok({
                    ...base,
                    currentEpisodeNumber: 0,
                    enable: dto.enable ?? true,
                    standbyRssList: dto.standbyRssList ?? [],
                    notDownload: [],
                    url: dto.url, type: dto.type,
                    bgmUrl: dto.bgmUrl || base.bgmUrl,
                    subgroup: dto.subgroup || base.subgroup,
                })
            }
            // 不生成名称看似真实的备份，避免演示文件被带入生产环境。
            case 'api/exportBackup':
            case 'api/importBackup':
            case 'api/downloadLogs':
                return Response.json({code: 400, message: '演示模式不提供服务器文件导入与导出', t: Date.now()})
            case 'api/custom.css':
            case 'api/custom.js':
                return new Response('', {headers: {'Content-Type': 'text/plain'}})
            default:
                // 其余接口（保存、删除、测试连接……）一律「成功但什么也没做」
                return ok(NOOP_HINT)
        }
    }

    // 演示站不该卡在登录页
    setToken('demo-token')
}
