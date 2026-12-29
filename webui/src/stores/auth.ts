import {defineStore} from 'pinia'
import {computed, ref} from 'vue'
import * as api from '@shared/api'
import {useConfigStore} from './config'
import {useAniStore} from './ani'
import {useTorrentsStore} from './torrents'
import {useLogsStore} from './logs'
import {getToken, setToken} from '@shared/http'
import {authenticatePasskey, checkWhitelist} from '@shared/passkey'

const USER_KEY = 'ani-rss-remembered-username'
const LEGACY_KEY = 'rememberThePassword'

/** 旧版在同一对象里保存明文密码。先移除原值，即使 JSON 已损坏也不留副本。 */
function loadUsername(): string {
    try {
        const raw = localStorage.getItem(LEGACY_KEY)
        if (raw !== null) {
            localStorage.removeItem(LEGACY_KEY)
            const old = JSON.parse(raw)
            if (old?.remember === true && typeof old.username === 'string' && old.username.trim()) {
                localStorage.setItem(USER_KEY, old.username.trim())
            }
        }
    } catch {
        // 损坏的旧记录不影响登录。
    }
    return localStorage.getItem(USER_KEY) || ''
}

export const useAuthStore = defineStore('auth', () => {
    const token = ref(getToken())
    const rememberedUser = ref(loadUsername())
    const loading = ref(false)
    // 白名单只在当前页面有效。刷新后重新向服务端确认，不向其他接口发送虚构的令牌。
    const allowlisted = ref(false)
    const isLoggedIn = computed(() => !!token.value || allowlisted.value)
    let revision = 0

    // 在进入敏感操作时锁定身份。白名单由后端确认，不需要也不会生成 token。
    // 即使退出后用同一个账号重新登录，旧表单和迟到的预检也不能继续写入。
    function captureSession() {
        const start = revision
        const credential = token.value
        const whitelist = allowlisted.value
        const valid = !!credential || whitelist
        return () => valid && start === revision && whitelist === allowlisted.value &&
            credential === token.value && credential === getToken()
    }

    function acceptToken(value: string) {
        if (!value?.trim()) throw new Error('Missing token')
        setToken(value)
        token.value = value
        allowlisted.value = false
    }

    // 显式退出、403 或已尝试其他登录方式后，不让迟到的白名单探测把用户带回应用。
    async function whitelistLogin(signal: AbortSignal, automatic: boolean) {
        if (getToken() || loading.value) return 'denied'
        const current = revision
        if (!automatic) loading.value = true
        try {
            if (!await checkWhitelist() || signal.aborted || current !== revision || getToken()) return 'denied'
            if (automatic && current !== 0) return 'manual'
            revision++
            allowlisted.value = true
            return 'allowed'
        } finally {
            if (!automatic) loading.value = false
        }
    }

    async function passkeyLogin(signal: AbortSignal) {
        if (loading.value) return false
        const current = ++revision
        loading.value = true
        try {
            const value = await authenticatePasskey(signal)
            if (signal.aborted || current !== revision) return false
            acceptToken(value)
            return true
        } finally {
            loading.value = false
        }
    }

    async function login(username: string, password: string, keep: boolean) {
        if (loading.value) return false
        const current = ++revision
        loading.value = true
        try {
            // api.login 内部做 MD5，这里必须传明文
            const t = await api.login({username, password})
            if (current !== revision) return false
            acceptToken(t)
            rememberedUser.value = keep ? username : ''
            if (keep) localStorage.setItem(USER_KEY, username)
            else localStorage.removeItem(USER_KEY)
            return true
        } finally {
            loading.value = false
        }
    }

    function logout() {
        revision++
        allowlisted.value = false
        token.value = ''
        setToken('')
        useConfigStore().invalidate()
        useAniStore().invalidate()
        useTorrentsStore().invalidate()
        useLogsStore().invalidate()
    }

    return {token, rememberedUser, loading, allowlisted, isLoggedIn, captureSession, login, whitelistLogin, passkeyLogin, logout}
})
