<script lang="ts">
import type {TorrentsStateEnum} from '@shared/types'

const states: Record<TorrentsStateEnum, string> = {
  downloading: '下载中', forcedDL: '强制下载', metaDL: '获取元数据', forcedMetaDL: '强制获取元数据',
  uploading: '做种中', forcedUP: '强制做种', stalledUP: '等待上传', stalledDL: '等待下载',
  queuedDL: '下载排队中', queuedUP: '做种排队中', checkingResumeData: '检查恢复数据',
  checkingUP: '校验做种文件', checkingDL: '校验下载文件',
  stoppedDL: '下载已停止', stoppedUP: '做种已停止', pausedDL: '下载已暂停', pausedUP: '做种已暂停',
  moving: '移动中', missingFiles: '缺少文件', error: '出错', allocating: '分配空间', unknown: '未知',
}
export function transferState(state?: TorrentsStateEnum) {
  return state ? Object.hasOwn(states, state) ? states[state] : state : '未知'
}
</script>

<script setup lang="ts">
import {computed, ref, useId} from 'vue'
import type {TorrentsInfo} from '@shared/types'
import {formatSize} from '@shared/format'
import SymbolIcon from './Symbol.vue'
import FittedText from './FittedText.vue'
import Reveal from './Reveal.vue'
import {transferGroup, transferPercent, transferProgress} from '@/stores/torrents'

const {item} = defineProps<{item: TorrentsInfo}>()

const expanded = ref(false)
const detailsId = useId()
const progress = computed(() => transferProgress(item.progress))
const title = computed(() => item.name || '未命名任务')
const tags = computed(() => item.tagList?.join('、'))
const metadata = computed(() => [item.savePath, item.category, tags.value].filter(Boolean).join(' · '))
const tone = computed(() => {
  if (item.state === 'missingFiles' || item.state === 'error') return 'failed'
  return transferGroup(item.state)
})
</script>

<template>
  <li class="task" :class="tone">
    <button type="button" class="file" :aria-expanded="expanded" :aria-controls="detailsId" :title="title" @click="expanded = !expanded">
      <SymbolIcon name="chevron-right" :size="13"/>
      <span>
        <FittedText class="title" :text="title"/>
        <FittedText v-if="metadata" class="metadata" :text="metadata" kind="path"/>
      </span>
    </button>
    <div class="progress">
      <div class="track" :role="progress === undefined ? 'img' : 'progressbar'"
           :aria-label="progress === undefined ? '下载进度未知' : '下载进度'" :aria-valuenow="progress">
        <span :style="{width: (progress ?? 0) + '%'}"/>
      </div>
      <span>{{ transferPercent(progress) }}</span>
    </div>
    <span class="completed" :aria-label="'已下载 ' + formatSize(item.completed)">{{ formatSize(item.completed) }}</span>
    <span class="size" :aria-label="'总大小 ' + formatSize(item.size)">{{ formatSize(item.size) }}</span>
    <span class="state" :title="item.state">{{ transferState(item.state) }}</span>
    <div :id="detailsId" class="expansion" :inert="!expanded">
      <Reveal :show="expanded">
        <dl class="details">
          <dt>标题</dt><dd>{{ title }}</dd>
          <template v-if="item.savePath"><dt>保存位置</dt><dd>{{ item.savePath }}</dd></template>
          <template v-if="item.category"><dt>分类</dt><dd>{{ item.category }}</dd></template>
          <template v-if="tags"><dt>标签</dt><dd>{{ tags }}</dd></template>
          <template v-if="item.state"><dt>状态</dt><dd>{{ item.state }}</dd></template>
          <template v-if="item.hash"><dt>哈希值</dt><dd><code>{{ item.hash }}</code></dd></template>
        </dl>
      </Reveal>
    </div>
  </li>
</template>

<style scoped>
.task {
  --ink: var(--apl-secondary);
  display: grid;
  grid-template-columns: var(--columns);
  align-items: center;
  gap: 0 14px;
  padding-block: 13px;
  border-bottom: 1px solid var(--apl-separator);
  font-size: var(--apl-label);
}
.downloading { --ink: var(--apl-accent); }
.seeding { --ink: var(--apl-success); }
.failed { --ink: var(--apl-danger); }
.file {
  min-width: 0;
  min-height: 42px;
  text-align: left;
  display: grid;
  grid-template-columns: 13px minmax(0, 1fr);
  align-items: center;
  gap: 9px;
}
.file > span { min-width: 0; }
.file svg { color: var(--apl-tertiary); transition: transform .18s var(--apl-ease); }
.file[aria-expanded="true"] svg { transform: rotate(90deg); }
.title, .metadata {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.title { font-size: var(--apl-body); line-height: 1.46; font-weight: 550; }
.metadata {
  margin-top: 3px;
  font-size: var(--apl-caption);
  color: var(--apl-secondary);
  text-autospace: no-autospace;
}
.progress, .completed, .size { text-align: right; white-space: nowrap; }
.progress {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 6.5ch;
  align-items: center;
  gap: 7px;
  font-size: var(--apl-caption);
}
.track, .track span { height: 5px; border-radius: 5px; }
.track { overflow: hidden; background: var(--apl-separator); }
.track span { display: block; max-width: 100%; background: var(--ink); transition: width .25s var(--apl-ease); }
.state { color: var(--ink); text-align: center; font-size: var(--apl-caption); overflow-wrap: anywhere; }
.expansion { grid-column: 1 / -1; min-width: 0; }
.details {
  display: grid;
  margin: 12px 0 0 22px;
  border-radius: 12px;
  background: var(--apl-grouped);
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 8px 18px;
  padding: 14px 16px;
  font-size: var(--apl-label);
  line-height: 1.6;
  user-select: text;
  -webkit-user-select: text;
}
.details dt { color: var(--apl-secondary); }
.details dd { white-space: pre-wrap; overflow-wrap: anywhere; text-autospace: no-autospace; }
.details code { font-size: var(--apl-caption); }
@media (hover: hover) {
  .file:hover svg { color: var(--apl-accent); }
}
@container transfers (max-width: 50rem) {
  .task {
    /* 字节数跨过 KiB / MiB 等边界时，保持状态和斜线的位置不动。 */
    grid-template-columns: minmax(0, 1fr) 9ch 10ch;
    gap: 0 7px;
    font-size: var(--apl-caption);
  }
  .file, .progress { grid-column: 1 / -1; }
  .file { grid-row: 1; }

  .metadata { font-size: var(--apl-footnote); }
  .progress { grid-row: 2; padding: 6px 0 4px 22px; }
  .state { grid-area: 3 / 1; text-align: left; padding-left: 22px; }
  .completed { grid-area: 3 / 2; color: var(--apl-secondary); }
  .size { grid-area: 3 / 3; color: var(--apl-secondary); }
  .size { display: flex; justify-content: space-between; }
  .size::before { content: '/'; }
}
@container transfers (max-width: 34rem) {
  .details { margin-left: 0; grid-template-columns: minmax(0, 1fr); gap: 3px; }
  .details dt { font-size: var(--apl-caption); }
  .details dd + dt { margin-top: 6px; }
}
@container transfers (max-width: 21rem) {
  .state, .progress { padding-left: 0; }
}
@container transfers (max-width: 17rem) {
  .task { grid-template-columns: minmax(0, 1fr) 10ch; }
  .state { grid-column: 1 / -1; }
  .completed { grid-area: 4 / 1; }
  .size { grid-area: 4 / 2; }
}
@media (forced-colors: active) {
  .track { outline: 1px solid CanvasText; }
  .track span { background: Highlight; forced-color-adjust: none; }
}
</style>
