<script setup lang="ts">
import {computed, onBeforeUnmount, onMounted, ref, shallowRef} from 'vue'
import * as api from '@shared/api'
import type {Ani} from '@shared/types'
import {inspectPaths, pathsOverlap, type PathScope} from '@shared/pathPreflight'
import {useAniStore} from '@/stores/ani'

const props = defineProps<{original: Ani; draft: Ani; unchanged: () => boolean}>()
const emit = defineEmits<{close: [saved: boolean]}>()
const store = useAniStore()
const open = ref(true)
const scope = shallowRef<PathScope>()
const inspecting = ref(false)
const writing = ref(false)
const error = ref('')
const progress = ref('')
let saved = false
let alive = true
onBeforeUnmount(() => { alive = false })
const active = () => alive && open.value
const source = computed(() => scope.value?.selected[0].path)
const problem = computed(() => {
  const target = scope.value?.destination
  if (!target || !source.value) return ''
  if (source.value === target) return '下载位置没有变化。请返回并关闭移动选项后保存。'
  if (pathsOverlap(source.value, target)) return '原目录和目标目录重叠，请选择独立的目标目录。'
  if (scope.value?.conflicts.length) return '这些位置也由其他订阅使用。为避免覆盖，请先分开目录。'
  return ''
})

async function inspect(confirm = false) {
  if (inspecting.value || writing.value || !active()) return
  const previous = scope.value
  if (confirm && (!previous || problem.value || error.value)) return
  inspecting.value = true
  progress.value = ''
  error.value = ''
  try {
    const next = await inspectPaths(api, [props.original], {
      destination: props.draft, active,
      progress: (done, total) => { progress.value = done + ' / ' + total },
    })
    if (!active()) return
    if (!props.unchanged()) throw Error('表单已变化，请返回核对后再保存。')
    scope.value = next
    if (!confirm) return
    if (previous?.signature !== next.signature || problem.value) {
      throw Error('订阅或路径已变化，未移动文件。请重新核对。')
    }
    writing.value = true
    await store.update(props.draft, true, '已保存并提交移动请求，请在下载器和日志中核对结果')
    saved = true
    open.value = false
  } catch (e) {
    if (active()) error.value = writing.value ? '未能确认保存结果。请返回订阅列表核对后再试。'
      : (e as Error)?.message || '未能核对下载目录，请重试。'
  } finally {
    inspecting.value = false
    writing.value = false
  }
}
onMounted(() => inspect())
</script>

<template>
  <v-dialog v-model="open" aria-label="保存并移动文件" max-width="500" scrollable :persistent="writing"
            @after-leave="emit('close', saved)">
    <v-card>
      <v-card-title>保存并移动文件</v-card-title>
      <v-card-text>
        <p>将重定位「{{ original.title }}」的下载任务，并把原目录中的文件移入目标目录。</p>
        <dl v-if="scope">
          <dt>原目录</dt>
          <dd>{{ source }}</dd>
          <dt>目标目录</dt>
          <dd>{{ scope.destination }}</dd>
        </dl>
        <p v-if="inspecting" class="mt-3 text-body-2" role="status">
          {{ writing ? '正在提交…' : '正在核对下载位置 ' + progress }}
        </p>
        <p v-if="error || problem" class="mt-3 text-error" role="alert">{{ error || problem }}</p>
        <ul v-if="scope?.conflicts.length">
          <li v-for="row in scope.conflicts" :key="row.item.id">
            {{ row.item.title }} · 第 {{ row.item.season }} 季
            <code>{{ row.path }}</code>
          </li>
        </ul>
        <p v-else-if="scope && !problem && !error" class="mt-3 text-error">
          目标目录里的同名文件会被覆盖，无法撤销。请先确认两个目录中都没有需要保留的其他文件。
        </p>
      </v-card-text>
      <v-card-actions>
        <v-spacer/>
        <v-btn variant="text" :disabled="writing" @click="open = false">返回编辑</v-btn>
        <v-btn v-if="error" variant="tonal" :disabled="inspecting" @click="inspect()">重新核对</v-btn>
        <v-btn v-else color="error" variant="flat" :disabled="!scope || !!problem || inspecting"
               :loading="!!scope && inspecting" @click="inspect(true)">保存并移动</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
dl { margin-top: 16px; }
dt { font-weight: 600; font-size: .875rem; }
dt + dd, code { display: block; user-select: text; white-space: pre-wrap; font: .875rem/1.5 ui-monospace, monospace; }
dd + dt { margin-top: 12px; }
p, li, dd, code { overflow-wrap: anywhere; }
ul { list-style: none; padding: 0; margin-top: 12px; }
li { padding-block: 8px; }
li + li { border-top: 1px solid rgba(var(--v-theme-on-surface), .12); }
</style>
