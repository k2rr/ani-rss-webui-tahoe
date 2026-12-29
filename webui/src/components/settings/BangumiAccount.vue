<script setup lang="ts">
import {computed, ref} from 'vue'
import {useConfigStore} from '@/stores/config'
import {useUiStore} from '@/stores/ui'
import {getBaseUrl} from '@shared/http'
import {authorizeBgm, callbackUri, validRedirect} from '@shared/bgmOAuth'
import * as api from '@shared/api'

const store = useConfigStore()
const ui = useUiStore()
const base = getBaseUrl()
const suggested = callbackUri(base)
const cfg = computed(() => store.config)
const checking = ref(false)
const demo = __DEMO__
const problem = computed(() => {
  if (demo) return '演示模式不会连接 Bangumi。'
  if (!cfg.value.bgmAppID?.trim() || !cfg.value.bgmAppSecret?.trim()) return '请填写应用 ID 和密钥。'
  if (!validRedirect(base, cfg.value.bgmRedirectUri || '')) return '请在应用和这里填写相同的回调地址。'
  if (JSON.stringify(cfg.value) !== JSON.stringify(store.savedConfig)) return '当前还有未保存的改动，请先保存设置。'
  return ''
})

async function start() {
  if (problem.value || checking.value || store.saving || store.loading) return
  checking.value = true
  try {
    const latest = await api.getConfig()
    if (problem.value || latest.bgmTokenType !== 'AUTO' || latest.bgmAppID !== cfg.value.bgmAppID ||
        latest.bgmAppSecret !== cfg.value.bgmAppSecret || latest.bgmRedirectUri !== cfg.value.bgmRedirectUri) {
      return ui.warn('服务器上的应用设置发生了变化，请重新读取后再授权')
    }
    const link = authorizeBgm(base, latest.bgmAppID!, latest.bgmRedirectUri!, sessionStorage)
    location.assign(link)
  } catch {
    ui.error('未能准备授权，请检查服务连接和浏览器会话存储')
  } finally {checking.value = false}
}
</script>

<template>
  <div v-if="cfg.bgmTokenType === 'AUTO'" class="bgm-connect">
    <div>
      <p>推荐回调地址</p>
      <code>{{ suggested }}</code>
      <button v-if="cfg.bgmRedirectUri !== suggested" type="button" @click="cfg.bgmRedirectUri = suggested">填入地址</button>
    </div>
    <div class="bgm-row">
      <p role="status">{{ problem || '将在此标签页打开 Bangumi。授权完成后会自动返回。' }}</p>
      <v-btn :disabled="!!problem || store.loading || store.saving" :loading="checking" variant="text" color="primary"
             @click="start">前往授权</v-btn>
    </div>
  </div>
</template>

<style scoped>
.bgm-connect { padding: 16px 0 4px; min-width: 0; font-size: var(--apl-caption,.8125rem); line-height: 1.6; }
.bgm-connect p { margin: 0; color: var(--apl-secondary,inherit); }
.bgm-connect code { font-family: var(--apl-mono,monospace); overflow-wrap: anywhere; }
.bgm-connect button { color: var(--apl-accent,rgb(var(--v-theme-primary))); font-weight: 500; margin-inline-start: 10px; min-height: 36px; }
.bgm-row { display: flex; align-items: center; gap: 10px; margin-top: 9px; }
.bgm-row p { flex: 1; min-width: 0; }
</style>
