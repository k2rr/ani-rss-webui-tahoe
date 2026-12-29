<script setup lang="ts">
import {computed, onScopeDispose, ref, shallowRef, watch} from 'vue'
import type {Ani} from '@shared/types'
import * as api from '@shared/api'
import {checkedSubscriptions, inspectPaths, type PathScope} from '@shared/pathPreflight'
import {useAniStore} from '@/stores/ani'
import AniActionDialog from './AniActionDialog.vue'
import {deletionIssue, titleWithSeason} from './aniTasks'

const props = defineProps<{items: Ani[]}>()
const emit = defineEmits<{close: [deleted: boolean]}>()
const ani = useAniStore()
const dialog = ref(true)
const deleteFiles = ref(false)
const busy = ref(false)
const phase = ref<'' | 'inspect' | 'verify'>('')
const scope = shallowRef<PathScope>()
const error = ref('')
const total = ref(0)
const completed = ref(0)
let deleted = false
let generation = 0
onScopeDispose(() => { generation++ })

const valid = computed(() => props.items.length > 0 && props.items.every(i => i.id))
const disabled = computed(() => !dialog.value || busy.value || !!phase.value || !valid.value ||
  (deleteFiles.value && (!scope.value || !!error.value)))

watch([deleteFiles, dialog, () => props.items], ([files, open], _, onCleanup) => {
  generation++
  phase.value = ''
  if (!open) return
  error.value = ''
  scope.value = undefined
  if (!files || !valid.value) return
  // 避免快速切换选项时重复扫描，已启动的检查在下一个请求前会检查代次。
  phase.value = 'inspect'
  total.value = completed.value = 0
  const timer = setTimeout(() => void check(false), 180)
  onCleanup(() => clearTimeout(timer))
}, {flush: 'sync'})

async function check(submit: boolean) {
  if (busy.value || !dialog.value || (submit && disabled.value)) return
  const files = deleteFiles.value
  const ticket = ++generation
  const active = () => ticket === generation && dialog.value
  const previous = scope.value
  error.value = ''
  phase.value = submit ? 'verify' : 'inspect'
  completed.value = total.value = 0
  try {
    if (files) {
      const result = await inspectPaths(api, props.items, {
        active,
        progress(done, count) {
          completed.value = done
          total.value = count
        },
      })
      if (!active()) return
      scope.value = result
      error.value = deletionIssue(result, submit ? previous : undefined)
      if (error.value) return
    }
    if (!submit) return
    // inspectPaths 已在目录扫描后复核整库。只删订阅时，核对一次 ID 与订阅内容即可。
    const targets = files ? scope.value!.selected.map(row => row.item) : await checkedSubscriptions(api, props.items)
    if (!active()) return
    busy.value = true
    phase.value = ''
    await ani.remove(targets.map(item => item.id!), files)
    deleted = true
    dialog.value = false
  } catch (e) {
    if (!active()) return
    scope.value = undefined
    if (busy.value) error.value = '未能确认删除结果，请刷新订阅列表并查看日志，避免重复删除。'
    else error.value = e instanceof Error && e.constructor === Error ? e.message : '无法核对订阅，请检查连接后重试。'
  } finally {
    if (active() || deleted) {
      phase.value = ''
      busy.value = false
    }
  }
}
</script>

<template>
  <AniActionDialog v-model="dialog" title="删除订阅" :width="510" :disabled="disabled" :busy="busy" danger
                   :submit="deleteFiles ? '删除订阅、任务和文件' : '删除订阅'" :error="error"
                   @closed="emit('close', deleted)" @submit="check(true)">
    <strong v-if="items.length === 1">{{ titleWithSeason(items[0]) }}</strong>
    <template v-else>
      <strong>已选 {{ items.length }} 项</strong>
      <ul v-if="!scope" class="action-list" aria-label="将删除的订阅" tabindex="0">
        <li v-for="item in items" :key="item.id">{{ titleWithSeason(item) }}</li>
      </ul>
    </template>
    <p class="mt-2">删除订阅会清除种子缓存。默认保留下载任务和文件。</p>
    <v-checkbox v-model="deleteFiles" :disabled="busy" color="error" class="mt-2" density="compact"
                hide-details label="同时删除下载任务和整个下载目录"/>
    <Transition name="apl-reveal">
      <div v-if="deleteFiles" class="apl-reveal"><div>
        <p class="action-warning">会删除同一保存位置的全部任务和目录内的所有文件，包括手动添加的文件。此操作无法撤销。</p>
        <template v-if="scope">
          <ul class="action-list" tabindex="0" aria-label="下载目录">
            <li v-for="entry in scope.selected" :key="entry.item.id">
              <span v-if="items.length > 1">{{ titleWithSeason(entry.item) }}</span>
              <code>{{ entry.path }}</code>
            </li>
            <li v-for="entry in scope.conflicts" :key="entry.item.id">
              <strong class="text-error">还会影响 {{ titleWithSeason(entry.item) }}</strong>
              <code>{{ entry.path }}</code>
            </li>
          </ul>
          <p v-if="!error" class="action-note">
            将再次核对目录后提交。服务会在后台重新计算路径，请勿同时修改订阅或下载位置。
          </p>
        </template>
        <v-btn v-if="error && !phase" variant="text" color="primary" @click="check(false)">重新核对</v-btn>
      </div></div>
    </Transition>
    <template #status>
      <div v-if="phase" class="checking">
        <span role="status">{{ phase === 'verify' ? '正在复核' : '正在核对' }}{{ deleteFiles ? '全部订阅的下载目录' : '所选订阅' }}…</span>
        <span v-if="total"> {{ completed }} / {{ total }}</span>
        <progress v-if="total" :value="completed" :max="total" aria-label="目录核对进度"/>
      </div>
    </template>
  </AniActionDialog>
</template>

<style scoped>
code {
  display: block;
  font-size: .8125rem;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
  text-autospace: no-autospace;
}
.checking {
  flex: none;
  padding: 0 var(--apl-sheet-gutter, 24px) 12px;
  color: var(--apl-secondary, inherit);
  font-size: var(--apl-caption, .8125rem);
}
progress { display: block; width: 100%; height: 6px; margin-top: 6px; accent-color: var(--apl-accent, auto); }
</style>
