<script setup lang="ts">
import {onActivated, onDeactivated, ref, watch} from 'vue'
import {useGlass} from './state'
import {mountLens} from './optics'
import {bindLight} from './light'
import {bindImageLens} from './imageLens'

const props = defineProps<{kind: 'rail' | 'dock' | 'menu' | 'media' | 'bar' | 'sheet'; radius: number}>()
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
  const rim = small ? 7 : props.kind === 'sheet' ? 16 : props.kind === 'dock' ? 12 : 10
  // 版本和核对面板叠在另一个窗口上，不允许后面的订阅封面穿过第一层。
  const backdropOnly = props.kind === 'sheet' && !!el.closest('.apl-source-match')
  clear(mountLens(el, {radius, rim, depth: small ? 5 : 8, backdropOnly}, mode => {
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
  --lg-tint: rgb(238 246 255 / 9%);
  --lg-grade: saturate(1.86) contrast(.351) brightness(1.485);
  --lg-plain: linear-gradient(164deg, #f8fbff, #e6ecf3 57%, #f2f6fc);
  --lg-glow: rgb(255 255 255 / 32%);
  --lg-shade-color: rgb(55 97 151 / 6%);
  --lg-flash: rgb(255 255 255 / 31%);
  --lg-veil: rgb(0 0 0 / 84%);
  --lg-hair: rgb(38 54 79 / 18%);
  --lg-glint: .76;
  --lg-shade: .12;
  --lg-blur: 6px;
  --lg-depth: 9px;
  --lg-power: 0;
  --lg-reflection: rgb(125 182 248 / .17);
  display: block;
  z-index: -2;
  overflow: hidden;
  color: transparent;
}
html[data-ani-mode="dark"] .lg-layer {
  --lg-tint: rgb(20 23 30 / 12%);
  --lg-grade: saturate(1.72) contrast(.89) brightness(.445);
  --lg-plain: linear-gradient(164deg, #353a44, #222630 57%, #2f343e);
  --lg-glow: rgb(214 236 255 / 7%);
  --lg-flash: rgb(216 242 255 / 6%);
  --lg-shade-color: rgb(3 10 26 / 14%);
  --lg-hair: rgb(0 0 0 / 55%);
  --lg-shade: .25;
  --lg-glint: .33;
  --lg-reflection: rgb(146 202 255 / .065);
}
.lg-layer[data-glass="media"] {
  --lg-blur: 2px;
  --lg-grade: saturate(1.4) brightness(.82);
  --lg-glint: .77;
  --lg-tint: rgb(12 16 26 / 52%);
  --lg-depth: 5px;
}
/* 弹层悬在文字和封面之间，四边须连成一片，不能露出底下的字或封面硬边。 */
.lg-layer[data-glass="menu"] {
  --lg-blur: 6px;
  --lg-depth: 9px;
  --lg-veil: rgb(0 0 0 / 96%);
}
/* 表单用一层柔焦覆盖整块材质，倒角也不要漏出底下的字。 */
.lg-layer[data-glass="sheet"] {
  --lg-blur: 19px;
  --lg-depth: 15px;
  --lg-veil: #000;
  --lg-grade: saturate(1.62) contrast(.46) brightness(1.55);
  --lg-tint: rgb(251 253 255 / 34%);
  --lg-hair: rgb(32 48 67 / 13%);
  --lg-glow: rgb(255 255 255 / 26%);
  --lg-glint: .9;
  --lg-shade-color: rgb(37 72 119 / 4%);
  --lg-flash: rgb(255 255 255 / 26%);
  --lg-reflection: rgb(123 182 248 / 11%);
}
html[data-ani-mode="dark"] .lg-layer[data-glass="sheet"] {
  --lg-grade: saturate(1.46) brightness(.65);
  --lg-tint: rgb(19 23 31 / 52%);
  --lg-glow: rgb(220 238 255 / 8%);
  --lg-hair: rgb(231 242 255 / 16%);
  --lg-glint: .42;
}
.lg-layer[data-glass="rail"] { --lg-blur: 12px; --lg-depth: 5px; }
.lg-layer[data-glass="dock"] { --lg-blur: 4.5px; --lg-depth: 7px; }
.lg-layer[data-glass="bar"] { --lg-blur: 5px; --lg-depth: 8px; }
.lg-backing {
  background: var(--lg-tint);
  -webkit-backdrop-filter: blur(var(--lg-blur)) var(--lg-grade);
  backdrop-filter: blur(var(--lg-blur)) var(--lg-grade);
}
/* 在位移限定采样面之前柔化背景，避免卷积在边缘采到透明像素、露出原图。 */
.lg-layer[data-lens="native"] .lg-backing {
  backdrop-filter: blur(var(--lg-blur)) var(--lg-refraction) var(--lg-grade);
}
/* WebKit 在叠放滤镜时可能漏出原始文字。用独立底面隔开，再投影柔化后的封面。 */
.lg-layer:not([data-lens="native"]):is([data-glass="bar"], [data-glass="menu"], [data-glass="dock"], [data-glass="sheet"]) .lg-backing {
  background: var(--lg-plain);
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
}
.lg-wash {
  width: 100%;
  height: 100%;
  opacity: .93;
  /* 投影是独立图像。WebKit 先模糊再位移会裁掉上边缘，需先位移再柔化。 */
  filter: var(--lg-image-filter) blur(var(--lg-blur)) var(--lg-grade);
}
html[data-ani-mode="dark"] .lg-wash { opacity: .89; }
.lg-wash[width="0"] { visibility: hidden; }
/* WebKit 某些合成路径接受 backdrop-filter 却不实际柔化。实底上仅显示缩小并模糊过的封面色。 */
.lg-layer[data-glass="sheet"] .lg-projection { visibility: hidden; }
.lg-layer[data-glass="sheet"] .lg-wash { opacity: .64; }
html[data-ani-mode="dark"] .lg-layer[data-glass="sheet"] .lg-wash {
  --lg-grade: saturate(1.27) brightness(.42);
  opacity: .52;
}
.lg-layer[data-glass="rail"] .lg-backing { background: var(--lg-rail-tint, var(--lg-tint)); }
/* 最外沿也保留同一层柔焦，仅让一小部分折射的细节穿过倒角。 */
.lg-layer[data-lens="native"]:not([data-glass="sheet"]) .lg-backing,
.lg-layer[data-lens="image"]:has(.lg-projection) .lg-backing {
  mask-image: linear-gradient(to right, var(--lg-veil), black var(--lg-depth), black calc(100% - var(--lg-depth)), var(--lg-veil)),
              linear-gradient(to bottom, var(--lg-veil), black var(--lg-depth), black calc(100% - var(--lg-depth)), var(--lg-veil));
  mask-composite: intersect;
}
.lg-projection {
  width: 100%;
  height: 100%;
  filter: var(--lg-image-filter);
}
.lg-layer::before, .lg-layer::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
}
.lg-layer[data-lens="native"]:not([data-glass="sheet"])::before {
  backdrop-filter: var(--lg-refraction) saturate(1.16);
}
.lg-layer[data-lens="native"]:not([data-glass="sheet"])::before, .lg-projection {
  mask-image: linear-gradient(to right, black, transparent var(--lg-depth), transparent calc(100% - var(--lg-depth)), black),
              linear-gradient(to bottom, black, transparent var(--lg-depth), transparent calc(100% - var(--lg-depth)), black);
}
/* 菜单常落在表单或列表上。倒角下再接一层柔焦，让透明像素也不会露出底层的正文。 */
.lg-layer[data-glass="menu"][data-lens="native"]::before {
  backdrop-filter: blur(4px);
  mask-image: none;
}
.lg-layer::after {
  background: linear-gradient(158deg, var(--lg-glow), transparent 31%, var(--lg-shade-color) 72%, transparent 103%);
  box-shadow: inset 0 0 0 .55px var(--lg-hair),
              inset 0 1.1px 2.5px rgb(255 255 255 / calc(.42 * var(--lg-glint))),
              inset 0 -1px 2px rgb(16 32 57 / var(--lg-shade)),
              inset 0 0 7px rgb(255 255 255 / calc(.25 * var(--lg-glint)));
}
.lg-shine {
  background: radial-gradient(ellipse 126px 92px at var(--lg-x) var(--lg-y),
              var(--lg-flash), var(--lg-reflection) 47%, transparent 96%),
              radial-gradient(ellipse 80% 120% at var(--lg-x) var(--lg-y), var(--lg-glow), transparent 80%),
              linear-gradient(var(--lg-angle), transparent 15%, var(--lg-shade-color) 40%, transparent 78%);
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
  mask-image: radial-gradient(circle closest-side, black calc(100% - var(--lg-depth)), var(--lg-veil));
}
.lg-layer[data-glass="media"][data-lens="native"]::before,
.lg-layer[data-glass="media"] .lg-projection {
  mask-image: radial-gradient(circle closest-side, transparent calc(100% - var(--lg-depth)), black);
}
.lg-layer[data-glass="media"] .lg-shine {
  background: radial-gradient(ellipse 28px 24px at var(--lg-x) var(--lg-y), #ffffff72, transparent);
}
.lg-layer[data-lit] .lg-shine, .lg-layer[data-lit] .lg-rim::before { transition-duration: .09s; }
.lg-layer[data-pressed] .lg-shine, .lg-layer[data-pressed] .lg-rim::before { transition-duration: .045s; }
</style>
