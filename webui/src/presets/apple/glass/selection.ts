type Box = {x: number; y: number; width: number; height: number}

// 在组内测量，忽略按下时的缩放和上层面板的进场位移。
export function selectionBox(el: HTMLElement): Box {
  return {x: el.offsetLeft, y: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight}
}

// 时间、重心位置、沿移动方向的延展、两侧向内收拢的比例。
// 前缘先向目标探出，后缘牵出液桥；到达后略微压扁，再恢复圆角。
const phases = [
  [0, 0, 0, 0],
  [.11, .055, .105, .055],
  [.23, .24, .43, .28],
  [.36, .505, .71, .58],
  [.47, .72, .53, .41],
  [.59, .91, .18, .1],
  [.72, 1, -.06, 0],
  [.87, 1, .018, 0],
  [1, 1, 0, 0],
] as const

function between(a: Box, b: Box, t: number): Box {
  const mix = (x: number, y: number) => x + (y - x) * t
  return {x: mix(a.x, b.x), y: mix(a.y, b.y), width: mix(a.width, b.width), height: mix(a.height, b.height)}
}

// 每个轮廓都用相同次序的贝塞尔段。浏览器在关键帧间插值，不需要逐帧测量 DOM。
function contour(box: Box, vertical: boolean, radius: number, stretch: number, neck: number, inset = 0) {
  const length = (vertical ? box.height : box.width) + stretch - 2 * inset
  const depth = (vertical ? box.width : box.height) - 2 * inset
  const r = Math.min(length / 2, depth / 2, radius - inset)
  const k = r * .448
  const mid = length / 2
  const pinch = neck * Math.min(depth / 2, length * .7)
  const bend = (mid - r) * .46
  const p = (u: number, v: number) => {
    u -= stretch / 2
    const x = box.x + inset + (vertical ? v : u)
    const y = box.y + inset + (vertical ? u : v)
    return Math.round(x * 100) / 100 + ' ' + Math.round(y * 100) / 100
  }
  return [
    'M', p(0, r),
    'C', p(0, k), p(k, 0), p(r, 0),
    'C', p(r + bend, 0), p(mid - bend, pinch), p(mid, pinch),
    'C', p(mid + bend, pinch), p(length - r - bend, 0), p(length - r, 0),
    'C', p(length - k, 0), p(length, k), p(length, r),
    'L', p(length, depth - r),
    'C', p(length, depth - k), p(length - k, depth), p(length - r, depth),
    'C', p(length - r - bend, depth), p(mid + bend, depth - pinch), p(mid, depth - pinch),
    'C', p(mid - bend, depth - pinch), p(r + bend, depth), p(r, depth),
    'C', p(k, depth), p(0, depth - k), p(0, depth - r), 'Z',
  ].join(' ')
}

export function selectionFlow() {
  let current: {host: HTMLElement; layer: HTMLElement; rim: HTMLElement; motion: Animation; from: Box; to: Box} | undefined
  let resize: ResizeObserver | undefined

  function cancel() {
    if (!current) return
    const {host, layer, rim} = current
    current = undefined
    resize?.disconnect()
    resize = undefined
    for (const el of [layer, rim]) el.getAnimations().forEach(a => a.cancel())
    layer.remove()
    delete host.dataset.aplFlow
  }

  function move(host: HTMLElement, from: Box, to: Box, radius: number, vertical = false) {
    if (!CSS.supports('clip-path', 'path(evenodd, "M0 0L1 1Z")') || !host.isConnected ||
        !from.width || !from.height || !to.width || !to.height ||
        Math.abs(vertical ? from.x - to.x : from.y - to.y) > 2) return cancel()

    const running = current?.host === host ? current : undefined
    const layer = running?.layer ?? document.createElement('span')
    const rim = running?.rim ?? document.createElement('span')
    // 快速反向时保留屏幕上的轮廓，重心从这一时刻接续。只在打断时读取样式。
    const {offsetWidth, offsetHeight} = host
    let start: Keyframe | undefined
    let border: Keyframe | undefined
    if (running) {
      const {backgroundPosition, backgroundSize, clipPath} = getComputedStyle(layer)
      start = {offset: 0, backgroundPosition, backgroundSize, clipPath}
      border = {...start, clipPath: getComputedStyle(rim).clipPath}
      const t = running.motion.effect?.getComputedTiming().progress ?? 1
      const end = Math.max(1, phases.findIndex(([time]) => time >= t))
      const [startTime, a] = phases[end - 1]
      const [endTime, b] = phases[end]
      from = between(running.from, running.to, a + (b - a) * (t - startTime) / (endTime - startTime))
    }
    cancel()
    const distance = Math.abs(vertical ? to.y - from.y : to.x - from.x)
    if (!running && distance < 1) return
    const frames: Keyframe[] = []
    const edges: Keyframe[] = []
    for (const [offset, progress, extension, neck] of phases) {
      if (offset === 0 && start && border) {
        frames.push(start)
        edges.push(border)
        continue
      }
      const box = between(from, to, progress)
      const length = vertical ? box.height : box.width
      const scale = Math.min(1, distance / length)
      const stretch = Math.min(distance, length * 1.12) * extension
      const outer = contour(box, vertical, radius, stretch, neck * scale)
      const inner = contour(box, vertical, radius, stretch, neck * scale, 1)
      // 高光相对选区定位，避免走到长分段的两端时填色突然变浅或变深。
      const dx = vertical ? 0 : stretch
      const dy = vertical ? stretch : 0
      const paint = {
        offset,
        backgroundPosition: `${box.x - dx / 2}px ${box.y - dy / 2}px`,
        backgroundSize: `${box.width + dx}px ${box.height + dy}px`,
      }
      frames.push({...paint, clipPath: 'path("' + outer + '")'})
      edges.push({...paint, clipPath: 'path(evenodd, "' + outer + inner + '")'})
    }
    layer.className = 'apl-liquid-selection'
    layer.setAttribute('aria-hidden', 'true')
    layer.append(rim)
    host.append(layer)
    host.dataset.aplFlow = ''
    const options = {duration: 360, fill: 'both' as const}
    const motion = layer.animate(frames, options)
    rim.animate(edges, options)
    current = {host, layer, rim, motion, from, to}
    motion.onfinish = motion.oncancel = () => { if (current?.motion === motion) cancel() }
    // 分段已有自己的尺寸观察器。侧栏收窄、底栏旋转时也要立即归位。
    if (!host.classList.contains('apl-segments')) {
      resize = new ResizeObserver(() => {
        if (current?.motion === motion && (host.offsetWidth !== offsetWidth || host.offsetHeight !== offsetHeight)) cancel()
      })
      resize.observe(host)
    }
  }

  return {move, cancel}
}
