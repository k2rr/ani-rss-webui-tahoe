import {onBeforeUnmount, watch, type Ref, type TransitionProps} from 'vue'

function smooth(t: number) {
  t = Math.max(0, Math.min(1, t))
  return t * t * (3 - 2 * t)
}

// 在菜单的局部坐标系中，让头像始终处于上方。图形的两侧从头像圆弧收进颈部，
// 然后顺着菜单圆角摊开。分离时颈部先变细，两端再各自缩回。
function bridge(group: SVGGElement, x: number, gap: number, w: number, r: number, t: number) {
  const pinch = smooth((t - .16) / .49)
  const neck = (1 - pinch) * 12
  const end = 13 - 6 * pinch
  const y = Math.sqrt(18 * 18 - end * end) - gap
  const left = Math.max(1, x - 16 + pinch * 6)
  const right = Math.min(w - 1, x + 16 - pinch * 6)
  const edge = (d: number) => 2 + r - Math.sqrt(r * r - Math.max(0, r - d) ** 2)
  const waist = y * .5
  const a = `${x + end} ${y}`
  const b = `${left} ${edge(left)}`
  const sideR = `Q${x + neck} ${y * .75} ${x + neck} ${waist} Q${x + neck} -1 ${right} ${edge(w - right)}`
  const sideL = `Q${x - neck} -1 ${x - neck} ${waist} Q${x - neck} ${y * .75} ${x - end} ${y}`
  // 描边只沿外露的两侧走，避免在液桥和菜单之间留下接缝。
  group.firstElementChild?.setAttribute('d', `M${x - end} ${y} A18 18 0 0 0 ${a} ${sideR} Q${x} 0 ${b} ${sideL}Z`)
  group.lastElementChild?.setAttribute('d', `M${a} ${sideR} M${b} ${sideL}`)
  group.style.opacity = String(1 - smooth((t - .46) / .19))
}

export function useMenuFlow(animated: Readonly<Ref<boolean>>, activator: () => HTMLElement | undefined): TransitionProps {
  let progress: number | undefined
  let stop: ((finish: boolean) => void) | undefined
  const finish = () => stop?.(true)
  const interrupt = () => stop?.(false)
  watch(animated, finish, {flush: 'sync'})
  onBeforeUnmount(interrupt)

  function run(el: Element, done: () => void, opening: boolean) {
    const button = activator()
    const panel = el.querySelector<HTMLElement>('.apl-account-menu')
    const link = el.querySelector<SVGGElement>('.account-bridge g')
    if (!animated.value || !button || !(el instanceof HTMLElement) || !panel || !link) {
      progress = undefined
      return done()
    }
    const start = progress ?? (opening ? 0 : 1)
    if (!opening && start === 0) {
      progress = undefined
      return done()
    }
    progress = start
    let frame: number
    stop = complete => {
      stop = undefined
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', finish)
      delete el.dataset.flowing
      el.style.removeProperty('transform')
      el.style.removeProperty('border-radius')
      el.style.removeProperty('opacity')
      panel.style.removeProperty('opacity')
      panel.style.removeProperty('pointer-events')
      if (complete) {
        progress = undefined
        done()
      }
    }
    window.addEventListener('resize', finish)
    // 保留焦点和键盘操作，等 Vuetify 完成传送、翻转和视口内定位后只读一次几何。
    if (opening && !start) {
      el.style.opacity = '0'
      panel.style.pointerEvents = 'none'
    }
    frame = requestAnimationFrame(now => {
      const a = button.getBoundingClientRect()
      const b = el.getBoundingClientRect()
      const cx = a.left + a.width / 2 - b.left
      const cy = a.top + a.height / 2 - b.top
      const above = cy > b.height / 2
      const gap = above ? cy - b.height : -cy
      if (!a.width || b.height < 40 || cx < 15 || cx > b.width - 15 || gap < 20 || gap > 48) return finish()
      el.dataset.flowing = ''
      const draw = (time: number) => {
        const t = start + (time - now) / (opening ? 285 : -205)
        if (opening ? t >= 1 : t <= 0) return finish()
        progress = t
        // 横向先舒展，纵向随后跟上。短暂的圆泡逐渐收成同心圆角。
        const dx = (1 - t) ** 3
        const dy = (1 - t) ** 2.4
        const w = b.width + (36 - b.width) * dx
        const h = b.height + (36 - b.height) * dy
        const left = (cx - 18) * dx
        // 圆泡与头像同心起步，稍微越过静止位置，将连接处拉细后才回落。
        const offset = -(gap + 18) * (1 - smooth(t / .23)) + 5 * Math.sin(Math.PI * smooth((t - .2) / .54))
        const top = above ? b.height - h - offset : offset
        const r = Math.min(w / 2, h / 2, 18 + 14 * Math.sin(t * Math.PI))
        const sx = w / b.width, sy = h / b.height
        el.style.transform = `translate(${left}px,${top}px) scale(${sx},${sy})`
        el.style.borderRadius = `${r / sx}px / ${r / sy}px`
        el.style.opacity = String(.18 + .82 * smooth(t / .16))
        panel.style.opacity = String(smooth((t - .17) / .43))
        // 不让尚未显现的退出登录等行接收第二次点按。键盘焦点仍可移动。
        panel.style.pointerEvents = t < .6 ? 'none' : ''
        if (t < .65 && gap + offset > 14) {
          link.setAttribute('transform', `translate(0 ${above ? b.height : 0}) scale(${1 / sx} ${(above ? -1 : 1) / sy})`)
          bridge(link, cx - left, gap + offset, w, r, t)
        } else link.style.opacity = '0'
        frame = requestAnimationFrame(draw)
      }
      draw(now)
    })
  }

  return {
    css: false,
    onEnter: (el, done) => run(el, done, true),
    onLeave: (el, done) => run(el, done, false),
    onEnterCancelled: interrupt,
    onLeaveCancelled: interrupt,
  }
}
