<script lang="ts">
import {fetchCover, fetchPoster} from '@shared/http'
import {coverSources} from './coverSources'

// 海报、背景和侧栏共用一份二进制资源。更换封面可保留文件名，成功与失败后都能主动重读。
const files = coverSources(fetchCover)
const posters = coverSources(fetchPoster)
export const invalidateCover = files.invalidate

const near = new WeakMap<Element, () => void>()
let observer: IntersectionObserver | undefined
function observe(el: Element, load: () => void) {
  if (typeof IntersectionObserver === 'undefined') return load()
  observer ??= new IntersectionObserver(entries => {
    for (const {isIntersecting, target} of entries) {
      if (!isIntersecting) continue
      near.get(target)?.()
      observer?.unobserve(target)
      near.delete(target)
    }
  }, {rootMargin: '320px'})
  near.set(el, load)
  observer.observe(el)
}
</script>

<script setup lang="ts">
import {onBeforeUnmount, onMounted, ref, watch} from 'vue'
import {useAuthStore} from '@/stores/auth'

const props = defineProps<{src?: string; alt?: string; loading?: 'lazy' | 'eager'; proxy?: boolean; decorative?: boolean}>()
const emit = defineEmits<{load: [name: string]; error: [name: string]}>()
const auth = useAuthStore()
const image = ref<Element>()
const visible = ref(props.loading !== 'lazy')
const address = ref('')
const ready = ref(false)
onMounted(() => {
  if (image.value && !visible.value) observe(image.value, () => visible.value = true)
})
onBeforeUnmount(() => {
  if (!image.value) return
  observer?.unobserve(image.value)
  near.delete(image.value)
})

watch([() => props.src, () => auth.token, visible, () => props.proxy], ([name, token, show, proxy], _, cleanup) => {
  address.value = ''
  ready.value = false
  if (!show || !name) return
  // 外链与上传前的本机预览直接交给 img，绝不附带 ANI-RSS 的身份信息。
  const remote = !__DEMO__ && proxy && /^https?:/i.test(name)
  if (!remote && /^(?:https?:|data:|blob:)/i.test(name)) {
    address.value = name
    return
  }
  const file = (remote ? posters : files).acquire(name, token)
  const stop = watch(file.source, url => {
    ready.value = false
    address.value = url || ''
    if (url === null) emit('error', name)
  }, {immediate: true})
  cleanup(() => {
    stop()
    file.release()
  })
}, {immediate: true})

// 浏览器可把错误图标拉伸到整个 SVG 画框。加载失败时露出下方的占位图案。
function paintFailed(e: Event) {
  const paint = e.currentTarget as SVGImageElement
  if (paint.getAttribute('href') === address.value) address.value = ''
}
function result(e: Event, ok: boolean) {
  const el = e.currentTarget as HTMLImageElement
  if (!address.value || !props.src || el !== image.value || el.getAttribute('src') !== address.value) return
  ready.value = ok
  if (ok) emit('load', props.src)
  else emit('error', props.src)
}
</script>

<template>
  <!-- 完整片名由按钮提供。固定画框只重绘图像，保留原始比例与文档的来源策略。 -->
  <svg v-if="decorative" ref="image" aria-hidden="true" class="cover-paint" width="100%" height="100%" focusable="false">
    <image width="100%" height="100%" preserveAspectRatio="xMidYMid slice" :href="address || undefined" @error="paintFailed"/>
  </svg>
  <img v-else ref="image" :alt="alt ?? ''" :src="address || undefined" referrerpolicy="no-referrer"
       :class="{'cover-pending': !ready}" @load="result($event, true)" @error="result($event, false)"/>
</template>

<style scoped>
.cover-pending { visibility: hidden; }
.cover-paint { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
</style>
