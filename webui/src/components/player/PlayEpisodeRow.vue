<script setup lang="ts">
import {computed, ref, useId} from 'vue'
import {toApiFile} from '@shared/http'
import {formatTime} from '@shared/format'
import {episodeLabel, episodeName, preferredSubtitle, subtitles, type Episode} from '@shared/playDetail'
import {episodeNumber, mediaFormat, releaseDate} from '@/presets/apple/preview'
import FittedText from '@/presets/apple/FittedText.vue'
import CoverImage from '@/presets/apple/CoverImage.vue'
import Reveal from '@/presets/apple/Reveal.vue'
import SymbolIcon from '@/presets/apple/Symbol.vue'
import ExternalPlayerMenu from './ExternalPlayerMenu.vue'

const props = defineProps<{item: Episode; fullNames: boolean; current: boolean}>()
defineEmits<{play: []}>()
const row = ref<HTMLElement>()
const bodyId = useId()
const open = ref(false)
const failed = ref('')
const thumb = computed(() => props.item.thumb && props.item.thumb !== failed.value ? props.item.thumb : '')
const label = computed(() => episodeLabel(props.item))
const filename = computed(() => episodeName(props.item))
const metadata = computed(() => {
  const it = props.item
  const runtime = it.runtime && /^\d+$/.test(it.runtime) ? it.runtime + ' 分钟' : it.runtime
  return [
    it.aired || releaseDate(it.lastModify), runtime, it.formatSize,
    subtitles(it).length ? subtitles(it).length + ' 条字幕' : '',
  ].filter(Boolean)
})
const nativeSub = computed(() => {
  const sub = preferredSubtitle(props.item)
  return sub?.url ? toApiFile(sub.url) : undefined
})

function reveal() {
  const el = row.value
  const pane = el?.closest('.episode-scroll')
  if (!open.value || !pane || !el) return
  const bounds = el.getBoundingClientRect()
  const viewport = pane.getBoundingClientRect()
  const by = Math.min(bounds.top - viewport.top, bounds.bottom - viewport.bottom + 8)
  if (by > 0) pane.scrollBy({top: by, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'})
}

function download() {
  if (!props.item.filename) return
  const link = document.createElement('a')
  link.href = toApiFile(props.item.filename)
  link.download = filename.value
  link.rel = 'noopener noreferrer'
  link.target = '_blank'
  link.click()
}
</script>

<template>
  <li ref="row" class="episode-row" :class="{current}" :aria-current="current || undefined">
    <div class="episode-line">
      <button type="button" class="start" @click="$emit('play')">
        <span class="d-sr-only">播放 {{ label }}</span>
        <span class="still" :class="{photo: thumb}" aria-hidden="true">
          <CoverImage v-if="thumb" :src="thumb" alt="" loading="lazy" decoding="async" @error="failed = $event"/>
          <SymbolIcon name="play" :size="17"/>
        </span>
        <span class="copy">
          <span class="heading">
            <span v-if="item.episode != null" class="number">{{ episodeNumber(item.episode) }}</span>
            <FittedText v-if="item.episodeTitle" :text="item.episodeTitle" kind="label"/>
            <FittedText v-else-if="!fullNames" :text="filename"/>
            <span v-else class="filename">{{ filename }}</span>
          </span>
          <span v-if="fullNames && item.episodeTitle" class="filename">{{ filename }}</span>
          <span v-else-if="item.episodeTitle" class="d-sr-only">{{ filename }}</span>
          <span v-if="metadata.length || current" class="metadata">
            <span v-if="current" class="active">当前</span>
            <span v-for="(part, i) in metadata" :key="i">{{ part }}</span>
          </span>
        </span>
      </button>
      <button type="button" class="expand" :aria-expanded="open" :aria-controls="bodyId"
              :aria-label="(open ? '收起' : '展开') + (label || filename) + '详情与播放方式'"
              title="单集详情、下载与本机播放" @click="open = !open">
        <SymbolIcon name="chevron-right" :size="17"/>
      </button>
    </div>
    <div :id="bodyId" :inert="!open">
      <Reveal :show="open" @revealed="reveal">
        <div class="extra">
          <strong v-if="item.episodeTitle">{{ item.episodeTitle }}</strong>
          <p v-if="item.overview">{{ item.overview }}</p>
          <p v-if="!fullNames" class="filename">{{ filename }}</p>
          <span class="facts">
            {{ [item.extName?.toUpperCase(), mediaFormat(filename),
              item.lastModify ? '修改于 ' + formatTime(item.lastModify) : ''].filter(Boolean).join(' · ') }}
          </span>
          <div v-if="item.filename" class="actions">
            <ExternalPlayerMenu :name="filename" :src="toApiFile(item.filename)" :sub="nativeSub"/>
            <button type="button" @click="download"><SymbolIcon name="download" :size="18"/>下载视频</button>
          </div>
        </div>
      </Reveal>
    </div>
  </li>
</template>

<style scoped>
.episode-row { font-size: var(--apl-body); overflow-wrap: anywhere; }
.episode-row + .episode-row { border-top: 1px solid var(--apl-separator); }
.episode-line, .start, .heading, .metadata, .actions, .actions button {
  display: flex;
  align-items: center;
  min-width: 0;
}
.start {
  position: relative;
  flex: 1;
  gap: 14px;
  padding: 13px 0;
  text-align: start;
  border-radius: 10px;
}
.still, .expand {
  display: grid;
  place-items: center;
  color: var(--apl-accent);
  width: 44px;
  height: 44px;
  flex: none;
  border-radius: 50%;
}
.still {
  position: relative;
  background: var(--apl-fill);
  overflow: hidden;
  transition: transform .19s var(--apl-ease);
}
.still.photo { width: 108px; height: 61px; border-radius: 10px; color: white; }
.still img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.still.photo::before { content: ""; position: absolute; z-index: 1; border-radius: 50%; width: 30px; height: 30px; background: #111a; }
.still .apl-symbol { z-index: 1; }
@media (prefers-reduced-motion: no-preference) {
  .start:active .still { transform: scale(.96); }
}
.copy { flex: 1; min-width: 0; }
.heading { gap: 9px; font-weight: 600; line-height: 1.4; align-items: center; }
.number { flex: none; max-width: 40%; font-variant-numeric: tabular-nums; color: var(--apl-secondary); }
.metadata {
  flex-wrap: wrap;
  gap: 2px 11px;
  margin-top: 5px;
  font-size: var(--apl-caption);
  color: var(--apl-secondary);
  font-variant-numeric: tabular-nums;
}
.metadata > span { text-wrap: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.active, .current .number, .current .heading { color: var(--apl-accent); }
.expand { color: var(--apl-secondary); margin-right: -8px; }
.expand .apl-symbol { transition: transform .21s var(--apl-ease); }
.expand[aria-expanded="true"] .apl-symbol { transform: rotate(90deg); }
.extra {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
  padding: 0 0 8px;
  white-space: pre-wrap;
}
.extra p { line-height: 1.6; }
.filename { text-autospace: no-autospace; white-space: pre-wrap; }
.copy > .filename, .extra .filename, .facts {
  display: block;
  margin-top: 3px;
  font-weight: 400;
  font-size: var(--apl-caption);
  color: var(--apl-secondary);
}
.actions { flex-wrap: wrap; gap: 0 26px; color: var(--apl-accent); }
.actions button { min-height: 44px; gap: 6px; font-size: var(--apl-label); font-weight: 550; border-radius: 10px; }
@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .start:hover .still { transform: scale(1.04); }
}
@media (hover: hover) {
  .start:hover .heading, .expand:hover { color: var(--apl-accent); }
  .expand:hover, .actions button:hover { background: var(--apl-fill); }
}
@media (max-width: 520px) {
  .still.photo { width: 80px; height: 52px; }
  .start { gap: 10px; }
  .heading { gap: 6px; }
  .metadata { gap: 2px 8px; font-size: var(--apl-footnote); }
}
@media (max-width: 365px) {
  .still.photo { width: 54px; height: 48px; }
}
</style>
