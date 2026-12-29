// node tools/acceptance/glassChoices.mjs [http://127.0.0.1:18794/] [--edge] [--swap] [--observe] [--repeat]
// 仅使用独立演示窗口。--observe 记录旧版材质差异，仍检查交互、错误和请求。
import assert from 'node:assert/strict'
import {chromium, webkit} from 'playwright'
import {contrast, stripes} from './glassPattern.mjs'

const args = process.argv.slice(2)
const url = new URL(args.find(a => !a.startsWith('--')) ?? 'http://127.0.0.1:18794/')
assert.ok(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname) && !url.username && !url.password)
const tile = Buffer.from(stripes(160, 0).split(',')[1], 'base64')
const overlay = '.v-menu.v-overlay--active > .v-overlay__content'
const glass = '.lg-layer[data-glass="menu"]'

function inspect(el, glass) {
  const list = el.querySelector('.v-list')
  const panes = [...el.querySelectorAll('.v-sheet, .v-list')]
  const rows = [...list.querySelectorAll('.v-list-item')]
  const titles = rows.flatMap(row => [...row.querySelectorAll('.v-list-item-title, .v-list-item-subtitle')])
  const rect = el.getBoundingClientRect()
  const radius = node => parseFloat(getComputedStyle(node).borderTopLeftRadius)
  const layer = el.querySelector(glass)
  const backing = layer?.querySelector('.lg-backing')
  const mask = backing && getComputedStyle(backing).maskImage
  // 四边沿用同一底层。读取浏览器解析后的遮罩，不依赖变量名和色值书写方式。
  const stops = [...(mask || '').matchAll(/rgba\([^)]*?,\s*([.\d]+)\)/g)].map(m => Number(m[1]))
  const r = layer?.getBoundingClientRect()
  const covers = r && ['left', 'right', 'top', 'bottom'].every(key => Math.abs(rect[key] - r[key]) <= 1)
  const clear = node => {
    const css = getComputedStyle(node)
    return css.backgroundColor === 'rgba(0, 0, 0, 0)' && css.backgroundImage === 'none' && css.boxShadow === 'none'
  }
  return {
    radius: radius(el), rowRadius: Math.min(...rows.map(radius)), rows: rows.length, labels: titles.length,
    clipped: titles.filter(t => t.scrollWidth > t.clientWidth + 1 || t.scrollHeight > t.clientHeight + 1).map(t => t.textContent),
    inside: rect.left >= -1 && rect.top >= -1 && rect.bottom <= innerHeight + 1 && rect.right <= innerWidth + 1,
    clear: panes.every(clear), opaque: panes.some(node => getComputedStyle(node).backgroundColor.startsWith('rgb(')),
    layers: el.querySelectorAll(glass).length, lens: layer?.dataset.lens, veil: backing && Math.min(1, ...stops),
    projected: Boolean(layer?.querySelector('.lg-wash:not([width="0"])')?.checkVisibility({
      opacityProperty: true, visibilityProperty: true,
    })),
    fitted: Boolean(covers && radius(layer) === radius(el) && getComputedStyle(layer).pointerEvents === 'none' &&
      getComputedStyle(layer).overflow === 'hidden' && layer.getAttribute('aria-hidden') === 'true'),
  }
}

async function run(browser, engine, width, colorScheme) {
  const mobile = width < 760
  const context = await browser.newContext({
    viewport: {width, height: mobile ? 844 : 866}, hasTouch: mobile, isMobile: mobile,
    colorScheme, locale: 'zh-CN', serviceWorkers: 'block', deviceScaleFactor: mobile ? 2 : 1,
  })
  const errors = [], menus = [], issues = []
  try {
    await context.routeWebSocket('**/*', ws => ws.close())
    await context.route('**/*', route => {
      const req = route.request(), u = new URL(req.url())
      if (req.method() !== 'GET' || /\/api(\/|$)/i.test(u.pathname)) {
        errors.push(req.method() + ' ' + u.pathname)
        return route.abort()
      }
      if (req.resourceType() === 'image') return route.fulfill({contentType: 'image/png', body: tile})
      return u.origin === url.origin ? route.continue() : route.abort()
    })
    const page = await context.newPage()
    page.setDefaultTimeout(5500)
    page.on('pageerror', e => errors.push(e.message))
    const visit = async path => {
      await page.goto(new URL('#/' + path, url).href)
      await page.locator('.demo-note').first().waitFor({state: 'attached'})
      assert.match(await page.locator('meta[name=ani-rss-webui]').getAttribute('content'), /\|acceptance\|\|\|demo$/)
    }
    const pop = page.locator(overlay)
    const key = k => page.keyboard.press(k)
    const mode = value => page.locator(value === 'off' ? 'html:not([data-tahoe-glass])' :
      'html[data-tahoe-glass=' + value + ']').waitFor({state: 'attached'})
    async function check(name, state = 'on') {
      await mode(state)
      await pop.locator('.v-list-item-title').first().waitFor()
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(325)
      const m = await pop.evaluate(inspect, glass)
      assert.ok(m.rows >= 2 && m.inside && !m.clipped.length, JSON.stringify({name, m}))
      const title = pop.locator('.v-list-item-title').nth(1)
      const ratio = await contrast(title)
      m.ratio = Number(ratio.toFixed(2))
      if (state === 'on') {
        if (!(m.layers === 1 && m.lens && m.clear && m.fitted && m.radius === 18 && m.rowRadius === 13 && m.veil >= .8))
          issues.push(name)
      } else {
        assert.ok(!m.layers && m.opaque, JSON.stringify({name, m}))
        if (m.radius !== (state === 'solid' ? 18 : 14) || m.rowRadius !== m.radius - 5) issues.push(name + ' 实色圆角')
      }
      if (ratio < 4.5) issues.push(name + ' 对比度')
      menus.push({name, state, ...m})
    }
    async function dismiss(trigger) {
      await key('ArrowDown')
      await page.waitForFunction(sel => document.activeElement?.closest(sel) != null, overlay)
      const sample = menus.at(-1)
      if (sample.state === 'on' && sample.name === '启动页恢复') {
        // 方向键只移动焦点。勾号留在原行并且不产生第二块选中底色。
        sample.keyboard = await pop.evaluate(el => {
          const options = [...el.querySelectorAll('[role="option"]')]
          const highlighted = options.filter(row => getComputedStyle(row).backgroundImage !== 'none')
          const ticks = options.filter(row => getComputedStyle(row, '::before').content === '""' &&
            parseFloat(getComputedStyle(row, '::before').borderBottomWidth) > 0)
          return {
            selected: options.findIndex(row => row.getAttribute('aria-selected') === 'true'),
            checks: ticks.map(row => options.indexOf(row)), highlighted: highlighted.map(row => options.indexOf(row)),
          }
        })
        const {selected, checks, highlighted} = sample.keyboard
        if (selected !== 0 || checks.length !== 1 || checks[0] !== 0 || highlighted.length !== 1 || highlighted[0] !== 1)
          issues.push('勾号与方向键高亮未分离')
      }
      const id = await pop.evaluate((el, glass) => el.querySelector(glass)?.style
        .getPropertyValue('--lg-image-filter').match(/#tahoe-lens-\d+/)?.[0], glass)
      await key('Escape')
      await page.locator('.v-menu > .v-overlay__content').waitFor({state: 'hidden'})
      await page.waitForTimeout(240)
      assert.equal(await page.locator('.v-menu ' + glass).count(), 0)
      if (id) assert.equal(await page.locator(id).count(), 0, '菜单离场后仍保留独立滤镜')
      menus.at(-1).focus = await trigger.evaluate(el => el.contains(document.activeElement))
      if (!menus.at(-1).focus) issues.push('焦点未返回 ' + menus.at(-1).name)
    }
    await visit('settings/basic')
    const startup = page.locator('[data-pref-target=startupPage] input[aria-label="启动页"]')
    const toggle = page.getByRole('switch', {name: '动态玻璃'})
    const centerStartup = () => startup.evaluate(el => el.scrollIntoView({block: 'center', behavior: 'instant'}))
    const position = async state => {
      const info = await startup.evaluate(el => {
        const hint = document.querySelector('.glass-description')
        const y = node => node.getBoundingClientRect().y
        return {
          help: [...hint.children].filter(s => getComputedStyle(s).visibility === 'visible' && s.getClientRects().length)
            .map(s => s.className),
          height: hint.getBoundingClientRect().height,
          trigger: y(el), popup: y(document.querySelector('.v-menu.v-overlay--active > .v-overlay__content')),
        }
      })
      assert.deepEqual(info.help, [state === 'solid' ? 'glass-solid' : 'glass-regular'])
      assert.ok(info.height > 0 && info.trigger > 0 && info.trigger < page.viewportSize().height)
      menus.at(-1).position = info
      return info
    }
    const repeat = args.includes('--repeat')
    if (!repeat) {
      await page.locator('.apl-pref-pane').evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)))
    }
    await centerStartup()
    // 重复检查特意在设置面板仍可能滑入时立刻操作，不等待入场结束。
    const wasMoving = await page.locator('.apl-pref-pane').evaluate(el => el.getAnimations().length > 0)
    await startup.press('Enter')
    if (repeat) {
      assert.equal(await page.locator('.apl-pref-pane').evaluate(el => el.getAnimations().some(a =>
        a.animationName === 'apl-forward' && a.playState === 'running')), false)
    }
    await check('启动页', 'off')
    await dismiss(startup)
    await toggle.press('Space')
    await mode('on')
    await centerStartup()
    await startup.press('Enter')
    await check('启动页')
    const anchor = await position('on')
    await page.emulateMedia({contrast: 'more'})
    await check('启动页', 'solid')
    const solid = await position('solid')
    await page.emulateMedia({contrast: 'no-preference'})
    await check('启动页恢复')
    const restored = await position('on')
    for (const key of ['height', 'trigger', 'popup']) {
      if ([solid, restored].some(p => Math.abs(p[key] - anchor[key]) > 1)) issues.push('切换系统偏好后位置变化 ' + key)
    }
    await dismiss(startup)
    assert.equal(await page.evaluate(() => localStorage.getItem('startup-page') || ''), '')
    if (repeat) {
      assert.deepEqual(errors, [])
      assert.deepEqual(issues, [])
      console.log(JSON.stringify({engine, width, colorScheme, wasMoving, anchor, solid, restored, errors, issues}))
      return
    }
    await visit('logs')
    const sources = page.locator('button.sources:enabled')
    await sources.press('Enter')
    await check('日志来源')
    const filters = pop.getByRole('menuitemcheckbox')
    await filters.nth(1).click()
    assert.equal(await filters.nth(1).getAttribute('aria-checked'), 'true')
    await filters.first().click()
    assert.equal(await filters.first().getAttribute('aria-checked'), 'true')
    await dismiss(sources)
    await visit('subscriptions')
    const actions = page.locator('.shelf .more').first()
    await actions.press('Enter')
    await check('订阅卡更多操作')
    await dismiss(actions)
    await page.locator('.shelf .cover-hit').first().click()
    const dialog = page.locator('.v-dialog.v-overlay--active')
    const more = dialog.getByRole('button', {name: '其他', exact: true})
    await more.press('Enter')
    await check('编辑订阅其他')
    assert.match(await pop.innerText(), /可能覆盖已有图片/)
    const danger = pop.locator('.v-list-item-title', {hasText: '强制刮削'})
    const ratio = await contrast(danger)
    menus.at(-1).danger = Number(ratio.toFixed(2))
    if (ratio < 4.5) issues.push('强制刮削对比度不足')
    await dismiss(more)
    assert.ok(await dialog.isVisible())
    await key('Escape')
    await dialog.waitFor({state: 'hidden'})
    await page.locator('.shelf .ani-card').filter({has: page.locator('.count', {hasText: /[1-9]\d*\s*\//})})
      .first().locator('.play').press('Enter')
    await dialog.locator('.episode-row .expand').first().click()
    const player = dialog.locator('.local-open:visible').first()
    await player.press('Enter')
    await check('本机播放器')
    assert.match(await pop.innerText(), /请勿转发/)
    await dismiss(player)
    assert.ok(await dialog.isVisible())
    // 这两个菜单位于实底对话框之上，底层订阅卡片已被遮住，投影不应穿透面板。
    for (const sample of menus.slice(-2)) if (sample.projected) issues.push(sample.name + ' 透出封面')
    assert.deepEqual(errors, [])
    console.log(JSON.stringify({engine, width, colorScheme, menus, issues, errors}))
    if (!args.includes('--observe')) assert.deepEqual(issues, [])
  } catch (e) {
    const page = context.pages()[0]
    console.error(engine, width, errors, menus, page?.url())
    throw e
  } finally {
    await context.close()
  }
}

for (const engine of args.includes('--repeat') ? ['webkit'] : args.includes('--edge') ? ['edge'] : ['chromium', 'webkit']) {
  const browser = await (engine === 'webkit' ? webkit : chromium).launch(engine === 'edge' ? {channel: 'msedge'} : {})
  try {
    if (args.includes('--repeat')) {
      for (let i = 0; i < 12; i++) for (const width of [320, 390]) await run(browser, engine, width, i % 2 ? 'dark' : 'light')
      continue
    }
    for (const width of [1320, 390]) {
      const dark = (width === 390) !== args.includes('--swap')
      await run(browser, engine, width, dark ? 'dark' : 'light')
    }
  } finally {
    await browser.close()
  }
}
