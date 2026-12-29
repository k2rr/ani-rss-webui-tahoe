// 装饰层只接收光线坐标。键盘、滚动、链接和指针捕获均由原控件处理。
export function bindLight(host: HTMLElement, layer: HTMLElement) {
  const controller = new AbortController()
  const options = {passive: true, signal: controller.signal}
  let frame = 0
  let pointer: number | undefined
  let key: string | undefined
  let x = 0
  let y = 0
  let touch = false
  let spring: Animation | undefined
  let held = false

  function paint() {
    frame = 0
    const rect = host.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const fx = Math.max(0, Math.min(1, (x - rect.left) / rect.width))
    const fy = Math.max(0, Math.min(1, (y - rect.top) / rect.height))
    const angle = Math.round(Math.atan2(fy - .5, fx - .5) * 180 / Math.PI - 90)
    layer.style.setProperty('--lg-x', (fx * 100).toFixed(1) + '%')
    layer.style.setProperty('--lg-y', (fy * 100).toFixed(1) + '%')
    layer.style.setProperty('--lg-angle', angle + 'deg')
    layer.style.setProperty('--lg-power', held ? (touch ? '1' : '.84') : '.48')
    layer.setAttribute('data-lit', '')
  }

  function move(e: PointerEvent) {
    if (!e.isPrimary || key || (e.pointerType === 'touch' && pointer === undefined)) return
    x = e.clientX
    y = e.clientY
    if (!frame) frame = requestAnimationFrame(paint)
  }

  function press() {
    held = true
    layer.setAttribute('data-pressed', '')
    cancelAnimationFrame(frame)
    paint()
    // 只压缩玻璃，不移动文字或改变点击范围。宽面板只提供局部受光。
    if (!host.matches('.lg-media, .lg-tools, .tab-bar') || !layer.animate) return
    spring?.cancel()
    const dx = Math.min(.065, 2.6 / Math.max(1, host.offsetWidth))
    const hinge = .18
    const scale = (t: number) => 'scale(' + (1 - t * dx) + ',' + (1 - t * .065) + ')'
    const animation = layer.animate([
      {transform: scale(0), offset: 0, easing: 'ease-out'},
      {transform: scale(1), offset: hinge, easing: 'cubic-bezier(.23,.68,.25,1)'},
      {transform: scale(-.33), offset: .54, easing: 'ease-in-out'},
      {transform: scale(.08), offset: .78, easing: 'ease-out'},
      {transform: scale(0), offset: 1},
    ], {duration: 360})
    spring = animation
    animation.onfinish = () => { if (spring === animation) spring = undefined }
    // 长按停在最深点，轻点也能完整走过压缩段。单次定时器不会维持空闲动画。
    const pause = window.setTimeout(() => {
      if (held && spring === animation) {
        animation.pause()
        animation.currentTime = 360 * hinge
      }
    }, 360 * hinge)
    animation.oncancel = () => window.clearTimeout(pause)
  }
  function release() {
    held = false
    key = undefined
    pointer = undefined
    layer.removeAttribute('data-pressed')
    if (spring?.playState === 'paused') spring.play()
  }
  function leave() {
    release()
    cancelAnimationFrame(frame)
    frame = 0
    layer.style.removeProperty('--lg-power')
    layer.removeAttribute('data-lit')
  }
  function down(e: PointerEvent) {
    if (e.button !== 0 || !e.isPrimary || (e.target as Element).closest(':disabled, [aria-disabled=true]')) return
    pointer = e.pointerId
    touch = e.pointerType === 'touch'
    x = e.clientX
    y = e.clientY
    press()
  }
  function up(e: PointerEvent) {
    if (pointer !== e.pointerId) return
    if (touch || e.type === 'pointercancel') return leave()
    release()
    move(e)
  }
  function keyboard(e: KeyboardEvent) {
    if (e.type === 'keyup') {
      if (e.key === key) leave()
      return
    }
    if (e.repeat || held || !['Enter', ' '].includes(e.key) || e.isComposing ||
      e.metaKey || e.altKey || e.ctrlKey || !(e.target instanceof Element)) return
    const button = e.target.closest('button:enabled, a[href], [role^=menuitem]')
    if (!button || button.matches('[aria-disabled=true]')) return
    key = e.key
    touch = false
    const rect = button.getBoundingClientRect()
    x = rect.left + rect.width / 2
    y = rect.top + rect.height / 2
    press()
  }

  host.addEventListener('pointerenter', move, options)
  host.addEventListener('pointermove', move, options)
  host.addEventListener('pointerdown', down, options)
  host.addEventListener('pointerleave', e => { if (e.isPrimary && !key) leave() }, options)
  host.addEventListener('pointercancel', up, options)
  host.addEventListener('pointerup', up, options)
  host.addEventListener('keydown', keyboard, options)
  host.addEventListener('keyup', keyboard, options)
  host.addEventListener('focusout', () => { if (key) leave() }, options)
  window.addEventListener('blur', leave, options)
  return () => {
    controller.abort()
    spring?.cancel()
    spring = undefined
    leave()
    for (const name of ['--lg-x', '--lg-y', '--lg-angle']) layer.style.removeProperty(name)
  }
}
