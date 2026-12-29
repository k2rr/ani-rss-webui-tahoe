// WebKit 的普通 SVG 滤镜可以处理 canvas。只投影页面已加载的指定封面，
// 不读取像素，不复制 DOM，也不把 URL 交给另一个图片元素。
type Cover = HTMLImageElement | SVGImageElement
type Surface = {
  el: HTMLElement
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  wash?: CanvasRenderingContext2D | null
}
const allowed = [
  '.spotlight .background > img.ambient', '.spotlight .background > img.key-art',
  '.poster .picture > img', '.art .cover-paint > image', '.dashboard .thumb > img',
].join(',')

function overlaps(a: DOMRect, b: DOMRect) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

// SVGImageElement 的 width/height 是画框尺寸。只取原图宽高来还原 xMidYMid slice，
// 用完即释放位图。旧封面晚到也不会覆盖新封面的尺寸。
let sizes = new WeakMap<SVGImageElement, {href: string; width: number; height: number}>()
function original(image: Cover, update: () => void) {
  if (image instanceof HTMLImageElement) {
    if (image.complete && image.naturalWidth) return {width: image.naturalWidth, height: image.naturalHeight}
    return
  }
  const href = image.getAttribute('href')
  if (!href || typeof createImageBitmap === 'undefined') return
  const cached = sizes.get(image)
  if (cached?.href === href) return cached.width ? cached : undefined
  const size = {href, width: 0, height: 0}
  sizes.set(image, size)
  createImageBitmap(image).then(bitmap => {
    size.width = bitmap.width
    size.height = bitmap.height
    bitmap.close()
    if (sizes.get(image) === size) update()
  }, () => {
    if (sizes.get(image) === size) sizes.delete(image)
  })
}

function clip(ctx: CanvasRenderingContext2D, rect: DOMRect, r = 0) {
  ctx.beginPath()
  if (r && ctx.roundRect) ctx.roundRect(rect.left, rect.top, rect.width, rect.height, r)
  else ctx.rect(rect.left, rect.top, rect.width, rect.height)
  ctx.clip()
}

function project(surface: Surface, lens: DOMRect, image: Cover, rect: DOMRect, update: () => void) {
  const holder = image.closest('.spotlight, .cover-hit, .picture, .thumb')
  if (!holder) return
  const frame = holder.getBoundingClientRect()
  if (!overlaps(frame, lens)) return
  const strip = holder.closest('.strip')?.getBoundingClientRect()
  if (strip && !overlaps(strip, lens)) return
  const style = getComputedStyle(image)
  if (style.visibility !== 'visible' || style.opacity === '0') return
  const size = original(image, update)
  if (!size) return

  const scale = Math.max(rect.width / size.width, rect.height / size.height)
  const w = size.width * scale
  const h = size.height * scale
  const [x = .5, y = .5] = style.objectPosition.split(' ').map(v => v.endsWith('%') ? parseFloat(v) / 100 : .5)
  const background = image.closest('.background')
  const alpha = Number(style.opacity) * (background ? Number(getComputedStyle(background).opacity) : 1)
  if (!alpha) return
  const {ctx} = surface
  ctx.save()
  try {
    if (strip) clip(ctx, strip)
    clip(ctx, frame, parseFloat(getComputedStyle(holder).borderTopLeftRadius))
    clip(ctx, rect)
    ctx.globalAlpha = alpha
    ctx.drawImage(image, rect.left + (rect.width - w) * x, rect.top + (rect.height - h) * y, w, h)
    return true
  } catch {
    // 替换封面时源可能刚被撤销，留空等下一次 load。
  } finally {
    ctx.restore()
  }
}

// 同一张投影生成柔化的中央景物。保留大致轮廓，所有文字仍由界面本身单独绘制。
function tint({canvas, wash}: Surface, lens: DOMRect | undefined, drawn: boolean) {
  if (!wash) return
  const dest = wash.canvas
  if (!drawn || !lens) {
    if (dest.width) dest.width = 0
    return
  }
  const w = Math.ceil(canvas.width / 4)
  const h = Math.ceil(canvas.height / 4)
  if (dest.width !== w) dest.width = w
  if (dest.height !== h) dest.height = h
  wash.globalCompositeOperation = 'copy'
  wash.imageSmoothingQuality = 'medium'
  wash.drawImage(canvas, 0, 0, w, h)
}

function prepare({el, ctx, canvas}: Surface) {
  if (!el.isConnected || el.closest('[hidden]')) return
  // 对话框已经挡住内容区。叠在上面的菜单不能越过它投影后面的封面。
  if (el.dataset.glass === 'menu' && document.querySelector('.v-dialog.v-overlay--active')) {
    if (canvas.width) canvas.width = 0
    return
  }
  const lens = el.getBoundingClientRect()
  if (!lens.width || !lens.height || lens.bottom <= 0 || lens.top >= innerHeight ||
    lens.right <= 0 || lens.left >= innerWidth || getComputedStyle(el).visibility !== 'visible') {
    if (canvas.width) canvas.width = 0
    return
  }
  // 展开动画只改变屏幕坐标。根据逻辑尺寸分配缓冲，避免每帧重新分配。
  const w = el.offsetWidth
  const h = el.offsetHeight
  const scale = Math.min(devicePixelRatio, 2, Math.sqrt(512 * 384 / (w * h)))
  const width = Math.round(w * scale)
  const height = Math.round(h * scale)
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const sx = width / lens.width
  const sy = height / lens.height
  ctx.resetTransform()
  ctx.clearRect(0, 0, width, height)
  ctx.setTransform(sx, 0, 0, sy, -lens.left * sx, -lens.top * sy)
  return lens
}

// 看板的多个按钮、底栏、弹出菜单共用可见封面集合。滚动时不再遍历整页。
function observeCovers(main: Element) {
  const surfaces = new Set<Surface>()
  const visible = new Set<Cover>()
  const moving = new Set<Element>()
  const events = new AbortController()
  const options = {capture: true, passive: true, signal: events.signal}
  let frame = 0
  function update() {
    if (!frame && !document.hidden && !events.signal.aborted) frame = requestAnimationFrame(paint)
  }
  function paint() {
    frame = 0
    if (document.hidden) return
    const active = Array.from(surfaces, surface => ({surface, lens: prepare(surface), drawn: false}))
    // 轮播时可能同时存在两代封面，维持页面的绘制顺序。
    const covers = Array.from(visible).sort((a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)
    for (const image of covers) {
      if (!main.contains(image) || !image.matches(allowed) || image.closest('[hidden], form, dialog, .v-dialog')) continue
      const rect = image.getBoundingClientRect()
      for (const item of active) {
        const {surface, lens} = item
        if (lens && overlaps(lens, rect) && project(surface, lens, image, rect, update)) item.drawn = true
      }
    }
    for (const {surface, lens, drawn} of active) tint(surface, lens, drawn)
    for (const el of moving) {
      if (!el.isConnected || !el.getAnimations?.().some(a => a.playState === 'running' &&
          a.effect?.getTiming().iterations !== Infinity)) moving.delete(el)
    }
    if (moving.size) update()
  }

  const resize = new ResizeObserver(update)
  const viewport = new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) {
      if (isIntersecting && main.contains(target)) {
        visible.add(target as Cover)
        resize.observe(target)
        if (target instanceof SVGImageElement) target.addEventListener('load', loaded, {signal: events.signal})
      } else {
        visible.delete(target as Cover)
        resize.unobserve(target)
        target.removeEventListener('load', loaded)
      }
    }
    update()
  })
  // 部分引擎只在 SVG 图像自身有监听器时分发 load。慢图到达时，重试先前失败的裁剪。
  function loaded(e: Event) {
    const image = e.target as Cover
    if (image instanceof SVGImageElement) sizes.delete(image)
    if (visible.has(image)) update()
  }
  function track(node: Node, added: boolean) {
    if (!(node instanceof Element)) return
    const list = node.matches('img, image') ? [node] : node.querySelectorAll('img, image')
    for (const image of list) {
      if (added) {
        if (!image.matches(allowed) || image.closest('form, dialog, .v-dialog')) continue
        viewport.observe(image)
      } else {
        image.removeEventListener('load', loaded)
        viewport.unobserve(image)
        resize.unobserve(image)
        if (visible.delete(image as Cover)) update()
      }
    }
  }
  track(main, true)
  const changes = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes' && (record.attributeName === 'hidden' || visible.has(record.target as Cover))) update()
      for (const node of record.removedNodes) track(node, false)
      for (const node of record.addedNodes) track(node, true)
    }
  })
  changes.observe(main, {subtree: true, childList: true, attributeFilter: ['href', 'src', 'hidden']})

  document.addEventListener('scroll', update, options)
  document.addEventListener('visibilitychange', update, options)
  // 弹窗打开时底栏隐藏，关闭后重新采样当前页面。
  document.addEventListener('transitionend', e => {
    if (e.target instanceof Element && e.target.closest('.v-dialog')) update()
  }, options)
  window.addEventListener('hashchange', update, options)
  window.addEventListener('pageshow', update, options)
  window.addEventListener('resize', update, options)
  window.visualViewport?.addEventListener('resize', update, options)
  window.visualViewport?.addEventListener('scroll', update, options)
  for (const type of ['load', 'error', 'touchmove', 'touchend', 'touchcancel']) {
    main.addEventListener(type, e => {
      if (type === 'load' && e.target instanceof SVGImageElement) return
      if (e.target instanceof Element && (visible.has(e.target as Cover) || e.target.closest('.spotlight'))) update()
    }, options)
  }
  for (const type of ['transitionrun', 'animationstart']) {
    document.addEventListener(type, e => {
      if (e.target instanceof Element &&
        e.target.matches('.spotlight :is(.background, .key-art, button), .art, .cover-hit, .picture, .v-overlay__content, .content')) {
        moving.add(e.target)
        update()
      }
    }, options)
  }

  return (surface: Surface) => {
    surfaces.add(surface)
    // bindImageLens 由光学层的 ResizeObserver 启动。同一轮不能再次观察同一深度。
    const start = requestAnimationFrame(() => resize.observe(surface.el))
    const overlay = surface.el.closest('.v-overlay__content')
    const position = new MutationObserver(update)
    if (overlay) position.observe(overlay, {attributeFilter: ['style']})
    update()
    return () => {
      cancelAnimationFrame(start)
      position.disconnect()
      resize.unobserve(surface.el)
      surfaces.delete(surface)
      surface.canvas.width = surface.canvas.height = 0
      if (surface.wash) surface.wash.canvas.width = surface.wash.canvas.height = 0
      if (surfaces.size) return
      events.abort()
      changes.disconnect()
      viewport.disconnect()
      resize.disconnect()
      cancelAnimationFrame(frame)
      sizes = new WeakMap()
      attach = undefined
    }
  }
}

let attach: ReturnType<typeof observeCovers> | undefined

export function bindImageLens(el: HTMLElement, canvas: HTMLCanvasElement, wash?: HTMLCanvasElement): () => void {
  const main = document.querySelector('.apl-shell main')
  const ctx = canvas.getContext('2d')
  if (!ctx || !main || typeof IntersectionObserver === 'undefined') return () => {}
  attach ??= observeCovers(main)
  return attach({el, canvas, ctx, wash: wash?.getContext('2d')})
}
