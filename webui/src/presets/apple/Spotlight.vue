<script setup lang="ts">
import GlassLayer from './glass/GlassLayer.vue'
import {useGlass} from './glass/state'
import {computed, onScopeDispose, ref, watch} from 'vue'
import type {Ani} from '@shared/types'
import {splitHeading} from './headings'
import CoverImage from './CoverImage.vue'
import {rssAction} from './libraryActions'
import type {AniScreen} from '@/composables/useAniScreen'
import LibraryMenu from './LibraryMenu.vue'
import SymbolIcon from './Symbol.vue'

const {items, label, s} = defineProps<{items: Ani[]; label: string; s: AniScreen}>()
const activeId = ref(items[0]?.id)
const index = computed(() => Math.max(0, items.findIndex(a => a.id === activeId.value)))
const direction = ref(1)
const drag = ref(0)
const item = computed(() => items[index.value] ?? items[0])
const cover = computed(() => item.value?.cover)
const {spotlight} = useGlass()
watch(cover, value => spotlight.value = value, {immediate: true})
onScopeDispose(() => { spotlight.value = undefined })
const title = computed(() => item.value.title?.trim() || item.value.jpTitle || '未命名订阅')
const heading = computed(() => splitHeading(title.value))
const actions = () => {
  const target = item.value
  return [
    {title: '编辑订阅', icon: 'edit', run: () => s.on.edit(target)},
    {title: '预览匹配结果', icon: 'eye', run: () => s.on.preview(target)},
    rssAction(s.ani, target),
    {title: '更换封面', icon: 'photo', run: () => s.on.cover(target)},
    {title: '个人评分', icon: 'star', run: () => s.on.rate(target)},
  ]
}

// 按订阅 ID 保留当前位置。目标消失时停止正在进行的手势，并让菜单回到入口。
watch(() => item.value?.id, id => {
  activeId.value = id
  cancel()
})
function step(delta: number) {
  if (items.length < 2) return
  direction.value = delta
  activeId.value = items[(index.value + delta + items.length) % items.length].id
}
function navigate(event: KeyboardEvent) {
  if (event.isComposing || event.defaultPrevented || items.length < 2 || event.metaKey || event.altKey || event.ctrlKey) return
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  if ((event.target as Element).closest('[aria-expanded="true"]')) return
  event.preventDefault()
  step(event.key === 'ArrowLeft' ? -1 : 1)
}

let origin: Touch | undefined
function start(event: TouchEvent) {
  if (event.touches.length !== 1 || (event.target as Element).closest('button')) return cancel()
  origin = event.touches[0]
}
function track(event: TouchEvent) {
  const finger = event.touches[0]
  if (event.touches.length !== 1) return cancel()
  if (!origin || !finger || items.length < 2) return
  const dx = finger.clientX - origin.clientX
  const dy = finger.clientY - origin.clientY
  if (Math.abs(dy) > 12 && Math.abs(dx) < Math.abs(dy)) return cancel()
  if (Math.abs(dx) > 8 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    drag.value = Math.max(-34, Math.min(34, dx * .32))
  }
}
function cancel() {
  drag.value = 0
  origin = undefined
}
function finish(event: TouchEvent) {
  drag.value = 0
  const end = event.changedTouches[0]
  if (!origin || !end || items.length < 2) return cancel()
  const dx = end.clientX - origin.clientX
  if (Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(end.clientY - origin.clientY) * 1.6) step(dx < 0 ? 1 : -1)
  origin = undefined
}
</script>

<template>
  <section class="spotlight" :aria-label="label" :class="{tracking: drag}" @keydown="navigate"
           :style="{'--travel': (direction * 20) + 'px', '--offset': drag + 'px'}"
           @touchstart.passive="start" @touchmove.passive="track" @touchend.passive="finish" @touchcancel="cancel">
    <Transition name="art">
      <div :key="cover" class="background" aria-hidden="true">
        <SymbolIcon class="placeholder" name="tv" :size="100"/>
        <template v-if="cover">
          <CoverImage class="ambient" :src="cover" draggable="false"/>
          <CoverImage class="key-art" :src="cover" fetchpriority="high" draggable="false"/>
        </template>
      </div>
    </Transition>
    <div class="copy">
      <div class="kicker">
        <SymbolIcon :name="label === '今日放送' ? 'calendar' : 'library'" :size="17"/>{{ label }}
      </div>
      <div aria-live="polite" aria-atomic="true">
        <div :key="item.id" class="caption">
          <h2 :title="title" :class="{long: heading.primary.length > 20}">
            {{ heading.primary }}<span v-if="heading.secondary" class="subtitle">{{ heading.secondary }}</span>
          </h2>
          <div class="details">
            <span v-if="item.season && !item.ova">第 {{ item.season }} 季</span>
            <span v-if="item.ova">剧场版 / OVA</span>
            <span v-else-if="item.currentEpisodeNumber">更新至第 {{ item.currentEpisodeNumber }} 集</span>
            <span v-else>待更新</span>
            <span v-if="!item.ova && item.totalEpisodeNumber">共 {{ item.totalEpisodeNumber }} 集</span>
            <span v-if="s.prefs.showScore && item.score" :aria-label="'评分 ' + item.score">
              <SymbolIcon name="star" :size="14"/>{{ item.score.toFixed(1) }}
            </span>
          </div>
        </div>
      </div>
      <div class="actions">
        <button type="button" class="episodes" @click="s.on.playlist(item)">
          <SymbolIcon name="play" :size="17"/>查看剧集
        </button>
        <LibraryMenu v-slot="{trigger}" :actions="actions" :target="item.id">
          <button type="button" v-bind="trigger" class="glass lg-media" aria-label="番剧选项" title="番剧选项">
            <SymbolIcon name="ellipsis" :size="22"/><GlassLayer kind="media" :radius="999"/>
          </button>
        </LibraryMenu>
      </div>
    </div>
    <div v-if="items.length > 1" class="pager">
      <span aria-live="off">{{ index + 1 }} / {{ items.length }}</span>
      <button type="button" class="glass lg-media" aria-label="上一部" @click="step(-1)">
        <SymbolIcon name="chevron-left" :size="17"/><GlassLayer kind="media" :radius="999"/>
      </button>
      <button type="button" class="glass lg-media" aria-label="下一部" @click="step(1)">
        <SymbolIcon name="chevron-right" :size="17"/><GlassLayer kind="media" :radius="999"/>
      </button>
    </div>
  </section>
</template>

<style scoped>
.spotlight {
  --inset: clamp(26px, 3.5cqw, 50px);
  display: flex;
  align-items: center;
  isolation: isolate;
  touch-action: pan-y pinch-zoom;
  position: relative;
  min-height: clamp(296px, 28cqw, 386px);
  border-radius: 24px;
  padding: 36px var(--inset);
  overflow: hidden;
  color: white;
  background: linear-gradient(120deg, #18191f 8%, #333642 56%, #696f7a);
  box-shadow: 0 4px 16px #10182812;
}
.background, .background::after, .key-art, .ambient {
  position: absolute;
  inset: 0;
  height: 100%;
  width: 100%;
  object-fit: cover;
  pointer-events: none;
}
.background {
  z-index: -1;
  transition: opacity 285ms var(--apl-ease);
}
.art-enter-from, .art-leave-to { opacity: 0; }
.key-art, .caption { translate: var(--offset) 0; transition: translate 215ms var(--apl-settle); }
.tracking :is(.key-art, .caption) { transition: none; }
.art-enter-active .key-art { animation: settle-art 395ms var(--apl-settle); }
@keyframes settle-art { from { transform: scale(1.04) translateX(var(--travel)); } }
.ambient { filter: blur(32px) saturate(1.1) brightness(.45); transform: scale(1.18); }
.key-art {
  left: auto;
  width: 57%;
  object-position: 50% 18%;
  mask-image: linear-gradient(to right, transparent 0%, #000 42%);
}
.background::after {
  content: "";
  background: linear-gradient(90deg, #090d17a6, #0c0f1b57 43%, transparent 76%),
              linear-gradient(0deg, #090c185c, transparent 37%);
}
.placeholder { position: absolute; left: 73%; top: 50%; transform: translate(-50%, -50%); opacity: .32; }
.copy { width: 55%; }
.kicker, .details, .details > span, .actions, .pager, .episodes, .glass {
  display: flex;
  align-items: center;
}
.kicker {
  gap: 7px;
  font-size: var(--apl-label);
  font-weight: 600;
  color: rgb(255 255 255 / 92%);
  margin-bottom: 13px;
}
.caption { animation: appear .25s var(--apl-ease); }
h2 {
  font-size: clamp(2rem, 3.85cqw, 3.375rem);
  line-height: 1.2;
  font-weight: 730;
  letter-spacing: -.012em;
  word-break: auto-phrase;
  text-wrap: balance;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.subtitle {
  display: block;
  margin-top: .36em;
  font-size: .6em;
  letter-spacing: 0;
  line-height: 1.35;
  font-weight: 600;
}
h2.long { font-size: clamp(1.65rem, 2.9cqw, 2.5rem); line-height: 1.26; }
.details {
  margin-top: 14px;
  color: rgb(255 255 255 / 89%);
  font-size: var(--apl-body);
  font-weight: 500;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
  flex-wrap: wrap;
  row-gap: 2px;
}
.details span { white-space: nowrap; gap: 4px; }
.details > span + span::before {
  content: "";
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: currentColor;
  opacity: .72;
  margin-inline: 10px 6px;
}
.actions { gap: 10px; margin-top: 27px; }
.episodes, .glass {
  height: 44px;
  flex: none;
  border-radius: 24px;
  justify-content: center;
  transition: background-color .16s, transform .16s var(--apl-ease);
}
.episodes {
  gap: 7px;
  border-radius: 13px;
  padding-inline: 19px 21px;
  background: white;
  color: #141415;
  font-size: var(--apl-body);
  font-weight: 600;
}
.glass {
  width: 44px;
  color: white;
  background: rgb(44 44 52 / 40%);
  box-shadow: inset 0 0 0 1px #ffffff29, inset 0 1px 1px #ffffff21;
  backdrop-filter: blur(16px) saturate(145%);
  -webkit-backdrop-filter: blur(16px) saturate(145%);
}
.actions .glass { background-color: #ffffff30; }
.pager {
  position: absolute;
  bottom: 24px;
  right: 26px;
  gap: 8px;
  font-variant-numeric: tabular-nums;
  font-size: var(--apl-caption);
  font-weight: 600;
  text-shadow: 0 1px 4px #000a;
}
.pager > span {
  padding: 4px 10px;
  margin-right: 4px;
  color: white;
  border-radius: 8px;
  background-color: rgb(18 18 22 / 55%);

}
.pager .glass { height: 36px; width: 36px; }
button:active { transform: scale(.96); }
.spotlight button:focus-visible { box-shadow: 0 0 0 2px #101116, 0 0 0 5px white; }
.glass[aria-expanded="true"] { background: #161621b0; }
@media (hover: hover) and (pointer: fine) {
  .episodes:hover { background: #eaeaf0; }
  .glass:hover { background: #161621b0; }
}
@container (max-width: 790px) {
  .copy { width: 62%; }
  .details { font-size: var(--apl-label); }
  .pager { bottom: 18px; right: 18px; }
}
@container (max-width: 575px) {
  .spotlight {
    --inset: 22px;
    border-radius: 21px;
    min-height: clamp(390px, 113cqw, 490px);
    align-items: end;
    padding-block: 148px 24px;
  }
  .copy { width: 100%; }
  .key-art {
    width: 100%;
    height: 90%;
    object-position: center 25%;
    mask-image: linear-gradient(black 54%, transparent);
  }
  .ambient { filter: blur(14px) brightness(.42); }
  .background::after { background: linear-gradient(0deg, #080915bf, #07081499 39%, transparent 80%); }
  .kicker { margin-bottom: 8px; font-size: var(--apl-caption); text-shadow: 0 1px 5px #0007; }
  h2 { font-size: clamp(1.7rem, 7.6cqw, 2.1rem); text-shadow: 0 1px 10px #0004; }
  h2.long { font-size: 1.45rem; }
  .subtitle { font-size: .64em; }
  .details { margin-top: 9px; font-size: var(--apl-caption); }
  .details > span + span::before { margin-inline: 6px 2px; }
  .actions { margin-top: 20px; }
  .episodes, .glass { height: 44px; }
  .glass { width: 44px; }
  .pager { bottom: 24px; right: var(--inset); gap: 4px; }
  .pager > span { display: none; }
  .pager .glass { width: 44px; height: 44px; background-color: #ffffff25; }
  .placeholder { left: 50%; top: 27%; }
}
@container (max-width: 360px) {
  .spotlight { --inset: 16px; }
  .actions { gap: 7px; }
  .episodes { padding-inline: 13px 15px; }
  .pager { top: 13px; bottom: auto; }
  .pager .glass { background: rgb(24 25 33 / 55%); }
  .details > span + span::before { margin-inline: 3px 1px; }
}
@media (pointer: coarse) {
  .pager .glass { width: 44px; height: 44px; }
}
@media (prefers-reduced-motion: reduce) {
  .spotlight button:active { transform: none; }
  .caption, .art-enter-active .key-art { animation: none; }
}
@media (prefers-reduced-transparency: reduce) {
  .glass, .actions .glass, .pager .glass { background: #38383a; backdrop-filter: none; }
}
@keyframes appear { from { opacity: .15; transform: translateX(var(--travel)); } }
</style>
