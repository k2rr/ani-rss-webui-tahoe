// node tools/acceptance/glass.mjs http://127.0.0.1:18794/ [chromium-webkit|edge] [swap]
// 开关、材料、辅助偏好和浮动栏的组合验证。只对回环演示版操作，所有 API 和外部请求均被拦截。
import assert from 'node:assert/strict'
import {chromium, webkit} from 'playwright'
import {contrast, displacement, stripes} from './glassPattern.mjs'

const base = new URL(process.argv[2] || 'http://127.0.0.1:18794/')
assert.ok(base.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(base.hostname))
const edge = process.argv[3] === 'edge'
const pref = 'ani-webui-tahoe-liquid-glass'
const layers = '.lg-layer, .lg-projection, .rail-scenery, .apl-liquid-selection, [data-apl-flow], filter[id^="tahoe-lens-"]'
const focused = el => document.activeElement === el
const waitPaint = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
async function closePopover(page) {
  // Vuetify 用下一轮任务登记顶层菜单。仅等两次绘制在后台窗口里仍可能早于登记。
  const popup = page.locator('.v-menu.v-overlay--active > .lg-popover')
  await popup.evaluate(async el => {
    await new Promise(done => setTimeout(done, 0))
    await Promise.all(el.getAnimations().map(motion => motion.finished))
  })
  await page.keyboard.press('Escape')
  await page.locator('.lg-popover').waitFor({state: 'hidden'})
}
const scroll = async (page, top) => {
  await page.evaluate(top => scrollTo({top, behavior: 'instant'}), top)
  await waitPaint(page)
}
async function run(browser, engine, width) {
  const mobile = width <= 760
  const viewport = {width, height: mobile ? 844 : 866}
  const colorScheme = (process.argv[4] === 'swap') !== mobile ? 'dark' : 'light'
  const context = await browser.newContext({
    viewport, hasTouch: mobile, isMobile: mobile, locale: 'zh-CN', colorScheme,
    reducedMotion: 'no-preference', serviceWorkers: 'block', deviceScaleFactor: mobile ? 2 : 1,
  })
  const errors = []
  const writes = []
  const checks = []
  const pattern = Buffer.from(stripes(160, 0).split(',')[1], 'base64')
  await context.route('**/*', route => {
    const r = route.request()
    const u = new URL(r.url())
    if (r.method() !== 'GET') writes.push([r.method(), u.pathname])
    if (r.method() !== 'GET' || u.pathname.includes('/api/')) return route.abort()
    if (r.resourceType() === 'image' && u.origin !== base.origin)
      return route.fulfill({contentType: 'image/png', body: pattern})
    return u.origin === base.origin ? route.continue() : route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  page.on('pageerror', e => errors.push(e.message))
  const switcher = page.getByRole('switch', {name: '动态玻璃'})
  const visibleMode = value => page.waitForSelector(value ? 'html[data-tahoe-glass="' + value + '"]' :
    'html:not([data-tahoe-glass]):not([data-tahoe-motion])', {state: 'attached'})
  // 根节点状态和文字样式都要就绪。只读取 data-tahoe-motion 不能区分减少动态和实色显示。
  async function checkDescription(mode, motion, description) {
    await page.waitForSelector('html[data-tahoe-glass="' + mode + '"][data-tahoe-motion="' + motion + '"]')
    const caption = page.locator('.glass-description')
    await caption.locator('.glass-' + description).waitFor({state: 'visible'})
    await waitPaint(page)
    assert.deepEqual(await caption.locator('span:visible').evaluateAll(items => items.map(item => item.className)),
      ['glass-' + description])
  }
  const visit = async (path, ready) => {
    await page.goto(new URL('#/' + path, base).href)
    await page.locator('.demo-note').first().waitFor({state: 'attached'})
    await page.locator(ready).first().waitFor({state: 'visible'})
    await waitPaint(page)
  }
  async function clear() {
    await visibleMode()
    await page.waitForFunction(selector => !document.querySelector(selector), layers)
    assert.equal(await page.locator('[style*="--lg-"], [data-lens], [data-lit], [data-pressed]').count(), 0)
  }
  async function selectTheme(id) {
    await page.locator('[data-pref-target=theme] button.choose').click()
    const theme = page.locator('.choices input[value="' + id + '"]')
    await theme.locator('..').click()
    await page.getByRole('button', {name: '应用', exact: true}).click()
    await page.waitForSelector('html[data-ani-theme="' + id + '"]')
    await page.locator('.v-dialog.v-overlay--active').waitFor({state: 'hidden'})
  }
  try {
    await visit('settings', '.apl-pref-search input')
    await clear()
    const search = page.getByRole('searchbox', {name: '搜索设置'})
    for (const phrase of ['Liquid Glass', 'liquid-glass', '液态玻璃', '动态玻璃']) {
      await search.fill(phrase)
      await page.locator('.apl-pref-link', {hasText: '动态玻璃'}).waitFor()
    }
    await search.press('ArrowDown')
    await page.keyboard.press('Enter')
    await switcher.waitFor({state: 'attached'})
    await page.waitForFunction(() => document.activeElement?.matches('[data-pref-target=liquidGlass] input'))
    assert.equal(await switcher.isChecked(), false)
    assert.equal(await page.evaluate(k => localStorage.getItem(k), pref), null)
    await switcher.press('Space')
    await visibleMode('on')
    assert.equal(await switcher.evaluate(focused), true)
    assert.equal(await page.evaluate(k => localStorage.getItem(k), pref), 'true')
    assert.equal(await page.locator('.apl-pref-dirty').count(), 0)
    assert.equal(await page.getByRole('button', {name: '保存全部服务器设置'}).isDisabled(), true)
    await page.reload()
    await visibleMode('on')
    await switcher.waitFor({state: 'attached'})
    assert.equal(await switcher.isChecked(), true)
    const thumb = page.locator('[data-pref-target=liquidGlass] .v-switch__thumb')
    await thumb.scrollIntoViewIfNeeded()
    await page.waitForTimeout(330)
    const knob = await thumb.boundingBox()
    await page.mouse.move(knob.x + 12, knob.y + 12)
    await page.mouse.down()
    await page.waitForTimeout(185)
    assert.ok((await thumb.boundingBox()).width > knob.width + 4)
    await page.mouse.move(3, 3)
    await page.mouse.up()
    await page.waitForTimeout(340)
    assert.equal((await thumb.boundingBox()).width, knob.width)
    assert.ok(await switcher.isChecked())
    checks.push('开关按住伸展、移出释放不误切换')
    checks.push('搜索、键盘、默认关闭、本机持久化')
    await page.locator('[data-pref-target=liquidGlass] label').click()
    await clear()
    await selectTheme('liquid-glass')
    await clear()
    await switcher.press('Space')
    await visibleMode('on')
    assert.equal(await page.evaluate(() => localStorage.getItem('ani-webui-theme-id')), 'liquid-glass')
    await selectTheme('apple')
    for (const [label, mode] of [['浅色', 'light'], ['深色', 'dark'], ['跟随系统', colorScheme]]) {
      await page.locator('.display-modes button', {hasText: label}).click()
      await page.waitForSelector('html[data-ani-mode="' + mode + '"][data-tahoe-glass=on]')
    }
    checks.push('旧皮肤独立、深浅与系统外观')
    await page.emulateMedia({reducedMotion: 'reduce'})
    await checkDescription('on', 'reduced', 'still')
    await page.locator('.apl-pref-navigation').hover()
    assert.equal(await page.locator('.lg-layer[data-lit]').count(), 0)
    await page.emulateMedia({reducedMotion: 'no-preference', contrast: 'more'})
    await checkDescription('solid', 'reduced', 'solid')
    assert.equal(await page.locator(layers).count(), 0)
    await page.emulateMedia({contrast: 'no-preference'})
    await checkDescription('on', 'full', 'regular')
    if (engine === 'chromium') {
      const media = await context.newCDPSession(page)
      await media.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-transparency', value: 'reduce'}]})
      await visibleMode('solid')
      assert.equal(await page.locator(layers).count(), 0)
      await media.send('Emulation.setEmulatedMedia', {features: []})
      await visibleMode('on')
      await media.detach()
      checks.push('系统减少透明度、恢复玻璃')
      await page.emulateMedia({forcedColors: 'active'})
      await visibleMode('solid')
      assert.equal(await page.locator(layers).count(), 0)
      await page.emulateMedia({forcedColors: 'none'})
      await visibleMode('on')
    }
    checks.push('减少动态、增强对比度、实色回退')
    await visit('dashboard', '.spotlight .lg-media')
    const media = page.locator('.spotlight .lg-media[aria-label="下一部"]')
    const light = media.locator('.lg-layer')
    await light.waitFor()
    const initial = await media.boundingBox()
    const x = initial.x + initial.width / 2, y = initial.y + initial.height / 2
    await page.mouse.move(x - 9, y)
    await waitPaint(page)
    const origin = await light.evaluate(el => [el.style.getPropertyValue('--lg-x'), el.style.getPropertyValue('--lg-angle')])
    await page.mouse.move(x + 9, y)
    await waitPaint(page)
    const end = await light.evaluate(el => [el.style.getPropertyValue('--lg-x'), el.style.getPropertyValue('--lg-angle')])
    assert.ok(parseFloat(origin[0]) < 50 && parseFloat(end[0]) > 50 && origin[1] !== end[1])
    await page.mouse.down()
    await page.waitForTimeout(123)
    assert.ok(await light.evaluate(el => el.hasAttribute('data-pressed') && el.getAnimations().some(a => a.playState === 'paused')))
    const pressed = await light.boundingBox()
    assert.ok(pressed.width < initial.width && pressed.height < initial.height)
    assert.deepEqual(await media.boundingBox(), initial)
    await page.mouse.move(5, 5)
    await page.mouse.up()
    await page.waitForTimeout(430)
    assert.equal(await light.evaluate(el => el.hasAttribute('data-pressed') || el.hasAttribute('data-lit') || el.getAnimations().length > 0), false)
    assert.equal(await light.locator('.lg-rim').evaluate(el => getComputedStyle(el, '::before').opacity), '0')
    const touch = {isPrimary: true, pointerType: 'touch', pointerId: 9, clientX: x, clientY: y, bubbles: true}
    await media.dispatchEvent('pointerdown', touch)
    assert.ok(await light.evaluate(el => el.hasAttribute('data-pressed')))
    await media.dispatchEvent('pointercancel', touch)
    assert.equal(await light.evaluate(el => el.hasAttribute('data-pressed') || el.hasAttribute('data-lit')), false)
    await media.focus()
    await page.keyboard.down('Space')
    assert.ok(await light.evaluate(el => el.hasAttribute('data-pressed')))
    await page.keyboard.up('Space')
    await page.waitForTimeout(450)
    assert.equal(await light.evaluate(el => el.hasAttribute('data-pressed')), false)
    assert.ok(await media.evaluate(focused))
    checks.push('跟手高光、长按、出界回弹、取消触摸、键盘')

    // 先设置安全区再首次进入订阅，避免 resize 掩盖初次定位错误。
    const safe = mobile && engine === 'chromium'
    if (safe) {
      const cdp = await context.newCDPSession(page)
      await cdp.send('Emulation.setSafeAreaInsetsOverride', {insets: {top: 47, topMax: 47}})
    }
    await visit('subscriptions', '.filters.can-pin')
    const filter = page.locator('.library .filters')
    await scroll(page, 650)
    await filter.locator('.lg-layer:visible').waitFor()
    await page.waitForSelector('.filters.pinned')
    const geometry = await filter.evaluate(el => {
      const a = el.getBoundingClientRect(), b = el.querySelector('.lg-layer').getBoundingClientRect()
      return [a.top, a.height, b.top, b.height]
    })
    assert.ok(Math.abs(geometry[0] - (safe ? 47 : 8)) < 1, JSON.stringify(geometry))
    assert.deepEqual(geometry.slice(0, 2), geometry.slice(2))
    const coverY = await page.locator('.shelf .cover-hit').first().evaluate(el => {
      const rect = el.getBoundingClientRect()
      return Math.round(scrollY + rect.top + rect.height * .45)
    })
    await scroll(page, coverY - geometry[0])
    if (engine === 'webkit') await filter.locator('.lg-wash:not([width="0"])').waitFor()
    await page.waitForTimeout(325)
    const pixels = await displacement(page, filter)
    assert.ok(pixels.edge > 20 && pixels.centerMean > 1 && pixels.edgeMean > pixels.centerMean &&
      pixels.centerPeak < pixels.edgePeak, JSON.stringify({engine, width, pixels}))
    checks.push('页面实测整面折射、倒角更强、文字区稳定')
    const status = page.locator('.statuses button').nth(1)
    await status.evaluate(el => el.focus({preventScroll: true}))
    await page.emulateMedia({contrast: 'more'})
    await visibleMode('solid')
    await page.waitForFunction(() => {
      const el = document.activeElement
      if (!el?.closest('.statuses')) return false
      const rect = el.getBoundingClientRect()
      return rect.top >= 0 && rect.bottom <= innerHeight
    })
    assert.ok(await status.evaluate(focused))
    await page.emulateMedia({contrast: 'no-preference'})
    await visibleMode('on')
    await scroll(page, 650)
    await page.waitForSelector('.filters.pinned')
    await status.click()
    await page.waitForFunction(() => scrollY < 2 && !document.querySelector('.filters.pinned'))
    assert.equal(await status.getAttribute('aria-pressed'), 'true')
    assert.equal(await page.locator('.shelf .lg-layer').count(), 0)
    checks.push('吸顶、定位、辅助偏好变化保持焦点')
    if (safe) checks.push('首次进入 47px 安全区')

    await page.locator('.toolbar button[title=多选]').click()
    await page.waitForSelector('.lg-batch .lg-layer')
    const target = await page.locator('.shelf .cover-hit').first().evaluate(el => el.getBoundingClientRect().y + scrollY)
    await scroll(page, target + 26)
    await page.waitForTimeout(370)
    const batchRatio = await contrast(page.locator('.batch .text-action').first())
    assert.ok(batchRatio >= 4.5, JSON.stringify({engine, width, batchRatio}))
    checks.push('滚动后批量栏文字对比度')
    await scroll(page, 0)
    await page.setViewportSize({width: 760, height: 390})
    await page.waitForSelector('.batch .lg-layer')
    assert.ok(await page.locator('.batch').evaluate(el => {
      const rect = el.getBoundingClientRect()
      const glass = el.querySelector('.lg-layer').getBoundingClientRect()
      return Math.abs(rect.y - glass.y) < 1 && Math.abs(rect.height - glass.height) < 1 &&
        Math.abs(rect.width - glass.width) < 1 && rect.height < innerHeight
    }))
    assert.equal(await page.locator('.filters.can-pin').count(), 0)
    await page.locator('.toolbar button[title=多选]').click()
    await page.setViewportSize(viewport)
    await page.waitForSelector('.filters.can-pin')
    await page.locator('.toolbar button[aria-label=订阅选项]').click()
    await page.locator('.lg-popover .lg-layer').waitFor()
    await closePopover(page)
    checks.push('短屏多选、菜单回收')
    for (const [path, trigger, panel] of [
      ['logs', '.sources', '.source-list'], ['settings/basic', '.apl-pref-jump', '.apl-pref-jump-menu'],
    ]) {
      await visit(path, trigger)
      await page.locator(trigger).first().click()
      await page.waitForSelector('.lg-popover .lg-layer')
      const fill = await page.locator('.lg-popover ' + panel).evaluate(el => getComputedStyle(el).backgroundColor)
      assert.equal(fill, 'rgba(0, 0, 0, 0)')
      await closePopover(page)
    }
    checks.push('日志来源与设置分组')
    await visit('settings/basic', '[data-pref-target=liquidGlass] label')
    for (let i = 0; i < 3; i++) {
      await switcher.press('Space')
      await clear()
      await switcher.press('Space')
      await visibleMode('on')
      await page.waitForSelector('.lg-layer[data-lens]')
    }
    await switcher.press('Space')
    await clear()
    await visit('subscriptions', '.shelf .cover-hit')
    await scroll(page, 600)
    await clear()
    assert.equal(await page.locator('.filters.can-pin').count(), 0)
    await page.reload()
    await page.locator('.shelf .cover-hit').first().waitFor()
    await clear()
    checks.push('连续切换、保活切页、重载后无残留')
    await page.evaluate(k => localStorage.setItem(k, '"false"'), pref)
    await page.reload()
    await page.locator('.shelf .cover-hit').first().waitFor()
    await clear()
    checks.push('损坏的本机偏好不会误触发玻璃')
    assert.deepEqual(writes, [])
    assert.deepEqual(errors, [])
    return {engine: edge ? 'edge' : engine, width, colorScheme, checks, pixels, batchRatio, errors, writes}
  } finally {
    await context.close()
  }
}

for (const engine of edge ? [chromium] : [chromium, webkit]) {
  const browser = await engine.launch(edge ? {channel: 'msedge'} : {})
  try {
    for (const width of [1320, 390]) {
      console.log(JSON.stringify(await run(browser, engine.name(), width)))
    }
  } finally {
    await browser.close()
  }
}
