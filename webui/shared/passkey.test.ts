/** Node 离线回归。只使用下面的 Credential 和 fetch 替身，不访问系统凭据。 */
import assert from 'node:assert/strict'
import {setErrorHandler, setUnauthorizedHandler} from './http.ts'
import {
    authenticatePasskey, checkWhitelist, deletePasskey, listPasskeys, passkeyMessage,
    passkeyStatus, passkeyUnavailable, registerPasskey, renamePasskey,
} from './passkey.ts'

const origin = new URL('https://ani.example.test/ani/index.html')
const browser = {location: origin, isSecureContext: true, PublicKeyCredential: {}}
const fixture = {id: 'record-id', name: '设备', rpId: origin.hostname, createdAt: 100, lastUsedAt: 0,
    transports: ['internal'], backupState: true}
const descriptor = {type: 'public-key', id: '-_8', transports: ['internal']}
const login = {challengeId: 'login-1', publicKey: {challenge: 'AQI', rpId: origin.hostname,
    allowCredentials: [descriptor], userVerification: 'required', timeout: 60000}}
const register = {challengeId: 'add-1', publicKey: {challenge: 'AwQ', rp: {id: origin.hostname, name: 'ANI-RSS'},
    user: {id: 'BQ', name: 'test', displayName: 'test'}, authenticatorSelection: {userVerification: 'required'},
    excludeCredentials: [descriptor], pubKeyCredParams: [{type: 'public-key', alg: -7}]}}
const bytes = (...values: number[]) => new Uint8Array(values).buffer
const controller = new AbortController()
const {signal} = controller
let prompts = 0
const credentials = {
    async get(request: CredentialRequestOptions) {
        prompts++
        assert.equal(request.signal, signal)
        assert.deepEqual(request.publicKey, {...login.publicKey, challenge: new Uint8Array([1, 2]),
            allowCredentials: [{...descriptor, id: new Uint8Array([251, 255])}]})
        return {rawId: bytes(251, 255), response: {authenticatorData: bytes(3), clientDataJSON: bytes(4),
            signature: bytes(5, 6), userHandle: null}}
    },
    async create(request: CredentialCreationOptions) {
        prompts++
        assert.equal(request.signal, signal)
        assert.deepEqual(request.publicKey, {...register.publicKey, challenge: new Uint8Array([3, 4]),
            user: {...register.publicKey.user, id: new Uint8Array([5])},
            excludeCredentials: [{...descriptor, id: new Uint8Array([251, 255])}]})
        return {response: {attestationObject: bytes(251, 255), clientDataJSON: bytes(1), getTransports: () => ['internal']}}
    },
}
const storage = new Map([['authorization', 'test-token']])
Object.defineProperties(globalThis, {
    location: {value: origin}, window: {value: browser}, navigator: {value: {credentials}},
    localStorage: {value: {getItem: (key: string) => storage.get(key), removeItem: (key: string) => storage.delete(key)}},
})
let unauthorized = 0
const errors: string[] = []
setErrorHandler(message => errors.push(message))
setUnauthorizedHandler(() => unauthorized++)

const calls: string[] = []
const replies = new Map<string, unknown>()
const payloads = new Map<string, unknown>()
function reply(path: string, data?: unknown, code: number | null = 200) {
    replies.set(path, {code, data, t: Date.now()})
}
globalThis.fetch = async (url, init) => {
    assert.equal(init?.method, 'POST')
    const path = new URL(String(url)).pathname.replace(/^\/ani\/api\//, '')
    calls.push(path)
    assert.ok(replies.has(path), 'unexpected request ' + path)
    const token = new Headers(init?.headers).get('Authorization')
    if (path === 'testIpWhitelist' || path === 'passkey/status') assert.equal(token, null)
    else assert.equal(token, 'test-token')
    if (init?.body) payloads.set(path, JSON.parse(String(init.body)))
    return Response.json(replies.get(path))
}

for (const href of ['http://nas.lan/', 'https://192.168.0.1/', 'https://[::1]/', 'http://127.0.0.1/']) {
    browser.location = new URL(href)
    assert.match(passkeyUnavailable('get'), /HTTPS/)
    await assert.rejects(registerPasskey('', signal))
    await assert.rejects(authenticatePasskey(signal))
}
browser.location = new URL('http://localhost:7789/')
assert.equal(passkeyUnavailable('create'), '')
browser.location = origin
browser.isSecureContext = false
assert.ok(passkeyUnavailable('get'))
browser.isSecureContext = true
assert.equal(passkeyUnavailable('get'), '')
assert.deepEqual(calls, [])

for (const code of [null, 201, 403, 404, 500, 200]) {
    reply('testIpWhitelist', undefined, code)
    assert.equal(await checkWhitelist(), code === 200)
}
reply('passkey/status', undefined, 404)
await assert.rejects(passkeyStatus())
reply('passkey/status', {available: true, hasPasskey: 'false'})
await assert.rejects(passkeyStatus())
reply('passkey/status', {available: true, hasPasskey: true})
assert.equal((await passkeyStatus()).hasPasskey, true)
assert.equal(prompts, 0)
assert.equal(unauthorized, 0)

reply('passkey/login/options', login)
reply('passkey/login/verify', 'new-token')
assert.equal(await authenticatePasskey(signal), 'new-token')
assert.deepEqual(payloads.get('passkey/login/verify'), {challengeId: 'login-1', credentialId: '-_8',
    authenticatorData: 'Aw', clientDataJSON: 'BA', signature: 'BQY', userHandle: ''})
reply('passkey/register/options', register)
reply('passkey/register/verify', fixture)
assert.deepEqual(await registerPasskey('  设备 ', signal), fixture)
assert.deepEqual(payloads.get('passkey/register/verify'), {challengeId: 'add-1', name: '设备',
    attestationObject: '-_8', clientDataJSON: 'AQ', transports: ['internal']})
assert.equal(prompts, 2)
assert.equal(storage.get('authorization'), 'test-token')

reply('passkey/list', [fixture])
reply('passkey/rename')
reply('passkey/delete')
assert.deepEqual(await listPasskeys(), [fixture])
await renamePasskey(fixture.id, '  新名称  ')
await deletePasskey(fixture.id)
assert.deepEqual(payloads.get('passkey/rename'), {id: 'record-id', name: '新名称'})
assert.deepEqual(payloads.get('passkey/delete'), {id: 'record-id'})
reply('passkey/list', null)
await assert.rejects(listPasskeys())

reply('passkey/login/verify', '')
await assert.rejects(authenticatePasskey(signal))
reply('passkey/login/options', {...login, publicKey: {...login.publicKey, rpId: 'elsewhere.example.test'}})
await assert.rejects(authenticatePasskey(signal), {name: 'SecurityError'})
assert.equal(prompts, 3)
reply('passkey/login/options', login)
calls.length = 0
credentials.get = async () => { throw new DOMException('', 'NotAllowedError') }
await assert.rejects(authenticatePasskey(signal), {name: 'NotAllowedError'})
assert.match(passkeyMessage(new DOMException('', 'NotAllowedError')), /取消/)
controller.abort()
await assert.rejects(registerPasskey('', signal), {name: 'AbortError'})
assert.equal(calls.some(path => path.endsWith('/verify')), false)
assert.equal(prompts, 3)
reply('passkey/list', undefined, 403)
await assert.rejects(listPasskeys())
assert.equal(unauthorized, 1)
assert.deepEqual(errors, [])
console.log('通行密钥 · 访问环境、白名单、状态、模拟登录与注册、列表、重命名、移除、取消及失效处理通过')
