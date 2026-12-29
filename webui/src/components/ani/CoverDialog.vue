<script setup lang="ts">
import {computed, defineAsyncComponent, onScopeDispose, ref, shallowRef, useId} from 'vue'
import type {Ani} from '@shared/types'
import * as api from '@shared/api'
import {posterUrl, toApiFile} from '@shared/http'
import {checkedSubscriptions} from '@shared/pathPreflight'
import {validFeedAddress} from '@shared/subscription'
import {useAniStore} from '@/stores/ani'
import {pickedFile} from '@/composables/pickedFile'
import AniActionDialog from './AniActionDialog.vue'
import {titleWithSeason} from './aniTasks'

const CoverImage = __PRESET__ === 'apple'
  ? defineAsyncComponent(() => import('@/presets/apple/CoverImage.vue'))
  : null
const props = defineProps<{item: Ani}>()
const emit = defineEmits<{close: []}>()
const ani = useAniStore()
const dialog = ref(true)
const group = useId()
const local = ref(false)
const image = ref(props.item.image || '')
const confirmRefresh = ref(false)
const refreshButton = ref<{$el: HTMLElement}>()
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const busy = computed(() => loading.value || saving.value)
const candidate = shallowRef<{src: string; file: File} | {src: string; image: string; cover: string}>()
const file = computed(() => candidate.value && 'file' in candidate.value ? candidate.value.file : null)
const preview = computed(() => candidate.value?.src || (props.item.cover && imageSource(props.item.cover)))
const loaded = ref('')
const failed = ref('')
const ready = computed(() => !!candidate.value && loaded.value === candidate.value.src)
let active = true
onScopeDispose(() => {
  active = false
  reset()
})

function reset() {
  if (candidate.value && 'file' in candidate.value) URL.revokeObjectURL(candidate.value.src)
  candidate.value = undefined
  loaded.value = failed.value = error.value = ''
}

function useLocal(value: boolean) {
  if (busy.value || value === local.value) return
  reset()
  local.value = value
}

function onPick(picked?: File | File[] | null) {
  if (busy.value || !local.value) return
  reset()
  const f = pickedFile(picked)
  if (!f) return
  if (!['image/jpeg', 'image/png'].includes(f.type) || !/\.(jpe?g|png)$/i.test(f.name)) {
    error.value = '请选择 JPEG 或 PNG 图片。'
    return
  }
  if (!f.size || f.size > 1024 * 1024) {
    error.value = '图片不能为空或超过 1 MiB。'
    return
  }
  // 在浏览器中预览，直到确认保存才向服务器写入图片。
  candidate.value = {file: f, src: URL.createObjectURL(f)}
}

// Apple 通过带认证头的请求加载文件，只有其它预设需要组装传统图片地址和缓存参数。
function imageSource(cover: string, fresh = false) {
  if (__PRESET__ === 'apple') return cover
  const url = toApiFile(cover)
  if (!fresh || /^(data:|blob:)/.test(url)) return url
  return url + (url.includes('?') ? '&' : '?') + '_=' + Date.now()
}

function previewResult(event: string | Event, ok: boolean) {
  const src = typeof event === 'string' ? event : (event.currentTarget as HTMLImageElement).getAttribute('src')
  if (!src || src !== preview.value) return
  if (ok) loaded.value = src
  else {
    loaded.value = ''
    failed.value = src
    if (candidate.value) error.value = '无法显示新封面。请检查图片后重试。'
  }
}

async function reload() {
  if (busy.value || local.value || !confirmRefresh.value || !validFeedAddress(image.value)) return
  reset()
  loading.value = true
  try {
    // 蜜柑的 width + height 会把海报裁成方形，只保留宽度。
    const address = posterUrl(image.value.trim(), 600)
    const cache = __PRESET__ === 'apple' ? await import('@/presets/apple/CoverImage.vue') : null
    if (!active) return
    const cover = await api.refreshCover({image: address})
    if (!active) return
    if (!cover?.trim() || cover === 'cover.png') {
      if (address === props.item.image && props.item.cover) cache?.invalidateCover(props.item.cover)
      throw Error()
    }
    cache?.invalidateCover(cover)
    loaded.value = failed.value = ''
    image.value = address
    candidate.value = {src: imageSource(cover, true), image: address, cover}
  } catch {
    error.value = '未能抓取新封面。服务器上的旧缓存可能已被清除，请检查地址后重试。'
  } finally {
    loading.value = false
    confirmRefresh.value = false
  }
}

async function save() {
  const selected = candidate.value
  if (!selected || busy.value || !ready.value || !dialog.value || confirmRefresh.value) return
  saving.value = true
  error.value = ''
  let submitted = false
  try {
    const [target] = await checkedSubscriptions(api, [props.item])
    if (!active) return
    // setAni 只复制非空字段，保留列表中其它最新设置。本地图片不能替换 image 地址。
    const patch: Ani = {id: target.id}
    if ('file' in selected) {
      patch.cover = await api.upload(selected.file)
      if (!active) return
      if (!patch.cover?.trim() || patch.cover === 'cover.png') {
        error.value = '上传未返回有效的封面路径，请重试。'
        return
      }
    } else {
      patch.image = selected.image
      patch.cover = selected.cover
    }
    submitted = true
    await ani.update(patch, false, 'file' in selected ? '已应用本地封面，重启服务后可能还原' : '封面已保存')
    dialog.value = false
  } catch {
    error.value = submitted ? '未能确认保存结果，请先刷新订阅列表。' : '未能核对订阅或上传图片，请检查连接和订阅是否有变化。'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <AniActionDialog v-model="dialog" title="更换封面" :width="600" :busy="saving" :disabled="!ready || busy"
                   :submit="local ? '上传并应用' : '保存封面'" :error="error" @submit="save" @closed="emit('close')">
    <strong>{{ titleWithSeason(item) }}</strong>
    <div class="layout">
      <div class="shot">
        <template v-if="preview && failed !== preview">
          <CoverImage v-if="CoverImage" :key="(candidate ? 'new-' : 'old-') + preview" :src="preview" alt="封面预览"
                      @load="previewResult($event, true)" @error="previewResult($event, false)"/>
          <img v-else :key="preview" :src="preview" alt="封面预览"
               @load="previewResult($event, true)" @error="previewResult($event, false)"/>
        </template>
        <v-icon v-else icon="mdi-image-outline" size="30" aria-label="暂无封面"/>
      </div>
      <div class="fields">
        <fieldset aria-label="封面来源" class="source" :disabled="busy">
          <label><input type="radio" :name="group" :checked="!local" @change="useLocal(false)"/>图片地址</label>
          <label><input type="radio" :name="group" :checked="local" @change="useLocal(true)"/>本地图片</label>
        </fieldset>
        <template v-if="local">
          <v-file-input :model-value="file" :disabled="busy" accept="image/jpeg,image/png" hide-details
                        label="选择图片" prepend-icon="" prepend-inner-icon="mdi-upload" @update:model-value="onPick"/>
          <p class="action-note">JPEG 或 PNG，最大 1 MiB。确认前仅在本机预览。</p>
          <p class="action-warning">上传不会改变原图片地址。服务重启后会按地址重建封面，可能恢复为原图或默认图。</p>
        </template>
        <template v-else>
          <v-text-field :model-value="image" :disabled="busy" hide-details label="图片地址" type="url"
                        placeholder="https://…" @update:model-value="reset(); image = $event || ''"/>
          <p v-if="image && !validFeedAddress(image)" class="action-note" role="status">请填写完整的 HTTP 或 HTTPS 地址。</p>
          <p v-else-if="ready" class="action-note" role="status">新图已缓存。保存后，订阅会使用此地址。</p>
          <p v-else class="action-note">先抓取图片，核对预览后再保存。</p>
          <v-btn ref="refreshButton" class="mt-2" variant="tonal" color="primary" :disabled="busy || !validFeedAddress(image)"
                 @click="confirmRefresh = true">重新抓取</v-btn>
        </template>
      </div>
    </div>
  </AniActionDialog>
  <AniActionDialog v-model="confirmRefresh" title="重新抓取封面" :busy="loading" danger submit="立即抓取"
                   @submit="reload" @closed="refreshButton?.$el.focus({preventScroll: true})">
    服务会先删除这个地址的旧缓存，再下载图片。共用此地址的订阅也会受影响。即使下载失败或取消更换，旧缓存也不会恢复。
  </AniActionDialog>
</template>

<style scoped>
.layout {
  display: grid;
  grid-template-columns: minmax(100px, 29%) minmax(0, 1fr);
  align-items: start;
  gap: 20px;
  margin-top: 16px;
}
.shot {
  display: grid;
  place-items: center;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  width: 100%;
  aspect-ratio: .7;
  border-radius: 12px;
  overflow: hidden;
  background: var(--apl-fill, rgba(var(--v-theme-on-surface), .06));
  color: var(--apl-secondary, inherit);
}
.shot :deep(img) { display: block; width: 100%; height: 100%; object-fit: contain; min-height: 0; }
.source {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  border: 0;
  border-radius: 12px;
  background: var(--apl-fill, rgba(var(--v-theme-on-surface), .08));
  padding: 3px;
  margin: 0 0 16px;
  min-width: 0;
}
.source label {
  display: grid;
  position: relative;
  place-items: center;
  min-height: 38px;
  font-size: var(--apl-label, .875rem);
  border-radius: 9px;
}
.source input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.source label:has(:checked) {
  background: var(--apl-segment, rgb(var(--v-theme-surface)));
  box-shadow: var(--apl-knob-shadow, 0 1px 4px #0002);
  font-weight: 600;
}
.source label:has(:focus-visible) { outline: 2px solid var(--apl-accent, rgb(var(--v-theme-primary))); }
@media (max-width: 510px) {
  .layout { grid-template-columns: minmax(0, 1fr); gap: 14px; }
  .shot { width: clamp(82px, 15dvh, 126px); justify-self: center; }
}
@media (pointer: coarse), (max-width: 760px) { .source label { min-height: 44px; } }
@media (prefers-reduced-motion: no-preference) {
  .source label { transition: background-color 140ms ease, box-shadow 140ms ease; }
}
</style>
