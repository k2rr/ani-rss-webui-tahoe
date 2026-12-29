<script setup lang="ts">
import {computed, nextTick, onScopeDispose, ref, useId, watch} from 'vue'
import {useAuthStore} from '@/stores/auth'
import {
  getPluginSources, normalizeSource, savePluginSources, sourceHost, sourceSnapshot, unsupportedPluginApi, validateSource,
  type CustomPluginSource, type PluginSources,
} from '@shared/pluginSources'
import PluginDialog from './PluginDialog.vue'

const open = defineModel<boolean>({required: true})
const emit = defineEmits<{saved: []}>()
const sameSession = useAuthStore().captureSession()
const uid = useId()
const sources = ref<PluginSources>()
const loading = ref(false)
const saving = ref(false)
const unsupported = ref(false)
const error = ref('')
const original = ref('')
const dirty = computed(() => !!sources.value && original.value !== sourceSnapshot(sources.value))
const notice = ref('')
const list = ref<HTMLElement>()
const editor = ref(false)
const index = ref(-1)
const form = ref<CustomPluginSource>({name: '', url: '', enabled: true})
const reveal = ref(false)
const submitted = ref(false)
const issue = computed(() => submitted.value && sources.value
    ? validateSource(form.value, sources.value, index.value) : undefined)
const confirm = ref(false)
const deleting = ref<number>()
const deletingName = ref('')
let request = 0
onScopeDispose(() => { request++ })
let focusAfterDelete = false

// 临时 ID 跟着行一起移动。避免把可能带凭证的地址作为 DOM 标识。
let serial = 0
const rowIds = new WeakMap<CustomPluginSource, number>()
function rowId(row: CustomPluginSource) {
  if (!rowIds.has(row)) rowIds.set(row, ++serial)
  return rowIds.get(row)!
}

watch(open, value => {
  if (value) void load()
  else request++
}, {immediate: true})
async function load() {
  const id = ++request
  loading.value = true
  unsupported.value = false
  error.value = ''
  notice.value = ''
  sources.value = undefined
  try {
    const data = await getPluginSources()
    if (id !== request) return
    original.value = sourceSnapshot(data)
    sources.value = data
  } catch (e) {
    if (id !== request) return
    unsupported.value = unsupportedPluginApi(e)
    if (!unsupported.value) error.value = '无法读取插件源，请检查连接后重试。'
  } finally {
    if (id === request) loading.value = false
  }
}

function close() {
  if (saving.value || editor.value || confirm.value) return
  if (!dirty.value) open.value = false
  else {
    deleting.value = undefined
    confirm.value = true
  }
}

function edit(i = -1) {
  if (!sources.value || saving.value) return
  index.value = i
  const row = sources.value.custom[i]
  form.value = row ? {...row} : {name: '', url: '', enabled: true}
  reveal.value = false
  submitted.value = false
  editor.value = true
}

function apply() {
  if (!editor.value || !sources.value) return
  submitted.value = true
  if (issue.value) {
    document.getElementById(uid + '-' + issue.value.field)?.focus()
    return
  }
  const next = normalizeSource(form.value)
  if (index.value < 0) sources.value.custom.push(next)
  else Object.assign(sources.value.custom[index.value], next)
  error.value = ''
  notice.value = index.value < 0 ? '新插件源已放在末尾' : '已修改插件源'
  editor.value = false
}

function move(i: number, by: 1 | -1) {
  const rows = sources.value?.custom
  const to = i + by
  if (!rows?.[to] || saving.value) return
  const row = rows[i]
  rows.splice(i, 1)
  rows.splice(to, 0, row)
  notice.value = '已将「' + row.name + '」移至第三方源第 ' + (to + 1) + ' 位'
  error.value = ''
  void nextTick(() => {
    const el = document.getElementById(uid + '-row-' + rowId(row))
    const direction = rows[to + by] ? by : -by
    el?.querySelector<HTMLElement>('[data-move="' + direction + '"]')?.focus({preventScroll: true})
    el?.scrollIntoView({block: 'nearest'})
  })
}

function confirmAction() {
  if (!confirm.value || saving.value) return
  confirm.value = false
  if (deleting.value == null) {
    open.value = false
  } else {
    sources.value?.custom.splice(deleting.value, 1)
    focusAfterDelete = true
    error.value = ''
    notice.value = '已从草稿中移除该插件源'
  }
}

function afterConfirm() {
  if (!focusAfterDelete) return
  focusAfterDelete = false
  const buttons = list.value?.querySelectorAll<HTMLElement>('[data-edit]')
  const next = buttons?.[Math.min(deleting.value ?? 0, buttons.length - 1)]
  ;(next || document.getElementById(uid + '-add'))?.focus()
}

async function save() {
  if (!sources.value || !dirty.value || saving.value || editor.value || confirm.value) return
  const invalid = sources.value.custom.findIndex((row, i) => validateSource(row, sources.value!, i))
  if (invalid !== -1) {
    edit(invalid)
    submitted.value = true
    return
  }
  if (!sameSession()) {
    error.value = '登录状态已变更，未保存。请刷新页面后重新核对插件源。'
    return
  }
  saving.value = true
  error.value = ''
  const id = request
  const draft = sourceSnapshot(sources.value)
  let writing = false
  try {
    const latest = await getPluginSources()
    if (request !== id || !open.value || !sources.value) return
    if (!sameSession()) {
      error.value = '登录状态已变更，未保存。请刷新页面后重新核对插件源。'
      return
    }
    if (original.value !== sourceSnapshot(latest) || draft !== sourceSnapshot(sources.value)) {
      error.value = '插件源已变更，未保存。当前草稿已保留，请记下改动后重新打开列表核对。'
      return
    }
    writing = true
    await savePluginSources(sources.value)
    if (request !== id || !sameSession()) return
    open.value = false
    emit('saved')
  } catch (e) {
    if (request !== id || !sameSession()) return
    error.value = unsupportedPluginApi(e) ? '当前服务没有提供保存接口。请检查服务版本与反向代理。'
        : writing ? '未能确认保存结果。请检查网络和插件源地址，修改内容仍在。'
        : '未能核对服务器上的插件源，未保存。请检查连接后重试。'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <PluginDialog :open="open" :width="600" title="管理插件源" :error="error"
                :busy="saving" :disabled="!dirty" :submit="sources ? '保存更改' : ''"
                :cancel="dirty ? '取消' : '关闭'" @close="close" @submit="save"
                @closed="sources = undefined; original = ''">
    <div v-if="loading" class="source-status" role="status">
      <v-progress-circular aria-hidden="true" indeterminate width="2" size="22" color="primary"/>正在读取插件源…
    </div>
    <p v-else-if="unsupported">当前服务不支持自定义插件源。你仍可使用插件市场。</p>
    <div v-else-if="!sources" class="source-status">
      <v-btn variant="tonal" color="primary" @click="load">重新读取</v-btn>
    </div>
    <div v-else class="source-body">
      <div class="source-official">
        <v-icon icon="mdi-lock" size="18" aria-hidden="true"/>
        <div class="source-name">
          <strong>{{ sources.official.name || '官方源' }}</strong>
          <span>{{ sourceHost(sources.official.url) }}</span>
        </div>
        <span class="source-hint">始终优先</span>
      </div>
      <div class="source-head">
        <h3>第三方源 · {{ sources.custom.length }}</h3>
        <v-btn :id="uid + '-add'" prepend-icon="mdi-plus" variant="text" color="primary"
               :disabled="saving" @click="edit()">添加源</v-btn>
      </div>
      <p class="source-hint">
        {{ sources.custom.length ? '文件名或插件 ID 重复时，优先保留排在前面的已启用来源。' : '还没有第三方源。只添加你信任的来源。' }}
      </p>
      <div ref="list">
        <TransitionGroup v-if="sources.custom.length" tag="ol" name="plugin-row" class="source-list">
          <li v-for="(row, i) in sources.custom" :id="uid + '-row-' + rowId(row)" :key="rowId(row)"
              class="source-row">
            <div class="source-summary">
              <span class="source-position">{{ i + 1 }}</span>
              <div class="source-name">
                <strong>{{ row.name }}</strong>
                <span>{{ sourceHost(row.url) }}</span>
              </div>
              <div class="source-state">
                <span aria-hidden="true">{{ row.enabled ? '已启用' : '已停用' }}</span>
                <v-switch v-model="row.enabled" :aria-label="'启用「' + row.name + '」'"
                          color="primary" density="compact" inset hide-details :disabled="saving"
                          @update:model-value="error = ''; notice = ''"/>
              </div>
            </div>
            <div class="source-actions">
              <v-btn icon="mdi-arrow-up" title="上移" :aria-label="'上移「' + row.name + '」'" data-move="-1"
                     variant="text" size="small" :disabled="saving || !i" @click="move(i, -1)"/>
              <v-btn icon="mdi-arrow-down" title="下移" :aria-label="'下移「' + row.name + '」'" data-move="1"
                     variant="text" size="small" :disabled="saving || i === sources.custom.length - 1" @click="move(i, 1)"/>
              <v-spacer/>
              <v-btn variant="text" color="primary" size="small" :disabled="saving" data-edit
                     :aria-label="'编辑「' + row.name + '」'" @click="edit(i)">编辑</v-btn>
              <v-btn icon="mdi-delete-outline" title="删除" :aria-label="'删除「' + row.name + '」'"
                     variant="text" size="small" color="error" :disabled="saving"
                     @click="deleting = i; deletingName = row.name; confirm = true"/>
            </div>
          </li>
        </TransitionGroup>
      </div>
      <p v-if="sources.custom.length" class="source-hint mt-3">
        保存后刷新市场。若第三方源读取失败，服务会跳过该源，仅在服务日志中记录原因。
      </p>
      <span class="d-sr-only" role="status">{{ notice }}</span>
    </div>
  </PluginDialog>

  <PluginDialog :open="editor" :title="index < 0 ? '添加插件源' : '编辑插件源'"
                :submit="index < 0 ? '添加到列表' : '应用到列表'" @submit="apply" @close="editor = false"
                @closed="form.url = ''; reveal = false">
    <form class="source-form" autocomplete="off" @submit.prevent="apply">
      <div>
        <label :for="uid + '-name'">源名称</label>
        <v-text-field :id="uid + '-name'" v-model="form.name" data-initial maxlength="32" counter="32"
                      autocomplete="off" placeholder="例如，社区源" :error-messages="issue?.field === 'name' ? issue.message : ''"/>
      </div>
      <div>
        <label :for="uid + '-url'">插件索引地址</label>
        <v-text-field :id="uid + '-url'" v-model="form.url" :type="reveal ? 'text' : 'password'"
                      inputmode="url" autocomplete="new-password" autocapitalize="none" spellcheck="false"
                      placeholder="https://example.org/plugins.json" hide-details="auto"
                      :error-messages="issue?.field === 'url' ? issue.message : ''">
          <template #append-inner>
            <v-btn :icon="reveal ? 'mdi-eye-off' : 'mdi-eye'" variant="text" size="small"
                   :aria-label="reveal ? '隐藏地址' : '显示完整地址'" :aria-pressed="reveal"
                   type="button" @click="reveal = !reveal"/>
          </template>
        </v-text-field>
        <p class="source-hint mt-2">仅添加可信的 HTTP 或 HTTPS 索引。服务日志可能记录完整地址，请勿在地址中包含密码或令牌。</p>
      </div>
      <v-switch v-model="form.enabled" color="primary" label="启用此插件源" hide-details inset/>
      <button hidden type="submit">应用到列表</button>
    </form>
  </PluginDialog>

  <PluginDialog :open="confirm" :title="deleting == null ? '放弃更改？' : '删除插件源？'"
                :submit="deleting == null ? '放弃更改' : '确认删除'" color="error"
                @close="confirm = false" @submit="confirmAction" @closed="afterConfirm">
    <p v-if="deleting == null">对插件源列表的修改尚未保存，放弃后将恢复原来的设置。</p>
    <p v-else>将从列表中移除「{{ deletingName }}」。保存更改后生效，已安装的插件会保留。</p>
  </PluginDialog>
</template>

<style scoped>
.source-body { container-type: inline-size; }
.source-status, .source-head, .source-official, .source-summary, .source-actions, .source-state {
  display: flex;
  align-items: center;
  gap: 8px;
}
.source-status { min-height: 112px; justify-content: center; }
.source-head { justify-content: space-between; flex-wrap: wrap; margin-top: 18px; }
.source-head h3 { font-size: 1rem; font-weight: 600; }
.source-hint, .source-name span, .source-position, .source-state {
  color: var(--apl-secondary, rgba(var(--v-theme-on-surface), .78));
  font-size: var(--apl-caption, .8125rem);
  line-height: 1.5;
}
.source-official, .source-list {
  border-radius: var(--apl-radius, 12px);
  background-color: var(--apl-grouped, rgba(var(--v-theme-on-surface), .05));
  padding-inline: 14px;
}
.source-list { list-style: none; margin-top: 12px; }
.source-row, .source-official { padding-block: 12px; }
.source-row + .source-row { border-top: 1px solid var(--apl-separator, rgba(var(--v-border-color), var(--v-border-opacity))); }
.source-row { display: flex; align-items: center; gap: 12px; }
.source-name, .source-summary { min-width: 0; flex: 1; }
.source-name strong { display: block; font-size: var(--apl-body, .95rem); font-weight: 600; }
.source-name span { display: block; overflow-wrap: anywhere; }
.source-position { font-variant-numeric: tabular-nums; min-width: 1rem; text-align: center; }
.source-state { flex: none; }
.source-actions { gap: 2px; }
.source-actions .v-spacer { display: none; }
.source-form { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.source-form label { display: block; font-size: var(--apl-label, .875rem); font-weight: 500; margin-bottom: 6px; }
.source-form :deep(input) { min-height: 44px; }
@container (max-width: 500px) {
  .source-row { display: block; padding-block: 14px 6px; }
  .source-actions { margin-top: 4px; }
  .source-actions .v-spacer { display: block; }
}
@container (max-width: 360px) {
  .source-state { flex-direction: column-reverse; gap: 0; }
}
@media (pointer: coarse), (max-width: 600px) {
  .source-body .v-btn { min-height: 44px; min-width: 44px; }
}
@media (prefers-reduced-motion: no-preference) {
  .plugin-row-move { transition: transform .24s var(--apl-settle, ease); }
  .plugin-row-enter-active { transition: opacity .2s ease; }
  .plugin-row-enter-from { opacity: 0; }
}
</style>
