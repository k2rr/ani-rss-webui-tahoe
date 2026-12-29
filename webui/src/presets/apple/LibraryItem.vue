<script setup lang="ts">
import {computed} from 'vue'
import type {Ani} from '@shared/types'
import {formatEpisodes, formatTime, fromNow} from '@shared/format'
import CoverImage from './CoverImage.vue'
import {rssAction} from './libraryActions'
import type {AniScreen} from '@/composables/useAniScreen'
import {aniActions} from '@/components/ani/aniActions'
import LibraryMenu from './LibraryMenu.vue'
import SymbolIcon from './Symbol.vue'
import FittedText from './FittedText.vue'

const {s, item, row = false, busy} = defineProps<{s: AniScreen; item: Ani; row?: boolean; busy?: boolean}>()
const emit = defineEmits<{toggleEnabled: [item: Ani]}>()
const {selectMode} = s
const selected = computed(() => selectMode.value && !!item.id && s.ani.selected.has(item.id))
const title = computed(() => item.title?.trim() || item.jpTitle || item.themoviedbName || '未命名')
const subtitle = computed(() => {
  const alt = [item.jpTitle, item.themoviedbName].find(t => t && t.trim() !== title.value)
  return alt || (item.season ? `第 ${item.season} 季` : '')
})
const bgm = computed(() => {
  if (item.bgmUrl && /^https?:\/\//i.test(item.bgmUrl)) return item.bgmUrl
  const query = title.value.replace(/ ?\((19|20)\d{2}\)/g, '').replace(/ ?\[tmdbid=\d+]/g, '').trim()
  return `https://bgm.tv/subject_search/${encodeURIComponent(query)}?cat=2`
})
const coverLabel = computed(() => selectMode.value ? (selected.value ? '取消选择' : '选择') : {
  edit: '编辑订阅', playlist: '查看剧集', cover: '更换封面',
}[s.prefs.coverClickAction])
const episodes = computed(() => formatEpisodes(item.currentEpisodeNumber, item.totalEpisodeNumber))
const progress = computed(() => item.totalEpisodeNumber && item.totalEpisodeNumber > 0
  ? Math.min(100, Math.max(0, (item.currentEpisodeNumber || 0) / item.totalEpisodeNumber * 100))
  : null)
const downloaded = computed(() => fromNow(item.lastDownloadTime))
const symbols: Record<string, string> = {
  playlist: 'play', edit: 'edit', preview: 'eye', refresh: 'refresh', scrape: 'sparkles', scrapeF: 'sparkles',
  cover: 'photo', rate: 'star', del: 'trash',
}
const actions = () => aniActions(s, item).map(action => {
  if (action.key === 'refresh') return {...rssAction(s.ani, item), divider: true}
  if (action.key === 'enable') return {
    ...action, icon: item.enable ? 'pause' : 'play', divider: true, disabled: busy || !item.id,
    run: () => emit('toggleEnabled', item),
  }
  return {
    ...action,
    title: action.key === 'playlist' ? '查看剧集' : action.title,
    icon: symbols[action.key] ?? 'info',
    divider: action.key === 'del',
    ...(action.key === 'scrapeF' ? {danger: true, detail: '先删旧图，再重新下载'} : {}),
  }
})
function activate() {
  if (!busy) s.on.coverClick(item)
}
</script>

<template>
  <article class="ani-card" :class="{row, selected, selecting: selectMode}" @click="activate">
    <div class="art">
      <button type="button" class="cover-hit" :title="coverLabel + ' · ' + title" :disabled="busy"
              :aria-label="`${coverLabel} ${title}，${episodes}，${item.enable ? '已启用' : '已停用'}`"
              :aria-pressed="selectMode ? selected : undefined" @click.stop="activate">
        <SymbolIcon name="photo" :size="row ? 19 : 36"/>
        <CoverImage v-if="item.cover" :src="item.cover" decorative loading="lazy"/>
        <span v-if="!row" class="progress">
          <span class="count">
            <span v-if="!item.enable" class="paused" title="已停用" role="img" aria-label="已停用">
              <SymbolIcon name="pause" :size="13"/>
            </span>
            {{ episodes }}
          </span>
          <span v-if="progress !== null" class="track"><span :style="{width: progress + '%'}"/></span>
        </span>
        <span v-if="selectMode" class="tick">
          <SymbolIcon v-if="selected" name="check" :size="16"/>
        </span>
      </button>
      <button v-if="!row && !selectMode && s.prefs.showScore && item.score" type="button"
              class="score" title="设置个人评分" :disabled="busy"
              :aria-label="`${title} 公开评分 ${item.score.toFixed(1)}，设置个人评分`" @click.stop="s.on.rate(item)">
        <span><SymbolIcon name="star" :size="12"/>{{ item.score.toFixed(1) }}</span>
      </button>
      <button v-if="!row && !selectMode" type="button" class="play" title="查看剧集" :disabled="busy"
              :aria-label="`${title} 查看剧集`" @click.stop="s.on.playlist(item)">
        <SymbolIcon name="play" :size="16"/>
      </button>
    </div>

    <a :href="selectMode ? undefined : bgm" :title="selectMode ? title : title + ' · 在新标签页打开条目'"
       class="info" target="_blank" rel="noopener noreferrer"
       @click="!selectMode && $event.stopPropagation()">
      <span class="title-line">
        <FittedText v-if="row" class="name" :text="title" kind="label"/>
        <span v-else class="name">{{ title }}</span>
        <SymbolIcon v-if="!selectMode" name="open" :size="12"/>
      </span>
      <span v-if="row && subtitle" class="subtitle cut" :title="subtitle"
            :lang="subtitle === item.jpTitle ? 'ja' : undefined">{{ subtitle }}</span>
      <span class="metadata">
        <span v-if="!row" class="cut" :title="item.subgroup">{{ item.subgroup || '未知字幕组' }}</span>
        <span v-if="item.ova">OVA</span>
        <span v-if="item.standbyRssList?.length">备用 RSS</span>
        <span v-if="s.prefs.showLastDownloadTime && item.lastDownloadTime" class="when"
              :title="formatTime(item.lastDownloadTime)">{{ downloaded.split(' ')[0] }}</span>
      </span>
      <span v-if="!selectMode" class="d-sr-only">在新标签页打开条目</span>
    </a>
    <template v-if="row">
      <span class="fansub cut" :title="item.subgroup">{{ item.subgroup || '未知字幕组' }}</span>
      <span class="episode">{{ episodes }}</span>
      <span class="state" :class="{enabled: item.enable}">{{ item.enable ? '启用' : '停用' }}</span>
      <span v-if="s.prefs.showLastDownloadTime" class="time" :title="formatTime(item.lastDownloadTime)">
        {{ downloaded }}
      </span>
    </template>
    <div v-if="!selectMode" class="commands">
      <button v-if="row" type="button" class="quick" title="查看剧集" :aria-label="`${title} 查看剧集`"
              @click.stop="s.on.playlist(item)">
        <SymbolIcon name="play" :size="17"/>
      </button>
      <LibraryMenu v-slot="{trigger}" :actions="actions">
        <button type="button" v-bind="trigger" class="more" title="更多操作" :disabled="busy" :aria-label="`${title} 的更多操作`" @click.stop>
          <SymbolIcon name="ellipsis" :size="17"/>
        </button>
      </LibraryMenu>
    </div>
  </article>
</template>

<style scoped>
.ani-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  cursor: pointer;
  scroll-margin-top: var(--list-offset);
  min-width: 0;
  font-size: var(--apl-caption);
  line-height: 1.38;
  color: var(--apl-secondary);
}
.art {
  grid-column: 1 / -1;
  position: relative;
  aspect-ratio: 7 / 10;
  width: 100%;
  margin-bottom: 9px;
  border-radius: 13px;
  box-shadow: 0 2px 7px #00000014, 0 1px 2px #0001;
  transition: transform 200ms var(--apl-ease), box-shadow 200ms var(--apl-ease);
}
.cover-hit {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  border-radius: inherit;
  overflow: hidden;
  width: 100%;
  height: 100%;
  background: var(--apl-fill);
  color: var(--apl-tertiary);
}
.cover-hit::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  box-shadow: inset 0 0 0 1px #80808029;
}
.progress {
  position: absolute;
  inset: auto 0 0;
  padding: 42px 12px 12px;
  color: #fff;
  background: linear-gradient(transparent, rgb(0 0 0 / .59) 52%, rgb(0 0 0 / .76));
  text-align: start;
  font-weight: 600;
  font-size: var(--apl-caption);
  font-variant-numeric: tabular-nums;
  text-shadow: 0 1px 4px #0005;
}
.count, .paused, .score span {
  display: flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}
.track {
  display: block;
  height: 3px;
  margin-top: 7px;
  background: #ffffff57;
  border-radius: 2px;
}
.track span { display: block; height: 100%; background: white; border-radius: inherit; transition: width 220ms var(--apl-ease); }
.score, .play {
  display: grid;
  place-items: center;
  position: absolute;
  min-width: 40px;
  min-height: 40px;
  border-radius: 50%;
}
.score { top: 1px; left: 2px; padding: 0 7px; }
.score span {
  gap: 4px;
  border-radius: 8px;
  color: white;
  background: #141419a8;
  padding: 3px 8px;
  font-size: var(--apl-footnote);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.play {
  right: 4px;
  bottom: 16px;
  color: #17171a;
  transition: opacity 180ms var(--apl-ease);
}
.play::before, .more::before {
  content: '';
  position: absolute;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: #fffffff0;
}
.play :deep(svg), .more :deep(svg) { position: relative; }
.info {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-width: 0;
  min-height: 40px;
  color: inherit;
  text-decoration: none;
}
.ani-card:not(.row) .info { grid-area: 2 / 1; }
.ani-card:not(.row) .metadata { padding-right: 2px; }
.ani-card:not(.row, .selecting) .metadata > :first-child { max-width: calc(100% - 32px); }
.ani-card:not(.row, .selecting) .title-line { margin-right: 34px; }
.title-line {
  display: flex;
  align-items: baseline;
  gap: 4px;
  min-width: 0;
}
.title-line :deep(svg) { color: var(--apl-tertiary); align-self: flex-start; margin-top: .28em; }
.name, .title-line :deep(svg) { transition: color 155ms ease; }
.name {
  color: var(--apl-text);
  min-width: 0;
  font-weight: 600;
  font-size: var(--apl-body);
  line-height: 1.4;
  text-wrap: pretty;
  word-break: auto-phrase;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow-wrap: anywhere;
  overflow: hidden;
}
.metadata {
  display: flex;
  flex-wrap: wrap;
  gap: 1px 8px;
  margin-top: 3px;
  font-size: var(--apl-caption);
}
.metadata span { white-space: nowrap; }
.when { font-variant-numeric: tabular-nums; }
.cut {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.commands {
  display: flex;
  align-items: center;
  align-self: start;
  margin: -8px -6px 0 2px;
  gap: 4px;
}
.ani-card:not(.row) .commands { grid-area: 2 / 1; justify-self: end; }
.more, .quick {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  color: var(--apl-text);
  border-radius: 50%;
  position: relative;
}
.more::before { background: var(--apl-fill); width: 25px; height: 25px; }
.tick {
  position: absolute;
  top: 10px;
  right: 10px;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  color: white;
  background: #0004;
  transition: background-color 160ms ease;
  border-radius: 50%;
  border: 2px solid white;
  box-shadow: 0 1px 4px #0003;
}
.selected .tick { background: var(--apl-button); }
.selected .tick :deep(svg) { animation: checked 180ms var(--apl-settle); }
@keyframes checked { from { transform: scale(.66); opacity: .3; } }
.selected .art { outline: 3px solid var(--apl-accent); outline-offset: 2px; }
.row {
  grid-template-columns: var(--row-columns);
  align-items: center;
  padding: 9px 8px;
  gap: 0 12px;
  border-bottom: 1px solid var(--apl-separator);
  transition: background-color 145ms ease;
}
.row .art {
  width: 44px;
  margin: 0;
  grid-area: 1 / 1;
  border-radius: 6px;
}
.row .tick { inset: 0; margin: auto; }
.row .commands {
  margin: 0;
  justify-content: end;
  align-self: center;
}
.row .metadata { display: none; }
.row .name { display: block; text-overflow: ellipsis; white-space: nowrap; }
.row .subtitle { margin-top: 4px; }
.row .state, .episode, .time { font-variant-numeric: tabular-nums; white-space: nowrap; }
.row .enabled { color: var(--apl-text); font-weight: 500; }
.row.selected { background: color-mix(in srgb, var(--apl-accent) 9%, transparent); }
.cover-hit, .more, .quick, .play::before, .score span { transition: background-color 150ms ease, transform 165ms var(--apl-settle); }
.cover-hit:not(:disabled):active, .more:active, .quick:active { transform: scale(.975); }
.play:active::before, .score:active span { transform: scale(.92); }
.more[aria-expanded="true"] { background: var(--apl-fill); }
.ani-card :is(button, a) { scroll-margin-top: var(--list-offset); }
@media (hover: hover) and (pointer: fine) {
  .ani-card:not(.row) .art:hover {
    transform: translateY(-2px);
    box-shadow: 0 6px 18px #0002, 0 2px 4px #0001;
  }
  .play { opacity: 0; }
  .art:hover .play, .art:focus-within .play { opacity: 1; }
  .more:hover, .quick:hover, .row:not(.selected):hover { background: var(--apl-fill); }
  .info[href]:hover .name, .info[href]:hover .title-line :deep(svg) { color: var(--apl-accent); }
  .score:hover span { background: #141419d8; }
  .play:hover::before { transform: scale(1.06); }
}
@media (any-pointer: coarse), (max-width: 760px) {
  .play { opacity: 1; }
  .more, .quick, .score, .play { min-width: 44px; min-height: 44px; }
  .ani-card:not(.row, .selecting) .title-line { margin-right: 39px; }
}
@container library (max-width: max(820px, 51.25rem)) {
  .row {
    padding: 10px 0;
    gap: 0 8px;
    grid-template-columns: 44px minmax(0, 1fr) auto auto 44px;
    grid-template-rows: auto auto;
  }
  .row.selecting { grid-template-columns: 44px minmax(0, 1fr) auto auto; }
  .row .art { grid-row: 1 / 3; }
  .row .info { grid-area: 1 / 2 / 2 / 5; }
  .row .subtitle, .row .quick, .row .time { display: none; }
  .row .metadata:not(:empty) { display: flex; margin-top: 2px; }
  .row .fansub, .row .episode, .row .state { grid-row: 2; }
  .row .commands { grid-area: 1 / 5 / 3 / 6; }
}
@container library (max-width: 395px) {
  .play { top: 1px; bottom: auto; right: 0; }
  .progress { padding-inline: 9px; }
  .ani-card:not(.row) .title-line { gap: 3px; }
  .ani-card:not(.row, .selecting) .title-line { margin-right: 34px; }
  .commands { margin-right: -8px; }
}
@media (prefers-reduced-motion: reduce) {
  .ani-card .art:hover, .ani-card :is(.cover-hit, .more, .quick):active, .play:hover::before { transform: none; }
}
</style>
