<script setup lang="ts">
import {computed, onMounted, onUnmounted, ref, useTemplateRef, watch} from 'vue'
import {useAuthStore} from '@/stores/auth'
import {useUiStore} from '@/stores/ui'
import AppMark from './AppMark.vue'
import SymbolIcon from './Symbol.vue'

const props = defineProps<{login: (user: string, pass: string, remember: boolean) => Promise<void>}>()
const auth = useAuthStore()
const ui = useUiStore()
const username = useTemplateRef<HTMLInputElement>('username')
const password = useTemplateRef<HTMLInputElement>('password')
const keep = ref(!!auth.rememberedUser)
const reveal = ref(false)
const submitting = ref(false)
const pending = computed(() => submitting.value || auth.loading)
const missing = ref<'username' | 'password' | null>(null)
watch(pending, busy => {
  if (busy) {
    reveal.value = false
    missing.value = null
  }
})

// 软键盘在 iOS 上只缩小可视区域。页面保持自然滚动，也不干扰双指缩放。
const viewport = window.visualViewport
const resizeTarget = viewport ?? window
const height = ref(window.innerHeight)
const compact = computed(() => height.value < 500)
function resize() {
  height.value = viewport?.scale === 1 ? viewport.height : window.innerHeight
}

onMounted(() => {
  resize()
  resizeTarget.addEventListener('resize', resize)
  // 两个字段都为空时才回填，避免和密码管理器选中的其他账号混用。
  const user = username.value
  const pass = password.value
  if (keep.value && user && pass && !user.value && !pass.value) {
    user.value = auth.rememberedUser
  }
})
onUnmounted(() => resizeTarget.removeEventListener('resize', resize))

function nextField(event: KeyboardEvent) {
  if (event.isComposing || !username.value?.value.trim() || password.value?.value) return
  event.preventDefault()
  password.value?.focus()
}

async function submit() {
  if (pending.value || !username.value || !password.value) return
  // 自动填充未必触发 input，直接取当前值，沿用登录页的 trim 规则。
  const user = username.value.value.trim()
  const pass = password.value.value.trim()
  if (!user || !pass) {
    missing.value = user ? 'password' : 'username'
    const field = user ? password.value : username.value
    field.focus()
    return
  }

  submitting.value = true
  username.value.blur()
  password.value.blur()
  try {
    await props.login(user, pass, keep.value)
  } catch (error) {
    // 接口层已提示业务错误。断网或响应无法解析时补上反馈。
    if (!(error instanceof Error && ui.toasts.some(t => t.color === 'error' && t.text === error.message))) {
      ui.error('暂时无法登录，请检查服务连接后重试。')
    }
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <main class="sign-in" :class="{compact}" :style="{minHeight: height + 'px'}">
    <form method="post" novalidate aria-labelledby="sign-in-heading" :aria-busy="pending" @submit.prevent="submit">
      <header>
        <AppMark :size="compact ? 44 : 76"/>
        <h1 id="sign-in-heading">登录 <span>ANI-RSS</span></h1>
      </header>
      <div>
        <div class="field" :class="{invalid: missing === 'username'}">
          <label for="sign-in-user">用户名</label>
          <input id="sign-in-user" ref="username" name="username" type="text" autocomplete="username"
                 autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="next" required
                 :readonly="pending" :aria-invalid="missing === 'username'"
                 :aria-describedby="missing === 'username' ? 'sign-in-error' : undefined"
                 @input="missing === 'username' && (missing = null)" @keydown.enter="nextField"/>
        </div>
        <div class="field" :class="{invalid: missing === 'password'}">
          <label for="sign-in-password">密码</label>
          <input id="sign-in-password" ref="password" name="password" :type="reveal ? 'text' : 'password'"
                 autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false"
                 enterkeyhint="go" required :readonly="pending" :aria-invalid="missing === 'password'"
                 :aria-describedby="missing === 'password' ? 'sign-in-error' : undefined"
                 @input="missing === 'password' && (missing = null)"/>
          <button type="button" class="reveal" :class="{visible: reveal}" :disabled="pending"
                  :aria-label="reveal ? '隐藏密码' : '显示密码'" :title="reveal ? '隐藏密码' : '显示密码'"
                  @mousedown.prevent @click="reveal = !reveal">
            <SymbolIcon :name="reveal ? 'eye-off' : 'eye'" :size="21"/>
          </button>
        </div>
      </div>
      <p v-if="missing" id="sign-in-error" role="alert">
        {{ missing === 'username' ? '请输入用户名' : '请输入密码' }}
      </p>
      <v-checkbox v-model="keep" class="remember" density="comfortable" hide-details label="记住用户名"
                  :disabled="pending"/>
      <button type="submit" class="apl-primary submit" :disabled="pending">
        <v-progress-circular v-if="submitting" indeterminate size="18" width="2" aria-hidden="true"/>
        {{ submitting ? '正在登录…' : '登录' }}
      </button>
      <slot/>
    </form>
    <footer>
      <a href="https://docs.wushuo.top" rel="noopener" target="_blank">使用文档</a>
      <a href="https://github.com/wushuo894/ani-rss" rel="noopener" target="_blank">GitHub</a>
    </footer>
  </main>
</template>

<style scoped>
.sign-in {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: max(24px, env(safe-area-inset-top)) max(24px, env(safe-area-inset-right))
           max(12px, env(safe-area-inset-bottom)) max(24px, env(safe-area-inset-left));
  background: var(--apl-canvas);
  color: var(--apl-text);
}
form {
  width: min(100%, 22rem);
  margin-block: auto;
}
header {
  display: flex;
  align-items: center;
  flex-direction: column;
  gap: 18px;
  margin-bottom: 32px;
}
h1 {
  font-size: clamp(1.625rem, 7.5vw, 2rem);
  font-weight: 700;
  line-height: 1.25;
  text-align: center;
  text-wrap: balance;
}
h1 span { letter-spacing: -.025em; white-space: nowrap; }
.field {
  display: flex;
  align-items: center;
  min-height: 54px;
  padding-inline: 16px 4px;
  background: var(--apl-surface);
  border: 1px solid color-mix(in srgb, var(--apl-text) 28%, transparent);
  transition: border-color .15s var(--apl-ease), box-shadow .15s var(--apl-ease);
}
.field:first-child {
  padding-right: 16px;
  border-radius: 14px 14px 0 0;
  border-bottom-color: var(--apl-separator);
}
.field:last-child {
  margin-top: -1px;
  border-radius: 0 0 14px 14px;
  border-top-color: var(--apl-separator);
}
.field:focus-within, .field.invalid {
  --edge: var(--apl-accent);
  position: relative;
  z-index: 1;
  border-color: var(--edge);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--edge) 20%, transparent);
}
.field.invalid { --edge: var(--apl-danger); }
.field label {
  flex: 0 0 4.5em;
  padding-block: 14px;
  color: var(--apl-secondary);
  cursor: text;
}
.field input {
  min-width: 0;
  flex: 1;
  padding-block: 12px;
  font-size: max(1rem, 16px);
  line-height: 1.5;
  outline: none;
  color: var(--apl-text);
  caret-color: var(--apl-accent);
  scroll-margin-block: 16px 120px;
}
.field input:-webkit-autofill {
  -webkit-text-fill-color: var(--apl-text);
  box-shadow: inset 0 0 0 100px var(--apl-surface);
}
.reveal {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  color: var(--apl-secondary);
}
.reveal.visible, .reveal:active { color: var(--apl-accent); }
#sign-in-error {
  color: var(--apl-danger);
  font-size: var(--apl-label);
  margin-top: 8px;
  text-align: center;
}
.remember {
  width: fit-content;
  margin: 10px auto 16px;
  padding-right: 10px;
}
.submit {
  width: 100%;
  min-height: 48px;
  font-size: 1rem;
  gap: 8px;
}
footer {
  display: flex;
  align-items: center;
  margin-top: 24px;
  font-size: var(--apl-caption);
}
footer a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  color: var(--apl-secondary);
  text-decoration: none;
  padding-inline: 14px;
}
footer a + a::before {
  content: '';
  width: 1px;
  height: 1em;
  background: var(--apl-separator);
  margin-inline: -14px 13px;
}
.compact { padding-top: max(12px, env(safe-area-inset-top)); }
.compact header { flex-direction: row; justify-content: center; gap: 12px; margin-bottom: 18px; }
.compact h1 { font-size: 1.5rem; }
.compact .remember { margin-block: 4px 8px; }
.compact footer { margin-top: 10px; }
@media (hover: hover) {
  .reveal:hover, footer a:hover { color: var(--apl-accent); }
  footer a:hover { text-decoration: underline; }
}
@media (forced-colors: active) {
  .field:focus-within { outline: 2px solid Highlight; }
  .submit { border: 1px solid ButtonText; }
}
</style>
