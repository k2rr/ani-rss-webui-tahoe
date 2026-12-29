<script setup lang="ts">
import {choiceList} from '@/composables/listProps'
import {computed, nextTick, onBeforeUnmount, ref, useId, watch} from 'vue'
import {useDisplay} from 'vuetify'
import type {EmbyViews, NotificationConfig, PluginInfo} from '@shared/types'
import {chooseChannel, pluginFields} from '@shared/pluginFields'
import * as api from '@shared/api'
import SettingField from './SettingField.vue'
import PluginFields from './PluginFields.vue'
import {channelFields, channelIssue, GLOBAL_REFERENCE, N_STATUS, usesTemplate, type ChannelIssue, type NType} from './notificationSchema'

const props = defineProps<{
  item: NotificationConfig
  adding: boolean
  channels: {title: string; value: NType}[]
  plugins: PluginInfo[]
  validate?: boolean
  globalTemplate?: string
  savedTemplate?: string
}>()
const emit = defineEmits<{close: []; keep: [item: NotificationConfig]; test: [item: NotificationConfig]}>()
const apple = __PRESET__ === 'apple'
const uid = useId()
const {mobile, width} = useDisplay()
const fullscreen = computed(() => mobile.value || (apple && width.value <= 600))
const dialog = ref(true)
const title = props.adding ? '添加通知渠道' : '编辑通知渠道'
const panel = ref<{$el: HTMLElement}>()
const values = computed(() => props.item as Record<string, unknown>)
const key = computed({
  get: () => props.item.notificationType === 'PLUGIN' ? 'PLUGIN:' + props.item.pluginName : props.item.notificationType,
  set: v => { if (v) chooseChannel(props.item, v) },
})
const initialChannel = key.value
const options = computed(() => [
  ...props.channels,
  ...props.plugins.map(p => ({
    title: '插件 · ' + (p.name && p.id !== p.name ? p.name + ' · ' + p.id : p.id),
    value: 'PLUGIN:' + p.id,
  })),
])
const plugin = computed(() => props.item.notificationType === 'PLUGIN'
    ? props.plugins.find(p => p.id === props.item.pluginName) : undefined)
const fields = computed(() => channelFields(props.item))
const channelName = computed(() => plugin.value?.name || options.value.find(o => o.value === key.value)?.title)
const templateVisible = computed(() => usesTemplate(props.item, plugin.value))
const usesGlobal = computed(() => key.value === 'WEB_HOOK' ||
    (templateVisible.value && props.item.notificationTemplate?.includes(GLOBAL_REFERENCE)))
const telegram = computed(() => key.value === 'TELEGRAM')
const lookupLabel = computed(() => telegram.value ? '获取会话 ID' : '获取媒体库')
const issue = ref<ChannelIssue>()
const tried = ref(false)
const fetching = ref(false)
const lookupNote = ref('')
const chats = ref<api.TgChat[]>([])
const views = ref<EmbyViews[]>([])
const pickedViews = computed(() => props.item.embyRefreshViewIds ?? [])
const chatLabel = (c: api.TgChat) => [
  c.username ? '@' + c.username : [c.firstName, c.lastName].filter(Boolean).join(' '), c.type, c.id,
].filter(v => v != null && v !== '').join(' · ')

let lookupId = 0
function clearLookup() {
  lookupId++
  fetching.value = false
  chats.value = []
  views.value = []
  lookupNote.value = ''
}
watch([key, () => props.item.telegramApiHost, () => props.item.telegramBotToken,
  () => props.item.embyHost, () => props.item.embyApiKey], ([channel], [previous]) => {
  clearLookup()
  if (channel !== previous) return
  if (telegram.value && props.item.telegramChatId) lookupNote.value = '连接信息已更改，请核对原来的会话 ID。'
  if (channel === 'EMBY_REFRESH' && pickedViews.value.length) lookupNote.value = '连接信息已更改，请核对原来的媒体库 ID。'
}, {flush: 'sync'})
watch(() => props.item, () => { issue.value = undefined }, {deep: true, flush: 'sync'})
watch(dialog, open => { if (!open) clearLookup() })
onBeforeUnmount(clearLookup)

async function focusIssue(problem: ChannelIssue) {
  issue.value = problem
  await nextTick()
  const root = panel.value?.$el
  if (!root || !dialog.value) return
  const name = CSS.escape(problem.key)
  const row = root.querySelector<HTMLElement>('[data-pref-target="param-' + name + '"], [data-input="' + name + '"]')
  const input = row?.querySelector<HTMLElement>('input:not(:disabled, [type=hidden]), textarea, button:not(:disabled)')
  input?.focus({preventScroll: true})
  row?.scrollIntoView({block: 'nearest'})
}

function entered() {
  const card = panel.value?.$el
  if (!card) return
  if (props.validate) {
    const problem = channelIssue(props.item, plugin.value, props.savedTemplate)
    if (problem) return void focusIssue(problem)
  }
  if (!card.contains(document.activeElement)) card.querySelector<HTMLElement>('.cancel-channel')?.focus({preventScroll: true})
}

async function lookup() {
  if (fetching.value || !dialog.value) return
  const problem = channelIssue(props.item, plugin.value, undefined, true)
  if (problem) return void focusIssue(problem)
  clearLookup()
  const current = lookupId
  fetching.value = true
  try {
    // 查询只提交当前服务的两个连接字段。换地址、换密钥、关闭后丢弃旧响应。
    if (telegram.value) {
      const {telegramApiHost, telegramBotToken} = props.item
      const result = await api.getTgUpdates({telegramApiHost, telegramBotToken})
      if (current !== lookupId) return
      chats.value = result?.filter(chat => chat?.id != null) ?? []
      if (!chats.value.length) lookupNote.value = '没有找到会话。先给机器人发一条消息，再重新获取。'
    } else {
      const {embyHost, embyApiKey} = props.item
      const result = await api.getEmbyViews({embyHost, embyApiKey})
      if (current !== lookupId) return
      views.value = result?.filter(view => view?.id) ?? []
      if (!views.value.length) lookupNote.value = '没有可用的媒体库，请检查地址和访问权限。'
    }
  } catch {
    if (current === lookupId) lookupNote.value = '读取失败，请检查地址和密钥后重试。'
  } finally {
    if (current === lookupId) fetching.value = false
  }
}
function toggleView(id?: string) {
  if (!id) return
  const selected = pickedViews.value
  props.item.embyRefreshViewIds = selected.includes(id) ? selected.filter(x => x !== id) : [...selected, id]
}

function submit(test: boolean) {
  if (!dialog.value || (test && fetching.value)) return
  tried.value = true
  // 全局模板在外层校验。允许先保留渠道草稿，再回到外层修正全局内容。
  const problem = channelIssue(props.item, plugin.value, test ? props.savedTemplate : undefined)
  if (problem) return void focusIssue(problem)
  if (test) return emit('test', props.item)
  emit('keep', props.item)
  dialog.value = false
}
</script>

<template>
  <v-dialog v-model="dialog" :fullscreen="fullscreen" :max-width="fullscreen ? undefined : 656" scrollable
            :aria-labelledby="uid + '-title'" :aria-describedby="uid + '-draft'"
            @after-enter="entered" @after-leave="emit('close')">
    <v-card ref="panel" class="ani-utility-card notification-editor">
      <v-card-title class="d-flex align-center">
        <span :id="uid + '-title'">{{ title }}</span>
        <v-spacer/>
        <v-btn aria-label="取消并关闭通知设置" title="取消本次编辑" icon="mdi-close" size="small" variant="text"
               @click="dialog = false"/>
      </v-card-title>
      <v-divider/>
      <v-card-text>
        <section :class="{'apl-pref-group': apple}">
          <div data-input="type" :class="apple ? 'apl-pref-field is-inline' : 'mb-3'">
            <label v-if="apple" :for="uid + '-type'">渠道类型</label>
            <v-select :id="uid + '-type'" v-model="key" :items="options" :label="apple ? undefined : '渠道类型'"
                      aria-label="渠道类型" :list-props="choiceList('渠道类型')" hide-details density="compact"
                      :menu-props="{contentClass: 'apl-pref-options', maxHeight: 'min(60dvh, 420px)'}"/>
          </div>
          <SettingField :params="values" :def="{key: 'comment', type: 'text', label: '备注', placeholder: '选填'}"/>
          <SettingField :params="values" :def="{key: 'enable', type: 'switch', label: '启用渠道'}"/>
        </section>
        <p v-if="!adding && key !== initialChannel" class="editor-note">
          更换类型后只保留当前类型的连接参数。取消可回到原渠道。
        </p>

        <h3 :id="uid + '-when'">触发时机</h3>
        <div class="events" :class="{'apl-pref-group': apple}" role="group" :aria-labelledby="uid + '-when'">
          <label v-for="event in N_STATUS" :key="event.value">
            <input v-model="item.statusList" type="checkbox" :value="event.value"/>
            {{ event.title }}
          </label>
        </div>
        <p class="editor-note" aria-live="polite">
          {{ !item.enable ? '渠道已停用，不会自动发送。' : !item.statusList?.length
              ? '未选择事件，不会自动发送。' : '仅在订阅也开启通知时，才会自动处理所选事件。' }}
        </p>

        <h3>{{ channelName }}</h3>
        <section v-if="fields.length || pluginFields(plugin).length" :key="key"
                 :class="apple ? 'apl-pref-group apl-fade-in' : ''">
          <PluginFields v-if="plugin" v-model="item.pluginParams" :plugin="plugin" :show-issues="tried"/>
          <SettingField v-for="f in fields" :key="f.key" :params="values" :def="f"/>
          <div v-if="telegram || key === 'EMBY_REFRESH'" class="lookup" :class="{'apl-pref-field': apple}">
            <v-btn :loading="fetching" :disabled="fetching" prepend-icon="mdi-refresh" color="primary" variant="text"
                   @click="lookup">{{ lookupLabel }}</v-btn>
            <p v-if="lookupNote" class="editor-note" role="status">{{ lookupNote }}</p>
            <div v-if="chats.length || views.length" class="candidates apl-fade-in" role="group"
                 :aria-label="telegram ? '选择会话' : '选择媒体库'">
              <button v-for="chat in chats" :key="String(chat.id)" type="button"
                      :aria-pressed="String(item.telegramChatId) === String(chat.id)"
                      @click="item.telegramChatId = String(chat.id)">
                <span>{{ chatLabel(chat) }}</span>
                <v-icon v-if="String(item.telegramChatId) === String(chat.id)" icon="mdi-check" size="18"/>
              </button>
              <button v-for="view in views" :key="view.id" type="button" :aria-pressed="pickedViews.includes(view.id ?? '')"
                      @click="toggleView(view.id)">
                <span>{{ view.name }} · {{ view.id }}</span>
                <v-icon v-if="pickedViews.includes(view.id ?? '')" icon="mdi-check" size="18"/>
              </button>
            </div>
          </div>
        </section>
        <p v-else class="editor-note">此渠道没有额外的连接参数。</p>
        <p v-if="key === 'WEB_HOOK'" class="editor-note">在地址或请求体中使用 <code>${message}</code> 引用全局消息。</p>
        <p v-if="key === 'MAIL' && item.mailSSLEnable && item.mailTLSEnable" class="editor-note">
          SSL 和 STARTTLS 已同时开启，请按邮件服务商的要求核对加密方式。
        </p>

        <h3>发送选项</h3>
        <section :class="{'apl-pref-group': apple}">
          <SettingField :params="values" :def="{key: 'sort', type: 'number', label: '发送顺序', hint: '数字小的先执行，相同则按原顺序'}"/>
          <SettingField :params="values" :def="{key: 'retry', type: 'number', label: '发送尝试次数', min: 0,
            hint: '仅在服务抛出异常时重试。0 或 1 均只尝试一次'}"/>
          <div v-if="templateVisible" data-input="template" :class="{'apl-pref-field': apple}">
            <label :for="uid + '-template'">消息模板</label>
            <v-textarea :id="uid + '-template'" v-model="item.notificationTemplate" auto-grow
                        :placeholder="GLOBAL_REFERENCE" max-rows="8" rows="2" hide-details class="mt-2 mb-1"
                        :spellcheck="false" :aria-describedby="uid + '-template-hint'"/>
            <p :id="uid + '-template-hint'" class="editor-note">
              输入 <code>{{ GLOBAL_REFERENCE }}</code> 引用全局模板。留空不会自动继承。
            </p>
          </div>
        </section>
        <p v-if="usesGlobal && globalTemplate !== savedTemplate" class="editor-note">
          全局模板有未保存的改动。发送测试时仍会使用服务器上的版本。
        </p>
      </v-card-text>
      <v-divider/>
      <div :id="uid + '-draft'" class="action-note">
        <p v-if="issue" role="alert" class="issue">{{ issue.message }}</p>
        <p v-else>完成后保留草稿，回到设置页保存后生效。</p>
      </div>
      <v-card-actions class="apl-editor-actions">
        <v-btn :disabled="fetching" variant="text" @click="submit(true)">发送测试</v-btn>
        <v-spacer/>
        <v-btn class="cancel-channel" variant="text" @click="dialog = false">取消</v-btn>
        <v-btn color="primary" variant="flat" @click="submit(false)">完成</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.notification-editor { overflow-wrap: anywhere; }
.notification-editor section { container-type: inline-size; min-width: 0; }
.notification-editor h3 { line-height: 1.45; font-size: 1rem; margin: 20px 0 8px; }
.notification-editor :deep(.v-btn) { min-height: 40px; }
.notification-editor :deep(:is(input, textarea, button)) { scroll-margin-block: 10px; }
.notification-editor :deep(.v-input) { min-width: 0; }
.editor-note, .action-note {
    font-size: var(--apl-caption, .8125rem);
    line-height: 1.55;
    color: var(--apl-secondary, rgba(var(--v-theme-on-surface), .75));
    text-wrap: pretty;
}
.editor-note { margin-top: 6px; }
.apl-pref-group + .editor-note { padding-inline: var(--pref-gutter); }
.action-note { padding: 10px var(--apl-sheet-gutter, 22px) 0; flex: none; max-height: 16dvh; overflow: auto; }
.issue { color: var(--apl-danger, rgb(var(--v-theme-error))); }
.events {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0 12px;
    padding-block: 6px;
}
.events label { display: flex; align-items: center; gap: 9px; min-height: 44px; cursor: pointer; }
.events input {
    flex: none;
    width: 1.125rem;
    height: 1.125rem;
    accent-color: var(--apl-accent, rgb(var(--v-theme-primary)));
    cursor: pointer;
}
.lookup .v-btn { margin-inline-start: -12px; }
.lookup .editor-note { margin: 2px 0 8px; }
.candidates { overflow: auto; max-height: min(18rem, 40dvh); padding: 2px 0; }
.candidates button {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    min-height: 44px;
    padding: 7px 10px;
    border-radius: 10px;
    text-align: start;
    gap: 8px;
    color: inherit;
    font-size: var(--apl-label, .875rem);
}
.candidates button:focus-visible { outline-offset: -2px; }
.candidates button[aria-pressed="true"] {
    color: var(--apl-link, rgb(var(--v-theme-primary)));
    background: rgba(var(--v-theme-primary), .1);
}
@media (hover: hover) {
    .candidates button[aria-pressed="false"]:hover { background: var(--apl-fill, rgba(var(--v-theme-on-surface), .06)); }
}
@media (prefers-reduced-motion: no-preference) {
    .candidates button { transition: color .15s, background-color .15s; }
}
@media (pointer: coarse), (max-width: 600px) {
    .notification-editor :deep(.v-btn) { min-height: 44px; }
    .notification-editor :deep(.v-textarea textarea) { font-size: 1rem; }
}
@media (max-width: 34rem) {
    .events { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 19rem) {
    .events { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 24rem) {
    .notification-editor .apl-editor-actions :deep(.v-btn.v-btn--variant-text) { min-width: 0; }
}
</style>
