<script setup lang="ts">
import {computed, nextTick, onDeactivated, ref, watch} from 'vue'
import type {Config} from '@shared/types'
import {calendarIcsUrl, embyWebHookUrl} from '@shared/api'
import {useConfigStore} from '@/stores/config'
import {useUiStore} from '@/stores/ui'

const props = defineProps<{config: Config}>()
const ui = useUiStore()
const store = useConfigStore()
const visible = ref('')
const copying = ref('')
const active = ref<HTMLTextAreaElement[]>()
const key = computed(() => store.savedConfig?.apiKey)
const dirty = computed(() => key.value !== props.config.apiKey)
const available = computed(() => !!key.value?.trim() && !dirty.value && store.loaded && !store.saving && !store.loading)
const rows = [
  {label: '日历订阅 (ICS)', url: calendarIcsUrl},
  {label: 'Emby Webhook', url: embyWebHookUrl},
]

watch([key, available], () => { visible.value = '' })
onDeactivated(() => { visible.value = '' })

async function copy(row: typeof rows[number]) {
  const saved = key.value
  if (copying.value || !available.value || !saved) return
  copying.value = row.label
  try {
    await navigator.clipboard.writeText(row.url(saved))
    ui.success('已复制' + row.label + '地址，内含 API Key')
  } catch {
    if (!available.value || key.value !== saved) return
    visible.value = row.label
    await nextTick()
    const input = active.value?.[0]
    input?.focus()
    input?.select()
    ui.warn('无法使用剪贴板，请手动复制已选中的地址')
  } finally {
    copying.value = ''
  }
}
</script>

<template>
  <div class="integration" data-pref-target="integration">
    <h3>对外地址</h3>
    <p v-if="dirty" role="status">API Key 已修改，保存并重新读取后才能使用新地址。</p>
    <p v-else-if="!key?.trim()">填写并保存 API Key 后，可复制日历和 Emby 地址。</p>
    <template v-else-if="available">
      <p>地址包含长期密钥，只粘贴到可信应用。Emby 联动还需授权 Bangumi。</p>
      <div v-for="row in rows" :key="row.label">
        <div class="address-line">
          <span>{{ row.label }}</span>
          <v-btn :aria-label="'显示' + row.label + '地址'" :aria-pressed="visible === row.label"
                 :icon="visible === row.label ? 'mdi-eye-off' : 'mdi-eye'" variant="text"
                 @click="visible = visible === row.label ? '' : row.label"/>
          <v-btn :aria-label="'复制' + row.label + '地址'" :loading="copying === row.label"
                 :disabled="!!copying" color="primary" variant="text" @click="copy(row)">复制</v-btn>
        </div>
        <textarea v-if="visible === row.label" ref="active" readonly :aria-label="row.label + '地址'"
                  rows="3" :value="row.url(key)" @focus="($event.target as HTMLTextAreaElement).select()"/>
      </div>
    </template>
  </div>
</template>

<style scoped>
.integration { padding-block: 16px; }
.integration h3 { font-size: inherit; font-weight: 600; margin-bottom: 4px; }
.integration p { color: var(--apl-secondary, currentColor); font-size: .8125rem; line-height: 1.6; }
.address-line { display: flex; align-items: center; gap: 6px; margin-top: 6px; }
.address-line > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.address-line .v-btn { min-height: 44px; min-width: 44px; }
.integration textarea {
    display: block;
    width: 100%;
    font-size: 1rem;
    background: var(--apl-fill, rgba(var(--v-theme-on-surface), .08));
    color: inherit;
    border-radius: 10px;
    padding: 10px;
    overflow-wrap: anywhere;
}
</style>
