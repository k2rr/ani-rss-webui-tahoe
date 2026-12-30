<script setup lang="ts">
import {nextTick, onBeforeUnmount, ref, useId, watch} from 'vue'
import {formatSize} from '@shared/format'
import {downloadPlugins} from '@shared/api'
import {useAuthStore} from '@/stores/auth'
import {collectionMagnetPlugin} from '@shared/pluginFields'
import {magnetInstallTip, resolveCollectionMagnet, TorrentFileRequired, type ResolvedMagnet} from '@shared/collectionMagnet'
import SymbolIcon from './Symbol.vue'

const props = defineProps<{active: boolean; locked: boolean; result?: ResolvedMagnet}>()
const emit = defineEmits<{change: [result?: ResolvedMagnet]; chooseFile: []}>()
const uid = useId()
const auth = useAuthStore()
const input = ref<HTMLTextAreaElement>()
const replaceButton = ref<HTMLButtonElement>()
const link = ref('')
const pending = ref(false)
const checking = ref(false)
const missing = ref(false)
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
  error.value = ''
  if (props.result) emit('change')
  void nextTick(() => {
    input.value?.focus({preventScroll: true})
    input.value?.select()
  })
}
async function resolve() {
  if (current || checking.value || missing.value || needsFile.value || props.locked || props.result ||
      !props.active || !link.value.trim()) return
  const controller = new AbortController()
  current = controller
  pending.value = true
  error.value = ''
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
    needsFile.value = e instanceof TorrentFileRequired
    error.value = e instanceof Error ? e.message : '暂时无法解析磁力链接，请重试。'
  } finally {
    if (current === controller) cancel()
  }
}
watch(link, () => { cancel(); error.value = ''; needsFile.value = false }, {flush: 'sync'})
watch(() => props.active, async (active, _, cleanup) => {
  missing.value = false
  if (!active) {
    cancel()
    link.value = error.value = ''
    return
  }
  // 仅打开磁力选项时查询已加载的插件。查询失败时仍可让用户手动尝试解析。
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 5000)
  let stale = false
  cleanup(() => {
    stale = true
    controller.abort()
    clearTimeout(timer)
  })
  checking.value = true
  try {
    const plugins = await downloadPlugins(controller.signal)
    if (!stale && Array.isArray(plugins)) missing.value = !plugins.some(p => p?.id === collectionMagnetPlugin)
  } catch {
    // 也有只开放部分 API 的反向代理。实际解析接口会给出具体提示。
  } finally {
    clearTimeout(timer)
    if (!stale) checking.value = false
  }
}, {flush: 'sync', immediate: true})
onBeforeUnmount(cancel)
</script>

<template>
  <section class="magnet-input" aria-label="磁力解析">
    <small v-if="active && checking" role="status">正在检查解析插件…</small>
    <div v-else-if="missing" class="actions optional">
      <small role="status">{{ magnetInstallTip }}</small>
      <button type="button" class="secondary" :disabled="locked" @click="emit('chooseFile')">选择种子文件</button>
    </div>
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
          <template v-else>{{ error || '仅获取文件清单，确认后才开始下载。' }}</template>
        </small>
        <button v-if="pending" key="cancel" class="secondary" type="button" @click="edit">取消解析</button>
        <button v-else-if="needsFile" key="file" type="button" class="apl-primary" @click="emit('chooseFile')">选择种子文件</button>
        <button v-else key="resolve" type="submit" class="apl-primary" :disabled="checking || !active || locked || !link.trim()">
          {{ error ? '重新解析' : '解析磁力' }}
        </button>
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
.actions.optional { margin-top: 0; }
.actions button { flex-shrink: 0; }
.actions small, .summary > div { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.summary span { display: block; font-size: var(--apl-body); line-height: 1.4; }
small { display: block; font-size: var(--apl-caption); color: var(--apl-secondary); line-height: 1.5; text-wrap: pretty; }
.summary small { margin-top: 3px; }
.summary svg, .secondary, .v-progress-circular { color: var(--apl-accent); }
.secondary { font-weight: 500; min-height: 40px; padding-inline: 4px; font-size: var(--apl-label); }
.error { color: var(--apl-danger); }
@media (max-width: 600px) {
  .actions.optional, .actions:has(.error) { flex-direction: column; align-items: stretch; gap: 8px; }
  .actions.optional button, .actions:has(.error) button { min-height: 44px; }
  .actions.optional button { background: var(--apl-fill); border-radius: 12px; }
}
@media (hover: hover) { .secondary:enabled:hover { text-decoration: underline; } }
</style>
