<script setup lang="ts">
import {choiceList} from '@/composables/listProps'
import {computed, defineAsyncComponent, useId} from 'vue'
import type {Config} from '@shared/types'
import {THEMES, THEME_MAP} from '@shared/themes/registry'
import meta from '@preset/meta'
import {HOME} from '@/router'
import {usePrefsStore} from '@/stores/prefs'
import SettingField from './SettingField.vue'
import {BASIC_SECTIONS} from './schema'

defineProps<{config: Config}>()
const prefs = usePrefsStore()
const uid = useId()
const apple = __PRESET__ === 'apple'
const Segments = apple ? defineAsyncComponent(() => import('@/presets/apple/Segments.vue')) : null
const ThemePicker = apple ? defineAsyncComponent(() => import('@/presets/apple/ThemePicker.vue')) : null
const menu = apple ? {contentClass: 'apl-pref-options'} : undefined

const themeItems = computed(() => [
  {value: '', title: '无附加主题', desc: '使用界面默认样式', remote: false},
  ...THEMES.map(t => ({value: t.id, title: t.name, desc: t.desc, remote: !!t.remote})),
])

const currentTheme = computed(() => (prefs.themeId ? THEME_MAP.get(prefs.themeId) : undefined))

/*
 * 启动页可选项。总览那条只在有总览的预设上给 —— github 那款压根没有这一页，
 * 列出来选了也只会被路由退回落地页，看起来像设置没生效。
 * 第一条留空串，表示「这款界面自己的落地页」，与 prefs 里的默认值对上。
 */
const startupItems = [
  {value: '', title: `跟随界面默认（${meta.dashboard ? '总览' : '订阅'}）`},
  ...(meta.dashboard ? [{value: HOME, title: '总览'}] : []),
  {value: '/subscriptions', title: '订阅'},
  {value: '/downloads', title: '下载'},
  {value: '/logs', title: '日志'},
]

/* 选项文字与上游一致；多选模式下点封面仍是选中 / 取消，不走这里 */
const COVER_ITEMS = [
  {value: 'edit', title: '编辑订阅'},
  {value: 'playlist', title: '视频列表'},
  {value: 'cover', title: '编辑封面'},
]

/* 明暗三档。列成数组是为了下面三颗按钮长一个样 —— 手写三遍迟早写歪一颗 */
const MODES = [
  {value: 'light', label: '浅色', icon: 'mdi-weather-sunny'},
  {value: 'dark', label: '深色', icon: 'mdi-weather-night'},
  {value: 'system', label: '跟随系统', icon: 'mdi-theme-light-dark'},
] as const

const fixed = computed(() => currentTheme.value?.base !== 'auto' ? currentTheme.value?.base : undefined)
const dark = computed(() => (fixed.value || prefs.resolved) === 'dark')
const toggles = [
  {key: 'showScore', label: '显示评分'},
  {key: 'showWeek', label: '按星期分组', hint: '搜索结果始终合并显示'},
  {key: 'showLastDownloadTime', label: '显示更新时间'},
  {key: 'loadCustomAssets', label: '加载自定义 CSS 和 JS',
    hint: '开启会立即载入服务端已保存的代码。仅在信任它们时开启，关闭后请刷新页面以停止已运行的脚本。'},
] as const
</script>

<template>
  <div>
    <h3 class="scope-heading">本机偏好</h3>
    <p class="display-hint">更改即时生效，仅保存在此浏览器。放弃服务器改动不会还原这些偏好。</p>
    <div class="display-line" data-pref-target="mode">
      <span>外观</span>
      <Segments v-if="Segments" role="group" aria-label="外观" class="display-modes">
        <button v-for="m in MODES" :key="m.value" type="button"
                :aria-pressed="prefs.mode === m.value" @click="prefs.mode = m.value">
          <v-icon :icon="m.icon" size="16" aria-hidden="true"/>{{ m.label }}
        </button>
      </Segments>
      <div v-else class="d-flex flex-wrap ga-2" role="group" aria-label="外观">
        <v-btn v-for="m in MODES" :key="m.value" :aria-pressed="prefs.mode === m.value"
               :color="prefs.mode === m.value ? 'primary' : undefined" :prepend-icon="m.icon"
               :variant="prefs.mode === m.value ? 'flat' : 'outlined'" density="comfortable" @click="prefs.mode = m.value">
          {{ m.label }}
        </v-btn>
      </div>
    </div>
    <p v-if="fixed" class="display-hint" role="status">
      当前主题固定为{{ dark ? '深色' : '浅色' }}。换成支持明暗切换的主题后应用所选外观。
    </p>
    <div v-if="apple" class="display-line" data-pref-target="liquidGlass">
      <label :for="uid + '-glass'">
        动态玻璃
        <small :id="uid + '-glass-help'" class="glass-description">
          <span class="glass-solid">已按系统显示设置改用实色背景。</span>
          <span class="glass-still">系统已减少动态效果，保留静态玻璃。</span>
          <span class="glass-regular">导航和菜单的光影随指针与触摸变化。</span>
        </small>
      </label>
      <v-switch :id="uid + '-glass'" v-model="prefs.liquidGlass" aria-label="动态玻璃"
                role="switch" :aria-describedby="uid + '-glass-help'" color="primary" density="compact" hide-details/>
    </div>
    <div class="display-line" data-pref-target="accent">
      <label :for="uid + '-accent'">
        主题色
        <small v-if="apple">仅对支持自定义配色的主题生效。{{ meta.name }} 使用默认蓝色。</small>
      </label>
      <div class="color-row">
        <span>{{ prefs.accent }}</span>
        <input :id="uid + '-accent'" v-model="prefs.accent" class="color-input" type="color"/>
      </div>
    </div>
    <div class="display-select" :class="{'apl-pref-field is-inline': apple}" data-pref-target="theme">
      <label :for="uid + '-theme'">主题<small>标有「联网」的主题会从第三方加载壁纸。</small></label>
      <ThemePicker v-if="ThemePicker" :id="uid + '-theme'"/>
      <v-select v-else :id="uid + '-theme'" v-model="prefs.themeId" aria-label="主题" :items="themeItems"
                :list-props="choiceList('主题')"
                :menu-props="menu" hide-details density="compact">
        <template #item="{props: itemProps, item}">
          <v-list-item v-bind="itemProps" :subtitle="item.raw.desc">
            <template v-if="item.raw.remote" #append>
              <v-chip size="small" variant="tonal">联网</v-chip>
            </template>
          </v-list-item>
        </template>
      </v-select>
    </div>
    <p v-if="!apple && currentTheme" class="display-hint">{{ currentTheme.desc }}</p>
    <Transition :name="apple ? 'apl-reveal' : 'fade-transition'">
      <div v-if="currentTheme?.wallpaper" :class="{'apl-reveal': apple}">
        <div>
          <div class="wallpaper-row">
            <span>背景模糊</span>
            <v-slider v-model="prefs.wallpaperBlur" aria-label="背景模糊" :max="20" :min="0" :step="1"
                      color="primary" hide-details/>
            <span>{{ prefs.wallpaperBlur }} px</span>
          </div>
          <div class="wallpaper-row">
            <span>浅色白纱</span>
            <v-slider v-model="prefs.wallpaperVeil" aria-label="浅色白纱" :disabled="dark"
                      :max="0.8" :min="0" :step="0.05" color="primary" hide-details/>
            <span>{{ Math.round(prefs.wallpaperVeil * 100) }}%</span>
          </div>
          <p v-if="dark" class="display-hint">白纱仅在浅色模式下可调，深色模式会自动压暗壁纸。</p>
        </div>
      </div>
    </Transition>

    <div v-for="t in toggles" :key="t.key" class="display-line" :data-pref-target="t.key">
      <label :for="uid + t.key">
        {{ t.label }}
        <small v-if="'hint' in t">{{ t.hint }}</small>
      </label>
      <v-switch :id="uid + t.key" v-model="prefs[t.key]" :aria-label="t.label" color="primary" density="compact" hide-details/>
    </div>
    <div class="display-select" :class="{'apl-pref-field is-inline': apple}" data-pref-target="startupPage">
      <label :for="uid + '-startup'">启动页</label>
      <v-select :id="uid + '-startup'" v-model="prefs.startupPage" :items="startupItems" aria-label="启动页"
                :list-props="choiceList('启动页')"
                :menu-props="menu" hide-details density="compact"/>
    </div>
    <div v-if="meta.covers !== false" class="display-select" :class="{'apl-pref-field is-inline': apple}" data-pref-target="coverClickAction">
      <label :for="uid + '-cover'">点击封面</label>
      <v-select :id="uid + '-cover'" v-model="prefs.coverClickAction" :items="COVER_ITEMS" aria-label="点击封面"
                :list-props="choiceList('点击封面')"
                :menu-props="menu" hide-details density="compact"/>
    </div>

    <h3 class="scope-heading server">服务器设置</h3>
    <p class="display-hint">排序与自定义代码随设置一起保存。</p>
    <SettingField v-for="f in BASIC_SECTIONS[0].fields" :key="f.key" :config="config" :def="f"/>
  </div>
</template>

<style scoped>
.scope-heading { font-size: var(--apl-label, .875rem); font-weight: 600; margin-bottom: 4px; }
.scope-heading.server { margin-top: 16px; padding-top: 18px; border-top: 1px solid var(--apl-separator, #8884); }
.display-hint, .display-line small, .display-select small, .color-row, .wallpaper-row span:last-child {
    display: block;
    color: var(--apl-secondary, currentColor);
    font-size: var(--apl-caption, .8125rem);
    line-height: 1.55;
}
.display-hint { margin: 0 0 10px; }
.display-line, .display-select {
    min-height: 52px;
    padding-block: 8px;
}
.display-line {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px 16px;
}
.display-line:has(.display-modes) { flex-wrap: wrap; }
/* 三种说明共用一格，以最长的一段留位。系统切换显示偏好时，下方已展开的选单不应跳动。 */
.display-line .glass-description { display: grid; }
.glass-description > span { grid-area: 1 / 1; visibility: hidden; }
html:not([data-tahoe-motion="reduced"]) .glass-regular,
html[data-tahoe-glass="solid"] .glass-solid,
html[data-tahoe-glass="on"][data-tahoe-motion="reduced"] .glass-still { visibility: visible; }
.display-line + :is(.display-line, .display-select) { border-top: 1px solid var(--apl-separator, #8884); }
.display-line > label { flex: 1; min-width: 0; cursor: pointer; }
.display-line > .v-switch { flex: none; }
.display-modes { max-width: 100%; }
.display-modes > button {
    white-space: normal;
    min-width: 0;
    min-height: 36px;
    padding-inline: 12px;
    font-size: var(--apl-label);
}
.color-row { display: flex; gap: 10px; align-items: center; }
.color-input {
    width: 44px;
    height: 40px;
    border: none;
    background: none;
    cursor: pointer;
    padding: 0;
}
.color-input::-webkit-color-swatch { border: 1px solid var(--apl-separator, #8884); border-radius: 8px; }
.wallpaper-row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) 3.8em;
    align-items: center;
    min-height: 48px;
    gap: 12px;
}
.wallpaper-row span:last-child { text-align: end; font-variant-numeric: tabular-nums; }
@media (max-width: 540px) {
    .display-modes { width: 100%; }
    .display-modes > button { min-height: 40px; padding-inline: 6px; }
    .display-modes .v-icon { display: none; }
}
</style>
