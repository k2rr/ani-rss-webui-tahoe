import type {PluginInfo} from './types'

/** 正式发行采用 ASSP 的 WebUI 命名规则。4.x 服务通过附件名识别更新。 */
export const APP_ID = 'ani-rss-plugin-webui-tahoe'
export const APP_FILENAME = APP_ID + '.jar'
/** 旧验收包只用作手动切换与回退，禁止作为正式版的更新目标。 */
export const PREVIEW_ID = 'ani-rss-webui-appui'
export const APP_NAME = 'Tahoe WebUI'
export const APP_TAGLINE = '一湖光影，四季新番。'
// 原版插件市场的简介限两行。长版介绍留在项目首页。
export const APP_DESCRIPTION = APP_TAGLINE + '为 ANI-RSS 重新设计的 macOS 风格界面，把最动人的色彩留给番剧。'
export const APP_TARGET = 'appui'
export const APP_MIN_VERSION = '4.1.7'
export const PREVIEW_VERSION = '0.9.0'
export const PLAYER_SOURCE = 'a1c570bb8db4929cbb410093595143c8efcbacbd'

export interface Distribution {
    channel: 'acceptance' | 'store'
    id: string
    filename: string
    version: string
    name: string
    minVersion: string
    type: 'webui'
    author: string
    description: string
    owner: string
    repo: string
    homepage: string
    tags: string[]
}

export function distribution(env: Record<string, string | undefined>): Distribution | null {
    const channel = env.ANI_RSS_CHANNEL
    if (!channel) return null
    if (channel !== 'acceptance' && channel !== 'store') throw new Error('未知的发行通道')
    let version = PREVIEW_VERSION, owner = '', repo = '', author = '本地验收'
    if (channel === 'store') {
        const location = (env.ANI_RSS_REPOSITORY || '').trim()
        const parts = location.split('/')
        if (parts.length !== 2 || !/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/i.test(parts[0]) ||
            !/^[\w.-]{1,100}$/.test(parts[1]) || /(^\.|\.\.|\.git$|\.$)/i.test(parts[1])
            || /^(?:owner|example|your-?name|todo|undefined|null)$/i.test(parts[0])
            || location.toLowerCase() === 'zzzwannasleep/assp') {
            throw new Error('请用 ANI_RSS_REPOSITORY 指定独立的 GitHub 仓库 owner/repo')
        }
        ;[owner, repo] = parts
        author = (env.ANI_RSS_AUTHOR || owner).trim()
        if (!author || /[\x00-\x1f<>]/.test(author)) throw new Error('请填写有效的作者名')
        version = env.ANI_RSS_RELEASE_VERSION || ''
        if (!/^[1-9]\d{0,8}\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/.test(version))
            throw new Error('请用 ANI_RSS_RELEASE_VERSION 指定正式版本，例如 1.0.0')
    }
    const id = channel === 'store' ? APP_ID : PREVIEW_ID
    return {
        channel, id, filename: id + '.jar', version, name: APP_NAME,
        minVersion: APP_MIN_VERSION, type: 'webui', author, owner, repo, tags: ['WebUI'],
        homepage: owner ? 'https://github.com/' + owner + '/' + repo : '',
        description: APP_DESCRIPTION,
    }
}

/** 已安装且身份完整匹配时，关于页才承认它是本应用。拒绝其它来源的同名插件。 */
export function ownPlugin(profile: Distribution, p: PluginInfo): boolean {
    return p.installed === true && p.id === profile.id && p.type === 'webui' && p.filename === profile.filename &&
        (p.owner || '').toLowerCase() === profile.owner.toLowerCase() && (p.repo || '').toLowerCase() === profile.repo.toLowerCase()
}

/** 服务端按文件名合并市场和本地记录。不能只凭「已安装」认定更新来自当前发行仓库。 */
export function conflictingPlugin(profile: Distribution | null, p: PluginInfo): boolean {
    if (!profile) return false
    const same = (a?: string, b?: string) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase()
    if (!same(p.filename, profile.filename) && !same(p.id, profile.id)) return false
    return !ownPlugin(profile, {...p, installed: true})
}

export function storeEntry(profile: Distribution) {
    if (profile.channel !== 'store') throw new Error('验收包不能生成商店条目')
    const {channel: _channel, ...entry} = profile
    return entry
}

export function buildMarker(profile: Distribution): string {
    return [profile.id, profile.version, profile.channel, profile.owner, profile.repo].join('|')
}
