<script setup lang="ts">
import {onActivated, onDeactivated, ref, watch} from 'vue'
import {useGlass} from './state'
import {mountLens} from './optics'
import {bindLight} from './light'
import {bindImageLens} from './imageLens'

const props = defineProps<{kind: 'rail' | 'dock' | 'menu' | 'media' | 'bar'; radius: number}>()
const {enabled, solid, animated} = useGlass()
const surface = ref<HTMLElement>()
const canvas = ref<HTMLCanvasElement>()
const wash = ref<HTMLCanvasElement>()
const projectCovers = ref(false)
const active = ref(true)
onActivated(() => active.value = true)
onDeactivated(() => active.value = false)

// 每个悬浮组只有一块采样面。视图被 KeepAlive 暂存时连同它的灯光和纹理一起释放。
watch([surface, active, () => props.radius], ([el, live, radius], _, clear) => {
  if (!el || !live) return
  const small = props.kind === 'media'
  const rim = small ? 7 : props.kind === 'dock' ? 12 : 10
  clear(mountLens(el, {radius, rim, depth: small ? 5 : 8}, mode => {
    projectCovers.value = mode === 'image' && props.kind !== 'rail'
  }))
}, {flush: 'post'})

watch([surface, canvas, wash, active], ([el, image, tint, live], _, clear) => {
  if (el && image && live) clear(bindImageLens(el, image, tint))
}, {flush: 'post'})

watch([surface, active, animated], ([el, live, moving], _, clear) => {
  if (el?.parentElement && live && moving) clear(bindLight(el.parentElement, el))
}, {flush: 'post'})
</script>

<template>
  <span v-if="enabled && !solid" ref="surface" class="lg-layer" :data-glass="kind" aria-hidden="true">
    <canvas v-if="projectCovers" ref="canvas" width="0" height="0" class="lg-projection"/>
    <span class="lg-backing"/>
    <canvas v-if="projectCovers && kind !== 'media'" ref="wash" width="0" height="0" class="lg-wash"/>
    <span class="lg-shine"/>
    <span class="lg-rim"/>
  </span>
</template>

<style scoped>
.lg-layer, .lg-layer > :is(span, canvas) {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  user-select: none;
}
.lg-layer {
  --lg-x: 29%;
  --lg-y: 7%;
  --lg-angle: 146deg;
  --lg-tint: rgb(250 251 253 / 78%);
  --lg-hair: rgb(38 54 79 / 18%);
  --lg-glint: .83;
  --lg-shade: .12;
  --lg-blur: 12px;
  --lg-depth: 9px;
  --lg-power: 0;
  --lg-reflection: rgb(125 182 248 / .17);
  display: block;
  z-index: -2;
  overflow: hidden;
  color: transparent;
}
html[data-ani-mode="dark"] .lg-layer {
  --lg-tint: rgb(33 35 40 / 81%);
  --lg-hair: rgb(0 0 0 / 55%);
  --lg-shade: .25;
  --lg-glint: .35;
  --lg-reflection: rgb(146 202 255 / .13);
}
.lg-layer[data-glass="media"] {
  --lg-blur: 3px;
  --lg-glint: .77;
  --lg-tint: rgb(12 16 26 / 52%);
  --lg-depth: 5px;
}
.lg-layer[data-glass="menu"] { --lg-blur: 17px; --lg-depth: 7px; }
.lg-layer[data-glass="rail"] { --lg-blur: 19px; --lg-depth: 5px; }
.lg-layer[data-glass="dock"] { --lg-blur: 11px; --lg-depth: 7px; }
.lg-layer[data-glass="bar"] { --lg-blur: 14px; --lg-depth: 6px; }
.lg-backing {
  background: var(--lg-tint);
  -webkit-backdrop-filter: saturate(1.55) blur(var(--lg-blur));
  backdrop-filter: saturate(1.55) blur(var(--lg-blur));
}
/* WebKit 有时会合成未模糊的底图。文字区先用实色隔开，再透入下方海报的柔光。 */
.lg-layer:not([data-lens="native"]):is([data-glass="bar"], [data-glass="menu"], [data-glass="dock"]) .lg-backing {
  background: var(--apl-surface);
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
}
.lg-wash {
  width: 100%;
  height: 100%;
  opacity: .24;
  filter: blur(11px) saturate(1.52);
}
html[data-ani-mode="dark"] .lg-wash { opacity: .18; }
.lg-wash[width="0"] { visibility: hidden; }
.lg-layer[data-glass="rail"] .lg-backing { background: var(--lg-rail-tint, var(--lg-tint)); }
/* 两个同级面。外缘只位移真实背景，中心以磨砂承接文字，避免背后的字形透出。 */
.lg-layer[data-lens="native"]::before {
  backdrop-filter: var(--lg-refraction) saturate(1.35);
}
.lg-layer[data-lens="native"] .lg-backing,
.lg-layer[data-lens="image"]:has(.lg-projection) .lg-backing {
  mask-image: linear-gradient(to right, #0004, black var(--lg-depth), black calc(100% - var(--lg-depth)), #0004),
              linear-gradient(to bottom, #0004, black var(--lg-depth), black calc(100% - var(--lg-depth)), #0004);
  mask-composite: intersect;
}
/* 普通 SVG 滤镜仅折射允许显示的封面边缘，文字区不投影。 */
.lg-projection {
  width: 100%;
  height: 100%;
  filter: var(--lg-image-filter);
  mask-image: linear-gradient(to right, black, transparent var(--lg-depth), transparent calc(100% - var(--lg-depth)), black),
              linear-gradient(to bottom, black, transparent var(--lg-depth), transparent calc(100% - var(--lg-depth)), black);
}
.lg-layer::before, .lg-layer::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
}
.lg-layer::before {
  background: linear-gradient(163deg, #fff3, #ffffff05 44%, transparent 62%, #ffffff12);
}
.lg-layer::after {
  box-shadow: inset 0 0 0 .55px var(--lg-hair),
              inset 0 1.1px 2.5px rgb(255 255 255 / calc(.42 * var(--lg-glint))),
              inset 0 -1px 2px rgb(16 32 57 / var(--lg-shade)),
              inset 0 0 7px rgb(255 255 255 / calc(.25 * var(--lg-glint)));
}
.lg-shine {
  background: radial-gradient(ellipse 126px 92px at var(--lg-x) var(--lg-y),
              rgb(255 255 255 / calc(.65 * var(--lg-glint))), var(--lg-reflection) 47%, transparent 96%);
  opacity: var(--lg-power);
  transition: opacity .26s ease-out;
}
.lg-rim {
  padding: 1.25px;
  background: linear-gradient(146deg, white, #ffffff40 32%, #10122624 49%, #ffffff26 62%, white);
  -webkit-mask: linear-gradient(black 0 0) content-box, linear-gradient(black 0 0);
  -webkit-mask-composite: xor;
  mask: linear-gradient(black 0 0) content-box, linear-gradient(black 0 0);
  mask-composite: exclude;
  opacity: var(--lg-glint);
}
/* 移出后只消退指针光，避免光源方向定格在最后一次点击的位置。 */
.lg-rim::before {
  content: "";
  position: absolute;
  inset: 0;
  background:
    radial-gradient(ellipse 130px 120px at var(--lg-x) var(--lg-y), white, transparent),
    linear-gradient(var(--lg-angle), white, #ffffff10 35%, transparent 65%, #ffffffab);
  opacity: var(--lg-power);
  transition: opacity .26s ease-out;
}
/* 圆形控件的过渡宽度沿半径计算，四个斜角和上下边缘一样透光。 */
.lg-layer[data-glass="media"]:is([data-lens="native"], [data-lens="image"]) .lg-backing {
  mask-image: radial-gradient(circle closest-side, black calc(100% - var(--lg-depth)), #0005);
}
.lg-layer[data-glass="media"] .lg-projection {
  mask-image: radial-gradient(circle closest-side, transparent calc(100% - var(--lg-depth)), black);
}
.lg-layer[data-glass="media"] .lg-shine {
  background: radial-gradient(ellipse 28px 24px at var(--lg-x) var(--lg-y), #ffffff72, transparent);
}
.lg-layer[data-lit] .lg-shine, .lg-layer[data-lit] .lg-rim::before { transition-duration: .09s; }
.lg-layer[data-pressed] .lg-shine, .lg-layer[data-pressed] .lg-rim::before { transition-duration: .045s; }
</style>
