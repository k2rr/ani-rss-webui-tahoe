/** 仅在发起授权的标签页保存一次性 state。授权码和密钥均不进入浏览器存储或登录跳转地址。 */
const lifetime = 15 * 60 * 1000
type StorageAPI = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
type Ticket = {state: string; time: number; path: string}
export type Callback = {code: string; problem: string; saved?: boolean}
const key = (base: string) => 'ani-rss:bgm:' + new URL(base).pathname
export function callbackUri(base: string) {
    return new URL('bgm-oauth-callback', base).href
}
export function validRedirect(base: string, uri: string) {
    return [base, new URL('index.html', base).href, callbackUri(base), callbackUri(base) + '.html'].includes(uri)
}
export function authorizeBgm(base: string, app: string, redirect: string, storage: StorageAPI) {
    if (!app.trim() || !validRedirect(base, redirect)) throw new Error('请先核对 Bangumi 回调地址')
    const state = Array.from(crypto.getRandomValues(new Uint8Array(24)), n => n.toString(16).padStart(2, '0')).join('')
    const url = new URL('https://bgm.tv/oauth/authorize')
    url.search = new URLSearchParams({client_id: app.trim(), response_type: 'code', redirect_uri: redirect, state}).toString()
    const ticket: Ticket = {state, time: Date.now(), path: new URL(redirect).pathname}
    storage.setItem(key(base), JSON.stringify(ticket))
    return url.href
}
export function callbackFields(href: string) {
    const url = new URL(href)
    const hash = new URLSearchParams(url.hash.split('?').slice(1).join('?'))
    const values = (key: string) => [...url.searchParams.getAll(key), ...hash.getAll(key)]
    return {code: values('code'), state: values('state'), error: values('error')}
}
export function recoverBgm(base: string, href: string, storage: StorageAPI): Callback {
    const url = new URL(href)
    const fields = callbackFields(href)
    const invalid = (problem: string) => ({code: '', problem})
    if (fields.error.length) return invalid('授权已取消或被拒绝，ANI-RSS 设置没有改变。')
    if (fields.code.length !== 1 || !fields.code[0].trim()) return invalid('未收到有效授权码，请重新发起授权。')
    const raw = storage.getItem(key(base))
    let ticket: Ticket | undefined
    try { ticket = raw ? JSON.parse(raw) : undefined } catch { /* 旧请求不可恢复 */ }
    if (!ticket || fields.state.length !== 1 || !fields.state[0] || ticket.state !== fields.state[0]
        || !Number.isFinite(ticket.time) || Date.now() - ticket.time > lifetime || Date.now() < ticket.time
        || url.origin !== new URL(base).origin || url.pathname !== ticket.path)
        return invalid('无法核对本次授权。请从当前标签页的 Bangumi 设置重新开始。')
    storage.removeItem(key(base))
    return {code: fields.code[0], problem: ''}
}

export function captureBgm(base: string): Callback | undefined {
    const url = new URL(location.href)
    const named = /\/bgm-oauth-callback(?:\.html)?$/.test(url.pathname) || /^#\/bgm-callback(?:[?]|$)/.test(url.hash)
    const fields = callbackFields(location.href)
    if (!named && !(fields.state.length && (fields.code.length || fields.error.length) && !url.hash)) return
    let result: Callback
    try { result = recoverBgm(base, location.href, sessionStorage) }
    catch { result = {code: '', problem: '此浏览器无法核对授权，请允许标签页使用会话存储。'} }
    history.replaceState(history.state, '', new URL(base).pathname + '#/bgm-callback')
    return result
}
