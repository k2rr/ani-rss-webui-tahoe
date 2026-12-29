import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium, webkit } from 'playwright'

// node tools/acceptance/glassMenu.mjs http://127.0.0.1:18794/ [截帧目录]
// 只打开本机演示站，用虚拟时钟核对双向形变，不依赖截屏时恰好停在哪一帧。
const url = new URL(process.argv[2] || 'http://127.0.0.1:18794/')
assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname))
url.hash = '/dashboard'
const output = process.argv[3]

async function check(browser, width, height, mode, placement) {
  const touch = width <= 760
  const page = await browser.newPage({
    viewport: { width, height }, hasTouch: touch, isMobile: touch, serviceWorkers: 'block',
    colorScheme: width === 820 ? 'dark' : 'light',
    reducedMotion: mode === 'reduced' ? 'reduce' : 'no-preference',
    contrast: mode === 'solid' ? 'more' : 'no-preference',
  })
  const errors = []
  const id = [browser.browserType().name(), width, height, mode].join('-')
  page.setDefaultTimeout(5000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (r) => {
    const target = new URL(r.request().url())
    if (target.origin !== url.origin || target.pathname.includes('/api/') || r.request().method() !== 'GET')
      return r.abort()
    return r.continue()
  })
  await page.addInitScript((on) => {
    if (on) localStorage.setItem('ani-webui-tahoe-liquid-glass', 'true')
  }, mode !== 'off')
  const avatar = page.getByRole('button', { name: '外观与账户' })
  const menu = page.getByRole('menu', { name: '外观与账户' })
  const surface = page.locator('.apl-account-surface')
  const press = (key) => page.keyboard.press(key)
  const time = (ms) => page.clock.runFor(ms)
  const active = () => page.evaluate(() => document.activeElement.textContent.trim())
  async function sample(name) {
    const row = await surface.evaluate((el) => {
      const { width, height } = el.getBoundingClientRect()
      const g = el.querySelector('.account-bridge g')
      const a = document.querySelector('.account-button[aria-controls="' + el.parentElement.id + '"]').getBoundingClientRect()
      const link = g?.getBoundingClientRect()
      return {
        width, height, flowing: el.hasAttribute('data-flowing'),
        linked: !!link && Number(g.style.opacity) > 0 && link.width > 4 &&
          link.left < a.left + a.width / 2 && link.right > a.left + a.width / 2 &&
          link.top < a.bottom && link.bottom > a.top,
        geometry: g?.firstElementChild.getAttribute('d'),
      }
    })
    if (output) await page.screenshot({ path: join(output, id + '-' + name + '.png') })
    return row
  }
  try {
    const start = Date.now()
    await page.clock.install({ time: start })
    await page.goto(url.href, { waitUntil: 'domcontentloaded' })
    await avatar.waitFor()
    await page.locator('.demo-note:visible').first().waitFor()
    await page.clock.pauseAt(start + 60000)
    const button = await avatar.boundingBox()
    if (touch && height > 300) await page.touchscreen.tap(button.x + 22, button.y + 22)
    else {
      await avatar.focus()
      await press(height <= 300 ? 'ArrowUp' : 'ArrowDown')
    }
    await time(64)
    const first = await sample('opening')
    assert.equal(first.flowing, mode === 'on' && height > 300)
    assert.equal(await surface.getAttribute('data-placement'), placement)
    assert.equal(await surface.locator('.account-lens').count(), Number(mode === 'on' || mode === 'reduced'))
    assert.equal(await surface.locator('.account-bridge').count(), Number(mode === 'on'))
    await time(80)
    const middle = await sample('separating')
    await time(224)
    // 原版用 CSS 过渡，WebKit 的合成时间线不会与虚拟 JS 时钟同时前进。
    // 直接等原版菜单停止缩放，再测短屏安全边距和末行可见性。
    if (mode === 'off') {
      await surface.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
    }
    const end = await sample('open')
    assert.ok(!end.flowing && !end.linked)
    assert.equal(await menu.locator('button').count(), 5)
    assert.equal(await menu.locator('[aria-checked="true"]').count(), 1)
    if (first.flowing) {
      assert.ok(first.linked && middle.linked && first.geometry !== middle.geometry)
      assert.ok(first.width < middle.width && middle.width < end.width)
      assert.ok(first.height < middle.height && middle.height < end.height)
    }
    if (height <= 300) {
      assert.equal(await active(), '退出登录')
      assert.ok(await menu.evaluate((el) => {
        const lens = el.parentElement.querySelector('.account-lens')?.getBoundingClientRect()
        const panel = el.getBoundingClientRect()
        return panel.top >= 11 && panel.bottom <= innerHeight - 11 &&
          el.scrollTop > 0 && document.activeElement.getBoundingClientRect().bottom <= panel.bottom &&
          (!lens || (Math.abs(lens.top - panel.top) < 1 && Math.abs(lens.height - panel.height) < 1))
      }))
    } else if (touch) assert.equal(await menu.locator('button:focus').count(), 0)
    else assert.equal(await active(), '跟随系统')
    await press('End')
    assert.equal(await active(), '退出登录')
    await press('Home')
    assert.equal(await active(), '跟随系统')
    if (touch && height > 300) await page.touchscreen.tap(6, 6)
    else await press('Escape')
    await time(160)
    if (first.flowing) {
      const closing = await sample('returning')
      assert.ok(closing.linked && closing.width < end.width && closing.height < end.height)
    }
    await time(192)
    assert.equal(await surface.count(), 0)
    assert.ok(await avatar.evaluate((el) => document.activeElement === el))
    if (first.flowing) {
      await press('ArrowUp')
      await time(96)
      assert.equal(await menu.evaluate((el) => getComputedStyle(el).pointerEvents), 'none')
      await press('Escape')
      await time(48)
      await press('ArrowDown')
      await time(352)
      assert.equal(await active(), '跟随系统')
      assert.equal(await page.locator('[data-flowing]').count(), 0)
      await press('Escape')
      await time(256)
      assert.equal(await surface.count(), 0)
    }
    if (mode === 'on' && width === 1320) {
      // 在展开时改变动效偏好，保留焦点，检查菜单按钮与勾选语义。
      await press('ArrowDown')
      await time(96)
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.locator('html[data-tahoe-motion="reduced"]').waitFor()
      await time(64)
      assert.equal(await surface.locator('.account-bridge').count(), 0)
      assert.equal(await active(), '跟随系统')
      await press('ArrowDown')
      await press('Enter')
      await time(32)
      assert.equal(await avatar.getAttribute('aria-description'), '浅色')
      assert.equal(await surface.count(), 0)
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      await page.locator('html[data-tahoe-motion="full"]').waitFor()
      await time(96)
      // 侧栏压缩时中止动画，沿用 Vuetify 新位置。切到手机后销毁旧侧栏浮层。
      await press('ArrowDown')
      await time(80)
      await page.setViewportSize({ width: 820, height })
      await page.locator('.apl-account-surface[data-placement="top start"]').waitFor()
      await time(352)
      assert.equal(await surface.getAttribute('data-placement'), 'top start')
      assert.ok(Math.abs((await avatar.boundingBox()).x - (await surface.boundingBox()).x) < 1)
      assert.equal(await surface.getAttribute('data-flowing'), null)
      await page.setViewportSize({ width: 390, height })
      await page.locator('.rail-account').waitFor({ state: 'detached' })
      await time(352)
      assert.equal(await surface.count(), 0)
      assert.equal(await avatar.getAttribute('aria-expanded'), 'false')
      assert.ok(await avatar.evaluate((el) => document.activeElement === el))
      await press('ArrowDown')
      await time(352)
      await page.setViewportSize({ width: 1320, height })
      await page.locator('.rail-account').waitFor()
      await time(352)
      assert.equal(await surface.count(), 0)
      assert.equal(await avatar.getAttribute('aria-expanded'), 'false')
      assert.ok(await avatar.evaluate((el) => document.activeElement === el))
    }
    assert.deepEqual(errors, [])
    console.log(id, placement, 'passed')
  } finally {
    await page.close()
  }
}

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch()
  try {
    for (const mode of ['on', 'off', 'reduced', 'solid']) await check(browser, 1320, 800, mode, 'top end')
    await check(browser, 820, 680, 'on', 'top start')
    for (const mode of ['on', 'off']) {
      await check(browser, 390, 844, mode, 'bottom end')
      await check(browser, 390, 250, mode, 'bottom end')
    }
  } finally {
    await browser.close()
  }
}
