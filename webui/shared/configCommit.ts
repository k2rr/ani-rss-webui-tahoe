import type {Config} from './types'

// 服务维护、专用接口保存的字段不应随其他表单写回。OAuth 刷新令牌只能由服务换取。
const managed = new Set(['jwtKey', 'tokenId', 'customPluginSources', 'outTradeNo', 'expirationTime',
    'verifyExpirationTime', 'tryOut', 'version', 'bgmRefreshToken'])

function equal(a: unknown, b: unknown): boolean {
    if (a === b) return true
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
    const left = a as Record<string, unknown>, right = b as Record<string, unknown>
    for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
        if (!equal(left[key], right[key])) return false
    }
    return true
}

/** 跨窗口写入前核对服务器。服务自动轮换的令牌不阻止保存，手改令牌时仍需核对。 */
export function staleSettings(draft: Config, saved: Config, latest: Config) {
    for (const raw of new Set([...Object.keys(saved), ...Object.keys(latest)])) {
        if (managed.has(raw)) continue
        if (raw === 'bgmToken' && (draft.bgmTokenType === 'AUTO' || draft.bgmToken === saved.bgmToken)) continue
        const field = raw as keyof Config
        if (field === 'login') {
            if (saved.login?.username !== latest.login?.username) return true
        } else if (!equal(saved[field], latest[field])) return true
    }
    return false
}

/**
 * 4.1.7 的 ConfigService.setConfig 忽略缺省项，始终检查 login 对象。
 * 只发送本次修改的键。login.password 保持空字符串表示不重设密码。
 */
export function configChangeSet(draft: Config, saved?: Config): Config {
    const next = JSON.parse(JSON.stringify(draft)) as Config
    const parts = saved?.version?.replace(/^v/i, '').split('.').map(n => parseInt(n, 10)) || []
    const partial = parts[0] === 4 && (parts[1] > 1 || (parts[1] === 1 && parts[2] >= 7))
    for (const key of Object.keys(next)) {
        const k = key as keyof Config
        if (k === 'login') continue
        if (managed.has(k) || k === 'bgmToken' && (draft.bgmTokenType === 'AUTO' || saved && saved.bgmToken === draft.bgmToken)
            || partial && saved && equal(next[k], saved[k])) {
            delete next[k]
        }
    }
    return next
}
