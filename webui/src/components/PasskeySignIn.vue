<script setup lang="ts">
import {nextTick, onBeforeUnmount, onMounted, ref} from 'vue'
import {passkeyMessage, passkeyStatus, passkeyUnavailable} from '@shared/passkey'
import {useAuthStore} from '@/stores/auth'

const emit = defineEmits<{authenticated: []}>()
const auth = useAuthStore()
const controller = new AbortController()
const {signal} = controller
const showPasskey = ref(false)
const showWhitelist = ref(false)
const pending = ref<'key' | 'ip'>()
const error = ref('')

onMounted(() => {
  if (__DEMO__) return
  void auth.whitelistLogin(signal, true).then(result => {
    if (signal.aborted) return
    if (result === 'allowed') emit('authenticated')
    if (result === 'manual') showWhitelist.value = true
  })
  // 只读状态。凭据请求必须由用户点击触发；旧服务缺少端点时保留原登录表单。
  if (passkeyUnavailable('get')) return
  void passkeyStatus().then(status => {
    if (!signal.aborted) showPasskey.value = status.available && status.hasPasskey
  }).catch(() => {})
})
onBeforeUnmount(() => controller.abort())

async function login(method: 'key' | 'ip', event: MouseEvent) {
  if (pending.value || auth.loading) return
  const button = event.currentTarget as HTMLButtonElement
  pending.value = method
  error.value = ''
  try {
    const ok = method === 'key'
      ? await auth.passkeyLogin(signal)
      : (await auth.whitelistLogin(signal, false)) === 'allowed'
    if (ok && !signal.aborted) emit('authenticated')
    else if (!signal.aborted) error.value = '未能登录，请重新验证或使用账号密码。'
  } catch (e) {
    error.value = passkeyMessage(e)
  } finally {
    pending.value = undefined
    await nextTick()
    if (!signal.aborted && error.value && document.activeElement === document.body) {
      button.focus({preventScroll: true})
    }
  }
}
</script>

<template>
  <div v-if="showPasskey || showWhitelist" class="alternate-login">
    <button v-if="showPasskey" type="button" :disabled="auth.loading || !!pending" @click="login('key', $event)">
      <v-icon icon="mdi-key" size="20" aria-hidden="true"/>
      {{ pending === 'key' ? '正在验证…' : '使用通行密钥登录' }}
    </button>
    <button v-if="showWhitelist" type="button" :disabled="auth.loading || !!pending" @click="login('ip', $event)">
      {{ pending === 'ip' ? '正在检查…' : '通过 IP 白名单登录' }}
    </button>
    <p v-if="error" role="status">{{ error }}</p>
  </div>
</template>

<style scoped>
.alternate-login {
  display: grid;
  gap: 8px;
  margin-top: 12px;
  text-align: center;
}
button {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  gap: 6px;
  min-height: 46px;
  border-radius: var(--ani-radius, 12px);
  background: var(--apl-fill, rgba(var(--v-theme-on-surface), .07));
  color: var(--apl-accent, rgb(var(--v-theme-primary)));
  font-weight: 600;
}
.sign-in button { border-radius: 999px; font-size: 1rem; }
button:disabled { opacity: .55; }
button:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
button:active:enabled { opacity: .7; }
p {
  color: var(--apl-secondary, rgb(var(--v-theme-on-surface)));
  font-size: var(--apl-label, .875rem);
  overflow-wrap: anywhere;
}
@media (forced-colors: active) {
  button { border: 1px solid ButtonText; }
}
</style>
