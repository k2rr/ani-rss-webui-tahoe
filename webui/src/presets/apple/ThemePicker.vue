<script setup lang="ts">
import {computed, ref, useId} from 'vue'
import {THEMES, THEME_MAP} from '@shared/themes/registry'
import type {ThemeDef} from '@shared/themes/types'
import {usePrefsStore} from '@/stores/prefs'
import PluginDialog from '@/components/settings/PluginDialog.vue'
import SymbolIcon from './Symbol.vue'

defineProps<{id: string}>()
const prefs = usePrefsStore()
const open = ref(false)
const name = useId()
const draft = ref('')
const current = computed(() => THEME_MAP.get(prefs.themeId))
const remote = computed(() => THEME_MAP.get(draft.value)?.remote)
const summary: Record<string, string> = {
  apple: '系统字体，轻透导航和分组列表',
  acg: '随机壁纸和半透明卡片',
  'liquid-glass': '渐变背景主题，动态玻璃可独立开关',
  vue: '松石绿强调色，柔和光晕',
  github: '细边框，紧凑的工具栏',
  material: '圆角控件和涟漪反馈',
  win98: '银灰面板，靛蓝标题栏',
  argon: '圆角卡片，柔和投影',
  macintosh: '黑白高反差，条纹标题栏',
  synology: '浅边框，蓝色强调色',
  ab: '柔紫色和填充式控件',
  mp: '紫色面板，多层阴影',
  linear: '炭灰面板，淡紫色点缀',
  claude: '暖陶红，衬线标题',
  nintendo: '金属蓝，红色点缀',
}
const choices: ThemeDef[] = [
  ...THEMES.filter(t => t.id === 'apple'),
  {id: '', name: '无附加主题', desc: '使用界面默认样式', base: 'auto'},
  ...THEMES.filter(t => t.id !== 'apple'),
]
function palette(theme?: ThemeDef) {
  const variant = theme?.base === 'auto' ? prefs.resolved : theme?.base
  const colors = variant === 'dark' ? theme?.dark : theme?.light
  return {'--paper': colors?.background ?? 'var(--apl-surface)', '--card': colors?.['surface-variant'] ?? 'var(--apl-fill)',
    '--ink': colors?.primary ?? prefs.accent}
}
function show() {
  draft.value = prefs.themeId
  open.value = true
}
function apply() {
  if (!draft.value || THEME_MAP.has(draft.value)) prefs.themeId = draft.value
  open.value = false
}
</script>

<template>
  <button :id="id" class="choose" type="button" aria-haspopup="dialog" :aria-expanded="open"
          :aria-label="'选择主题，当前为' + (current?.name || '无附加主题')" @click="show">
    <span class="swatch" :style="palette(current)" aria-hidden="true"/>
    <span>{{ current?.name || '无附加主题' }}</span>
    <SymbolIcon name="chevron-right" :size="15"/>
  </button>
  <PluginDialog :open="open" title="选择主题" :width="520" :submit="remote ? '联网并应用' : '应用'"
                :disabled="draft === prefs.themeId" @close="open = false" @submit="apply">
    <p class="note" role="status">
      {{ remote ? '应用后将从 loliapi.com 加载随机壁纸。' : '仅影响当前浏览器。配色示意随外观切换。' }}
    </p>
    <div class="choices" role="radiogroup" aria-label="可用主题">
      <label v-for="theme in choices" :key="theme.id" :class="{picked: draft === theme.id}">
        <input type="radio" :name="name" v-model="draft" :value="theme.id" :aria-label="theme.name + (theme.remote ? '，联网壁纸' : '')"/>
        <span class="swatch" :style="palette(theme)" aria-hidden="true"/>
        <span class="text">
          <span class="title">{{ theme.name }}<span v-if="theme.remote" class="cloud">联网</span></span>
          <span class="desc">{{ summary[theme.id] || theme.desc }}{{ theme.base === 'auto' ? '' : theme.base === 'dark' ? ' · 仅深色' : ' · 仅浅色' }}</span>
        </span>
        <SymbolIcon v-if="draft === theme.id" name="check-circle" filled :size="21"/>
      </label>
    </div>
  </PluginDialog>
</template>

<style scoped>
.choose, .choices label { display: flex; align-items: center; min-width: 0; cursor: pointer; gap: 12px; border-radius: 12px; }
.choose {
  font-size: var(--apl-body);
  line-height: 1.44;
  min-height: 44px;
  padding: 5px 3px;
  color: var(--apl-text);
  justify-content: flex-end;
  text-align: end;
}
.choose span:nth-child(2) { overflow-wrap: anywhere; min-width: 0; }
.choose svg { color: var(--apl-secondary); flex: none; }
.swatch {
  display: block;
  border-radius: 9px;
  position: relative;
  width: 42px;
  height: 34px;
  flex: none;
  border: 1px solid var(--apl-separator);
  background: linear-gradient(90deg, var(--card) 0 32%, var(--paper) 32%);
}
.swatch::before, .swatch::after {
  position: absolute;
  background: var(--ink);
  content: "";
  left: 43%;
  top: 24%;
  width: 44%;
  height: 17%;
  border-radius: 5px;
}
.swatch::after { width: 35%; top: 60%; opacity: .34; }
.choose .swatch { width: 32px; height: 26px; border-radius: 7px; }
.note, .desc { display: block; color: var(--apl-secondary); line-height: 1.5; font-size: var(--apl-caption); }
.note { margin-bottom: 10px; }
.choices { display: grid; gap: 3px; }
.choices label { position: relative; padding: 10px; min-height: 60px; }
.choices .text { flex: 1; min-width: 0; }
.choices .title { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; font-size: var(--apl-body); line-height: 1.48; font-weight: 560; }
.choices label.picked { background: color-mix(in srgb, var(--apl-accent) 9%, transparent); }
.choices svg { color: var(--apl-accent); flex: none; }
.choices input {
  position: absolute;
  inset: 0;
  z-index: 1;
  appearance: none;
  width: 100%;
  height: 100%;
  margin: 0;
  cursor: pointer;
  opacity: 0;
}
.choices label:has(:focus-visible) { outline: var(--apl-focus-ring); outline-offset: -2px; }
.cloud { font-size: var(--apl-footnote); color: var(--apl-secondary); padding: 1px 6px; background: var(--apl-fill); border-radius: 6px; }
@media (hover: hover) { .choices label:not(.picked):hover { background: var(--apl-fill); } }
@media (prefers-reduced-motion: no-preference) { .choices label { transition: background-color 140ms ease; } }
@media (max-width: 480px) { .choose { justify-content: flex-start; text-align: start; } .choose svg { margin-left: auto; } }
</style>
