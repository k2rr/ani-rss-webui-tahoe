<script setup lang="ts">
import {onActivated, onMounted, onBeforeUnmount, onDeactivated, ref, watch} from 'vue'
import CoverImage from './CoverImage.vue'
import type {Ani} from '@shared/types'
import {fromNow} from '@shared/format'
import SymbolIcon from './Symbol.vue'
import FittedText from './FittedText.vue'

const props = defineProps<{items: Ani[]; title: string; showTime: boolean}>()
defineEmits<{open: [item: Ani]; all: []}>()
const strip = ref<HTMLDivElement>()
const canPrev = ref(false)
const canNext = ref(false)
let observer: ResizeObserver | undefined
function update() {
  const el = strip.value
  if (!el) return
  canPrev.value = el.scrollLeft > 1
  canNext.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
}
function move(direction: number) {
  const el = strip.value
  if (!el) return
  el.scrollBy({left: el.clientWidth * direction,
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'})
}
function navigate(event: KeyboardEvent) {
  if (event.isComposing || event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || !strip.value) return
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  const posters = Array.from(strip.value.querySelectorAll<HTMLButtonElement>('.poster'))
  const index = posters.indexOf(event.target as HTMLButtonElement)
  if (index < 0) return
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? posters.length - 1
    : index + (event.key === 'ArrowLeft' ? -1 : 1)
  event.preventDefault()
  const target = posters[next]
  if (!target) return
  target.focus({preventScroll: true})
  target.scrollIntoView({block: 'nearest', inline: 'nearest', behavior: 'instant'})
}
function observe() {
  if (!strip.value) return
  observer ??= new ResizeObserver(update)
  observer.observe(strip.value)
  update()
}
onMounted(observe)
onActivated(observe)
onDeactivated(() => observer?.disconnect())
onBeforeUnmount(() => observer?.disconnect())
watch(() => props.items.length, update, {flush: 'post'})
</script>

<template>
  <section class="shelf" :aria-label="title">
    <header>
      <h2>{{ title }}</h2>
      <button type="button" class="see-all" @click="$emit('all')">
        全部订阅<SymbolIcon name="chevron-right" :size="13"/>
      </button>
      <div v-if="canPrev || canNext" class="arrows">
        <button type="button" class="apl-icon-btn" :disabled="!canPrev" aria-label="向左滚动" @click="move(-1)">
          <SymbolIcon name="chevron-left" :size="16"/>
        </button>
        <button type="button" class="apl-icon-btn" :disabled="!canNext" aria-label="向右滚动" @click="move(1)">
          <SymbolIcon name="chevron-right" :size="16"/>
        </button>
      </div>
    </header>
    <div ref="strip" class="strip" @scroll.passive="update" @keydown="navigate">
      <button v-for="a in items" :key="a.id" type="button" class="poster" @click="$emit('open', a)">
        <span class="picture">
          <SymbolIcon name="photo" :size="34"/>
          <CoverImage v-if="a.cover" :src="a.cover" loading="lazy" decoding="async" draggable="false"/>
        </span>
        <FittedText class="name" :text="a.title || a.jpTitle || '未命名'" kind="label" glance/>
        <span class="d-sr-only">查看剧集</span>
        <span class="meta">
          <span v-if="a.ova">剧场版 / OVA</span>
          <span v-else-if="a.currentEpisodeNumber">第 {{ a.currentEpisodeNumber }} 集</span>
          <span v-else>待更新</span>
          <span v-if="showTime && a.lastDownloadTime"> · {{ fromNow(a.lastDownloadTime).split(' ')[0] }}</span>
        </span>
      </button>
    </div>
  </section>
</template>

<style scoped>
header, .arrows, .see-all { display: flex; align-items: center; }
header { gap: 18px; min-height: 32px; margin-bottom: 13px; }
h2 { font-size: var(--apl-section); font-weight: 660; line-height: 1.28; }
.see-all {
  min-height: 34px;
  gap: 3px;
  margin-left: auto;
  color: var(--apl-accent);
  font-size: var(--apl-label);
  font-weight: 500;
  transition: opacity 155ms ease;
}
.see-all:active { opacity: .67; }
.arrows { gap: 7px; }
.arrows button { width: 34px; height: 34px; min-height: 34px; }
.strip {
  --columns: 6;
  --gap: clamp(14px, 1.6cqw, 24px);
  display: grid;
  grid-auto-columns: calc((100% + var(--gap)) / var(--columns) - var(--gap));
  grid-auto-flow: column;
  gap: var(--gap);
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  scroll-snap-type: x mandatory;
  overscroll-behavior-x: contain;
  padding: 8px 0;
  margin-block: -8px;
}
.strip::-webkit-scrollbar { display: none; }
.poster {
  position: relative;
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  scroll-snap-align: start;
  border-radius: 13px;
}
.picture {
  position: relative;
  display: grid;
  width: 100%;
  place-items: center;
  aspect-ratio: 7/10;
  border-radius: 13px;
  overflow: hidden;
  margin-bottom: 7px;
  color: var(--apl-tertiary);
  background: var(--apl-grouped);
  box-shadow: 0 2px 7px #00000013;
  transition: transform .23s var(--apl-ease), box-shadow .23s var(--apl-ease);
}
.picture img { position: absolute; width: 100%; height: 100%; object-fit: cover; }
.picture::after { content: ''; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 0 0 .7px #80808031; }
.name {
  color: var(--apl-text);
  font-size: var(--apl-body);
  font-weight: 600;
  line-height: 1.4;
}
.meta {
  font-size: var(--apl-caption);
  font-weight: 400;
  color: var(--apl-secondary);
  font-variant-numeric: tabular-nums;
  line-height: 1.45;
}
.name, .meta {
  display: block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
@media (hover: hover) and (pointer: fine) {
  .poster:hover .picture {
    transform: translateY(-3px);
    box-shadow: 0 5px 12px #0002;
  }
  .see-all:hover { text-decoration: underline; }
}
.poster:active .picture { transform: scale(.98); }
.poster:focus-visible .picture { box-shadow: inset 0 0 0 3px var(--apl-accent); }
@media (pointer: coarse), (max-width: 760px) {
  .see-all { min-height: 44px; }
  .arrows button { width: 44px; height: 44px; }
}
@media (prefers-reduced-motion: reduce) {
  .poster:hover .picture, .poster:active .picture { transform: none; }
}
@container (max-width: 1080px) { .strip { --columns: 5; } }
@container (max-width: 870px) { .strip { --columns: 4; } }
@container (max-width: 640px) { .strip { --columns: 3.25; } }
@container (max-width: 495px) { .strip { --columns: 2.45; } }
@container (max-width: 640px) {
  .strip { margin-right: calc(-1 * var(--apl-gutter)); padding-right: var(--apl-gutter); }
  .arrows { display: none; }
}
</style>
