import {collectionMagnetPlugin} from './pluginFields.ts'
import type {PluginInfo, PluginSource} from './types'

export const resolverId = 'ani-rss-plugin-collection-magnet'
export const resolverFilename = resolverId + '.jar'
// 两个固定地址都由 Tahoe 维护，不采用服务或插件源返回的链接。
export const resolverRepository = 'https://github.com/k2rr/' + resolverId
export const resolverReleasePage = resolverRepository + '/releases'

export type ResolverState = 'ready' | 'missing' | 'installed' | 'incompatible' | 'unknown' | 'unloaded'
type Discovery = {
    runtime: (signal: AbortSignal) => Promise<PluginInfo[]>
    inventory: (signal: AbortSignal) => Promise<PluginSource>
}

/** 运行中的实现类和磁盘上的安装包用不同标识。注册表读不到时可手动尝试，不让代理故障变成安装建议。 */
export async function discoverResolver(api: Discovery, signal: AbortSignal, current: () => boolean): Promise<ResolverState> {
    let absent = false
    try {
        if (!current() || signal.aborted) return 'unknown'
        const loaded = await api.runtime(signal)
        if (!current() || signal.aborted || !Array.isArray(loaded)) return 'unknown'
        if (loaded.some(p => p?.id === collectionMagnetPlugin)) return 'ready'
        if (loaded.some(p => typeof p?.id !== 'string' || !p.id.trim())) return 'unknown'
        absent = true
        // 仅在运行时明确缺失时读取一次本地安装清单，不强制刷新远程源。
        const items = (await api.inventory(signal))?.plugins
        if (!current() || signal.aborted || !Array.isArray(items)) return 'unloaded'
        const matches = items.filter(p => p?.filename === resolverFilename || p?.id === resolverId)
        const found = matches.find(p => p.installed === true)
        if (found) return found.compatible === false ? 'incompatible' : 'installed'
        if (matches.some(p => p.installed !== false) ||
            items.some(p => !p || typeof p.filename !== 'string' || !p.filename.trim())) return 'unloaded'
        return 'missing'
    } catch {
        return absent ? 'unloaded' : 'unknown'
    }
}
