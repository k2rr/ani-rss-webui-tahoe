// node tools/acceptance/glassMonth.mjs http://127.0.0.1:18794/ [edge]
// 短列表使用原始演示数据。长列表仅在当前演示窗口的内存里替换候选，不写入服务器。
import assert from 'node:assert/strict'
import {chromium, webkit} from 'playwright'
import {stripes} from './glassPattern.mjs'

const url = new URL(process.argv[2] || 'http://127.0.0.1:18794/')
assert.ok(url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname))
url.hash = '/subscriptions'
const months = Array.from({length: 72}, (_, i) => new Date(Date.UTC(2026, 11 - i, 1)).toISOString().slice(0, 7))
const pixel = Buffer.from(stripes(160, 0).split(',')[1], 'base64')
const focused = el => document.activeElement === el

async function test(browser, engine, width, height, mode, colorScheme) {
  const touch = width < 760
  const page = await browser.newPage({
    viewport: {width, height}, hasTouch: touch, isMobile: touch, locale: 'zh-CN',
    serviceWorkers: 'block', colorScheme, reducedMotion: mode === 'reduced' ? 'reduce' : 'no-preference',
    contrast: mode === 'solid' ? 'more' : 'no-preference',
  })
  const errors = []
  page.setDefaultTimeout(5000)
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', route => {
    const r = route.request(), target = new URL(r.url())
    if (r.method() !== 'GET' || target.pathname.includes('/api/')) {
      errors.push(r.method() + ' ' + target.pathname)
      return route.abort()
    }
    if (target.origin === url.origin) return route.continue()
    if (r.resourceType() === 'image') return route.fulfill({contentType: 'image/png', body: pixel})
    return route.abort()
  })
  await page.addInitScript(on => {
    if (on) localStorage.setItem('ani-webui-tahoe-liquid-glass', 'true')
  }, mode !== 'off')
  const t = page.getByRole('combobox', {name: '按放送月份筛选'})
  const list = page.getByRole('listbox', {name: '放送月份'})
  const items = list.getByRole('option')
  const act = el => touch ? el.tap() : el.click()
  const press = key => page.keyboard.press(key)
  const closed = () => page.locator('.month-menu').waitFor({state: 'hidden'})
  const paint = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const scroll = async top => {
    await page.evaluate(top => scrollTo({top, behavior: 'instant'}), top)
    await paint()
  }
  async function fixture(keys, current) {
    await page.evaluate(([keys, current]) => {
      if (!document.querySelector('meta[name=ani-rss-webui]')?.content.endsWith('|acceptance|||demo'))
        throw Error('需要本机演示版')
      const ani = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia.state.value.ani
      ani.raw.releaseDateList = keys
      if (current !== undefined) ani.season = current
    }, [keys, current])
    await paint()
  }
  async function active() {
    await paint()
    return t.evaluate(el => {
      const box = document.getElementById(el.getAttribute('aria-controls'))
      const option = document.getElementById(el.getAttribute('aria-activedescendant'))
      if (!box?.contains(option)) throw Error('高亮丢失')
      const r = option.getBoundingClientRect(), parent = box.getBoundingClientRect()
      if (r.top < parent.top - 1 || r.bottom > parent.bottom + 1) throw Error('高亮未滚入可视区')
      return option.textContent.trim()
    })
  }
  try {
    await page.goto(url.href)
    await page.locator('.demo-note').first().waitFor({state: 'attached'})
    await t.waitFor()
    await page.waitForTimeout(340)
    assert.equal(await t.innerText(), '全部月份')
    if (height < 480) await scroll(128)
    await act(t)
    await list.waitFor()
    await page.waitForTimeout(305)
    assert.equal(await t.evaluate(focused), true)
    assert.equal(await items.count(), 4)
    assert.equal(await active(), '全部月份')
    const geom = await list.evaluate(el => {
      const menu = el.parentElement, rows = [...el.children]
      const rect = menu.getBoundingClientRect()
      return {
        radius: parseFloat(getComputedStyle(menu).borderRadius),
        inside: rect.top >= 0 && rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight,
        rowRadius: Math.min(...rows.map(r => parseFloat(getComputedStyle(r).borderRadius))),
        rowHeight: Math.min(...rows.map(r => r.offsetHeight)),
        lenses: menu.parentElement.querySelectorAll('.lg-layer').length,
      }
    })
    assert.ok(geom.inside && geom.radius >= 16 && geom.rowRadius >= 11 && geom.rowHeight >= (touch ? 44 : 36))
    assert.equal(geom.lenses, ['on', 'reduced'].includes(mode) ? 1 : 0)
    assert.equal(await items.locator('.tick').count(), 1)
    const first = await items.nth(1).innerText()
    assert.match(first, /^\d{4}年7月$/)
    if (!touch) {
      await items.nth(2).hover()
      assert.equal(await active(), await items.nth(2).innerText())
      assert.equal(await items.nth(0).getAttribute('aria-selected'), 'true')
      await page.locator('.month-menu').click({position: {x: 4, y: 30}})
      assert.ok(await t.evaluate(focused))
    }
    if (height < 480) {
      // 点实际可见的行。横屏下自动 scrollIntoView 会按页面的底栏留白先滚动背景。
      const row = await items.nth(1).boundingBox()
      assert.ok(row.y > 0 && row.y + row.height < height)
      await page.touchscreen.tap(row.x + row.width / 2, row.y + row.height / 2)
    } else await act(items.nth(1))
    await closed()
    assert.equal(await t.innerText(), first)
    assert.match(await page.locator('.summary [role=status]').innerText(), /^37 项$/)
    if (height < 480) await scroll(128)
    await t.press('Space')
    await list.waitFor()
    await press('ArrowDown')
    assert.match(await active(), /年4月$/)
    await press('Escape')
    await closed()
    assert.equal(await t.innerText(), first)
    assert.ok(await t.evaluate(focused))
    await press('ArrowUp')
    await list.waitFor()
    await press('Home')
    await press('Enter')
    await closed()
    assert.equal(await t.innerText(), '全部月份')
    if (height < 480) await scroll(128)
    await act(t)
    await list.waitFor()
    if (touch) await page.touchscreen.tap(15, 90)
    else await page.mouse.click(15, 90)
    await closed()
    assert.equal(new URL(page.url()).hash, url.hash)
    if (!touch) {
      await page.locator('.quick-row').first().click()
      assert.equal(await t.innerText(), await page.locator('.quick-row[aria-current] .month-name').innerText())
      assert.equal(await page.locator('.statuses [aria-pressed=true]').innerText(), '已启用')
      await page.locator('.filters .summary button').click()
    }
    if (height > 480 && mode === 'on') {
      await scroll(460)
      await page.locator('.filters.pinned').waitFor()
      await act(t)
      await act(items.nth(2))
      await page.waitForFunction(() => scrollY < 2)
      assert.match(await t.innerText(), /年4月$/)
      await page.locator('.filters .summary button').click()
    } else if (height > 480) {
      await act(t)
      await list.waitFor()
      await page.waitForTimeout(50)
      await scroll(450)
      await closed()
      await scroll(0)
    }
    await fixture([...months, '', months[0]], months[0])
    if (height < 480) await scroll(128)
    const trigger = await t.boundingBox()
    assert.ok(Math.abs(trigger.y - (await page.locator('.statuses').boundingBox()).y) < 2)
    assert.ok(await t.locator('span').evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    await act(t)
    await list.waitFor()
    await page.waitForTimeout(300)
    assert.equal(await items.count(), 73)
    const m = await page.locator('.month-menu').boundingBox()
    assert.ok(m.y >= trigger.y + trigger.height + 3 || m.y + m.height + 3 <= trigger.y, JSON.stringify({m, trigger}))
    if (touch && height >= 480) assert.ok(m.y + m.height < (await page.locator('.tab-bar').boundingBox()).y)
    if (!touch) await items.nth(2).hover()
    const position = await page.evaluate(() => scrollY)
    await press('End')
    assert.equal(await active(), '2021年1月')
    await press('PageUp')
    assert.notEqual(await active(), '2021年1月')
    await press('PageDown')
    assert.equal(await active(), '2021年1月')
    assert.equal(await page.evaluate(() => scrollY), position)
    await press('Enter')
    await closed()
    assert.equal(await t.innerText(), '2021年1月')
    await t.press('Enter')
    await list.waitFor()
    assert.equal(await active(), '2021年1月')
    await page.keyboard.type('202407')
    assert.equal(await active(), '2024年7月')
    await fixture(['2027-01', ...months])
    assert.equal(await active(), '2024年7月')
    await press('Enter')
    await closed()
    assert.equal(await t.innerText(), '2024年7月')
    await t.press('Enter')
    await list.waitFor()
    await press('ArrowDown')
    await fixture(months.filter(k => k !== '2024-06'))
    assert.equal(await active(), '2024年7月')
    await press('Tab')
    await closed()
    assert.equal(await t.innerText(), '2024年7月')
    assert.ok(!(await t.evaluate(focused)))
    // 稀疏列表中，输入不存在的年月，不能把上一个命中的部分前缀当作最终选择。
    await fixture(['2026-12', '2026-09', '2026-04', '2024-02', '2021-01'], '2024-02')
    for (const text of ['202607', '202701']) {
      await t.press('Enter')
      await list.waitFor()
      await page.keyboard.type(text)
      assert.equal(await active(), '2024年2月')
      await press('Enter')
      await closed()
      assert.equal(await t.innerText(), '2024年2月')
    }
    await t.press('Enter')
    await list.waitFor()
    await page.keyboard.type('202607202609')
    assert.equal(await active(), '2026年9月')
    await press('Enter')
    await closed()
    assert.equal(await t.innerText(), '2026年9月')
    await t.press('Enter')
    await list.waitFor()
    await page.keyboard.type('202701')
    await press('ArrowDown')
    assert.equal(await active(), '2026年4月')
    await press('Escape')
    await closed()
    assert.equal(await t.innerText(), '2026年9月')
    await fixture(['2026-12'], '2024-07')
    await t.press('Enter')
    await list.waitFor()
    assert.equal(await items.count(), 3)
    assert.equal(await active(), '2024年7月')
    await press('Home')
    await press('Space')
    await t.waitFor({state: 'hidden'})
    assert.ok(await page.locator('.statuses [aria-pressed=true]').evaluate(focused))
    assert.deepEqual(errors, [])
    console.log(JSON.stringify({engine, width, height, mode, colorScheme, geom, months: months.length, errors}))
  } catch (e) {
    console.error(engine, width, height, mode, errors)
    throw e
  } finally {
    await page.close()
  }
}

for (const engine of process.argv[3] === 'edge' ? ['edge'] : ['chromium', 'webkit']) {
  const browser = await (engine === 'webkit' ? webkit : chromium).launch(engine === 'edge' ? {channel: 'msedge'} : {})
  try {
    await test(browser, engine, 1320, 860, 'on', 'light')
    await test(browser, engine, 1320, 860, 'off', 'dark')
    await test(browser, engine, 390, 844, 'on', 'dark')
    await test(browser, engine, 320, 568, 'off', 'light')
    await test(browser, engine, 390, 250, 'reduced', 'dark')
    await test(browser, engine, 390, 844, 'solid', 'light')
  } finally {
    await browser.close()
  }
}
