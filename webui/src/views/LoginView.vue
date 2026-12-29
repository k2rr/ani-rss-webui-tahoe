<script setup lang="ts">
import {defineAsyncComponent, ref} from 'vue'
import {useRouter} from 'vue-router'
import {useAuthStore} from '@/stores/auth'
import {useUiStore} from '@/stores/ui'
import PasskeySignIn from '@/components/PasskeySignIn.vue'

const SignIn = __PRESET__ === 'apple'
  ? defineAsyncComponent(() => import('@/presets/apple/SignIn.vue'))
  : null

const auth = useAuthStore()
const ui = useUiStore()
const router = useRouter()
const logoUrl = `${import.meta.env.BASE_URL}icon-192.png`

const username = ref(auth.rememberedUser)
const password = ref('')
const keep = ref(!!auth.rememberedUser)
const showPassword = ref(false)

async function finishLogin() {
  const route = router.currentRoute.value
  if (route.name !== 'login') return
  const to = route.query.redirect
  const internal = typeof to === 'string' && /^\/(?![\\/])/.test(to) && router.resolve(to).name !== 'login'
  await router.replace(internal ? to : '/')
}

async function login(user: string, pass: string, remember: boolean) {
  if (await auth.login(user, pass, remember)) await finishLogin()
}

async function submit() {
  if (auth.loading) return
  if (!username.value || !password.value) {
    ui.error('请输入账号与密码')
    return
  }
  try {
    await login(username.value, password.value, keep.value)
  } catch {
    // 具体错误信息由接口层的错误处理器弹出，这里不重复提示
  }
}
</script>

<template>
  <SignIn v-if="SignIn" :login="login">
    <PasskeySignIn @authenticated="finishLogin"/>
  </SignIn>
  <v-main v-else class="login-bg">
    <v-container class="fill-height d-flex align-center justify-center">
      <v-card class="pa-6 login-card" elevation="8" max-width="400" width="100%">
        <div class="text-center mb-6">
          <div class="login-logo mx-auto mb-3">
            <img :src="logoUrl" alt="ANI-RSS" class="login-logo-img" height="56" width="56"/>
          </div>
          <h1 class="text-h5 font-weight-medium">ANI-RSS</h1>
        </div>

        <v-form :disabled="auth.loading" @submit.prevent="submit">
          <v-text-field
              v-model.trim="username"
              autocomplete="username"
              class="mb-3"
              label="用户名"
              prepend-inner-icon="mdi-account"
          />
          <v-text-field
              v-model.trim="password"
              :append-inner-icon="showPassword ? 'mdi-eye-off' : 'mdi-eye'"
              :type="showPassword ? 'text' : 'password'"
              autocomplete="current-password"
              label="密码"
              prepend-inner-icon="mdi-key"
              @click:append-inner="showPassword = !showPassword"
          />

          <div class="d-flex align-center justify-space-between mt-2">
            <v-checkbox v-model="keep" density="compact" hide-details label="记住用户名"/>
            <v-btn :loading="auth.loading" append-icon="mdi-arrow-right" color="primary" type="submit">
              登录
            </v-btn>
          </div>
        </v-form>
        <PasskeySignIn @authenticated="finishLogin"/>
      </v-card>
    </v-container>

    <div class="text-center pb-6 text-medium-emphasis text-caption">
      <a class="text-medium-emphasis touch-link mr-3" href="https://docs.wushuo.top" rel="noopener" target="_blank">ani-rss</a>
      <a class="text-medium-emphasis touch-link" href="https://github.com/wushuo894/ani-rss" rel="noopener" target="_blank">github</a>
    </div>
  </v-main>
</template>

<style scoped>
.login-bg {
    display: flex;
    flex-direction: column;
    justify-content: center;
}

/* 移动端小屏时卡片别贴边 */
.login-card {
    margin: 0 8px;
}

.login-logo {
    width: 68px;
    height: 68px;
    border-radius: var(--ani-radius, 14px);
    display: grid;
    place-items: center;
    background: rgba(var(--v-theme-surface-variant), 0.55);
    border: 1px solid rgba(var(--v-theme-on-surface), 0.12);
}

.login-logo-img {
    width: 56px;
    height: 56px;
    object-fit: contain;
    display: block;
}
</style>
