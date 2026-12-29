import './preset.css'
import type {PresetMeta} from '../types'
import {icons} from './icons'

const meta: PresetMeta = {
    id: 'apple',
    name: __DISTRIBUTION__ ? 'Tahoe' : 'Apple',
    tagline: '今日放送、海报资料库与自适应侧栏，支持浅色和深色外观',
    theme: 'apple',
    dashboard: true,
    coverClick: 'edit',
    icons,
}

export default meta
