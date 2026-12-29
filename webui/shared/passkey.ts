import {ApiError, http} from './http.ts'

/** 4.1.7 PasskeyView.id 只供管理用，与登录断言里的 credentialId 不同。 */
export interface PasskeyView {
    id: string
    name: string
    rpId: string
    transports: string[]
    backupState: boolean
    createdAt: number
    lastUsedAt: number
}

interface Status {
    available: boolean
    hasPasskey: boolean
}

/** /testIpWhitelist 不签发令牌，未经后端明确确认不能进入。 */
export async function checkWhitelist(): Promise<boolean> {
    try {
        return (await http.postProbe<void>('api/testIpWhitelist')).code === 200
    } catch {
        return false
    }
}

export async function passkeyStatus(): Promise<Status> {
    const {code, data} = await http.postProbe<Status>('api/passkey/status')
    if (code !== 200 || typeof data?.available !== 'boolean' || typeof data.hasPasskey !== 'boolean') {
        throw new Error('Invalid passkey status')
    }
    return data
}

/** 与 PasskeyService.requireOriginContext 一致。局域网 HTTP 仍可走账号或已配置的 IP 白名单。 */
export function passkeyUnavailable(action: 'get' | 'create'): string {
    const {hostname, protocol} = window.location
    const local = hostname === 'localhost' || hostname.endsWith('.localhost')
    if (!window.isSecureContext || !(protocol === 'https:' || (protocol === 'http:' && local))
        || !hostname || hostname.includes(':') || /^\d+(\.\d+){3}$/.test(hostname)) {
        return '请通过 HTTPS 域名或 localhost 使用通行密钥。IP 地址不受支持。'
    }
    if (!window.PublicKeyCredential || typeof navigator.credentials?.[action] !== 'function') {
        return '当前浏览器不支持通行密钥。'
    }
    return ''
}

export function passkeyMessage(error: unknown) {
    if (error instanceof ApiError) {
        if (error.code === 404) return '当前服务未提供通行密钥功能。'
        if (error.code === 403) return '登录已失效，请重新登录。'
        if (error.message && error.message !== 'error') return error.message
    }
    switch ((error as Error | null)?.name) {
        case 'NotAllowedError':
        case 'AbortError': return '验证已取消或超时。'
        case 'InvalidStateError': return '此通行密钥已经添加过了。'
        case 'SecurityError': return '请检查当前域名、HTTPS 和反向代理设置。'
        case 'NotSupportedError': return '当前设备或浏览器不支持此验证方式。'
        default: return '通行密钥操作未完成，请检查服务连接后重试。'
    }
}

interface Challenge<T> {
    challengeId: string
    publicKey: T
}
type Descriptor = Omit<PublicKeyCredentialDescriptor, 'id'> & {id: string}
type LoginOptions = Omit<PublicKeyCredentialRequestOptions, 'challenge' | 'allowCredentials' | 'extensions'> & {
    challenge: string
    allowCredentials: Descriptor[]
}
type RegisterOptions = Omit<PublicKeyCredentialCreationOptions, 'challenge' | 'excludeCredentials' | 'user' | 'extensions'> & {
    challenge: string
    excludeCredentials: Descriptor[]
    user: PublicKeyCredentialUserEntityJSON
}

// 优先用浏览器的 WebAuthn JSON 转换。旧版浏览器沿用上游的 Base64URL 字段转换。
function decode(value: string) {
    return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
}

function encode(buffer: ArrayBuffer) {
    let binary = ''
    for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte)
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function descriptor(item: Descriptor) {
    return {...item, id: decode(item.id)}
}

function checkChallenge(id: string, challenge: string, rpId?: string) {
    if (!id?.trim() || !challenge) throw new Error('Invalid passkey options')
    if (rpId !== window.location.hostname) throw new DOMException('Unexpected RP ID', 'SecurityError')
}

export async function authenticatePasskey(signal: AbortSignal): Promise<string> {
    if (passkeyUnavailable('get')) throw new DOMException('', 'NotSupportedError')
    const {challengeId, publicKey: options} = await http.postQuiet<Challenge<LoginOptions>>('api/passkey/login/options')
    checkChallenge(challengeId, options.challenge, options.rpId)
    if (!options.allowCredentials?.length) throw new Error('Missing allowed credentials')
    const publicKey = window.PublicKeyCredential.parseRequestOptionsFromJSON?.(options) ?? {
        ...options, challenge: decode(options.challenge), allowCredentials: options.allowCredentials.map(descriptor),
    }
    if (signal.aborted) throw new DOMException('', 'AbortError')
    const key = await navigator.credentials.get({publicKey, signal}) as PublicKeyCredential | null
    if (!key || signal.aborted) throw new DOMException('', 'AbortError')
    const response = key.response as AuthenticatorAssertionResponse
    const token = await http.postQuiet<string>('api/passkey/login/verify', {
        challengeId,
        credentialId: encode(key.rawId),
        authenticatorData: encode(response.authenticatorData),
        clientDataJSON: encode(response.clientDataJSON),
        signature: encode(response.signature),
        userHandle: response.userHandle ? encode(response.userHandle) : '',
    })
    if (!token?.trim()) throw new Error('Missing token')
    return token
}

function validPasskey(key: PasskeyView) {
    return !!(key?.id?.trim() && key.rpId?.trim() && key.name?.trim())
}

export async function registerPasskey(name: string, signal: AbortSignal): Promise<PasskeyView> {
    if (passkeyUnavailable('create')) throw new DOMException('', 'NotSupportedError')
    const {challengeId, publicKey: options} = await http.postQuiet<Challenge<RegisterOptions>>('api/passkey/register/options')
    checkChallenge(challengeId, options.challenge, options.rp.id)
    const publicKey = window.PublicKeyCredential.parseCreationOptionsFromJSON?.(options) ?? {
        ...options, challenge: decode(options.challenge),
        user: {...options.user, id: decode(options.user.id)},
        excludeCredentials: options.excludeCredentials.map(descriptor),
    }
    if (signal.aborted) throw new DOMException('', 'AbortError')
    const key = await navigator.credentials.create({publicKey, signal}) as PublicKeyCredential | null
    if (!key || signal.aborted) throw new DOMException('', 'AbortError')
    const response = key.response as AuthenticatorAttestationResponse
    const saved = await http.postQuiet<PasskeyView>('api/passkey/register/verify', {
        challengeId,
        name: name.trim(),
        attestationObject: encode(response.attestationObject),
        clientDataJSON: encode(response.clientDataJSON),
        transports: response.getTransports?.() ?? [],
    })
    if (!validPasskey(saved)) throw new Error('Invalid registered passkey')
    return saved
}

export async function listPasskeys() {
    const list = await http.postQuiet<PasskeyView[]>('api/passkey/list')
    if (!Array.isArray(list) || !list.every(validPasskey)) throw new Error('Invalid passkey list')
    return list
}

export const renamePasskey = (id: string, name: string) => http.postQuiet<void>('api/passkey/rename', {id, name: name.trim()})
export const deletePasskey = (id: string) => http.postQuiet<void>('api/passkey/delete', {id})
