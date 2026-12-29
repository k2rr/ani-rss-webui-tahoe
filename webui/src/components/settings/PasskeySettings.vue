<script setup lang="ts">
import {computed, onBeforeUnmount, onDeactivated, onMounted, ref, useTemplateRef} from 'vue'
import {formatTime} from '@shared/format'
import {ApiError} from '@shared/http'
import {
  deletePasskey, listPasskeys, passkeyMessage, passkeyStatus, passkeyUnavailable,
  registerPasskey, renamePasskey, type PasskeyView,
} from '@shared/passkey'

const host = window.location.hostname
let registration: AbortController | undefined
const keys = ref<PasskeyView[]>([])
const loading = ref(false)
const unavailable = ref('')
const loadError = ref('')
const retry = ref(false)
const notice = ref('')

async function load() {
  if (__DEMO__) {
    unavailable.value = '演示模式不连接设备或管理通行密钥。'
    return
  }
  if (loading.value) return
  loading.value = true
  loadError.value = notice.value = ''
  retry.value = false
  try {
    // 4.1.7 列出所有域名的密钥。即使当前地址无法新增，也可管理已绑定的密钥。
    keys.value = await listPasskeys()
    unavailable.value = passkeyUnavailable('create')
    if (!unavailable.value && !(await passkeyStatus()).available) {
      unavailable.value = '服务未识别当前域名，请检查 HTTPS 和反向代理设置。'
    }
  } catch (e) {
    loadError.value = passkeyMessage(e)
    retry.value = !(e instanceof ApiError && e.code === 404)
  } finally {
    loading.value = false
  }
}
onMounted(load)

type Action = 'add' | 'rename' | 'delete'
const titles = {add: '添加通行密钥', rename: '重命名通行密钥', delete: '移除通行密钥'}
const labels = {add: '继续验证', rename: '保存名称', delete: '确认移除'}
const heading = useTemplateRef<HTMLElement>('heading')
const input = useTemplateRef<HTMLInputElement>('input')
const cancel = useTemplateRef<HTMLButtonElement>('cancel')
const open = ref(false)
const action = ref<Action>('add')
const selected = ref<PasskeyView>()
const name = ref('')
const saving = ref(false)
const error = ref('')
const canAdd = computed(() => !loading.value && !loadError.value && !unavailable.value)
const canSave = computed(() => {
  if (saving.value || __DEMO__ || loading.value) return false
  if (action.value === 'add') return canAdd.value
  if (!selected.value) return false
  return action.value === 'delete' || (!!name.value.trim() && name.value.trim() !== selected.value.name)
})
let trigger: HTMLElement | undefined

// 设置页由外壳缓存。离开页面时取消尚未提交的系统验证，禁止迟到的选项再次唤起系统弹框。
function leave() {
  registration?.abort()
  open.value = false
}
onDeactivated(leave)
onBeforeUnmount(leave)

function edit(event: MouseEvent, kind: Action, key?: PasskeyView) {
  if (open.value || saving.value || loading.value) return
  trigger = event.currentTarget as HTMLElement
  action.value = kind
  selected.value = key
  name.value = key?.name ?? ''
  error.value = notice.value = ''
  open.value = true
}

function focusDialog() {
  if (action.value === 'delete') cancel.value?.focus()
  else input.value?.focus()
}

function restoreFocus() {
  if (open.value || document.activeElement !== document.body) return
  const target = trigger?.isConnected ? trigger : heading.value
  target?.focus({preventScroll: true})
}

async function submit() {
  if (!open.value || !canSave.value) return
  saving.value = true
  error.value = ''
  const key = selected.value
  try {
    if (action.value === 'add') {
      registration = new AbortController()
      const saved = await registerPasskey(name.value, registration.signal)
      keys.value = [...keys.value, saved]
      notice.value = '已添加通行密钥。'
    } else if (key && action.value === 'rename') {
      await renamePasskey(key.id, name.value)
      key.name = name.value.trim()
      notice.value = '已更新名称。'
    } else if (key && action.value === 'delete') {
      await deletePasskey(key.id)
      keys.value = keys.value.filter(item => item.id !== key.id)
      notice.value = '已从 ANI-RSS 移除通行密钥。'
    }
    open.value = false
  } catch (e) {
    error.value = passkeyMessage(e)
  } finally {
    registration = undefined
    saving.value = false
  }
}
</script>

<template>
  <section class="passkeys" aria-labelledby="passkey-heading">
    <header>
      <h2 id="passkey-heading" ref="heading" tabindex="-1">通行密钥</h2>
      <button v-if="canAdd" type="button" :disabled="saving" aria-haspopup="dialog" aria-label="添加通行密钥"
              @click="edit($event, 'add')"><v-icon icon="mdi-plus" size="18" aria-hidden="true"/>添加</button>
    </header>
    <div class="entries" :aria-busy="loading">
      <div v-if="loading" class="row" role="status">正在读取通行密钥…</div>
      <div v-else-if="loadError" class="row" role="status">
        <span>{{ loadError }}</span>
        <button v-if="retry" type="button" @click="load">重试</button>
      </div>
      <p v-else-if="unavailable" class="row">{{ unavailable }}</p>
      <p v-else-if="!keys.length" class="row">
        尚未添加。添加后，可在 {{ host }} 使用设备解锁方式或安全密钥登录。
      </p>
      <div v-for="key in keys" :key="key.id" class="row">
        <div class="description">
          <strong>{{ key.name }}</strong>
          <p>{{ key.rpId }}{{ key.rpId === host ? ' · 当前域名' : '' }}{{ key.backupState ? ' · 已同步' : '' }}</p>
          <p>创建于 {{ formatTime(key.createdAt) }} · {{ key.lastUsedAt ? '最近使用于 ' + formatTime(key.lastUsedAt) : '尚未使用' }}</p>
        </div>
        <div class="actions">
          <button type="button" :disabled="loading || saving" aria-haspopup="dialog" :aria-label="'重命名 ' + key.name"
                  @click="edit($event, 'rename', key)">重命名</button>
          <button type="button" class="danger" :disabled="loading || saving" aria-haspopup="dialog" :aria-label="'移除 ' + key.name"
                  @click="edit($event, 'delete', key)">移除</button>
        </div>
      </div>
    </div>
    <p v-if="canAdd || keys.length" class="note" role="status">
      {{ notice || '通行密钥的更改立即生效，无需另存设置。' }}
    </p>

    <v-dialog v-model="open" max-width="420" :persistent="saving" aria-labelledby="passkey-title"
              @after-enter="focusDialog" @after-leave="restoreFocus">
      <v-card class="passkey-editor">
        <v-card-title id="passkey-title">{{ titles[action] }}</v-card-title>
        <v-card-text>
          <template v-if="action === 'delete'">
            <p>从 {{ selected?.rpId }} 移除「{{ selected?.name }}」后，这把密钥将无法再登录 ANI-RSS。设备上保存的副本会保留。</p>
            <p v-if="keys.length === 1" class="mt-2">这是最后一把通行密钥。请先确认仍能使用账号密码登录。</p>
          </template>
          <template v-else>
            <p>{{ action === 'add' ? '为 ' + host + ' 添加。留空将按设备自动命名。' : selected?.rpId }}</p>
            <label for="passkey-name">{{ action === 'add' ? '名称（可选）' : '新名称' }}</label>
            <input id="passkey-name" ref="input" v-model="name" type="text" maxlength="64"
                   :readonly="saving" :required="action === 'rename'" autocomplete="off"
                   @keydown.enter.prevent="!$event.isComposing && submit()"/>
          </template>
          <p v-if="error" class="danger mt-2" role="alert">{{ error }}</p>
        </v-card-text>
        <v-card-actions>
          <v-spacer/>
          <button ref="cancel" type="button" :disabled="saving" @click="open = false">取消</button>
          <button type="button" :class="{danger: action === 'delete'}" :disabled="!canSave" @click="submit">
            {{ saving ? '处理中…' : labels[action] }}
          </button>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </section>
</template>

<style scoped>
.passkeys {
  margin-block: 20px;
  overflow-wrap: anywhere;
  --gutter: var(--pref-gutter, 14px);
}
header, .row, .actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 12px;
}
header { margin: 0 2px 4px; }
h2 { font-size: 1rem; font-weight: 600; }
.entries {
  padding-inline: var(--gutter);
  border-radius: 14px;
  background: var(--pref-group, rgba(var(--v-theme-on-surface), .05));
}
.row { padding-block: 12px; }
.row + .row { border-top: 1px solid var(--apl-separator, rgba(var(--v-theme-on-surface), .14)); }
.description { flex: 1 1 18rem; min-width: 0; }
.description p, .note {
  color: var(--apl-secondary, rgba(var(--v-theme-on-surface), .75));
  font-size: var(--apl-caption, .8125rem);
  line-height: 1.55;
  font-variant-numeric: tabular-nums;
}
.note { margin: 6px var(--gutter) 0; }
.actions { margin-inline: -6px; }
button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  min-width: 44px;
  padding-inline: 6px;
  border-radius: 10px;
  font-weight: 550;
  font-size: var(--apl-body, .9375rem);
  color: var(--apl-accent, rgb(var(--v-theme-primary)));
}
button:disabled { opacity: .5; }
button:active:enabled { opacity: .7; }
button:focus-visible, input:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
.danger { color: var(--apl-danger, rgb(var(--v-theme-error))); }
.passkey-editor { overflow-wrap: anywhere; }
.passkey-editor label { display: block; margin: 12px 0 6px; }
.passkey-editor input {
  width: 100%;
  min-height: 44px;
  padding: 8px 12px;
  border: 1px solid var(--apl-separator, rgba(var(--v-theme-on-surface), .26));
  border-radius: 10px;
  color: inherit;
  background: var(--apl-fill, rgba(var(--v-theme-on-surface), .06));
  font-size: max(1rem, 16px);
}
@media (hover: hover) {
  button:hover:enabled { background: var(--apl-fill, rgba(var(--v-theme-on-surface), .06)); }
}
@media (max-width: 960px) {
  .apl-pref-pane h2 { margin-left: var(--gutter); font-size: var(--apl-label); color: var(--apl-secondary); }
}
</style>
