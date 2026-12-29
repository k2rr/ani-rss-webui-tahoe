<script setup lang="ts">
import {computed, onScopeDispose, ref, shallowRef, watch} from 'vue'
import type {Ani, ImportAniDataDTOConflict} from '@shared/types'
import * as api from '@shared/api'
import {useAuthStore} from '@/stores/auth'
import {readSubscriptions} from '@shared/pathPreflight'
import {useAniStore} from '@/stores/ani'
import {useUiStore} from '@/stores/ui'
import {pickedFile} from '@/composables/pickedFile'
import AniActionDialog from './AniActionDialog.vue'
import {titleWithSeason} from './aniTasks'
import {parseSubscriptions, replacementScope} from './importSubscriptions'

const model = defineModel<boolean>({required: true})
const emit = defineEmits<{closed: []}>()
const ani = useAniStore()
const ui = useUiStore()
const sameSession = useAuthStore().captureSession()

const file = shallowRef<File | null>(null)
const aniList = shallowRef<Ani[]>([])
const conflict = ref<ImportAniDataDTOConflict>('SKIP')
const scope = shallowRef<ReturnType<typeof replacementScope>>()
const pending = ref<'' | 'read' | 'review'>('')
const busy = ref(false)
const completed = ref(false)
const error = ref('')
const replace = computed(() => conflict.value === 'REPLACE')
const disabled = computed(() => !model.value || completed.value || busy.value || !!pending.value || !file.value ||
  !aniList.value.length || (replace.value && !scope.value))

let generation = 0
watch(model, open => {
  generation++
  if (open) reset()
}, {flush: 'sync'})
onScopeDispose(() => { generation++ })

function reset() {
  completed.value = false
  file.value = null
  aniList.value = []
  pending.value = ''
  scope.value = undefined
  conflict.value = 'SKIP'
  error.value = ''
}

async function onPick(picked?: File | File[] | null) {
  if (busy.value || !model.value) return
  const ticket = ++generation
  reset()
  const next = pickedFile(picked)
  if (!next) return
  file.value = next
  pending.value = 'read'
  try {
    const text = await next.text()
    if (ticket !== generation) return
    aniList.value = parseSubscriptions(text)
  } catch (e) {
    if (ticket !== generation) return
    error.value = e instanceof Error && e.constructor === Error ? e.message : '无法读取订阅，请选择有效的 JSON 文件。'
  } finally {
    if (ticket === generation) pending.value = ''
  }
}

async function choose(mode: ImportAniDataDTOConflict) {
  if (busy.value || !model.value || !aniList.value.length) return
  const ticket = ++generation
  conflict.value = mode
  error.value = ''
  scope.value = undefined
  pending.value = ''
  if (mode !== 'REPLACE') return
  pending.value = 'review'
  try {
    const library = await readSubscriptions(api)
    if (ticket === generation) scope.value = replacementScope(aniList.value, library)
  } catch (e) {
    if (ticket === generation) error.value = e instanceof Error && e.constructor === Error ? e.message : '无法核对替换范围。'
  } finally {
    if (ticket === generation) pending.value = ''
  }
}

async function submit() {
  if (disabled.value || !file.value) return
  const ticket = ++generation
  const dto = {filename: file.value.name, aniList: aniList.value, conflict: conflict.value}
  busy.value = true
  error.value = ''
  let submitted = false
  try {
    if (dto.conflict === 'REPLACE') {
      const library = await readSubscriptions(api)
      if (ticket !== generation) return
      if (replacementScope(dto.aniList, library).signature !== scope.value?.signature) {
        scope.value = undefined
        error.value = '替换范围或已有订阅发生变化，未执行导入。请重新核对。'
        return
      }
    }
    if (!sameSession()) {
      error.value = '登录状态已变更，未导入。请刷新页面后重新核对。'
      return
    }
    submitted = true
    await api.importAni(dto)
    if (ticket !== generation || !sameSession()) return
    // 返回值不含新增或跳过数。写入完成即退出，后续刷新失败也不再提供重复提交入口。
    completed.value = true
    model.value = false
    busy.value = false
    try {
      await ani.reload()
      if (sameSession()) ui.success('导入请求已处理，请在订阅列表中查看结果')
    } catch {
      if (sameSession()) ui.warn('导入请求已处理，列表未能更新。请重试读取列表，无需重新导入。')
    }
  } catch {
    if (ticket !== generation) return
    scope.value = undefined
    error.value = submitted ? '未能确认导入结果，请先刷新列表核对是否已有部分写入。' : '未能复核替换范围，未执行导入。'
  } finally {
    if (ticket === generation) busy.value = false
  }
}
</script>

<template>
  <AniActionDialog v-model="model" title="导入订阅" :width="550" :busy="busy" :disabled="disabled"
                   :danger="!!scope?.affected.size" :submit="scope?.affected.size ? '导入并替换' : '导入'"
                   :error="error" @submit="submit" @closed="emit('closed')">
    <v-file-input :model-value="file" :disabled="busy" accept=".json,application/json" label="选择订阅文件"
                  hide-details prepend-icon="" prepend-inner-icon="mdi-file-document-outline"
                  @update:model-value="onPick"/>
    <p v-if="pending === 'read'" role="status" class="action-note">正在读取 {{ file?.name }}…</p>
    <p v-else-if="!aniList.length" class="action-note">请选择可信来源的 ani.v2.json。导入的订阅可包含下载位置和自动化设置。</p>
    <div v-else class="apl-fade-in">
      <p class="mt-3" role="status"><strong>{{ aniList.length }} 项</strong> · {{ file?.name }}</p>
      <v-radio-group class="mt-3" label="已有同名同季的订阅时" :model-value="conflict" hide-details
                     :disabled="busy" @update:model-value="$event && choose($event)">
        <v-radio label="跳过，保留已有订阅" value="SKIP"/>
        <v-radio label="替换，用文件中的设置覆盖" value="REPLACE"/>
      </v-radio-group>
      <p v-if="pending === 'review'" class="action-note" role="status">正在核对替换范围…</p>
      <v-btn v-else-if="replace && !scope" color="primary" variant="text" @click="choose('REPLACE')">重新核对</v-btn>
      <p v-else-if="scope" :class="scope.affected.size ? 'action-warning' : 'action-note'" role="status">
        预计新增 {{ aniList.length - scope.affected.size }} 项，替换 {{ scope.affected.size }} 项。
        <template v-if="scope.affected.size">保留原订阅 ID、当前集数和最近下载时间。请先导出备份。</template>
      </p>
      <ul class="action-list" aria-label="文件中的订阅" tabindex="0">
        <li v-for="(a, i) in aniList" :key="i">
          <strong v-if="scope?.affected.has(i)" class="text-error">替换 · </strong>{{ titleWithSeason(a) }}
          <span v-if="a.subgroup" class="text-medium-emphasis"> · {{ a.subgroup }}</span>
        </li>
      </ul>
    </div>
  </AniActionDialog>
</template>
