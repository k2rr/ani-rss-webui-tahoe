<script setup lang="ts">
import {computed, onScopeDispose, ref} from 'vue'
import * as api from '@shared/api'
import {checkedSubscriptions} from '@shared/pathPreflight'
import {saveBlob} from '@/composables/saveBlob'
import {useAniStore} from '@/stores/ani'
import {useUiStore} from '@/stores/ui'
import AniActionDialog from './AniActionDialog.vue'
import {titleWithSeason, type AniTask} from './aniTasks'

const props = defineProps<{task: AniTask}>()
const emit = defineEmits<{close: [confirmed: boolean]}>()
const ani = useAniStore()
const ui = useUiStore()
const open = ref(true)
const busy = ref(false)
const error = ref('')
let confirmed = false
let active = true
onScopeDispose(() => { active = false })

const title = computed(() => {
  if (props.task.kind === 'export') return '导出订阅'
  return (props.task.force ? '强制' : '') + (props.task.kind === 'scrape' ? '刮削' : '更新总集数')
})
const destructive = computed(() => props.task.kind !== 'export' && props.task.force)

async function submit() {
  if (!open.value || busy.value || confirmed || !props.task.items.length) return
  const {items, kind, draft, force, batch} = props.task
  busy.value = true
  error.value = ''
  let submitted = false
  try {
    if (kind === 'export') {
      saveBlob(new Blob([JSON.stringify(items)], {type: 'application/json'}), 'ani.v2.json')
    } else if (draft) {
      // 编辑器提供的是已解析的草稿，使用单条接口，不能按 ID 取代为已保存的旧值。
      submitted = true
      await api.scrape(force, items[0])
      if (active) ui.success('已提交刮削请求')
    } else {
      const targets = await checkedSubscriptions(api, items)
      if (!active) return
      const ids = targets.map(item => item.id!)
      submitted = true
      if (kind === 'episodes') await ani.updateEpisodes(ids, force)
      else if (batch) await ani.batchScrape(ids, force)
      else await ani.scrapeOne(targets[0], force)
    }
    confirmed = true
    open.value = false
  } catch {
    if (kind === 'export') error.value = '未能导出文件，请检查浏览器的下载权限。'
    else error.value = submitted ? '未能确认任务是否已提交，请先查看日志，避免重复执行。'
      : '未能核对所选订阅。请刷新列表，确认订阅没有被修改或移除。'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <AniActionDialog v-model="open" :title="title" :submit="title" :busy="busy" :danger="destructive"
                   :disabled="!task.items.length" :error="error" @submit="submit" @closed="emit('close', confirmed)">
    <strong v-if="task.items.length === 1">{{ titleWithSeason(task.items[0]) }}</strong>
    <template v-else>
      <strong>已选 {{ task.items.length }} 项</strong>
      <ul class="action-list" tabindex="0" aria-label="所选订阅">
        <li v-for="item in task.items" :key="item.id">{{ titleWithSeason(item) }}</li>
      </ul>
    </template>
    <template v-if="task.kind === 'scrape'">
      <p class="mt-2">{{ task.draft ? '将按当前草稿，' : '' }}在下载目录写入图片和 NFO 文件。剧集资料还会写入上级目录。</p>
      <p class="action-warning">
        {{ task.force ? '会覆盖已有资料，包括手动修改的内容。' : '优先补齐缺失资料，追更期内的分集缩略图和 NFO 仍可能被覆盖。' }}
        更新图片时会先删除旧图，下载失败时旧图无法恢复。
      </p>
    </template>
    <p v-else-if="task.kind === 'export'" class="action-warning">
      ani.v2.json 包含完整的 RSS 地址、可能的访问凭据和自定义路径。请妥善保管，避免公开分享。
    </p>
    <p v-else :class="task.force ? 'action-warning' : 'mt-2'">
      {{ task.force ? '将用 Bangumi 的总集数覆盖已有值，包括手动填写的集数。' : '从 Bangumi 补齐总集数，跳过已填写总集数的订阅。' }}
    </p>
    <p v-if="task.kind !== 'export'" class="action-note">任务在后台运行，执行结果可在日志中查看。</p>
  </AniActionDialog>
</template>
