/**
 * 设置页字段表。
 *
 * 121 个 Config 字段如果逐个手写 v-model 块，既冗长又容易把字段名敲错；
 * 这里用声明式描述 + 一个通用渲染器（SettingField.vue）来出表单。
 *
 * 字段归属取自上游各设置 .vue 的实际引用，字段说明取自 Java 实体的 @Schema 注解，
 * 都不是猜的（提取过程见 scratchpad/spec-settings.md）。
 */
import type {Config, PluginInfo} from '@shared/types'
import {collectionMagnetPlugin, downloadBuiltins} from '../../../shared/pluginFields.ts'

export type FieldType = 'switch' | 'text' | 'password' | 'number' | 'select' | 'textarea' | 'list'

/** 老后端的开关只在实际返回时展示。 */
export type LegacyKey = 'replace' | 'copyMasterToStandby'

export interface FieldDef {
    key: keyof Config & string | LegacyKey
    label: string
    type: FieldType
    hint?: string
    placeholder?: string
    items?: {title: string; value: string | number | boolean}[]
    min?: number
    max?: number
    suffix?: string
    /** 不满足时整项不渲染 */
    when?: (c: Config) => boolean
    /** 渲染但置灰 */
    disabledWhen?: (c: Config) => boolean
    /** 返回非空字符串时，在控件下面挂一条警告（值本身合法但很可能不是用户想要的） */
    warn?: (c: Config) => string | false | undefined
}

// 只做静态提示。实际变量取值和最终路径仍需在订阅预览里检查。
const pathVars = 'title jpTitle themoviedbName subgroup letter quarter quarterFormat quarterName tmdbYear year month monthFormat season seasonFormat bgmId tmdbid'
const nameVars = 'title jpTitle themoviedbName subgroup season seasonFormat episode episodeFormat itemTitle resolution tmdbid bgmId episodeTitle bgmEpisodeTitle bgmJpEpisodeTitle'
const templateWarn = (key: 'downloadPathTemplate' | 'ovaDownloadPathTemplate' | 'completedPathTemplate' | 'renameTemplate') =>
    (c: Config) => {
        if (key === 'completedPathTemplate' && !c.completed) return
        const template = c[key]?.trim()
        if (!template) return
        const rename = key === 'renameTemplate'
        const vars = Array.from(template.matchAll(/\$\{([^{}]*)}/g), m => m[1])
        const names = (rename ? nameVars : pathVars).split(' ')
        const unknown = vars.find(v => !names.includes(v))
        if (unknown !== undefined) return '请在预览中核对未知变量 ${' + unknown + '}'
        if (rename && !vars.some(v => ['episode', 'episodeFormat', 'itemTitle'].includes(v))) {
            return '模板缺少集号或原始标题，不同集可能重名。建议加入 ${episodeFormat}。'
        }
        if (!rename && !vars.some(v => ['title', 'jpTitle', 'themoviedbName', 'bgmId', 'tmdbid'].includes(v))) {
            return '缺少番剧标题或条目标识，多部番可能共用同一目录。建议加入 ${title}。'
        }
    }

export interface SectionDef {
    title: string
    note?: string
    fields: FieldDef[]
    plugins?: PluginInfo[]
    unavailable?: {message: string; retry?: () => void; pending?: boolean}
}

const DOWNLOAD_TOOLS = downloadBuiltins.map(v => ({title: v, value: v}))

/** 以运行中的服务注册表为准。未知旧值只在当前选择中保留，不加入新建选项。 */
export function buildDownloadSections(registeredTools: string[] = [], plugins: PluginInfo[] = [],
    state?: {current?: string; pending: boolean; failed?: boolean; retry: () => void}): SectionDef[] {
    // 合集磁力解析沿用内置 qBittorrent。4.1.7 会把它也列入下载工具，选中后反而无法下载合集。
    const names = [...new Set(registeredTools.filter(name =>
        typeof name === 'string' && name.trim() && name !== collectionMagnetPlugin))]
    const items = names.map(value => {
        const plugin = plugins.find(p => p.id === value)
        return {value, title: downloadBuiltins.includes(value) ? value : (plugin?.name || value) + '（插件）'}
    })
    const current = state?.current
    const retry = state?.retry
    const unavailable = state?.pending ? {message: '正在读取可用下载器…', pending: true}
        : state?.failed ? {message: '未能读取下载器列表，原连接信息已保留。', retry}
        : !names.length ? {message: '服务未返回可用的下载器。请检查服务或插件是否已启用。', retry}
        : !state ? undefined
        : !current ? {message: '请选择下载器。'}
        : current === collectionMagnetPlugin ? {message: '合集磁力解析需要使用内置 qBittorrent。请选择 qBittorrent 并保存设置。'}
        : !names.includes(current) ? {message: '当前下载器未注册。原配置已保留，请检查服务或选择其他下载器。', retry}
        : !downloadBuiltins.includes(current) && !plugins.some(p => p.id === current)
            ? {message: '暂时无法读取此插件的设置。原配置已保留。', retry}
        : undefined
    return DOWNLOAD_SECTIONS.map((sec, idx) => idx !== 0 ? sec : {
        ...sec, unavailable,
        plugins: unavailable ? [] : plugins.filter(p => p.id && names.includes(p.id) && !downloadBuiltins.includes(p.id)),
        fields: sec.fields.map(f => f.key === 'downloadToolType'
            ? {...f, items, disabledWhen: () => !!state?.pending || !items.length}
            : {...f, when: (c: Config) => !unavailable && !!c.downloadToolType && names.includes(c.downloadToolType)
                && downloadBuiltins.includes(c.downloadToolType) && (!f.when || f.when(c))}),
    }).filter(s => s.title !== 'qBittorrent' || !state || current === 'qBittorrent')
}

const TMDB_LANGS = [
    {title: '英语 (en-US)', value: 'en-US'},
    {title: '日语 (ja-JP)', value: 'ja-JP'},
    {title: '俄语 (ru-RU)', value: 'ru-RU'},
    {title: '汉语 (zh-CN)', value: 'zh-CN'},
    {title: '汉语 (zh-HK)', value: 'zh-HK'},
    {title: '汉语 (zh-SG)', value: 'zh-SG'},
    {title: '汉语 (zh-TW)', value: 'zh-TW'},
]

/* 键名 3.2.25 起是 bgmImageSize（以前叫 bgmImage，同版本默认值也从 large 换成了 medium）。
   两个键的兼容在 shared/api.ts 的 getConfig / setConfig 里做，这里只认新名字。 */
const BGM_IMAGE = ['small', 'grid', 'large', 'medium', 'common'].map(v => ({title: v, value: v}))

/* qb 添加任务时的 contentLayout，取值与 qBittorrent 自己的一致（上游 qBittorrent.vue）。
   3.2.18 之前后端写死 Original，所以老版本上改了也不生效 —— 但配置项本身存得下，
   不额外按版本藏起来。 */
const QB_CONTENT_LAYOUT = [
    {title: '原始', value: 'Original'},
    {title: '创建子文件夹', value: 'Subfolder'},
    {title: '不创建子文件夹', value: 'NoSubfolder'},
]

const is = (t: string) => (c: Config) => c.downloadToolType === t

/* ══════════════ 下载设置 ══════════════ */

export const DOWNLOAD_SECTIONS: SectionDef[] = [
    {
        title: '下载工具',
        note: '切换下载器时分别保留草稿。保存时只写入所选下载器的连接信息和插件参数。',
        fields: [
            {key: 'downloadToolType', label: '下载工具', type: 'select', items: DOWNLOAD_TOOLS},
            {key: 'downloadToolHost', label: '服务地址', type: 'text', placeholder: 'http://server:8080'},
            {key: 'downloadToolUsername', label: '用户名', type: 'text', when: is('Transmission')},
            {key: 'downloadToolPassword', label: '密码', type: 'password', when: is('Transmission')},
            {key: 'downloadToolPassword', label: 'API Key', type: 'password', when: is('qBittorrent'),
                hint: '使用以 qbt_ 开头的密钥'},
            {key: 'downloadToolPassword', label: 'RPC 密钥', type: 'password', when: is('Aria2'),
                hint: '修改地址后请先保存，再测试连接'},
        ],
    },
    {
        title: '保存位置',
        fields: [
            {
                key: 'downloadPathTemplate', label: '保存位置', type: 'text',
                warn: templateWarn('downloadPathTemplate'),
            },
            {
                key: 'ovaDownloadPathTemplate', label: '剧场版保存位置', type: 'text',
                warn: templateWarn('ovaDownloadPathTemplate'), placeholder: '留空沿用普通下载路径',
            },
        ],
    },
    {
        title: '下载行为',
        fields: [
            {key: 'downloadCount', label: '同时下载限制', type: 'number', min: 0, hint: '0 表示不限制'},
            {key: 'downloadRetry', label: '下载重试次数', type: 'number', min: 0},
            {key: 'delayedDownload', label: '延迟下载', type: 'number', min: 0, suffix: '分钟'},
            {key: 'delete', label: '自动删除已完成任务', type: 'switch',
                warn: c => c.delete && c.standbyRss && !c.coexist &&
                    '已启用备用 RSS 且关闭多字幕组共存。下载新版本前，服务可能删除相同季集的任务、文件和目录。'},
            {key: 'awaitStalledUP', label: '等待做种完毕', type: 'switch', disabledWhen: c => !c.delete},
            {key: 'deleteStandbyRSSOnly', label: '只清理被主来源替换的备用任务', type: 'switch', disabledWhen: c => !c.delete,
                hint: '开启后不再自动清理普通已完成任务'},
        ],
    },
    {
        title: 'qBittorrent',
        note: '速度填 0 表示不限。分享率与两项时长填 -2 沿用全局设置，填 -1 停用该限制。',
        fields: [
            {key: 'dlLimit', label: '下载速度限制', type: 'number', min: 0, suffix: 'KiB/s', max: Number.MAX_SAFE_INTEGER},
            {key: 'upLimit', label: '上传速度限制', type: 'number', min: 0, suffix: 'KiB/s', max: Number.MAX_SAFE_INTEGER},
            {key: 'ratioLimit', label: '分享率', type: 'number', min: -2},
            {key: 'seedingTimeLimit', label: '总做种时长', type: 'number', min: -2, suffix: '分钟'},
            {key: 'inactiveSeedingTimeLimit', label: '非活跃时长', type: 'number', min: -2, suffix: '分钟'},
            {key: 'qbContentLayout', label: '内容布局', type: 'select', items: QB_CONTENT_LAYOUT,
                hint: '种子内容外面要不要套一层文件夹，「原始」保持种子自带的结构'},
            {key: 'qbUseDownloadPath', label: '使用 qb 自身的保存路径', type: 'switch',
                hint: '未下载完成的放临时目录，并复制种子文件'},
        ],
    },
    {
        title: '优先保留',
        note: 'qBittorrent 按关键词顺序决定保留哪个版本。排在前面的优先。',
        fields: [
            {key: 'priorityKeywordsEnable', label: '启用', type: 'switch'},
            {
                key: 'priorityKeywords', label: '关键词', type: 'list',
                disabledWhen: c => !c.priorityKeywordsEnable,
            },
        ],
    },
    {
        /* 上游「下载」页里有这一项（Download.vue 的 <el-form-item label="自定义标签">），
           我们之前只做了订阅级的标签（AniEditDialog），漏了这个全局的 —— 它是给所有
           下载任务统一打的标签，qBittorrent 那边靠它归类。 */
        title: '自定义标签',
        note: '给所有下载任务统一打的标签，与单条订阅自己的标签叠加',
        fields: [
            {key: 'customTags', label: '标签', type: 'list'},
        ],
    },
]

/* ══════════════ 基本设置（9 个折叠面板） ══════════════ */

export const BASIC_SECTIONS: SectionDef[] = [
    {
        title: '页面设置',
        note: '外观、主题色与显示项在本 WebUI 里即时生效，存在浏览器本地',
        fields: [
            {
                key: 'sortType', label: '排序方式', type: 'select', items: [
                    {title: '评分', value: 'SCORE'},
                    {title: '拼音', value: 'PINYIN'},
                    {title: '下载时间', value: 'DOWNLOAD_TIME'},
                ],
            },
            {key: 'customCss', label: '自定义 CSS', type: 'textarea',
                hint: '与内置界面共用内容，两套界面的样式选择器可能不同。保存后刷新页面查看。'},
            {key: 'customJs', label: '自定义 JS', type: 'textarea', hint: '仅添加可信代码。保存后刷新页面加载。'},
        ],
    },
    {
        title: '添加订阅',
        fields: [
            {key: 'downloadNew', label: '只下载最新集', type: 'switch'},
            {key: 'titleYear', label: '标题带年份', type: 'switch'},
            {key: 'offset', label: '自动推断剧集偏移', type: 'switch'},
            /*
             * 上游 3.2.56（598c689）把「自动偏移」拆成两种算法：
             * AutoOffset 本地按 RSS 最小集数对齐，BgmOffset 跟随 Bangumi 条目的放送日期。
             * 默认 AUTO_OFFSET —— 就是拆之前那套行为，老后端上没有这个键，读出来是空，
             * 控件显示为空但不会写坏什么（保存时原样传回，不认识的字段那边忽略）。
             */
            {key: 'offsetType', label: '自动偏移方式', type: 'select', items: [
                {title: '按 RSS 集数对齐', value: 'AUTO_OFFSET'},
                {title: '按 Bangumi 放送日期', value: 'BGM_OFFSET'},
            ], disabledWhen: c => !c.offset},
            {key: 'bgmJpName', label: 'BGM 日语标题', type: 'switch'},
            {key: 'tmdbId', label: '标题带 tmdbId', type: 'switch'},
            {key: 'tmdbIdPlexMode', label: 'Plex 命名方式', type: 'switch', disabledWhen: c => !c.tmdbId},
            {key: 'tmdb', label: '使用 TMDB 标题', type: 'switch'},
            {key: 'tmdbAnime', label: '仅获取动漫', type: 'switch'},
            {key: 'tmdbOriginalName', label: '使用 TMDB 原标题', type: 'switch', hint: '使用原标题时，优先于翻译和罗马音'},
            {key: 'tmdbRomaji', label: '优先获取罗马音', type: 'switch'},
            {key: 'tmdbLanguage', label: 'TMDB 语言', type: 'select', items: TMDB_LANGS},
            // 这两个上游是互斥的：开一个另一个就置灰
            {key: 'enabledExclude', label: '默认启用全局排除', type: 'switch', disabledWhen: c => !!c.importExclude && !c.enabledExclude, hint: '订阅会跟随全局规则的后续改动'},
            {key: 'importExclude', label: '默认导入全局排除', type: 'switch', disabledWhen: c => !!c.enabledExclude && !c.importExclude, hint: '只在添加时复制一份规则'},
            {key: 'bgmImageSize', label: '封面质量', type: 'select', items: BGM_IMAGE},
            {key: 'customEpisode', label: '自定义集数规则', type: 'switch'},
            {key: 'customEpisodeStr', label: '集数正则', type: 'text', hint: '按服务端 Java 正则解析，请用订阅预览核对结果', disabledWhen: c => !c.customEpisode},
            {key: 'customEpisodeGroupIndex', label: '捕获组序号', type: 'number', min: 0, hint: '0 取完整匹配，1 取第一组',
                disabledWhen: c => !c.customEpisode},
            {key: 'upload', label: '默认开启自动上传', type: 'switch'},
            /*
             * 3.2.48（9000616）起「重名怎么办」不再是一个全局开关，改成添加那一步撞名才问一次
             * （见 AniBatchDialog）。键留着：3.2.48 以前的后端只认它。
             */
            {key: 'replace', label: '允许替换重名订阅（3.2.48 前）', type: 'switch',
                when: c => 'replace' in c},
        ],
    },
    {
        title: '重命名设置',
        fields: [
            {key: 'rename', label: '自动重命名', type: 'switch'},
            {key: 'renameSleepSeconds', label: '重命名间隔', type: 'number', min: 5, suffix: '秒', hint: '至少 5 秒。保存新间隔会重启后台任务'},
            {key: 'maxFileNameBytes', label: '最大文件名长度', type: 'number', min: 0, suffix: '字节',
                when: c => 'maxFileNameBytes' in c || !('maxFileNameLength' in c),
                hint: '按 UTF-8 字节计算，不含扩展名。0 表示不限'},
            {key: 'maxFileNameLength', label: '最大文件名长度', type: 'number', min: 0,
                when: c => !('maxFileNameBytes' in c) && 'maxFileNameLength' in c, hint: '不含扩展名，0 表示不限'},
            {key: 'renameTemplate', label: '重命名模板', type: 'text', placeholder: '留空采用默认模板', warn: templateWarn('renameTemplate')},
            {key: 'renameDelYear', label: '剔除年份', type: 'switch', hint: '如 (2024)'},
            {key: 'renameDelTmdbId', label: '剔除 tmdbId', type: 'switch', hint: '如 [tmdbid=242143]'},
            {key: 'subtitleIndependentFolderEnabled', label: '字幕独立文件夹', type: 'switch'},
            {key: 'subtitleIndependentFolderName', label: '字幕文件夹名', type: 'text',
                disabledWhen: c => !c.subtitleIndependentFolderEnabled},
        ],
    },
    {
        title: '刮削设置',
        note: '自动刮削关闭后，其他功能仍可查询 TMDB。追更期间刮削可能替换本地图片。',
        fields: [
            {key: 'scrape', label: '自动刮削', type: 'switch'},
            {key: 'followDay', label: '追更天数', type: 'number', min: 0},
            {key: 'bangumiIniEnabled', label: '生成 bangumi.ini', type: 'switch'},
            {key: 'tmdbApi', label: 'TMDB API', type: 'text'},
            {key: 'tmdbApiKey', label: 'TMDB API Key', type: 'password'},
            {key: 'tmdbImage', label: 'TMDB 图片地址', type: 'text'},
        ],
    },
    {
        title: 'RSS 设置',
        fields: [
            {key: 'rss', label: 'RSS 总开关', type: 'switch'},
            {key: 'rssSleepMinutes', label: 'RSS 间隔', type: 'number', min: 1, suffix: '分钟', hint: '保存新间隔会重启后台任务'},
            {key: 'rssTimeout', label: 'RSS 超时', type: 'number', min: 1, suffix: '秒'},
            {key: 'fileExist', label: '文件已下载自动跳过', type: 'switch'},
            {key: 'autoDisabled', label: '完结后自动禁用订阅', type: 'switch'},
            {key: 'completed', label: '完结迁移', type: 'switch'},
            {key: 'completedPathTemplate', label: '完结迁移位置', type: 'text', warn: templateWarn('completedPathTemplate'), disabledWhen: c => !c.completed},
            {key: 'updateTotalEpisodeNumber', label: '自动更新总集数', type: 'switch'},
            {key: 'forceUpdateTotalEpisodeNumber', label: '强制更新总集数', type: 'switch',
                disabledWhen: c => !c.updateTotalEpisodeNumber},
            {key: 'skip5', label: '跳过 x.5 集', type: 'switch'},
            {key: 'omit', label: '检测遗漏集数', type: 'switch'},
            {key: 'procrastinating', label: '摸鱼检测', type: 'switch'},
            {key: 'procrastinatingDay', label: '摸鱼天数', type: 'number', min: 1, suffix: '天',
                disabledWhen: c => !c.procrastinating},
            {key: 'procrastinatingMasterOnly', label: '仅主 RSS 参与摸鱼检测', type: 'switch',
                disabledWhen: c => !c.procrastinating},
            {key: 'standbyRss', label: '备用 RSS', type: 'switch'},
            /*
             * 3.2.52（e34893f）起上游删了这个字段：备用源改成在「浏览番剧列表」里
             * 勾选多个字幕组时一起提交（RssToAniDTO.standbyRssList），
             * 不再靠一个全局开关把所有订阅的主源都复制一份。键留着给老后端。
             */
            {key: 'copyMasterToStandby', label: '添加订阅时复制主 RSS 到备用（3.2.52 前）', type: 'switch',
                disabledWhen: c => !c.standbyRss,
                when: c => 'copyMasterToStandby' in c},
            /* 共存模式是「同一集留多个字幕组的版本」，靠的就是备用源；
               总开关关着的时候上游这一项也是禁用的 */
            {key: 'coexist', label: '多字幕组共存模式', type: 'switch',
                hint: '关闭共存并启用自动删除时，新版本可能替换同季同集的本地文件。',
                disabledWhen: c => !c.standbyRss},
        ],
    },
    {
        title: 'Trackers',
        fields: [
            {key: 'autoTrackersUpdate', label: '自动更新 Trackers', type: 'switch',
                disabledWhen: c => is('Transmission')(c) && !c.autoTrackersUpdate,
                warn: c => is('Transmission')(c) && '当前版本的 Transmission 不支持更新 Trackers。'},
            {key: 'trackersUpdateUrls', label: '更新地址', type: 'textarea', hint: '每行一个 HTTP 或 HTTPS 地址，内容应为纯文本列表'},
        ],
    },
    {
        title: 'Bangumi',
        fields: [
            {key: 'bgmApi', label: 'Bangumi API', type: 'text'},
            {
                key: 'bgmTokenType', label: 'Token 方式', type: 'select', items: [
                    {title: '手动填写', value: 'INPUT'},
                    {title: 'OAuth 授权', value: 'AUTO'},
                ],
            },
            {key: 'bgmToken', label: 'Token', type: 'password', when: c => c.bgmTokenType !== 'AUTO'},
            {key: 'bgmAppID', label: 'App ID', type: 'text', when: c => c.bgmTokenType === 'AUTO'},
            {key: 'bgmAppSecret', label: 'App Secret', type: 'password', when: c => c.bgmTokenType === 'AUTO'},
            {key: 'bgmRedirectUri', label: '回调地址', type: 'text', when: c => c.bgmTokenType === 'AUTO'},
        ],
    },
    {
        title: '其他',
        fields: [
            {key: 'mikanHost', label: 'Mikan Host', type: 'text'},
            {key: 'githubToken', label: 'GitHub Token', type: 'password'},
            {key: 'logsMax', label: '最大日志条数', type: 'number', min: 0, max: 512},
            {key: 'debug', label: 'DEBUG 日志', type: 'switch'},
            {key: 'apiKey', label: 'API Key', type: 'password', hint: '此密钥还可访问其他受保护的接口，请妥善保管'},
        ],
    },
]

/**
 * 自动备份。上游 3.2.37（53dfa23）把这两项从「其他」挪到了备份那块，和导入导出放一起 ——
 * 找「备份」的人不会去「其他」里翻。字段名没变，新老后端都认。
 */
export const BACKUP_SECTION: SectionDef = {
    title: '自动备份',
    fields: [
        {key: 'configBackup', label: '设置自动备份', type: 'switch'},
        {key: 'configBackupDay', label: '备份保留天数', type: 'number', min: 1, suffix: '天',
            hint: '至少保留 1 天。停用自动备份后，手动导入仍可能按此天数清理历史备份。'},
    ],
}

/* ══════════════ 其余标签页 ══════════════ */

export const EXCLUDE_SECTION: SectionDef = {
    title: '全局排除',
    note: '按 Java 正则匹配资源标题。匹配字面点号请用 \\.。仅对某个字幕组生效时可写 {{字幕组名}}:720[Pp]。',
    fields: [{key: 'exclude', label: '排除规则', type: 'list', hint: '命中任一规则即跳过下载，可在单条订阅中关闭。'}],
}

export const PROXY_SECTION: SectionDef = {
    title: '代理设置',
    note: '测试目标为 api.bgm.tv。修改代理服务器或认证信息后请先保存，再测试。',
    fields: [
        {key: 'proxy', label: '启用代理', type: 'switch'},
        {
            key: 'proxyType', label: '协议类型', type: 'select',
            items: [
                {title: 'HTTP', value: 'HTTP'},
                {title: 'SOCKS', value: 'SOCKS'},
            ],
            disabledWhen: c => !c.proxy,
        },
        {key: 'proxyHost', label: '地址', type: 'text', disabledWhen: c => !c.proxy},
        {key: 'proxyPort', label: '端口', type: 'number', min: 1, max: 65535, disabledWhen: c => !c.proxy},
        {key: 'proxyUsername', label: '用户名', type: 'text', disabledWhen: c => !c.proxy},
        {key: 'proxyPassword', label: '密码', type: 'password', disabledWhen: c => !c.proxy},
        {key: 'proxyList', label: '代理列表', type: 'textarea', hint: '每行一个主机名，同时匹配其子域名。列表为空时全部直连。', disabledWhen: c => !c.proxy},
    ],
}

export const LOGIN_SECTIONS: SectionDef[] = [
    {
        title: '账号',
        note: '新密码留空保留原密码。修改用户名或密码后需重新登录。',
        fields: [],   // 账号密码要特殊处理（提交时做 MD5），在组件里单独渲染
    },
    {
        title: '会话',
        fields: [
            {key: 'loginEffectiveHours', label: '登录有效时间', type: 'number', min: 0, suffix: '小时', hint: '0 表示不按时间过期'},
            {key: 'multiLoginForbidden', label: '禁止多端登录', type: 'switch', hint: '新设备登录时，原会话将失效'},
        ],
    },
    {
        title: '访问控制',
        fields: [
            {key: 'innerIP', label: '仅允许内网 IP 访问', type: 'switch', hint: '保存后可能无法从当前网络访问'},
            {key: 'verifyLoginIp', label: '校验登录 IP', type: 'switch', hint: '切换网络后可能需要重新登录'},
            {key: 'limitLoginAttempts', label: '限制尝试次数', type: 'switch',
                hint: '连续失败 30 次后封禁 24 小时'},
            {key: 'allowCors', label: '允许跨域', type: 'switch', hint: '允许其他来源的网页跨域请求服务'},
            {key: 'ipWhitelist', label: '启用 IP 白名单', type: 'switch', hint: '匹配地址将获得免登录访问权限'},
            {key: 'ipWhitelistStr', label: 'IP 白名单', type: 'textarea', hint: '每行一个 IP 或 IPv4 网段，留空不授予免登录权限。测试只检查已保存的规则。', disabledWhen: c => !c.ipWhitelist},
            {key: 'reverseProxyTrustIpListEnabled', label: '信任反代来源 IP', type: 'switch', hint: '只信任受控的反向代理，否则客户端来源可能被误判'},
            {key: 'reverseProxyTrustIpList', label: '受信任的反代 IP', type: 'list',
                disabledWhen: c => !c.reverseProxyTrustIpListEnabled},
        ],
    },
]
