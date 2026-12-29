<script setup lang="ts">
// 与 ANI-RSS 4.0.6 的 MainLayoutView、LoginView 使用同一份 icon.svg，原图来源见 licenses/ANI-RSS-logo.txt。
import mark from './ani-rss.svg?no-inline'

withDefaults(defineProps<{size?: number}>(), {size: 32})
</script>

<template>
  <img class="app-mark" :src="mark" :width="size" :height="size" alt="" draggable="false"/>
</template>

<style scoped>
.app-mark {
  display: block;
  flex-shrink: 0;
  object-fit: contain;
}
</style>
