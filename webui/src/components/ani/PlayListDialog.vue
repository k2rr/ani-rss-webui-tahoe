<script setup lang="ts">
import {defineAsyncComponent, onBeforeUnmount, ref, shallowRef, watch} from 'vue'
import {useSheetDisplay} from '@/composables/useSheetDisplay'
import {useRouter} from 'vue-router'
import type {Ani} from '@shared/types'
import {playList, type LegacySubtitle} from '@shared/api'
import {ApiError, toApiFile} from '@shared/http'
import {formatTime} from '@shared/format'
import {handOffList, playQuery} from '@shared/player'
import {playDetail, preferredSubtitle, subtitles, type Episode, type PlayDetail} from '@shared/playDetail'
import {useReturnFocus} from '@/composables/useReturnFocus'
import ExternalPlayerMenu from '@/components/player/ExternalPlayerMenu.vue'
import PlaybackSubtitles from '@/components/player/PlaybackSubtitles.vue'

const apple = __PRESET__ === 'apple'
const PlayDetailPanel = __PRESET__ === 'apple'
  ? defineAsyncComponent(() => import('@/components/player/PlayDetailPanel.vue')) : null
const props = defineProps<{item: Ani; initial?: PlayDetail; currentSrc?: string}>()
const emit = defineEmits<{close: []; switched: [detail: PlayDetail]}>()
const {fullscreen} = useSheetDisplay()
const router = useRouter()
const dialog = ref(true)
const loading = ref(false)
const detail = shallowRef<PlayDetail>()
const choosing = shallowRef<Episode>()
const failure = ref('')
useReturnFocus(() => dialog.value)

let seq = 0
async function load() {
  const request = ++seq
  loading.value = true
  failure.value = ''
  try {
    const response = apple ? await playDetail(props.item)
      : {ani: props.item, items: (await playList(props.item)) ?? []}
    if (request === seq) detail.value = response
  } catch (e) {
    if (request !== seq) return
    failure.value = e instanceof ApiError && e.message === '订阅不存在'
      ? '这条订阅已不存在，请关闭后刷新订阅列表。' : '请检查下载目录和网络连接，然后重试。'
  } finally {
    if (request === seq) loading.value = false
  }
}
watch(() => props.item, () => {
  ++seq
  loading.value = false
  failure.value = ''
  choosing.value = undefined
  detail.value = props.initial
  if (!detail.value) void load()
}, {immediate: true})
onBeforeUnmount(() => { ++seq })

function play(item: Episode, sub?: LegacySubtitle) {
  const list = detail.value
  if (!list || !item.filename) return
  if (!sub && subtitles(item).length > 1) {
    choosing.value = item
    return
  }
  const query = playQuery(list, item, sub ?? preferredSubtitle(item))
  if (props.currentSrc) {
    // 从播放页选集，返回时直接回到进入播放前的页面。
    emit('switched', list)
    dialog.value = false
    void router.replace({name: 'play', query})
  } else {
    if (apple) handOffList(query.src, list)
    void router.push({name: 'play', query})
  }
}

function subtitleUrl(p: Episode) {
  const sub = preferredSubtitle(p)
  return sub?.url ? toApiFile(sub.url) : undefined
}
</script>

<template>
  <v-dialog v-model="dialog" :fullscreen="fullscreen" :aria-label="`${item.title || ''} 视频列表`"
            :max-width="fullscreen ? undefined : apple ? 780 : 720" scrollable @after-leave="emit('close')">
    <PlayDetailPanel v-if="PlayDetailPanel" :detail="detail" :item="item" :loading="loading" :failure="failure"
                     :current-src="currentSrc" :fullscreen="fullscreen"
                     @reload="load" @close="dialog = false" @play="play"/>
    <v-card v-else :loading="loading" class="ani-playlist-card">
      <v-card-title class="d-flex align-center">
        <span :title="item.title" class="text-truncate">{{ item.title }}</span>
        <v-spacer/>
        <v-btn aria-label="关闭视频列表" icon="mdi-close" size="small" variant="text" @click="dialog = false"/>
      </v-card-title>
      <v-divider/>
      <v-card-text class="pa-0">
        <v-empty-state v-if="failure" icon="mdi-alert-circle-outline" title="未能读取视频列表"
                       :text="failure" action-text="重试" @click:action="load"/>
        <v-empty-state v-else-if="!loading && !detail?.items.length" icon="mdi-video-off"
                       text="该订阅目录下暂无可播放的文件" title="没有找到视频文件"/>
        <v-list v-else density="comfortable">
          <v-list-item v-for="(p, i) in detail?.items" :key="i" :disabled="!p.filename"
                       :subtitle="[p.formatSize, formatTime(p.lastModify), subtitles(p).length > 1 ? subtitles(p).length + ' 条字幕' : ''].filter(Boolean).join(' · ')"
                       :title="p.title || p.name" @click="play(p)">
            <template #prepend>
              <v-avatar color="surface-variant" size="36">
                <span class="text-caption">{{ p.episode ?? '—' }}</span>
              </v-avatar>
            </template>
            <template #append>
              <div v-if="p.filename" class="d-flex align-center ga-2" @click.stop>
                <ExternalPlayerMenu :name="p.name" :src="toApiFile(p.filename)" :sub="subtitleUrl(p)" icon-only/>
                <v-btn :href="toApiFile(p.filename)" icon="mdi-download" size="small" target="_blank" title="下载"
                       rel="noreferrer" variant="text"/>
                <v-btn color="primary" icon="mdi-play" size="small" title="播放" variant="text" @click="play(p)"/>
              </div>
            </template>
          </v-list-item>
        </v-list>
      </v-card-text>
    </v-card>
  </v-dialog>
  <PlaybackSubtitles v-if="choosing" :item="choosing"
                     @choose="play(choosing!, $event)" @close="choosing = undefined"/>
</template>
