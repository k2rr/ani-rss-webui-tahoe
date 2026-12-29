<script setup lang="ts">
import {nextTick, ref, watch} from 'vue'
import {useReturnFocus} from '@/composables/useReturnFocus'
import type {AniScreen} from '@/composables/useAniScreen'
import AniAddDialog from './AniAddDialog.vue'
import AniBatchDialog from './AniBatchDialog.vue'
import AniEditDialog from './AniEditDialog.vue'
import AniDeleteDialog from './AniDeleteDialog.vue'
import AniTaskDialog from './AniTaskDialog.vue'
import PlayListDialog from './PlayListDialog.vue'
import CoverDialog from './CoverDialog.vue'
import RateDialog from './RateDialog.vue'
import PreviewDialog from './PreviewDialog.vue'
import ImportAniDialog from './ImportAniDialog.vue'
import CollectionDialog from './CollectionDialog.vue'

/**
 * 订阅弹窗的挂载点。各款界面各自只管「订阅怎么摆」，弹窗都长一样，
 * 挂一行 <AniDialogs :s="s"/> 就全有了。
 *
 * 所有弹窗均按需挂载，避免在订阅页首屏及空闲态预先挂载大型弹窗子树。
 */
const props = defineProps<{s: AniScreen}>()

/*
 * AniBatchDialog 内部通过非 immediate 的 watch([model, requests]) 启动队列，
 * 并在关闭时通过 watch(model) 刷新列表；因此采用「首次打开前懒挂载，
 * 挂载后下一拍再置 open」的方式，既保证首屏零开销，又完整保留其生命周期语义。
 */
const batchMounted = ref(false)
const batchOpen = ref(false)
const addMounted = ref(false)
// 把离场和卸载分开。取消离场后延迟到达的 closed 不能关掉重新打开的窗口。
const importMounted = ref(false)
const collectionMounted = ref(false)
watch(() => props.s.importing.value, open => {
  if (open) importMounted.value = true
}, {immediate: true})
watch(() => props.s.collecting.value, open => {
  if (open) collectionMounted.value = true
}, {immediate: true})

if (__PRESET__ === 'apple') {
  watch(() => props.s.adding.value, open => {
    if (open) addMounted.value = true
  }, {immediate: true})
  useReturnFocus(() => props.s.adding.value || props.s.batchOpen.value)
  useReturnFocus(() => !!props.s.editing.value)
  // 菜单项在弹窗出现后就会卸载。返回菜单的触发按钮，删除后则回到仍然可用的列表工具栏。
  const inDialog = () => !!(props.s.deleting.value || props.s.task.value || props.s.coverOf.value ||
    props.s.ratingOf.value || props.s.previewOf.value || props.s.playlistOf.value ||
    importMounted.value || collectionMounted.value)
  let trigger: HTMLElement | undefined
  watch(inDialog, open => {
    if (open) {
      const el = document.activeElement
      const id = el?.closest('.v-menu')?.id
      trigger = (id ? document.querySelector<HTMLElement>('[aria-controls="' + CSS.escape(id) + '"]') : null)
        || (el instanceof HTMLElement && el !== document.body ? el : undefined)
      return
    }
    const target = trigger
    trigger = undefined
    void nextTick(() => {
      if (inDialog() || document.activeElement !== document.body || document.querySelector('.v-dialog.v-overlay--active')) return
      const button = target?.isConnected && !target.closest('[inert], .v-menu, :disabled') ? target
        : document.querySelector<HTMLElement>('.library .toolbar button:not(:disabled)')
      button?.focus({preventScroll: true})
    })
  })
}

watch(() => props.s.batchOpen.value, open => {
  if (open) {
    addMounted.value = false
    if (!batchMounted.value) {
      batchMounted.value = true
      void nextTick(() => {
        batchOpen.value = true
      })
    } else {
      batchOpen.value = true
    }
  } else {
    batchOpen.value = false
  }
}, {immediate: true})

function closeDelete(deleted: boolean) {
  props.s.deleting.value = null
  if (deleted) props.s.exitSelect()
}

function onBatchModel(v: boolean) {
  batchOpen.value = v
  props.s.batchOpen.value = v
}
</script>

<template>
  <AniAddDialog v-if="s.adding.value || (addMounted && !s.batchOpen.value)" v-model="s.adding.value"
                :s="s" @closed="addMounted = false"/>
  <!-- 新增订阅的最后一步：所有入口排进这个队列，逐条过目再入库 -->
  <AniBatchDialog
      v-if="batchMounted"
      :model-value="batchOpen"
      :requests="s.batchQueue.value"
      @update:model-value="onBatchModel"
  />
  <AniEditDialog v-if="s.editing.value" :item="s.editing.value" @close="s.editing.value = null"/>
  <AniDeleteDialog v-if="s.deleting.value" :items="s.deleting.value" @close="closeDelete"/>
  <AniTaskDialog v-if="s.task.value" :task="s.task.value" @close="s.closeTask"/>
  <PlayListDialog v-if="s.playlistOf.value" :item="s.playlistOf.value" @close="s.playlistOf.value = null"/>
  <CoverDialog v-if="s.coverOf.value" :item="s.coverOf.value" @close="s.coverOf.value = null"/>
  <RateDialog v-if="s.ratingOf.value" :item="s.ratingOf.value" @close="s.ratingOf.value = null"/>
  <PreviewDialog v-if="s.previewOf.value" :item="s.previewOf.value" @close="s.previewOf.value = null"/>
  <ImportAniDialog v-if="importMounted" v-model="s.importing.value" @closed="importMounted = s.importing.value"/>
  <CollectionDialog v-if="collectionMounted" v-model="s.collecting.value" @closed="collectionMounted = s.collecting.value"/>
</template>
