<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, ref, useId, watch} from 'vue'
import {formatSize} from '@shared/format'
import {downloadPlugins, plugins} from '@shared/api'
import {useAuthStore} from '@/stores/auth'
import {discoverResolver} from '@shared/magnetSetup'
import MagnetGuide, {type GuideState} from './MagnetGuide.vue'
import {MagnetServiceError, resolveCollectionMagnet, TorrentFileRequired, type ResolvedMagnet} from '@shared/collectionMagnet'
import SymbolIcon from './Symbol.vue'

const props = defineProps<{
  active: boolean
  downloader: string
  readingTool: boolean
  locked: boolean
  result?: ResolvedMagnet
}>()
const emit = defineEmits<{change: [result?: ResolvedMagnet]; chooseFile: []; recheck: []}>()
const uid = useId()
const auth = useAuthStore()
const input = ref<HTMLTextAreaElement>()
const replaceButton = ref<HTMLButtonElement>()
const link = ref('')
const pending = ref(false)
const status = ref<GuideState | 'checking' | 'ready'>('checking')
const issue = ref('')
const settingsIssue = computed(() => ['unsupported', 'config', 'auth', 'connection'].includes(issue.value))
const openedIn = auth.captureSession()
const discovery = {
  runtime: downloadPlugins,
  inventory: (signal: AbortSignal) => plugins(false, signal),
}
const panel = ref<HTMLElement>()
let refocus = false
const needsFile = ref(false)
const error = ref('')
let current: AbortController | undefined

function cancel() {
  current?.abort()
  current = undefined
  pending.value = false
}
function edit() {
  if (props.locked) return
  cancel()
  issue.value = error.value = ''
  if (props.result) emit('change')
  void nextTick(() => {
    input.value?.focus({preventScroll: true})
    input.value?.select()
  })
}
async function resolve() {
  if (current || status.value !== 'ready' || props.readingTool || props.downloader !== 'qBittorrent' ||
      needsFile.value || props.locked || props.result || !props.active || !link.value.trim()) return
  if (!openedIn()) return expired()
  const controller = new AbortController()
  current = controller
  pending.value = true
  issue.value = error.value = ''
  const sameSession = auth.captureSession()
  try {
    const result = await resolveCollectionMagnet(link.value, controller.signal, sameSession)
    if (current !== controller || !props.active) return
    if (!sameSession()) throw new Error('登录状态已更改，请刷新页面后重新解析。')
    // 用户可能正同时选择番剧，不要在异步返回时抢走焦点。
    const focused = input.value?.form?.contains(document.activeElement)
    emit('change', result)
    if (focused) void nextTick(() => replaceButton.value?.focus({preventScroll: true}))
  } catch (e) {
    if (current !== controller) return
    issue.value = e instanceof MagnetServiceError ? e.issue : ''
    needsFile.value = e instanceof TorrentFileRequired
    error.value = e instanceof Error ? e.message : '暂时无法解析磁力链接，请重试。'
  } finally {
    if (current === controller) cancel()
  }
}
watch(link, () => { cancel(); issue.value = error.value = ''; needsFile.value = false }, {flush: 'sync'})
function expired() {
  link.value = ''
  status.value = 'session'
}
function attempt() {
  if (!openedIn()) return expired()
  status.value = 'ready'
  void nextTick(() => input.value?.focus())
}
function recheck() {
  if (props.locked || props.readingTool || pending.value) return
  if (!openedIn()) return expired()
  refocus = true
  emit('recheck')
}

// 改用种子、关闭窗口或重新读取下载器时，先撤销上一次检查。检查永远不携带磁力链接。
watch(() => [props.active, props.readingTool, props.downloader] as const, async ([active, reading, tool], _, cleanup) => {
  cancel()
  status.value = 'checking'
  if (!active) {
    link.value = error.value = issue.value = ''
    return
  }
  if (reading) return
  if (!openedIn()) return expired()
  let stale = false
  if (!tool || tool !== 'qBittorrent') status.value = tool ? 'wrongTool' : 'noTool'
  else {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5000)
    cleanup(() => {
      stale = true
      controller.abort()
      clearTimeout(timer)
    })
    const state = await discoverResolver(discovery, controller.signal, openedIn)
    clearTimeout(timer)
    if (stale) return
    if (!openedIn()) return expired()
    status.value = state
    if (state === 'ready') issue.value = error.value = ''
  }
  if (refocus) {
    refocus = false
    await nextTick()
    if (!stale && (document.activeElement === document.body || panel.value?.contains(document.activeElement))) {
      (input.value || panel.value)?.focus({preventScroll: true})
    }
  }
}, {immediate: true})
onBeforeUnmount(cancel)
</script>

<template>
  <section ref="panel" class="magnet-input" aria-label="磁力解析" tabindex="-1">
    <small v-if="status === 'checking'" role="status">{{ readingTool ? '正在读取下载器…' : '正在检查解析插件…' }}</small>
    <MagnetGuide v-else-if="status !== 'ready'" :state="status" :downloader="downloader" :locked="locked"
                 @choose-file="emit('chooseFile')" @attempt="attempt" @recheck="recheck"/>
    <div v-else-if="result" class="summary apl-fade-in">
      <SymbolIcon name="check-circle" filled :size="20"/>
      <div role="status">
        <span dir="auto">{{ result.name }}</span>
        <small>已解析 · {{ result.files }} 个文件 · {{ formatSize(result.size) }}</small>
      </div>
      <button ref="replaceButton" class="secondary" type="button" aria-label="更换磁力链接" :disabled="locked" @click="edit">更换</button>
    </div>
    <form v-else @submit.prevent="resolve">
      <textarea ref="input" v-model="link" rows="2" aria-label="合集磁力链接" dir="ltr" spellcheck="false"
                autocomplete="off" autocapitalize="off" autocorrect="off" enterkeyhint="go"
                :aria-invalid="!!error" :aria-describedby="uid" :readonly="pending"
                placeholder="粘贴 magnet:? 开头的链接" @keydown.enter="!$event.isComposing && ($event.preventDefault(), resolve())"/>
      <div class="actions">
        <small :id="uid" :class="{error}" :role="error ? 'alert' : 'status'">
          <template v-if="pending"><v-progress-circular indeterminate :size="15" :width="2" aria-hidden="true"/> 正在获取种子信息…</template>
          <template v-else>{{ error || '需要 qBittorrent 5.2.0 或更高版本。核对清单后才会下载。' }}</template>
        </small>
        <button v-if="pending" key="cancel" class="secondary" type="button" @click="edit">取消解析</button>
        <button v-else-if="needsFile" key="file" type="button" class="apl-primary" @click="emit('chooseFile')">选择种子文件</button>
        <button v-else key="resolve" type="submit" class="apl-primary" :disabled="!active || locked || !link.trim()">
          {{ error ? '重新解析' : '解析磁力' }}
        </button>
      </div>
      <div v-if="issue === 'endpoint' || settingsIssue" class="actions repair">
        <router-link :to="settingsIssue ? '/settings/download' : '/settings/plugin'" class="secondary"
                     target="_blank" rel="noopener noreferrer">
          {{ settingsIssue ? '下载设置' : '插件设置' }}<SymbolIcon name="open" :size="15"/>
        </router-link>
        <button class="secondary" type="button" :disabled="locked" @click="recheck">重新检查</button>
        <button class="secondary" type="button" :disabled="locked" @click="emit('chooseFile')">选择种子文件</button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.magnet-input { padding-block: 14px; }
textarea {
  display: block; width: 100%; resize: vertical; min-height: 68px; max-height: 140px; appearance: none;
  field-sizing: content; word-break: break-all;
  padding: 10px 13px; border: 0; border-radius: 11px; color: var(--apl-text);
  background: var(--apl-fill); font: 400 1rem/24px var(--apl-font); overflow-wrap: anywhere;
}
textarea:focus { outline: 2px solid var(--apl-accent); outline-offset: 1px; }
.actions, .summary { display: flex; align-items: center; gap: 12px; }
.actions { margin-top: 10px; }
.actions.repair { flex-wrap: wrap; gap: 0 12px; margin-top: 0; }
.repair a { display: inline-flex; align-items: center; gap: 4px; text-decoration: none; }
.actions button { flex-shrink: 0; }
.actions small, .summary > div { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.summary span { display: block; font-size: var(--apl-body); line-height: 1.4; }
small { display: block; font-size: var(--apl-caption); color: var(--apl-secondary); line-height: 1.5; text-wrap: pretty; }
.summary small { margin-top: 3px; }
.summary svg, .secondary, .v-progress-circular { color: var(--apl-accent); }
.secondary { font-weight: 500; min-height: 40px; padding-inline: 4px; font-size: var(--apl-label); }
.error { color: var(--apl-danger); }
@media (max-width: 600px) {
  .actions:has(.error) { flex-direction: column; align-items: stretch; gap: 8px; }
  .repair .secondary, .actions:has(.error) button { min-height: 44px; }
}
@media (hover: hover) { .secondary:enabled:hover { text-decoration: underline; } }
</style>
