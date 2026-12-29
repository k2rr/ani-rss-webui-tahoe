import {h} from 'vue'
import type {ThemeDefinition} from 'vuetify'

import {THEME_MAP} from '@shared/themes/registry'
import {menuContent} from './glass/menuPanels'

const palette = THEME_MAP.get('apple')!
export const light: ThemeDefinition = {dark: false, colors: {...palette.light}}
export const dark: ThemeDefinition = {dark: true, colors: {...palette.dark}}

// 始终用上方的标签。键入、清空、选择和自动填充时不触发 Vuetify 的浮动标签动画。
const field = {
    variant: 'solo' as const,
    flat: true,
    active: true,
    density: 'comfortable' as const,
    hideDetails: 'auto' as const,
}
// VSelect 和 VCombobox 会把自己的 transition 传给菜单，必须与单独使用的 VMenu 一起指定。
const menu = {offset: 5, transition: 'apl-menu', noClickAnimation: true, contentProps: menuContent}
const select = {...field, persistentPlaceholder: true, menuIcon: 'mdi-chevron-down', transition: menu.transition}

// 使用组件的图标接口，保留原生 input 和半选语义。海报上单独指定的圆形图标仍然优先。
const checkboxIcon = (state: 'off' | 'on' | 'mixed') => () => h('svg', {
    viewBox: '0 0 20 20', width: 20, height: 20, 'aria-hidden': 'true',
}, [
    h('rect', {
        x: 1.5, y: 1.5, width: 17, height: 17, rx: 5,
        fill: state === 'off' ? 'none' : 'currentColor',
        stroke: 'currentColor', 'stroke-width': 1.5,
    }),
    state !== 'off' && h('path', {
        d: state === 'on' ? 'M5.5 10l3.2 3.5L14.5 6.7' : 'M5.5 10h9',
        fill: 'none', stroke: 'var(--apl-check-ink, white)', 'stroke-width': 2.2,
        'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    }),
])

const checkbox = {
    color: 'primary',
    trueIcon: checkboxIcon('on'),
    falseIcon: checkboxIcon('off'),
    indeterminateIcon: checkboxIcon('mixed'),
}

export const defaults = {
    global: {ripple: false},
    VDialog: {transition: 'apl-sheet', noClickAnimation: true},
    VTextField: field,
    VCombobox: select,
    VFileInput: field,
    VSelect: select,
    VTextarea: field,
    VNumberInput: field,
    VBtn: {variant: 'flat' as const},
    VCard: {flat: true},
    // Vuetify 将时长 0 回退成 225ms。选中背景交给 CSS，避免连续切换时叠加 WAAPI 动画。
    VTabs: {inset: true, grow: true, showArrows: true, insetPadding: 3, insetRadius: 7, hideSlider: true},
    VTab: {variant: 'text' as const},
    VSwitch: {inset: true},
    VSlider: {thumbSize: 22, elevation: 0},
    VCheckbox: checkbox,
    VCheckboxBtn: checkbox,
    VRadioGroup: {color: 'primary'},
    VMenu: menu,
    VProgressLinear: {rounded: true, roundedBar: true, color: 'primary', bgColor: 'secondary', bgOpacity: .18},
    VAlert: {variant: 'tonal' as const},
}
