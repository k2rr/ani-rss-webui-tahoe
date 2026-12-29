<script setup lang="ts">
import {computed, onMounted, onScopeDispose, ref, useId} from 'vue'
import type {Ani, BgmMe} from '@shared/types'
import * as api from '@shared/api'
import {subjectAddress} from '@shared/subscription'
import {useUiStore} from '@/stores/ui'
import AniActionDialog from './AniActionDialog.vue'
import {titleWithSeason} from './aniTasks'

const props = defineProps<{item: Ani}>()
const emit = defineEmits<{close: []}>()
const ui = useUiStore()
const dialog = ref(true)
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const saved = ref<number>()
const score = ref(0)
const account = ref<BgmMe>()
const group = useId()
const bgmUrl = subjectAddress(props.item.bgmUrl)
const disabled = computed(() => loading.value || saving.value || saved.value == null || saved.value === score.value)
const clearing = computed(() => !!saved.value && !score.value)
const labels = ['不忍直视', '很差', '差', '较差', '不过不失', '还行', '推荐', '力荐', '神作', '超神作']
let active = true
onScopeDispose(() => { active = false })

onMounted(load)
async function load() {
  if (loading.value || saving.value) return
  if (!bgmUrl) {
    error.value = '请先在订阅中填写有效的 Bangumi 条目地址。'
    return
  }
  loading.value = true
  error.value = ''
  try {
    const [me, current] = await Promise.all([api.meBgm({}), api.rate({bgmUrl})])
    if (!active || !dialog.value) return
    if (!me?.id || current == null || !Number.isInteger(current) || current < 0 || current > 10) throw Error()
    account.value = me
    saved.value = score.value = current
  } catch {
    error.value = '无法读取个人评分，请检查 Bangumi 授权和网络连接。'
  } finally {
    loading.value = false
  }
}

async function submit() {
  if (!dialog.value || disabled.value) return
  const value = score.value
  saving.value = true
  error.value = ''
  let submitted = false
  try {
    const me = await api.meBgm({})
    if (!active) return
    if (!me?.id || me.id !== account.value?.id) {
      saved.value = undefined
      error.value = '授权账号已变化，请重新读取个人评分。'
      return
    }
    submitted = true
    const result = await api.setRate({bgmUrl, score: value})
    if (!active) return
    if (result !== value) throw Error()
    ui.success(value ? '个人评分已保存为 ' + value + ' 分' : '已清空个人评分')
    dialog.value = false
  } catch {
    if (submitted) saved.value = undefined
    error.value = submitted ? '无法确认评分是否已保存，请重新读取。' : '无法确认 Bangumi 账号，请检查授权后重试。'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <AniActionDialog v-model="dialog" title="Bangumi 个人评分" :width="540" :busy="saving" :disabled="disabled"
                   :submit="clearing ? '确认清空' : '保存评分'" :danger="clearing" :error="error"
                   @closed="emit('close')" @submit="submit">
    <strong>{{ titleWithSeason(item) }}</strong>
    <p v-if="loading" class="action-note" role="status">正在读取个人评分…</p>
    <template v-else-if="saved != null && account">
      <p class="action-note">{{ account.nickname || account.username || 'Bangumi' }} · ID {{ account.id }}</p>
      <fieldset :disabled="saving" class="scores" aria-label="个人评分，满分 10 分">
        <label v-for="(label, i) in labels" :key="label">
          <input v-model="score" type="radio" :name="group" :value="i + 1" :aria-label="(i + 1) + ' 分，' + label"/>
          <v-icon v-if="i < score" class="filled" icon="mdi-star" size="17"/>
          <v-icon v-else icon="mdi-star-outline" size="17"/>
          {{ i + 1 }}
        </label>
      </fieldset>
      <div class="summary">
        <span role="status">{{ score ? score + ' 分 · ' + labels[score - 1] : clearing ? '待清空原评分 ' + saved + ' 分' : '尚未评分' }}</span>
        <v-btn v-if="saved" variant="text" :disabled="saving" @click="score = clearing ? saved : 0">
          {{ clearing ? '撤销清空' : '清空评分' }}
        </v-btn>
      </div>
      <p class="action-warning">保存或清空评分都会把此账号的收藏状态设为「在看」，包括原来未收藏或已看完的条目。</p>
    </template>
    <p v-else-if="bgmUrl" class="mt-2">
      <v-btn variant="text" color="primary" @click="load">重新读取</v-btn>
    </p>
  </AniActionDialog>
</template>

<style scoped>
.scores {
  display: grid;
  grid-template-columns: repeat(10, minmax(0, 1fr));
  gap: 4px;
  min-width: 0;
  border: 0;
  margin: 16px 0 4px;
  padding: 0;
}
.scores label {
  position: relative;
  display: grid;
  place-items: center;
  gap: 2px;
  min-height: 48px;
  border-radius: 11px;
  background: var(--apl-fill, rgba(var(--v-theme-on-surface), .06));
  color: var(--apl-secondary, inherit);
  font-size: .8125rem;
  line-height: 1.1;
  padding: 6px 0;
}
.scores input {
  appearance: none;
  -webkit-appearance: none;
  position: absolute;
  inset: 0;
  z-index: 1;
  margin: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
.scores label:has(:focus-visible) { outline: 2px solid var(--apl-accent, rgb(var(--v-theme-primary))); outline-offset: 1px; }
.scores label:has(:checked) { background: rgb(var(--v-theme-primary)); color: rgb(var(--v-theme-on-primary)); }
.scores label:not(:has(:checked)) .filled { color: var(--apl-accent, rgb(var(--v-theme-primary))); }
.summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  min-height: 44px;
  font-size: var(--apl-label, .875rem);
  font-weight: 500;
}
@media (max-width: 540px) {
  .scores { grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; }
}
@media (prefers-reduced-motion: no-preference) {
  .scores label { transition: color 120ms ease, background-color 140ms ease; }
}
</style>
