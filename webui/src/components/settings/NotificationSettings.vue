<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, onDeactivated, ref, shallowRef, toRaw, useId, watch} from 'vue'
import type {Config, NotificationConfig, PluginInfo} from '@shared/types'
import {loadedPlugins, pluginFields, supportsChannel} from '@shared/pluginFields'
import {globalTemplateIssue} from '@shared/configGuard'
import * as api from '@shared/api'
import {useConfigStore} from '@/stores/config'
import {useUiStore} from '@/stores/ui'
import {channelDraft, channelIssue, channelPayload, eventList, N_TYPES} from './notificationSchema'
import NotificationEditDialog from './NotificationEditDialog.vue'
import PluginDialog from './PluginDialog.vue'

const props = defineProps<{config: Config}>()
const ui = useUiStore()
const store = useConfigStore()
const uid = useId()
const root = ref<HTMLElement>()
const demo = __DEMO__
const plugins = ref<PluginInfo[]>([])
const version = ref('')
const loadingTypes = ref(false)
const pluginError = ref(false)
const adding = ref(false)
const addError = ref(false)
const supported = computed(() => N_TYPES.filter(t => supportsChannel(t.value, version.value)))
const templateError = computed(() => globalTemplateIssue(props.config.notificationTemplate))
const savedTemplate = computed(() => store.savedConfig?.notificationTemplate)
const list = computed(() => props.config.notificationConfigList ?? [])
const rows = computed(() => [...list.value].sort((a, b) => (a.sort ?? 10) - (b.sort ?? 10)))
const enabledCount = computed(() => rows.value.filter(n => n.enable).length)
const blocked = computed(() => {
  const issues = new Map<NotificationConfig, string>()
  for (const item of rows.value) {
    if (item.enable || loadingTypes.value || !available(item)) continue
    const plugin = pluginFor(item)
    const problem = channelIssue(channelDraft(item, plugin), plugin, props.config.notificationTemplate)
    if (problem) issues.set(item, problem.message)
  }
  return issues
})
const editing = ref<{draft: NotificationConfig; original?: NotificationConfig; validate: boolean}>()
const deleted = shallowRef<{index: number; item: NotificationConfig}>()
const target = shallowRef<{name: string; item: NotificationConfig; remove: boolean}>()
const confirming = ref(false)
const testing = ref(false)
const testError = ref('')
const tested = ref(false)
let sequence = 0
let trigger: HTMLElement | null = null
const ids = new WeakMap<NotificationConfig, number>()
let nextId = 0
function rowId(item: NotificationConfig) {
  const source = toRaw(item)
  if (!ids.has(source)) ids.set(source, ++nextId)
  return ids.get(source)!
}

const pluginFor = (item: NotificationConfig) => plugins.value.find(p => p.id === item.pluginName)
function available(n: NotificationConfig) {
  if (n.notificationType === 'PLUGIN') return !!pluginFor(n)
  return supported.value.some(o => o.value === n.notificationType)
}
function title(n: NotificationConfig) {
  if (n.notificationType === 'PLUGIN') return (pluginFor(n)?.name || n.pluginName || '通知') + '（插件）'
  return N_TYPES.find(x => x.value === n.notificationType)?.title || n.notificationType || '未选择类型'
}
const icon = (n: NotificationConfig) => N_TYPES.find(x => x.value === n.notificationType)?.icon || 'mdi-bell-outline'
const summary = (n: NotificationConfig) => eventList(n).map(event => event.title).join('、') || '未选择事件，不会自动发送'
const label = (n: NotificationConfig) => [n.comment?.trim(), title(n)].filter(Boolean).join(' · ')

async function loadChannels() {
  if (loadingTypes.value) return
  loadingTypes.value = true
  pluginError.value = false
  const config = props.config
  const [about, registered] = await Promise.allSettled([
    config.version ? Promise.resolve(config) : api.about(), api.notificationPlugins(),
  ])
  if (config !== props.config) return
  version.value = about.status === 'fulfilled' ? about.value?.version ?? '' : ''
  plugins.value = registered.status === 'fulfilled' ? loadedPlugins(registered.value).filter(plugin => {
    const schema = plugin.params
    if (schema == null) return true
    if (typeof schema !== 'object' || Array.isArray(schema)) return false
    return schema.fields == null || (Array.isArray(schema.fields) && pluginFields(plugin).length === schema.fields.length)
  }) : []
  pluginError.value = registered.status === 'rejected'
      ? registered.reason?.code !== 404 || !/^v?3\./.test(version.value)
      : !Array.isArray(registered.value) || plugins.value.length !== registered.value.length
  loadingTypes.value = false
}

function reset() {
  sequence++
  trigger = null
  editing.value = deleted.value = target.value = undefined
  adding.value = addError.value = confirming.value = testing.value = false
}
watch(() => props.config, () => {
  reset()
  loadingTypes.value = false
  void loadChannels()
}, {immediate: true})
onDeactivated(reset)
onBeforeUnmount(reset)

function showEditor(event: Event, item: NotificationConfig, validate = false) {
  if (loadingTypes.value || adding.value || editing.value || target.value || !available(item)) return
  trigger = event.currentTarget as HTMLElement
  editing.value = {original: item, draft: channelDraft(item, pluginFor(item)), validate}
}

async function addOne(event: Event) {
  if (loadingTypes.value || adding.value || editing.value || target.value) return
  const request = ++sequence
  trigger = event.currentTarget as HTMLElement
  adding.value = true
  addError.value = false
  try {
    const fresh = await api.newNotification()
    if (request !== sequence) return
    if (!fresh || !available(fresh)) throw new Error()
    // 未明确保留的渠道不进入全局配置，取消时无需回滚其他页面的草稿。
    editing.value = {draft: channelDraft(fresh, pluginFor(fresh)), validate: false}
  } catch {
    if (request === sequence) addError.value = true
  } finally {
    if (request === sequence) adding.value = false
  }
}

function keep(draft: NotificationConfig) {
  const original = editing.value?.original
  const next = channelPayload(draft, original)
  if (!original) (props.config.notificationConfigList ??= []).push(next)
  else {
    const index = list.value.indexOf(original)
    if (index < 0) return ui.warn('原渠道已改变，请重新编辑')
    ids.set(next, rowId(original))
    list.value.splice(index, 1, next)
  }
}

async function closeEditor() {
  editing.value = undefined
  await nextTick()
  if (trigger?.isConnected && !trigger.closest('[inert]')) trigger.focus({preventScroll: true})
  trigger = null
}

function toggle(item: NotificationConfig, enabled: boolean) {
  if (enabled) {
    if (loadingTypes.value || !available(item) || blocked.value.has(item)) return
    // 启用旧插件时，一并保留检查通过的新增默认参数。
    if (item.notificationType === 'PLUGIN') item.pluginParams = channelDraft(item, pluginFor(item)).pluginParams
  }
  item.enable = enabled
}

function review(item: NotificationConfig, remove: boolean, event?: Event) {
  if (target.value || adding.value || (editing.value && (remove || event))) return
  if (!remove) {
    if (loadingTypes.value || !available(item)) return
    const plugin = pluginFor(item)
    const draft = channelDraft(item, plugin)
    const issue = channelIssue(draft, plugin, savedTemplate.value)
    if (templateError.value || globalTemplateIssue(savedTemplate.value)) {
      return ui.warn('请先修正并保存全局消息模板，再发送测试')
    }
    if (issue) {
      // 打开表单时由对应字段和读屏提示报告问题，避免修正后仍看到旧提示。
      if (event) return showEditor(event, item, true)
      return ui.warn(issue.message)
    }
    item = channelPayload(draft)
  }
  testError.value = ''
  tested.value = false
  target.value = {item, remove, name: label(item)}
  confirming.value = true
}

async function proceed() {
  const action = target.value
  if (!action || !confirming.value || testing.value || tested.value) return
  if (action.remove) {
    const index = list.value.indexOf(action.item)
    if (index >= 0) {
      deleted.value = {index, item: action.item}
      list.value.splice(index, 1)
    }
    confirming.value = false
    return
  }
  testing.value = true
  testError.value = ''
  try {
    await api.testNotification(action.item)
    if (target.value === action) tested.value = true
  } catch {
    if (target.value === action) testError.value = '未能确认测试结果。请先检查接收端，避免重复发送。'
  } finally {
    if (target.value === action) testing.value = false
  }
}

function reviewed() {
  if (target.value?.remove && deleted.value?.item === target.value.item) {
    root.value?.querySelector<HTMLElement>('.notification-undo')?.focus()
  }
  target.value = undefined
}

function restore() {
  if (!deleted.value) return
  const {index, item} = deleted.value
  list.value.splice(index, 0, item)
  deleted.value = undefined
  void nextTick(() => root.value?.querySelector<HTMLElement>('[data-edit="' + rowId(item) + '"]')?.focus())
}
</script>

<template>
  <div ref="root" class="notifications">
    <div data-pref-target="notificationTemplate">
      <label :for="uid + '-global'" class="notification-heading">全局消息模板</label>
      <v-textarea :id="uid + '-global'" v-model="config.notificationTemplate" rows="3" max-rows="8"
                  auto-grow hide-details :error="!!templateError" :aria-describedby="uid + '-help'"
                  :spellcheck="false" placeholder="例如，${title} · ${action}" class="mt-2"/>
      <p :id="uid + '-help'" class="note">
        渠道模板中填写 <code>${notification}</code> 即可引用这里的内容。
      </p>
      <p v-if="templateError" role="alert" class="note problem">{{ templateError }}</p>
    </div>
    <header class="channels-heading">
      <div>
        <h2 class="notification-heading">通知渠道</h2>
        <p v-if="rows.length" class="note">{{ rows.length }} 个渠道，已启用 {{ enabledCount }} 个。按发送顺序排列。</p>
      </div>
      <v-btn :loading="adding" :disabled="loadingTypes || adding" color="primary" variant="text"
             prepend-icon="mdi-plus" aria-label="添加通知渠道" @click="addOne">添加</v-btn>
    </header>

    <p v-if="loadingTypes" class="note" role="status">正在读取渠道和插件…</p>
    <div v-else-if="pluginError" class="notice" role="status">
      <span>通知插件未能完整加载。内置渠道仍可用，原有设置已保留。</span>
      <v-btn color="primary" variant="text" :disabled="adding" @click="loadChannels">重新读取</v-btn>
    </div>
    <p v-if="addError" class="note problem" role="alert">无法读取新渠道的默认设置，请重试添加。</p>
    <div v-if="deleted" class="notice" role="status">
      <span>已从草稿移除「{{ label(deleted.item) }}」。</span>
      <v-btn class="notification-undo" color="primary" variant="text" @click="restore">撤销</v-btn>
    </div>
    <div v-if="!rows.length && !loadingTypes" class="empty">
      <v-icon icon="mdi-bell-off-outline" size="30"/>
      <h3>还没有通知渠道</h3>
      <p class="note">添加渠道，选择希望接收的下载和订阅事件。</p>
    </div>

    <article v-for="(item, index) in rows" :key="rowId(item)" class="channel"
             :aria-label="'渠道 ' + (index + 1) + '，' + label(item)">
      <div class="channel-name">
        <span class="channel-icon" :class="{enabled: item.enable && available(item)}">
          <v-icon :icon="icon(item)" size="20"/>
        </span>
        <div>
          <h3>{{ item.comment?.trim() || title(item) }}</h3>
          <p class="note">
            <span v-if="item.comment?.trim()">{{ title(item) }} · </span>
            <span v-if="item.notificationType === 'PLUGIN' && item.pluginName">{{ item.pluginName }} · </span>
            {{ !item.enable ? '已停用 · ' : '' }}{{ summary(item) }}
          </p>
        </div>
      </div>
      <v-switch :model-value="!!item.enable" :aria-label="'启用渠道 ' + (index + 1) + '，' + label(item)"
                :disabled="!item.enable && (loadingTypes || !available(item) || blocked.has(item))" color="primary" density="compact"
                hide-details @update:model-value="toggle(item, !!$event)"/>
      <div class="row-controls">
        <v-btn :disabled="adding || loadingTypes || !available(item)" icon="mdi-send-check-outline" title="测试"
               :aria-label="'测试渠道 ' + (index + 1) + '，' + label(item)" variant="text" @click="review(item, false, $event)"/>
        <v-btn :disabled="adding || loadingTypes || !available(item)" icon="mdi-pencil" title="编辑"
               :data-edit="rowId(item)" :aria-label="'编辑渠道 ' + (index + 1) + '，' + label(item)"
               variant="text" @click="showEditor($event, item)"/>
        <v-btn :disabled="adding" color="error" icon="mdi-delete-outline" title="删除"
               :aria-label="'删除渠道 ' + (index + 1) + '，' + label(item)" variant="text" @click="review(item, true)"/>
      </div>
      <p v-if="!loadingTypes && !available(item)" class="note unavailable">
        当前服务未提供这个渠道。原设置已保留，可停用或删除。
      </p>
      <p v-else-if="blocked.has(item)" class="note unavailable">启用前请检查设置。{{ blocked.get(item) }}</p>
    </article>

    <NotificationEditDialog v-if="editing" :item="editing.draft" :adding="!editing.original"
                            :channels="supported" :plugins="plugins" :validate="editing.validate"
                            :global-template="config.notificationTemplate" :saved-template="savedTemplate"
                            @test="review($event, false)" @keep="keep" @close="closeEditor"/>
    <PluginDialog :open="confirming" :title="target?.remove ? '删除通知渠道？' : tested ? '测试请求已受理' : '发送测试？'"
                  :color="target?.remove ? 'error' : 'primary'" :busy="testing" :error="testError"
                  :submit="target?.remove ? '删除渠道' : tested ? undefined : testError ? '再次测试' : '发送测试'"
                  :cancel="tested ? '完成' : '取消'" @close="confirming = false" @submit="proceed" @closed="reviewed">
      <template v-if="target">
        <p class="review-name">{{ target.name }}</p>
        <p v-if="target.remove">只从当前草稿移除。选择「保存全部」后，服务端才会删除这个渠道及其参数。</p>
        <p v-else-if="demo">演示模式只模拟测试，不会发送通知或刷新媒体库。</p>
        <p v-else-if="tested">服务已受理请求，请在接收端核对实际结果。</p>
        <template v-else>
          <p v-if="target.item.notificationType === 'EMBY_REFRESH'">
            将请求刷新选中的 {{ target.item.embyRefreshViewIds?.length }} 个媒体库，延迟 {{ target.item.embyDelayed }} 秒。
          </p>
          <p v-else>将使用当前渠道草稿执行一次真实测试，可能发送消息或触发外部操作。引用全局模板时使用服务器已保存的版本。</p>
          <p class="note">测试会读取番剧元数据，停用的渠道也会执行。不会保存设置。</p>
        </template>
      </template>
    </PluginDialog>
  </div>
</template>

<style scoped>
.notifications { container-type: inline-size; overflow-wrap: anywhere; }
.notification-heading { font-size: 1rem; font-weight: 600; line-height: 1.45; }
.notifications :deep(.v-btn) { min-height: 44px; }
.notifications :deep(textarea) { font-family: var(--apl-mono, monospace); font-size: .90625rem; }
.note { margin-top: 5px; font-size: var(--apl-caption, .8125rem); line-height: 1.55; color: var(--apl-secondary, rgba(var(--v-theme-on-surface), .75)); }
.problem { color: var(--apl-danger, rgb(var(--v-theme-error))); }
.channels-heading, .notice, .row-controls, .channel-name { display: flex; align-items: center; }
.channels-heading, .notice { flex-wrap: wrap; justify-content: space-between; gap: 4px 12px; }
.channels-heading { margin-top: 22px; padding-bottom: 10px; }
.channels-heading > div { flex: 1 1 10rem; }
.channels-heading .v-btn { margin-inline-end: -8px; }
.notice { padding: 8px 12px; margin-bottom: 10px; background: var(--apl-fill, rgba(var(--v-theme-on-surface), .06)); border-radius: 10px; font-size: .875rem; }
.notice > span { flex: 1 1 12rem; }
.empty { text-align: center; padding: 30px 0; }
.empty .v-icon { color: var(--apl-secondary, currentColor); margin-bottom: 10px; }
.channel {
    display: grid;
    align-items: center;
    grid-template-columns: minmax(0, 1fr) auto auto;
    gap: 2px 14px;
    padding-block: 14px;
    border-top: 1px solid var(--apl-separator, rgba(var(--v-border-color), var(--v-border-opacity)));
}
.channel:last-of-type { padding-bottom: 0; }
.channel-name { gap: 12px; min-width: 0; }
.channel-name > div { min-width: 0; }
.channel h3, .empty h3, .review-name { font-size: var(--apl-body, .9375rem); line-height: 1.45; font-weight: 550; }
.review-name { margin-bottom: 8px; max-height: 20dvh; overflow: auto; }
.channel-icon {
    border-radius: 10px;
    width: 36px;
    height: 36px;
    flex: none;
    display: grid;
    place-items: center;
    color: var(--apl-secondary, currentColor);
    background: var(--apl-fill, rgba(var(--v-theme-on-surface), .06));
}
.channel-icon.enabled { color: var(--apl-link, rgb(var(--v-theme-primary))); background: rgba(var(--v-theme-primary), .1); }
.channel :deep(.v-switch) { flex: none; }
.row-controls { margin-inline-end: -6px; color: var(--apl-secondary, currentColor); }
.row-controls :deep(.v-btn) { width: 44px; height: 44px; font-size: .875rem; }
.unavailable { grid-column: 1 / -1; }
@container (max-width: 31rem) {
    .channel { grid-template-columns: minmax(0, 1fr) auto; column-gap: 4px; }
    .channel-name { grid-column: 1 / -1; align-items: start; }
    .channel :deep(.v-switch) { justify-self: start; }
    .channel-icon { width: 32px; height: 32px; }
    .notifications :deep(textarea) { font-size: 1rem; }
}
</style>
