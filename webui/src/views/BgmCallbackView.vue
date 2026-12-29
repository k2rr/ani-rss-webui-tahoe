<script setup lang="ts">
import {onMounted, ref} from 'vue'
import {useRouter} from 'vue-router'
import type {BgmMe} from '@shared/types'
import {ApiError} from '@shared/http'
import * as api from '@shared/api'
import {bgmReturn} from '@/router'
import {useConfigStore} from '@/stores/config'

const store = useConfigStore()
const router = useRouter()
const step = ref<'pending' | 'saved' | 'failed'>('pending')
const message = ref('正在完成授权…')
const me = ref<BgmMe>()
const loading = ref(false)

async function profile() {
  loading.value = true
  try {
    const account = await api.meBgm({}, true)
    if (!account?.id && !account?.username) throw new Error('no account')
    me.value = account
    message.value = '已连接 ' + (account.nickname || account.username || 'Bangumi 账户')
  } catch {
    message.value = '授权已保存，但暂时无法读取账户资料。可以稍后重试，无需再次授权。'
  } finally {loading.value = false}
}

onMounted(async () => {
  if (bgmReturn?.saved) {
    step.value = 'saved'
    await profile()
    return
  }
  if (!bgmReturn?.code || __DEMO__) {
    step.value = 'failed'
    message.value = bgmReturn?.problem || '请从基本设置发起 Bangumi 授权。'
    return
  }
  try {
    await api.bgmOauthCallback(bgmReturn.code)
  } catch (e) {
    // 认证失效时 403 会转登录页。留在当前文档的内存里，登录后继续，避免把 code 写入重定向地址。
    if (e instanceof ApiError && e.code === 403) return
    bgmReturn.code = ''
    step.value = 'failed'
    message.value = '未能确认授权结果，请检查服务连接和 Bangumi 应用设置。'
    return
  }
  bgmReturn.code = ''
  bgmReturn.saved = true
  store.invalidate()
  step.value = 'saved'
  message.value = '授权已保存，正在读取账户资料…'
  await profile()
})
</script>

<template>
  <v-main class="bgm-screen">
    <section class="bgm-result" aria-live="polite">
      <v-progress-circular v-if="step === 'pending'" indeterminate size="34" width="3" color="primary" aria-label="正在完成授权"/>
      <v-icon v-else :icon="step === 'saved' ? 'mdi-check-circle-outline' : 'mdi-alert-circle-outline'"
              :color="step === 'saved' ? 'primary' : 'warning'" size="40"/>
      <h1>{{ step === 'saved' ? 'Bangumi 已授权' : step === 'failed' ? '授权未完成' : 'Bangumi 授权' }}</h1>
      <p>{{ message }}</p>
      <div v-if="step !== 'pending'" class="bgm-actions">
        <v-btn v-if="step === 'saved' && !me" :loading="loading" variant="text" @click="profile">重试读取资料</v-btn>
        <v-btn color="primary" variant="flat" @click="router.replace('/settings/basic')">返回基本设置</v-btn>
      </div>
    </section>
  </v-main>
</template>

<style scoped>
.bgm-screen {
  display: grid;
  place-items: center;
  min-height: 100dvh;
  padding: 22px;
  background: var(--apl-grouped, rgb(var(--v-theme-background)));
}
.bgm-result {
  width: min(100%, 420px);
  min-width: 0;
  padding: clamp(24px, 5vw, 38px);
  text-align: center;
  border-radius: 24px;
  background: var(--apl-surface, rgb(var(--v-theme-surface)));
  box-shadow: 0 12px 38px #1414280b;
}
h1 { margin: 15px 0 8px; font-size: var(--apl-section,1.35rem); font-weight: 600; }
p { color: var(--apl-secondary,inherit); line-height: 1.6; overflow-wrap: anywhere; }
.bgm-actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; margin-top: 24px; }
</style>
