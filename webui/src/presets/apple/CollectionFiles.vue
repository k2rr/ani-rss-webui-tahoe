<script setup lang="ts">
import {ref, useId, watch} from 'vue'
import type {Item} from '@shared/types'
import {formatSize} from '@shared/format'
import {copyPreviewText} from '@/components/ani/copyPreviewText'
import {episodeNumber, showPreviewRow} from './preview'
import FittedText from './FittedText.vue'
import Reveal from './Reveal.vue'
import SymbolIcon from './Symbol.vue'

const props = defineProps<{items: Item[]}>()
const prefix = useId()
const open = ref(new Set<number>())
function row(index: number) {
  return document.getElementById(prefix + '-' + index)?.previousElementSibling as HTMLButtonElement | undefined
}
function escape(event: KeyboardEvent, index: number) {
  if (!open.value.has(index)) return
  event.stopPropagation()
  open.value.delete(index)
  const button = row(index)
  button?.focus({preventScroll: true})
  showPreviewRow(button, false)
}
function toggle(index: number) {
  if (open.value.has(index)) open.value.delete(index)
  else open.value.add(index)
}
watch(() => props.items, () => open.value.clear())
</script>

<template>
  <ul class="collection-files" aria-label="合集文件">
    <li v-for="(it, i) in items" :key="i" @keydown.esc="escape($event, i)">
      <button class="file" type="button" :aria-expanded="open.has(i)" :aria-controls="prefix + '-' + i" @click="toggle(i)">
        <span class="episode">{{ episodeNumber(it.episode) }}</span>
        <span class="names">
          <FittedText :text="it.title || '未命名文件'"/>
          <span class="renamed" v-if="it.reName && it.title !== it.reName">
            <SymbolIcon name="arrow-right" :size="13"/>
            <FittedText :text="it.reName"/>
          </span>
        </span>
        <span class="bytes">{{ it.formatSize || (it.length != null ? formatSize(it.length) : '—') }}</span>
        <SymbolIcon class="arrow" name="chevron-right" :size="15"/>
      </button>
      <div :id="prefix + '-' + i" :inert="!open.has(i)">
        <Reveal :show="open.has(i)" @revealed="open.has(i) && showPreviewRow(row(i))">
          <dl>
            <dt>原始文件名</dt>
            <dd>
              <bdi>{{ it.title || '未命名文件' }}</bdi>
              <button v-if="it.title" class="copy" type="button" aria-label="复制原始文件名" title="复制原始文件名" @click="copyPreviewText(it.title, '原始文件名')"><SymbolIcon name="copy" :size="17"/></button>
            </dd>
            <template v-if="it.reName">
              <dt>重命名后</dt>
              <dd>
                <bdi>{{ it.reName }}</bdi>
                <button type="button" class="copy" aria-label="复制重命名后文件名" title="复制重命名后文件名" @click="copyPreviewText(it.reName, '重命名后文件名')"><SymbolIcon name="copy" :size="17"/></button>
              </dd>
            </template>
          </dl>
        </Reveal>
      </div>
    </li>
  </ul>
</template>

<style scoped>
.collection-files {
  container: collection-files / inline-size;
  list-style: none;
  padding: 0;
  font-size: var(--apl-body);
  text-autospace: no-autospace;
  line-height: 1.5;
}
li + li { border-top: 1px solid var(--apl-separator); }
.file {
  display: grid;
  grid-template-columns: 2.5rem minmax(0, 1fr) max-content 18px;
  align-items: center;
  width: 100%;
  min-height: 60px;
  padding: 12px 0;
  gap: 5px 16px;
  text-align: left;
}
button:focus-visible { outline-offset: -2px !important; }
.episode, .bytes { font-variant-numeric: tabular-nums; }
.episode { color: var(--apl-secondary); text-align: center; overflow-wrap: anywhere; }
.names { min-width: 0; font-weight: 540; }
.renamed {
  margin-top: 3px;
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: var(--apl-caption);
  color: var(--apl-secondary);
  font-weight: 400;
}
.renamed svg { flex: none; }
.bytes { font-size: var(--apl-label); white-space: nowrap; }
.arrow { color: var(--apl-tertiary); transition: transform .22s var(--apl-ease); }
button[aria-expanded=true] .arrow { transform: rotate(90deg); color: var(--apl-accent); }
dl {
  line-height: 1.55;
  margin: 0 0 12px;
  padding: 12px 16px;
  border-radius: 13px;
  background: var(--apl-grouped);
  font-size: var(--apl-label);
}
dt { color: var(--apl-secondary); font-size: var(--apl-caption); }
dd { display: flex; gap: 10px; align-items: flex-start; }
.copy { flex: none; width: 42px; height: 42px; color: var(--apl-accent); margin: -9px -10px -8px 0; border-radius: 10px; }
@media (hover:hover) { .copy:hover, .file:hover { background: var(--apl-fill); } }
bdi { flex: 1; min-width: 0; user-select: text; overflow-wrap: anywhere; white-space: pre-wrap; }
dd + dt { margin-top: 10px; }
@container collection-files (max-width: 32rem) {
  .file { grid-template-columns: 2.4rem minmax(0, 1fr) 16px; column-gap: 10px; }
  .episode, .arrow { grid-row: 1 / 3; }
  .episode { align-self: start; }
  .arrow { grid-column: 3; }
  .bytes { grid-column: 2; color: var(--apl-secondary); font-size: var(--apl-caption); }
}
</style>
