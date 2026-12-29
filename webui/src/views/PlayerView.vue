<script setup lang="ts">
import {computed, defineAsyncComponent, ref, shallowRef, watch} from 'vue'
import {useDisplay} from 'vuetify'
import {useRoute, useRouter} from 'vue-router'
import {toApiFile} from '@shared/http'
import {buildPlayUrl, isPlayerDeployed, PLAYER_DIR, playQuery, routeMedia, takeList} from '@shared/player'
import {preferredSubtitle, subtitles, type Episode} from '@shared/playDetail'
import type {LegacySubtitle} from '@shared/api'
import {useAniStore} from '@/stores/ani'
import ExternalPlayerMenu from '@/components/player/ExternalPlayerMenu.vue'
import PlaybackSubtitles from '@/components/player/PlaybackSubtitles.vue'

const PlayListDialog = __PRESET__ === 'apple'
  ? defineAsyncComponent(() => import('@/components/ani/PlayListDialog.vue')) : null
const localApple = __LOCAL_APPLE__
const route = useRoute()
const router = useRouter()
const store = useAniStore()
const {width} = useDisplay()
const ready = ref<boolean | null>(null)
const selecting = ref(false)
const choosing = shallowRef<Episode>()
const param = (name: string) => typeof route.query[name] === 'string' ? route.query[name] : ''
const src = computed(() => routeMedia(param('src')))
const title = computed(() => param('title') || '播放')
const suburl = computed(() => routeMedia(param('suburl')))
const aniId = computed(() => param('aniId'))
const detail = shallowRef(takeList(src.value))
const subscription = computed(() => {
  if (detail.value) return detail.value.ani
  if (aniId.value) return store.all.find(it => it.id === aniId.value) || {id: aniId.value}
  return undefined
})
const index = computed(() => detail.value?.items.findIndex(it =>
  it.filename && routeMedia(toApiFile(it.filename)) === src.value) ?? -1)
const previous = computed(() => index.value > 0 ? detail.value?.items[index.value - 1] : undefined)
const next = computed(() => index.value >= 0 ? detail.value?.items[index.value + 1] : undefined)

const playUrl = computed(() => buildPlayUrl({
  url: src.value,
  title: title.value,
  suburl: suburl.value,
  sublabel: param('sublabel'),
  subkind: param('subkind') === 'ass' ? 'ass' : undefined,
}))

let check = 0
async function checkPlayer() {
  const attempt = ++check
  ready.value = null
  const available = src.value ? await isPlayerDeployed() : false
  if (attempt === check) ready.value = available
}
watch(src, checkPlayer, {immediate: true})
watch(aniId, id => {
  if (detail.value?.ani.id !== id) detail.value = undefined
  selecting.value = false
  choosing.value = undefined
})
// 旧版复制的播放链接可能仍带个人令牌。播放与字幕都用本次登录，替换历史中的旧值。
if (localApple) {
  watch(() => route.fullPath, () => {
    if (route.name !== 'play' || (src.value === param('src') && suburl.value === param('suburl'))) return
    void router.replace({name: 'play', query: {...route.query, src: src.value, suburl: suburl.value || undefined}})
  }, {immediate: true})
}

function change(item?: Episode, sub?: LegacySubtitle) {
  if (!detail.value || !item) return
  if (!sub && subtitles(item).length > 1) {
    choosing.value = item
    return
  }
  void router.replace({name: 'play', query: playQuery(detail.value, item, sub ?? preferredSubtitle(item))})
}
function back() {
  if (window.history.state?.back) router.back()
  else void router.replace('/')
}
</script>

<template>
  <div class="play-page">
    <header class="bar">
      <button type="button" aria-label="返回" title="返回" @click="back"><v-icon icon="mdi-chevron-left" size="23"/></button>
      <div class="title" :title="title" aria-live="polite">{{ title }}</div>
      <template v-if="PlayListDialog && subscription && src">
        <button v-if="index >= 0 && width > 430" type="button" :disabled="!previous" aria-label="上一集" title="上一集"
                @click="change(previous)"><v-icon icon="mdi-chevron-left" size="18"/></button>
        <button type="button" class="picker" aria-label="选集" title="选集" @click="selecting = true">
          <v-icon icon="mdi-view-list-outline" size="20"/><span v-if="width > 360">选集</span>
        </button>
        <button v-if="index >= 0 && width > 430" type="button" :disabled="!next" aria-label="下一集" title="下一集"
                @click="change(next)"><v-icon icon="mdi-chevron-right" size="18"/></button>
      </template>
      <ExternalPlayerMenu v-if="src" :name="title" :src="src" :sub="suburl" :icon-only="width < 600"/>
    </header>

    <div v-if="ready === null" class="hint" role="status">正在检查播放器…</div>
    <div v-else-if="!src" class="hint" role="status">没有指定视频文件，请返回视频列表选集。</div>
    <iframe v-else-if="ready" :key="playUrl" :src="playUrl" referrerpolicy="no-referrer" :title="title"
            allow="autoplay; fullscreen; picture-in-picture; encrypted-media" class="frame"/>
    <div v-else class="hint">
      <section role="alert">
        <h2>没有找到播放器</h2>
        <p v-if="localApple">请确认 WebUI 插件内含播放器，安装或更新后需重启 ANI-RSS。</p>
        <p v-else>请确认已部署兼容的
          <a href="https://github.com/zzzwannasleep/webplayer" rel="noopener noreferrer" target="_blank">webplayer</a>。
        </p>
        <p>使用反向代理时，请检查应用目录下的 <code>{{ PLAYER_DIR }}/play.html</code> 和播放器资源能否正常加载。</p>
        <p>也可以从右上角选择本机播放器。</p>
        <button type="button" class="retry" @click="checkPlayer">重新检查</button>
      </section>
    </div>
    <PlayListDialog v-if="PlayListDialog && selecting && subscription" :item="subscription"
                    :initial="detail" :current-src="src" @switched="detail = $event" @close="selecting = false"/>
    <PlaybackSubtitles v-if="choosing" :item="choosing" @choose="change(choosing, $event)" @close="choosing = undefined"/>
  </div>
</template>

<style scoped>
.play-page { display: flex; flex-direction: column; height: 100vh; height: 100dvh; background: #000; }
.bar {
  display: flex;
  align-items: center;
  gap: 4px;
  background: #0a0c0f;
  color: #e8ecf1;
  padding: calc(4px + env(safe-area-inset-top)) max(10px, env(safe-area-inset-right)) 4px max(6px, env(safe-area-inset-left));
}
.bar button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  gap: 4px;
  min-width: 44px;
  min-height: 44px;
  font-size: .875rem;
  font-weight: 550;
  border-radius: 10px;
}
.bar button:disabled { opacity: .38; }
.bar button:active:enabled { opacity: .6; }
.picker { padding-inline: 6px; }
.title {
  flex: 1;
  font-size: .875rem;
  min-width: 0;
  line-height: 1.4;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
}
.frame { flex: 1 1 auto; width: 100%; min-height: 0; border: 0; display: block; }
.hint {
  flex: 1 1 auto;
  overflow: auto;
  display: grid;
  justify-items: center;
  align-items: safe center;
  padding: 22px 24px max(24px, env(safe-area-inset-bottom));
  background: var(--apl-canvas, rgb(var(--v-theme-background)));
  color: var(--apl-secondary, rgb(var(--v-theme-on-background)));
  text-align: center;
  overflow-wrap: anywhere;
}
.hint section { max-width: 30rem; font-size: .9375rem; }
.hint h2 { font-size: 1.25rem; font-weight: 650; color: var(--apl-text, currentColor); }
.hint p { margin-top: 8px; }
.retry, .hint a { color: var(--apl-accent, rgb(var(--v-theme-primary))); }
.retry { min-height: 44px; padding-inline: 14px; font-weight: 550; margin-top: 12px; border-radius: 12px; background: var(--apl-fill, #8882); }
@media (hover: hover) { .bar button:hover:enabled { background: #ffffff20; } }
@media (max-height: 440px) { .bar { padding-block: env(safe-area-inset-top) 0; } }
@media (prefers-reduced-motion: no-preference) {
  .frame { animation: show-frame 190ms ease-out; }
  @keyframes show-frame { from { opacity: 0; } }
}
</style>
