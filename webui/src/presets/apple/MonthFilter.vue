<script setup lang="ts">
import {computed} from 'vue'
import {monthLabel} from './libraryCalendar'
import ChoiceMenu from './ChoiceMenu.vue'

const value = defineModel<string>({required: true})
const {months} = defineProps<{months: string[]}>()
const options = computed(() => {
  // 月份可从侧栏进入。刷新后即使该月暂时不在候选中，也要能看见并清除它。
  const keys = new Set(months.filter(Boolean))
  const current = value.value
  return ['', ...(current && !keys.has(current) ? [current] : []), ...keys]
    .map(key => ({key, label: monthLabel(key) || '全部月份'}))
})
</script>

<template>
  <ChoiceMenu v-model="value" :options="options" label="按放送月份筛选" list-label="放送月份" month separate-first/>
</template>
