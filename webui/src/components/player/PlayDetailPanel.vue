<script setup lang="ts">
import {computed, nextTick, ref, useId, watch} from 'vue'
import {toApiFile} from '@shared/http'
import type {Ani} from '@shared/types'
import {routeMedia} from '@shared/player'
import {episodeLabel, episodeMatches, showTitle, type Episode, type PlayDetail} from '@shared/playDetail'
import {releaseDate} from '@/presets/apple/preview'
import Reveal from '@/presets/apple/Reveal.vue'
import CoverImage from '@/presets/apple/CoverImage.vue'
import SymbolIcon from '@/presets/apple/Symbol.vue'
import PlayEpisodeRow from './PlayEpisodeRow.vue'

const props = defineProps<{
  detail?: PlayDetail
  item: Ani
  loading: boolean
  failure: string
  fullscreen: boolean
  currentSrc?: string
}>()
const emit = defineEmits<{close: []; reload: []; play: [item: Episode]}>()
const title = computed(() => props.detail ? showTitle(props.detail) : props.item.title || props.item.jpTitle || '未命名订阅')
const ani = computed(() => props.detail?.ani || props.item)
const rating = computed(() => Number(props.detail?.rating ?? ani.value.score))
const season = computed(() => {
  const n = props.detail?.season ?? ani.value.season
  return props.detail?.seasonTitle || (ani.value.ova ? '剧场版 / OVA' : n != null ? '第 ' + n + ' 季' : '')
})
const facts = computed(() => {
  const detail = props.detail
  return [
    releaseDate(detail?.premiered || ani.value.releaseDate) || detail?.year || ani.value.year,
    detail?.runtime ? detail.runtime + ' 分钟' : '',
    !ani.value.ova && ani.value.totalEpisodeNumber ? '共 ' + ani.value.totalEpisodeNumber + ' 集' : '',
  ].filter(Boolean)
})
const genres = computed(() => Array.isArray(props.detail?.genres) ? props.detail.genres.join(' · ') : '')
const failedImages = ref(new Set<string>())
const image = (file?: string) => file && !failedImages.value.has(file) ? file : ''
const poster = computed(() => image(props.detail?.poster) || image(ani.value.cover))
const background = computed(() => image(props.detail?.backdrop))
const logo = computed(() => image(props.detail?.logo))

const expanded = ref(false)
const plotId = useId()
const searchId = useId()
const searching = ref(false)
const searchField = ref<HTMLInputElement>()
const searchButton = ref<HTMLButtonElement>()
const scroll = ref<HTMLElement>()
const query = ref('')
const fullNames = ref(false)
const items = computed(() => props.detail?.items ?? [])
const shown = computed(() => query.value.trim()
  ? items.value.filter(item => episodeMatches(item, query.value)) : items.value)
const current = computed(() => props.currentSrc
  ? items.value.find(item => item.filename && routeMedia(toApiFile(item.filename)) === props.currentSrc) : undefined)

async function search() {
  searching.value = !searching.value
  query.value = ''
  await nextTick()
  if (searching.value) searchField.value?.focus()
  else searchButton.value?.focus({preventScroll: true})
}
watch(() => props.detail, async () => {
  failedImages.value.clear()
  if (!items.value.length) {
    searching.value = false
    query.value = ''
  }
  await nextTick()
  // 从播放器打开时优先显示当前集，只滚动弹窗内部。
  const pane = scroll.value
  const row = pane?.querySelector<HTMLElement>('[aria-current="true"]')
  if (!pane || !row) return
  const dy = row.getBoundingClientRect().top - pane.getBoundingClientRect().top
  if (dy < 0 || dy > pane.clientHeight - row.offsetHeight) pane.scrollTop += dy - pane.clientHeight * .35
}, {immediate: true})
watch(() => props.failure, failure => {
  if (failure && scroll.value) scroll.value.scrollTop = 0
}, {flush: 'post'})
</script>

<template>
  <v-card class="ani-playlist-card play-detail" :class="{fullscreen}">
    <header class="sheet-bar">
      <button type="button" title="刷新视频列表" aria-label="刷新视频列表" :aria-disabled="loading"
              @click="!loading && emit('reload')">
        <SymbolIcon name="refresh" :class="{loading}"/>
      </button>
      <h2>{{ currentSrc ? '选集' : '播放详情' }}</h2>
      <button type="button" aria-label="关闭视频列表" @click="emit('close')"><SymbolIcon name="close" :size="21"/></button>
    </header>
    <div ref="scroll" class="episode-scroll" role="region" tabindex="0" aria-label="剧集与文件" :aria-busy="loading">
      <div v-if="failure" class="message" role="alert">
        <strong>{{ detail ? '刷新失败，仍显示上次的列表' : '未能读取视频列表' }}</strong>
        <p>{{ failure }}</p>
        <button type="button" @click="emit('reload')">重试</button>
      </div>
      <div v-if="loading && !detail" class="message" role="status">正在读取视频列表…</div>
      <section v-if="detail" class="apl-fade-in">
        <div class="feature" :class="{art: !!background, wide: !!(logo || background)}">
          <CoverImage v-if="background" :src="background" class="backdrop" alt="" decoding="async" @error="failedImages.add($event)"/>
          <CoverImage v-if="logo" :src="logo" class="logo" alt="" decoding="async" @error="failedImages.add($event)"/>
          <CoverImage v-if="poster" :src="poster" class="poster" alt="" decoding="async" @error="failedImages.add($event)"/>
          <div class="description">
            <p class="series">{{ [season, ani.subgroup].filter(Boolean).join(' · ') }}</p>
            <h3>{{ title }}</h3>
            <div v-if="facts.length || rating > 0" class="facts">
              <span v-if="rating > 0" class="rating">
                <SymbolIcon name="star" :size="14"/><span aria-label="评分">{{ rating.toFixed(1) }}</span>
              </span>
              <span v-for="part in facts" :key="part">{{ part }}</span>
            </div>
            <p v-if="genres" class="genre">{{ genres }}</p>
            <button v-if="items.length && !currentSrc" class="apl-primary" type="button" @click="emit('play', items[0])">
              <SymbolIcon name="play" :size="16"/>播放{{ ani.ova && items.length === 1 ? '' : episodeLabel(items[0]) }}
            </button>
          </div>
        </div>
        <div v-if="detail.plot" class="plot">
          <button type="button" :aria-expanded="expanded" :aria-controls="plotId" @click="expanded = !expanded">
            剧情简介<SymbolIcon name="chevron-down" :size="15"/>
          </button>
          <div :id="plotId">
            <Reveal :show="expanded"><p>{{ detail.plot }}</p></Reveal>
          </div>
        </div>
        <template v-if="items.length">
          <div class="list-tools">
            <h3 aria-live="polite">{{ query.trim() ? shown.length + ' / ' : '' }}{{ items.length }} 个视频</h3>
            <button type="button" :aria-pressed="fullNames" @click="fullNames = !fullNames">
              {{ fullNames ? '精简文件名' : '显示完整文件名' }}
            </button>
            <button ref="searchButton" type="button" :aria-expanded="searching" :aria-controls="searchId"
                    aria-label="搜索视频" title="搜索视频" @click="search">
              <SymbolIcon name="search" :size="19"/>
            </button>
          </div>
          <div :id="searchId" :inert="!searching">
            <Reveal :show="searching">
              <div class="search-field" role="search">
                <SymbolIcon name="search" :size="18"/>
                <input ref="searchField" v-model="query" type="search" placeholder="搜索集数、标题或文件名"
                       aria-label="搜索集数、标题或文件名" autocomplete="off" @keydown.esc.stop="!$event.isComposing && search()"/>
                <button v-if="query" type="button" aria-label="清除搜索" @click="query = ''; searchField?.focus()">
                  <SymbolIcon name="close-circle" :size="18" filled/>
                </button>
              </div>
            </Reveal>
          </div>
          <ul v-if="shown.length" aria-label="视频列表">
            <PlayEpisodeRow v-for="p in shown" :key="p.filename" :item="p" :full-names="fullNames"
                            :current="current === p" @play="emit('play', p)"/>
          </ul>
          <div v-else class="message" role="status">没有匹配的视频</div>
        </template>
        <div v-else class="message" role="status">
          <strong>没有找到视频文件</strong>
          <p>请检查下载是否完成，以及 ANI-RSS 能否读取下载目录。</p>
        </div>
      </section>
    </div>
  </v-card>
</template>

<style scoped>
.play-detail.v-card {
  --pad: var(--apl-sheet-gutter);
  background: var(--apl-surface);
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.play-detail:not(.fullscreen) { height: min(740px, 86dvh); }
.sheet-bar {
  display: grid;
  flex: none;
  grid-template-columns: 44px minmax(0, 1fr) 44px;
  align-items: center;
  padding: 5px max(8px, var(--pad) - 10px);
  border-bottom: 1px solid var(--apl-separator);
  text-align: center;
}
.sheet-bar h2, .list-tools h3 { font-size: 1.0625rem; font-weight: 600; }
button { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; gap: 6px; border-radius: 10px; }
.sheet-bar button, .list-tools button:last-child, .search-field button { width: 44px; border-radius: 50%; color: var(--apl-secondary); }
.sheet-bar button[aria-disabled="true"] { opacity: .6; }
.episode-scroll {
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scroll-padding-block: 12px;
  padding: 0 var(--pad) 18px;
}
.feature {
  position: relative;
  isolation: isolate;
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 24px var(--pad);
  margin-inline: calc(-1 * var(--pad));
  background: var(--apl-grouped);
}
.backdrop {
  position: absolute;
  z-index: -2;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 65% 32%;
}
.feature.art::before {
  content: "";
  position: absolute;
  z-index: -1;
  inset: 0;
  background: linear-gradient(95deg, var(--apl-grouped) 10%, color-mix(in srgb, var(--apl-grouped) 96%, transparent) 55%,
    color-mix(in srgb, var(--apl-grouped) 84%, transparent) 70%, transparent);
}
.poster { flex: none; width: 112px; aspect-ratio: 5/7; object-fit: cover; border-radius: 11px; box-shadow: 0 3px 9px #0002; }
.logo {
  position: absolute;
  right: var(--pad);
  bottom: 18px;
  max-width: 23%;
  max-height: 50%;
  filter: drop-shadow(0 1px 3px #0005);
}
.description { min-width: 0; }
.feature.wide { padding-right: 30%; }
.description h3 { font-size: var(--apl-section); line-height: 1.32; font-weight: 700; text-wrap: balance; margin-block: 4px; }
.series, .genre, .facts { color: var(--apl-secondary); font-size: var(--apl-caption); }
.genre { margin-top: 4px; }
.facts, .rating { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px; font-variant-numeric: tabular-nums; }
.rating { color: var(--apl-text); font-weight: 600; gap: 4px; }
.description .apl-primary { margin-top: 14px; min-height: 44px; max-width: 100%; white-space: normal; }
.plot, .list-tools { border-bottom: 1px solid var(--apl-separator); }
.plot button { width: 100%; justify-content: space-between; font-weight: 550; }
.plot button .apl-symbol { color: var(--apl-secondary); transition: transform .2s var(--apl-ease); }
.plot button[aria-expanded="true"] .apl-symbol { transform: rotate(180deg); }
.plot p { padding-bottom: 16px; line-height: 1.7; white-space: pre-wrap; }
.list-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; padding-block: 5px; }
.list-tools h3 { margin-right: auto; font-variant-numeric: tabular-nums; }
.list-tools button, .message button { font-size: var(--apl-label); color: var(--apl-accent); font-weight: 500; }
.list-tools button:last-child { margin-right: -8px; color: var(--apl-accent); }
.list-tools button[aria-expanded="true"] { background: var(--apl-fill); }
.search-field { display: flex; align-items: center; gap: 8px; border-radius: 12px; background: var(--apl-fill); color: var(--apl-secondary); margin: 10px 0; padding-inline-start: 12px; }
.search-field:focus-within { outline: 2px solid var(--apl-accent); }
.search-field input { flex: 1; min-width: 0; height: 44px; outline: none; color: var(--apl-text); font-size: 1rem; appearance: none; }
.search-field input::-webkit-search-cancel-button { appearance: none; }
.search-field input::placeholder { color: var(--apl-secondary); opacity: 1; }
ul { padding: 0; list-style: none; }
.message { padding: 40px 12px; text-align: center; color: var(--apl-secondary); font-size: var(--apl-label); }
.message strong { display: block; margin-bottom: 5px; color: var(--apl-text); font-size: var(--apl-body); }
button:active { opacity: .65; }
@media (hover: hover) { .sheet-bar button:hover, .list-tools button:hover { background: var(--apl-fill); } }
@media (prefers-reduced-motion: no-preference) {
  .loading { animation: refresh-video 1.15s linear infinite; }
  @keyframes refresh-video { to { transform: rotate(1turn); } }
}
@media (max-width: 650px) {
  .feature { gap: 14px; padding-block: 18px; }
  .feature.wide { padding-right: var(--pad); }
  .feature.art::before { background: color-mix(in srgb, var(--apl-grouped) 94%, transparent); }
  .description h3 { font-size: 1.1875rem; }
  .poster { width: clamp(72px, 23vw, 102px); }
  .logo { display: none; }
  .list-tools h3 { font-size: var(--apl-body); }
  .list-tools button { font-size: var(--apl-caption); }
}
@media (max-width: 370px) {
  .feature { gap: 12px; }
  .list-tools { column-gap: 4px; }
}
</style>
