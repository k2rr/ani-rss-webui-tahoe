// node tools/acceptance/glassSelection.mjs http://127.0.0.1:18794/ [截图目录]
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {chromium, webkit} from 'playwright'
import {contrast} from './glassPattern.mjs'

const base = new URL(process.argv[2] || 'http://127.0.0.1:18794/')
const out = process.argv[3]
assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname), '只用于本机演示构建')
if (out) await mkdir(out, {recursive: true})

async function measure(root, vertical, trigger) {
  // 在浏览器创建选区的同一轮停住动画，再用真实插值取样。
  // WebKit 在页面切换繁忙时可能在两次 Playwright 调用之间已执行完 360ms。
  await root.evaluate(host => {
    const observer = new MutationObserver(() => {
      const layer = host.querySelector(':scope > .apl-liquid-selection')
      if (!layer) return
      observer.disconnect()
      layer.getAnimations({subtree: true}).forEach(animation => animation.pause())
    })
    observer.observe(host, {childList: true})
  })
  await trigger.press('Enter')
  // 暂停并检查浏览器实际插值的两个轮廓。通过截面宽度验证中间收腰且仍连通。
  return root.locator(':scope > .apl-liquid-selection').evaluate((layer, vertical) => {
    const animations = layer.getAnimations({subtree: true})
    const ctx = document.createElement('canvas').getContext('2d')
    const sample = (phase) => {
      for (const animation of animations) {
        animation.pause()
        animation.currentTime = animation.effect.getTiming().duration * phase
      }
      const clip = getComputedStyle(layer).clipPath
      const d = clip.split('"')[1]
      if (!d) throw new Error('选区轮廓不可用 ' + JSON.stringify({phase, clip, animations: animations.length, live: layer.isConnected}))
      const path = new Path2D(d)
      const values = d.match(/-?[0-9]+(?:\.[0-9]+)?/g).map(Number)
      const span = (index) => {
        const points = values.filter((_, i) => i % 2 === index)
        const start = Math.min(...points)
        return [start, Math.max(...points) - start]
      }
      const [start, length] = span(vertical ? 1 : 0)
      const [top, height] = span(vertical ? 0 : 1)
      function section(t) {
        let n = 0
        const along = start + length * t
        for (let across = top + .5; across < top + height; across++) {
          if (vertical ? ctx.isPointInPath(path, across, along) : ctx.isPointInPath(path, along, across)) n++
        }
        return n
      }
      return {start, length, waist: section(.5), side: Math.max(section(.28), section(.72))}
    }
    const from = sample(0)
    const to = sample(.999)
    const peak = sample(.36)
    const host = layer.parentElement
    const selected = host.querySelector(':scope > :is([aria-current="page"], [aria-pressed="true"])')
    return {
      from, to, peak, count: animations.length, rim: getComputedStyle(layer.firstChild).clipPath.includes('evenodd'),
      at: vertical ? selected.offsetTop : selected.offsetLeft,
      hit: getComputedStyle(layer).pointerEvents, hidden: layer.ariaHidden,
      blur: getComputedStyle(layer).backdropFilter || getComputedStyle(layer).webkitBackdropFilter,
    }
  }, vertical)
}

function check(sample) {
  assert.equal(sample.count, 2)
  assert.equal(sample.rim, true)
  assert.ok(sample.peak.length > Math.max(sample.from.length, sample.to.length) * 1.25)
  assert.ok(sample.peak.waist > 0 && sample.peak.waist < sample.peak.side * .92)
  assert.ok(Math.abs(sample.to.start - sample.at) < .5)
  assert.equal(sample.hit, 'none')
  assert.equal(sample.hidden, 'true')
  assert.equal(sample.blur, 'none')
}

async function scenario(browser, name, width, scheme) {
  const page = await browser.newPage({
    viewport: {width, height: 866}, colorScheme: scheme, serviceWorkers: 'block',
  })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(6000)
  await page.route('**/*', r => {
    const request = r.request()
    const url = new URL(request.url())
    if (url.origin !== base.origin || url.pathname.includes('/api/') || request.method() !== 'GET') return r.abort()
    return r.continue()
  })
  await page.addInitScript(() => {
    localStorage.setItem('ani-webui-tahoe-liquid-glass', sessionStorage.getItem('test-off') ? 'false' : 'true')
  })
  const rail = width > 760
  const week = page.locator('.week')
  const nav = page.locator(rail ? '.destinations' : '.tab-bar')
  const flowing = page.locator('[data-apl-flow]')
  async function snap(root, tag) {
    if (out) await root.screenshot({path: join(out, [name, width, scheme, tag].join('-') + '.png')})
  }
  await page.goto(new URL('#/dashboard', base).href)
  await page.waitForSelector('html[data-tahoe-motion="full"] .week[data-apl-thumb]')
  await page.locator('.demo-note').first().waitFor({state: 'attached'})
  const dayRatio = await contrast(week.locator('button[aria-pressed="true"]'))
  const navRatio = await contrast(nav.locator('a.current'))
  assert.ok(Math.min(dayRatio, navRatio) >= 4.5, JSON.stringify({name, width, scheme, dayRatio, navRatio}))
  const first = await week.evaluate(w => [...w.children].findIndex(el => el.ariaPressed === 'true'))
  const next = first === 6 ? 5 : first + 1
  const target = week.locator('button').nth(next)
  const day = await measure(week, false, target)
  check(day)
  assert.ok(await target.evaluate(el => el === document.activeElement && el.ariaPressed === 'true'))
  await snap(week, 'week')

  // 从停在最窄处的液桥反向，观察新动画的第一帧是否沿用原来的形状。
  const continuity = await week.evaluate(async (el, first) => {
    const layer = el.querySelector('.apl-liquid-selection')
    const before = getComputedStyle(layer).clipPath
    el.querySelectorAll('button')[first].click()
    await Promise.resolve()
    await Promise.resolve()
    const current = el.querySelector('.apl-liquid-selection')
    if (!current) return false
    for (const animation of current.getAnimations({subtree: true})) animation.currentTime = 0
    return getComputedStyle(current).clipPath === before
  }, first)
  assert.equal(continuity, true)
  await flowing.waitFor({state: 'detached'})
  const navigation = await measure(nav, rail, nav.locator('a').nth(1))
  check(navigation)
  await snap(nav, 'navigation')
  await page.emulateMedia({reducedMotion: 'reduce'})
  await flowing.waitFor({state: 'detached'})
  await page.waitForSelector('html[data-tahoe-motion="reduced"]')
  await nav.locator('a').nth(3).press('Enter')
  const levels = page.locator('.apl-segments[aria-label^="日志"]')
  const buttons = levels.locator('button')
  await buttons.nth(1).click()
  assert.equal(await flowing.count(), 0)
  await page.emulateMedia({reducedMotion: 'no-preference'})
  await page.waitForSelector('html[data-tahoe-motion="full"]')
  await buttons.nth(2).click()
  assert.equal(await levels.locator('button[aria-pressed="true"]').count(), 2)
  assert.equal(await levels.getAttribute('data-apl-thumb'), null)
  assert.equal(await flowing.count(), 0)
  await snap(levels, 'multi')
  await buttons.nth(0).click()
  assert.equal(await levels.getAttribute('data-apl-thumb'), 'still')
  // 窗口临时改变宽度或侧栏折叠时终止旧坐标系中的动画。
  await measure(nav, rail, nav.locator('a').nth(0))
  if (rail) await page.locator('.collapse').click()
  else await page.setViewportSize({width: width + 32, height: 766})
  await flowing.waitFor({state: 'detached'})
  await nav.locator('.nav-selection').waitFor()
  await nav.locator('a').nth(3).press('Enter')
  await levels.waitFor()
  await page.emulateMedia({contrast: 'more'})
  await page.waitForSelector('html[data-tahoe-glass="solid"]')
  await buttons.nth(2).click()
  assert.equal(await flowing.count(), 0)
  await page.evaluate(() => sessionStorage.setItem('test-off', '1'))
  await page.emulateMedia({contrast: 'no-preference'})
  await page.reload()
  await page.waitForSelector('html:not([data-tahoe-glass]) .apl-segments[data-apl-thumb]')
  await buttons.nth(3).click()
  assert.equal(await flowing.count(), 0)
  assert.match(await levels.evaluate(el => getComputedStyle(el, '::before').transitionProperty), /transform/)
  assert.deepEqual(errors, [])
  await page.close()
  return {name, width, scheme, day, navigation, continuity, dayRatio, navRatio}
}

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch()
  try {
    for (const width of [1320, 820, 390, 320]) {
      const dark = width === 820 || width === 390
      console.log(JSON.stringify(await scenario(browser, engine.name(), width, dark ? 'dark' : 'light')))
    }
  } finally {
    await browser.close()
  }
}
