import {computed} from 'vue'
import {useDisplay} from 'vuetify'

/**
 * 平板同样使用居中的表单，横屏手机和分屏只给一层滚动区。
 * 其它预设沿用各自的 Vuetify 断点。
 */
export function useSheetDisplay() {
    const {mobile, width, height} = useDisplay()
    const fullscreen = computed(() => __PRESET__ === 'apple'
        ? width.value <= 700 || height.value <= 520
        : mobile.value)
    return {mobile, fullscreen}
}
