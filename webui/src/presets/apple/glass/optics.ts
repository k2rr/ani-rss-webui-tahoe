type Optics = {radius: number; rim: number; depth: number; backdropOnly?: boolean}
type Mode = 'native' | 'image' | 'plain'
type Lens = {key: string; svg: SVGSVGElement; url: string; users: number}

const ns = 'http://www.w3.org/2000/svg'
const maxPixels = 384 * 384
const lenses = new Map<string, Lens>()
let serial = 0

// 圆弧倒角。沿视线入射，局部法线与视线夹角为 a，sin(a) 随距外缘的距离线性减小。
// 用折射角 b 和截面高度 cos(a) 求横向路程。统一归一化后由 depth 指定最大偏移。
const profile = Float32Array.from({length: 257}, (_, i) => {
  const s = 1 - i / 256
  const a = Math.asin(s)
  const b = Math.asin(s / 1.48)
  return Math.cos(a) * Math.tan(a - b)
})
const peak = Math.max(...profile)

// 浅凸面让整个背景向光轴取样。u(1-u²) 在光轴和边缘归零，峰值约为 0.385。
// 长条的横向位移设上限，避免侧栏或横屏工具栏像放大镜一样拉长海报。
function curvature(size: number, depth: number, samples: number) {
  const strength = 2.598 * Math.min(.46, size * .032 / depth) * 127
  return Float32Array.from({length: samples}, (_, i) => {
    const u = 1 - 2 * (i + .5) / samples
    return u * (1 - u * u) * strength
  })
}

function drawMap(width: number, height: number, radius: number, rim: number, depth: number) {
  // 与设备像素比无关。小控件适当超采样，长面板限制边长和总像素。
  const scale = Math.min(1.5, 1280 / Math.max(width, height), Math.sqrt(maxPixels / (width * height)))
  const canvas = document.createElement('canvas')
  const w = canvas.width = Math.max(1, Math.floor(width * scale))
  const h = canvas.height = Math.max(1, Math.floor(height * scale))
  const context = canvas.getContext('2d')
  if (!context) return
  const pixels = context.createImageData(w, h)
  const data = pixels.data
  const xCurve = curvature(width, depth, w)
  const yCurve = curvature(height, depth, h)
  for (let y = 0; y < h; y++) {
    const py = (y + .5) * height / h
    const top = Math.min(py, height - py)
    const dy = Math.max(0, radius - top)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      data[i] = data[i + 1] = 128
      data[i + 3] = 255
      const px = (x + .5) * width / w
      const left = Math.min(px, width - px)
      // 取到内矩形最近点的方向，直边处垂直于边，圆角处指向圆心。
      const dx = Math.max(0, radius - left)
      const length = Math.sqrt(dx * dx + dy * dy)
      const distance = length ? radius - length : Math.min(left, top)
      if (distance <= 0) continue
      const t = Math.min(1, distance / rim)
      const body = t * t * (3 - 2 * t)
      const offset = profile[Math.round(256 * t)] * 127 / peak
      const nx = length ? dx / length : Number(left < top)
      const ny = length ? dy / length : Number(top <= left)
      data[i] += (px < width / 2 ? 1 : -1) * nx * offset + xCurve[x] * body
      data[i + 1] += (py < height / 2 ? 1 : -1) * ny * offset + yCurve[y] * body
    }
  }
  context.putImageData(pixels, 0, 0)
  return canvas.toDataURL()
}

function acquire(width: number, height: number, options: Optics) {
  const half = Math.min(width, height) / 2
  const radius = Math.min(options.radius, half)
  const rim = Math.min(options.rim, half)
  const depth = Math.min(options.depth, half)
  const key = [width, height, radius, rim, depth].join(':')
  const cached = lenses.get(key)
  if (cached) {
    cached.users++
    return cached
  }
  const map = drawMap(width, height, radius, rim, depth)
  if (!map || map === 'data:,') return
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('aria-hidden', 'true')
  svg.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;pointer-events:none'
  const filter = document.createElementNS(ns, 'filter')
  filter.id = 'tahoe-lens-' + ++serial
  filter.setAttribute('color-interpolation-filters', 'sRGB')
  filter.setAttribute('x', '0')
  filter.setAttribute('y', '0')
  filter.setAttribute('width', '100%')
  filter.setAttribute('height', '100%')
  const image = document.createElementNS(ns, 'feImage')
  // 沿用滤镜区域。显式百分比在 Chromium 的背景滤镜中会相对视口缩放。
  image.setAttribute('preserveAspectRatio', 'none')
  image.setAttribute('href', map)
  image.setAttribute('result', 'lens')
  const warp = document.createElementNS(ns, 'feDisplacementMap')
  warp.setAttribute('in', 'SourceGraphic')
  warp.setAttribute('in2', 'lens')
  warp.setAttribute('xChannelSelector', 'R')
  warp.setAttribute('yChannelSelector', 'G')
  warp.setAttribute('scale', String(depth * 2))
  filter.append(image, warp)
  svg.append(filter)
  document.body.append(svg)
  // 只引用本页片段，避免把反代路径、查询参数或当前路由写进资源地址。
  const lens = {key, svg, url: `url("#${filter.id}")`, users: 1}
  lenses.set(key, lens)
  return lens
}

function release(lens?: Lens) {
  if (!lens || --lens.users > 0) return
  lens.svg.remove()
  lenses.delete(lens.key)
}

/** el 是无文字的采样层。由外层决定原生背景滤镜或指定图像的合成方式。 */
export function mountLens(el: HTMLElement, options: Optics, onMode?: (mode: Mode) => void): () => void {
  let current: Lens | undefined
  let pending = 0
  let observer: ResizeObserver | undefined
  // WebKit 能解析 backdrop-filter 的 url()，但不会对背景应用位移。
  const native = /(?:Chrome|Chromium|EdgA?)\//.test(navigator.userAgent) &&
    CSS.supports('backdrop-filter', 'url(#lens)')

  function apply(next?: Lens) {
    if (native && next) el.style.setProperty('--lg-refraction', next.url)
    else el.style.removeProperty('--lg-refraction')
    if (next) el.style.setProperty('--lg-image-filter', next.url)
    else el.style.removeProperty('--lg-image-filter')
    const mode = next ? native ? 'native' : 'image' : 'plain'
    const changed = el.dataset.lens !== mode
    el.dataset.lens = mode
    release(current)
    current = next
    if (changed) onMode?.(mode)
  }

  apply()
  if ((native || !options.backdropOnly) && typeof ResizeObserver !== 'undefined' && typeof SVGFEDisplacementMapElement !== 'undefined' &&
    CSS.supports('filter', 'url(#lens)') && [options.radius, options.rim, options.depth].every(Number.isFinite) &&
    options.radius >= 0 && options.rim > 0 && options.depth > 0) {
    observer = new ResizeObserver(([entry]) => {
      const box = entry.borderBoxSize?.[0]
      const width = Math.round(box?.inlineSize ?? entry.contentRect.width)
      const height = Math.round(box?.blockSize ?? entry.contentRect.height)
      window.clearTimeout(pending)
      if (!width || !height) return apply()
      function update() {
        try {
          apply(acquire(width, height, options))
        } catch {
          // 限制 Canvas 读取的浏览器继续使用基础材质。
          apply()
        }
      }
      // 初次绘制随布局完成。侧栏展开、窗口拖动期间先拉伸已有贴图，稳定后重算。
      if (current) pending = window.setTimeout(update, 90)
      else update()
    })
    observer.observe(el, {box: 'border-box'})
  }
  return () => {
    observer?.disconnect()
    window.clearTimeout(pending)
    apply()
    delete el.dataset.lens
  }
}
