// node tools/acceptance/glassPerf.mjs http://127.0.0.1:18794/ [light|dark]
// 仅本机 demo。stdout 为 JSON，stderr 为摘要。耗时、帧间隔与合成器层数是观测值。
import assert from 'node:assert/strict'
import {chromium} from 'playwright'

const base = new URL(process.argv[2] || 'http://127.0.0.1:18794/')
const colorScheme = process.argv[3] || 'light'
assert.ok(['light', 'dark'].includes(colorScheme))
assert.ok(base.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(base.hostname) &&
  !base.username && !base.password && !base.search && !base.hash, '仅允许本机演示构建')
const key = 'ani-webui-tahoe-liquid-glass'
const round = x => Math.round(x * 100) / 100
const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))

// 只合成图片，所有外部网络和 API 均拦截，包括开发服务器的 HMR。
async function isolate(context) {
  await context.routeWebSocket('**/*', ws => ws.close())
  await context.route('**/*', route => {
    const req = route.request()
    const url = new URL(req.url())
    if (req.method() !== 'GET') return route.abort()
    if (req.resourceType() === 'image') {
      const hue = [...url.pathname].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 0)
      return route.fulfill({contentType: 'image/svg+xml', body:
        '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480">' +
        '<rect width="320" height="480" fill="hsl(' + hue + ',65%,55%)"/>' +
        '<path fill="white" opacity=".52" d="M0 20L320 90V280L0 420Z"/></svg>'})
    }
    if (url.origin !== base.origin || /\/api(\/|$)/i.test(url.pathname)) return route.abort()
    return route.continue()
  })
}

// 装饰层的伪元素和普通元素分开统计。挂载、在屏与合成器分配不能混用。
function inspect() {
  const filters = []
  const owners = new Set()
  for (const el of document.querySelectorAll('body,body *')) {
    for (const pseudo of ['', '::before', '::after']) {
      const style = getComputedStyle(el, pseudo || null)
      if (!style.backdropFilter || style.backdropFilter === 'none' || style.display === 'none' ||
          style.visibility !== 'visible' || style.opacity === '0' ||
          (pseudo && ['none', 'normal'].includes(style.content))) continue
      if (!el.checkVisibility({opacityProperty: true, visibilityProperty: true})) continue
      const box = el.getBoundingClientRect()
      if (!box.width || !box.height) continue
      let nested = false
      for (let a = pseudo ? el : el.parentElement; a; a = a.parentElement) {
        if (owners.has(a)) nested = true
      }
      if (!pseudo) owners.add(el)
      const host = el.closest('.lg-layer')?.parentElement || el
      filters.push({
        host: host.className, pseudo, filter: style.backdropFilter, nested,
        onScreen: box.left < innerWidth && box.right > 0 && box.top < innerHeight && box.bottom > 0,
      })
    }
  }
  const count = s => document.querySelectorAll(s).length
  return {
    filters, mounted: filters.length, visible: filters.filter(x => x.onScreen).length,
    pseudo: filters.filter(x => x.pseudo).length,
    surfaces: count('.lg-layer'), native: count('.lg-layer[data-lens=native]'),
    dormant: count('.filters:not(.pinned) > .filter-glass'),
    maps: count('filter[id^="tahoe-lens-"]'), projections: count('.lg-projection'),
    perCard: count('.shelf .lg-layer'), pinned: !!count('.filters.pinned'),
    residue: count('.rail-scenery,.apl-liquid-selection,[data-apl-flow],[data-lens],[style*="--lg-"]'),
  }
}

async function layers(page, cdp, latest, mode, budget) {
  const info = await page.evaluate(inspect)
  const reasons = await Promise.all((latest() || []).filter(l => l.drawsContent).map(async ({layerId}) => {
    const response = await cdp.send('LayerTree.compositingReasons', {layerId}).catch(() => null)
    return response?.compositingReasonIds || []
  }))
  info.compositor = reasons.length ? {
    drawing: reasons.length, backdrops: reasons.filter(r => r.includes('BackdropFilter')).length,
    masks: reasons.filter(r => r.includes('BackdropFilterMask')).length,
  } : null
  assert.ok(info.mounted <= budget && !info.filters.some(f => f.nested), JSON.stringify(info))
  assert.equal(info.perCard, 0)
  if (mode === 'off') {
    assert.deepEqual([info.surfaces, info.maps, info.projections, info.residue], [0, 0, 0, 0])
  } else {
    assert.ok(info.surfaces > 0 && info.native === info.surfaces && info.maps > 0, JSON.stringify(info))
    assert.equal(info.pseudo, info.native - info.dormant, JSON.stringify(info))
    assert.ok(info.mounted >= 2 * info.pseudo, JSON.stringify(info))
  }
  return info
}

// longtask 不依赖轮询。每一段在开始、结束时各取一次 CDP 累计值。
async function measure(page, cdp, action) {
  const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]))
  await page.evaluate(() => {
    window.slow = []
    window.monitor = new PerformanceObserver(list => window.slow.push(...list.getEntries()))
    window.monitor.observe({type: 'longtask'})
  })
  const before = await metrics()
  const extra = await action()
  const after = await metrics()
  const tasks = await page.evaluate(() => {
    const tasks = [...window.slow, ...window.monitor.takeRecords()].map(e => e.duration)
    window.monitor.disconnect()
    return tasks
  })
  const ms = name => round(1000 * (after[name] - before[name]))
  return {
    ...extra, layout: after.LayoutCount - before.LayoutCount, recalc: after.RecalcStyleCount - before.RecalcStyleCount,
    layoutMs: ms('LayoutDuration'), recalcMs: ms('RecalcStyleDuration'), scriptMs: ms('ScriptDuration'),
    taskMs: ms('TaskDuration'), wallMs: ms('Timestamp'), longTasks: tasks.length, longTaskMs: tasks,
  }
}

// 初次逐屏经过每张海报，等待真实 SVG image 的 load。热滚动沿用 perf-audit 的 8 下 4 上路线。
async function scroll(page, cdp, first) {
  const result = await measure(page, cdp, () => page.evaluate(async first => {
    const pictures = () => document.querySelectorAll('.shelf .cover-paint image[href]').length
    const initial = pictures()
    const max = document.scrollingElement.scrollHeight - innerHeight
    const down = first ? Math.ceil(max / (innerHeight * .8)) : 8
    const up = first ? 1 : 4
    const positions = []
    for (let i = 1; i <= down; i++) positions.push(Math.round(max * i / down))
    for (let i = up - 1; i >= 0; i--) positions.push(Math.round(max * i / up))
    const tick = () => new Promise(resolve => requestAnimationFrame(resolve))
    let prev = await tick()
    const intervals = []
    let peak = 0
    for (const top of positions) {
      scrollTo({top, behavior: 'instant'})
      for (let i = 0; i < 2; i++) {
        const next = await tick()
        intervals.push(next - prev)
        prev = next
      }
      peak = Math.max(peak, scrollY)
    }
    await tick()
    if (first) {
      const start = performance.now()
      while (window.loadedCovers < 113 && performance.now() - start < 5000) await tick()
    }
    return {steps: positions.length, peak, end: scrollY, initial, final: pictures(), loads: window.loadedCovers, intervals}
  }, first))
  assert.ok(result.peak > 200 && result.end === 0)
  const intervals = result.intervals.sort((a, b) => a - b)
  delete result.intervals
  result.avgFrameMs = round(intervals.reduce((a, b) => a + b) / intervals.length)
  result.p95FrameMs = round(intervals[Math.ceil(intervals.length * .95) - 1])
  return result
}

// 两个宽度都走浏览器鼠标轨迹，以便比较；手机另走真实 touchStart 和 touchCancel。
async function pointers(page, cdp, selector, mode, mobile) {
  const box = await page.locator(selector).boundingBox()
  const y = box.y + box.height / 2
  const x = box.x + box.width * .15
  const end = box.x + box.width * .85
  await page.evaluate(selector => {
    const host = document.querySelector(selector)
    const state = window.probe = {moves: 0, paints: 0}
    state.count = () => state.moves++
    host.addEventListener('pointermove', state.count)
    state.observer = new MutationObserver(records => {
      if (records.some(r => r.target.matches('.lg-layer'))) state.paints++
    })
    state.observer.observe(host, {attributes: true, attributeFilter: ['style'], subtree: true})
  }, selector)
  const result = await measure(page, cdp, async () => {
    await page.mouse.move(x, y)
    await page.mouse.move(end, y, {steps: 24})
    await frame(page)
    return page.evaluate(selector => {
      const host = document.querySelector(selector)
      const {moves, paints, count, observer} = window.probe
      observer.disconnect()
      host.removeEventListener('pointermove', count)
      return {moves, paints, lit: !!host.querySelector('.lg-layer[data-lit]')}
    }, selector)
  })
  assert.ok(result.moves > 0)
  assert.equal(result.lit, mode === 'full', JSON.stringify(result))
  assert.equal(result.paints > 0, mode === 'full', JSON.stringify(result))
  await page.mouse.move(1, 1)
  if (mobile) {
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y}]})
    result.pressed = await page.locator(selector + ' .lg-layer[data-pressed]').count()
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchCancel', touchPoints: []})
    assert.equal(result.pressed, mode === 'full' ? 1 : 0)
  }
  await page.waitForTimeout(460)
  assert.equal(await page.locator('.lg-layer:is([data-lit],[data-pressed])').count(), 0)
  return result
}

async function scenario(browser, width, mode) {
  const mobile = width === 390
  const context = await browser.newContext({
    viewport: {width, height: mobile ? 844 : 866}, isMobile: mobile, hasTouch: mobile,
    deviceScaleFactor: mobile ? 3 : 1, colorScheme, serviceWorkers: 'block',
    reducedMotion: mode === 'reduced' ? 'reduce' : 'no-preference',
  })
  try {
    await isolate(context)
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.setDefaultTimeout(10000)
    await page.addInitScript(({mode, key}) => {
      if (mode !== 'off') localStorage.setItem(key, 'true')
      window.loadedCovers = 0
      // Chromium 对无本地监听器的 SVG image 可省略 load 分发。在首个 href 绑定前直接订阅。
      const watched = new WeakSet()
      const monitor = new MutationObserver(records => {
        for (const {addedNodes} of records) for (const node of addedNodes) {
          if (!(node instanceof Element)) continue
          const images = node instanceof SVGImageElement ? [node] : node.querySelectorAll('image')
          for (const image of images) {
            if (watched.has(image) || !image.matches('.shelf .cover-paint image')) continue
            watched.add(image)
            image.addEventListener('load', () => window.loadedCovers++, {once: true})
          }
        }
        if (document.querySelectorAll('.shelf .cover-paint image').length === 113) monitor.disconnect()
      })
      monitor.observe(document, {subtree: true, childList: true})
    }, {mode, key})
    const cdp = await context.newCDPSession(page)
    await cdp.send('Performance.enable')
    let tree
    cdp.on('LayerTree.layerTreeDidChange', e => { tree = e.layers })
    const capture = (mode, budget) => layers(page, cdp, () => tree, mode, budget)
    const report = {width, mode}
    for (const route of ['subscriptions', 'settings/download']) {
      const subs = route === 'subscriptions'
      const budget = subs ? 10 : 6
      const data = report[route] = {}
      await cdp.send('LayerTree.enable')
      await page.goto(new URL('#/' + route, base).href)
      await page.locator('.demo-note').first().waitFor({state: 'attached'})
      await page.locator(subs ? '.shelf .cover-hit' : '.apl-pref-pane input').first().waitFor({state: 'attached'})
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(650)
      assert.equal(await page.evaluate(() => document.documentElement.dataset.tahoeMotion || 'off'), mode)
      if (subs) assert.equal(await page.locator('.shelf .cover-hit').count(), 113)
      data.top = await capture(mode, budget)
      await cdp.send('LayerTree.disable')
      if (subs) {
        data.cold = await scroll(page, cdp, true)
        assert.equal(data.cold.final, 113)
        assert.equal(data.cold.loads, 113)
        await page.waitForTimeout(320)
      }
      data.warm = []
      for (let pass = 0; pass < 2; pass++) {
        const sample = await scroll(page, cdp, false)
        if (subs) assert.deepEqual([sample.initial, sample.final, sample.loads], [113, 113, 113])
        data.warm.push(sample)
        await page.waitForTimeout(150)
      }
      data.pointer = await pointers(page, cdp, subs ? '.toolbar.lg-tools' : '.apl-pref-navigation', mode, mobile)
      await cdp.send('LayerTree.enable')
      await page.evaluate(() => scrollTo({top: 740, behavior: 'instant'}))
      await page.waitForTimeout(350)
      data.scrolled = await capture(mode, budget)
      if (subs) assert.equal(data.scrolled.pinned, mode !== 'off')
      await cdp.send('LayerTree.disable')
      data.idle = await measure(page, cdp, () => page.waitForTimeout(800))
      console.error(width, mode, route, JSON.stringify({
        cold: data.cold?.layout, warm: data.warm.map(x => x.layout), pointer: data.pointer.layout,
        paints: data.pointer.paints, filters: [data.top.mounted, data.scrolled.mounted, data.scrolled.visible],
        compositor: data.scrolled.compositor, idleMs: data.idle.taskMs,
        longTasks: [data.cold, ...data.warm, data.pointer, data.idle].map(x => x?.longTasks),
      }))
    }
    // 在同一文档用真实开关关闭，再回到订阅页触发 KeepAlive 恢复和吸顶。
    await page.goto(new URL('#/settings/basic', base).href)
    const toggle = page.locator('[data-pref-target=liquidGlass] input')
    await toggle.waitFor({state: 'attached'})
    assert.equal(await toggle.isChecked(), mode !== 'off')
    if (mode !== 'off') {
      await toggle.press('Space')
      await page.waitForSelector('html:not([data-tahoe-glass]):not([data-tahoe-motion])')
      assert.equal(await page.evaluate(key => localStorage.getItem(key), key), 'false')
      await page.waitForTimeout(450)
      report.closed = await capture('off', 6)
      await page.goto(new URL('#/subscriptions', base).href)
      await page.locator('.shelf .cover-hit').first().waitFor()
      await page.evaluate(() => scrollTo({top: 750, behavior: 'instant'}))
      await page.waitForTimeout(500)
      report.returned = await capture('off', 10)
      assert.equal(report.returned.pinned, false)
    }
    assert.deepEqual(errors, [])
    return report
  } finally {
    await context.close()
  }
}

const browser = await chromium.launch()
try {
  const results = []
  for (const width of [1320, 390]) {
    for (const mode of ['off', 'full', 'reduced']) results.push(await scenario(browser, width, mode))
  }
  console.log(JSON.stringify({chromium: browser.version(), colorScheme, results}, null, 2))
} finally {
  await browser.close()
}
