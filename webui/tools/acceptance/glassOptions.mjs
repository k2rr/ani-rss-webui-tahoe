// node tools/acceptance/glassOptions.mjs http://127.0.0.1:18794/ [edge]
// 只在本机演示窗口中模拟下载任务。订阅和下载页各有排序、每页条数和页码，另测新增订阅的 RSS 来源。
import assert from 'node:assert/strict'
import {chromium, webkit} from 'playwright'
import {stripes} from './glassPattern.mjs'

const url = new URL(process.argv[2] || 'http://127.0.0.1:18794/')
assert.ok(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
const png = Buffer.from(stripes(160, 0).split(',')[1], 'base64')

async function test(browser, engine, width, height, mode) {
  const touch = width <= 760
  const native = mode === 'off'
  const page = await browser.newPage({
    viewport: {width, height}, isMobile: touch, hasTouch: touch, serviceWorkers: 'block', locale: 'zh-CN',
    colorScheme: touch ? 'dark' : 'light', contrast: mode === 'solid' ? 'more' : 'no-preference',
  })
  const errors = []
  const checks = []
  page.setDefaultTimeout(5000)
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', route => {
    const req = route.request(), target = new URL(req.url())
    if (req.method() !== 'GET' || target.pathname.includes('/api/')) {
      errors.push(req.method() + ' ' + target.pathname)
      return route.abort()
    }
    if (target.origin === url.origin) return route.continue()
    if (req.resourceType() === 'image') return route.fulfill({contentType: 'image/png', body: png})
    return route.abort()
  })
  await page.addInitScript(on => {
    if (on) localStorage.setItem('ani-webui-tahoe-liquid-glass', 'true')
  }, !native)
  const role = (r, name) => page.getByRole(r, {name, exact: true})
  const box = name => role('combobox', name)
  const act = el => touch ? el.tap() : el.click()
  const press = key => page.keyboard.press(key)
  const paint = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  const closed = () => page.locator('.choice-menu').waitFor({state: 'hidden'})
  const focused = async el => assert.ok(await el.evaluate(e => document.activeElement === e))
  const value = name => box(name).evaluate(el => (el.selectedOptions?.[0] ?? el).textContent.trim())
  async function center(name) {
    await box(name).evaluate(el => el.scrollIntoView({block: 'center', behavior: 'instant'}))
    await paint()
  }
  async function open(name, keyboard = false) {
    const btn = box(name)
    if (keyboard) await btn.press('Enter')
    else await act(btn)
    const list = role('listbox', name)
    await list.waitFor()
    await page.waitForTimeout(300)
    await focused(btn)
    assert.equal(await btn.getAttribute('aria-expanded'), 'true')
    assert.equal(await list.locator('[aria-selected="true"] .tick').count(), 1)
    const geom = await list.evaluate(el => {
      const panel = el.parentElement, overlay = panel.parentElement
      const rect = panel.getBoundingClientRect(), rows = [...el.children]
      return {
        inside: rect.left >= -1 && rect.top >= -1 && rect.right <= innerWidth + 1 && rect.bottom <= innerHeight + 1,
        aligned: Math.abs(overlay.getBoundingClientRect().width - rect.width) < 1,
        glass: overlay.querySelectorAll('.lg-layer[data-glass=menu]').length,
        height: Math.min(...rows.map(row => row.offsetHeight)), radius: parseFloat(getComputedStyle(panel).borderRadius),
        rowRadius: Math.min(...rows.map(row => parseFloat(getComputedStyle(row).borderRadius))),
      }
    })
    assert.ok(geom.inside && geom.aligned && geom.radius >= 16 && geom.rowRadius >= 11, JSON.stringify(geom))
    assert.equal(geom.glass, mode === 'on' ? 1 : 0)
    assert.ok(geom.height >= (touch ? 44 : 36))
    if (touch) assert.ok((await btn.boundingBox()).height >= 44)
  }
  async function active(name) {
    await paint()
    return box(name).evaluate(btn => {
      const list = document.getElementById(btn.getAttribute('aria-controls'))
      const opt = document.getElementById(btn.getAttribute('aria-activedescendant'))
      if (!list?.contains(opt)) throw Error('高亮项丢失')
      const r = opt.getBoundingClientRect(), v = list.getBoundingClientRect()
      if (r.top < v.top - 1 || r.bottom > v.bottom + 1) throw Error('高亮项未滚入视口')
      return opt.textContent.trim()
    })
  }
  async function choose(name, label, action) {
    if (native) await box(name).selectOption({label})
    else {
      await open(name)
      if (action) await action()
      else await act(role('option', label))
      await closed()
    }
    assert.equal(await value(name), label)
    checks.push([new URL(page.url()).hash, name, label])
  }
  async function pagination(downloads) {
    const section = page.locator(downloads ? '.transfers .list' : '.library-list')
    await center('每页条数')
    await choose('每页条数', '10')
    await focused(section)
    await center('页码')
    await choose('页码', '12', async () => {
      const pageY = await page.evaluate(() => scrollY)
      await press('End')
      const end = await active('页码')
      assert.equal(end, downloads ? '72' : '12')
      await press('PageUp')
      assert.notEqual(await active('页码'), end)
      await page.keyboard.type('12')
      assert.equal(await active('页码'), '12')
      assert.equal(await page.evaluate(() => scrollY), pageY)
      await press('Enter')
    })
    await focused(section)
    const rows = section.locator(downloads ? 'ul > li' : '.rows > *')
    assert.equal(await rows.count(), downloads ? 10 : 3)
    if (!downloads) {
      await center('每页条数')
      await choose('每页条数', '全部', async () => {
        await press('End')
        await press('Space')
      })
      assert.equal(await box('页码').count(), 0)
      assert.equal(await rows.count(), 113)
    }
  }
  try {
    url.hash = '/subscriptions'
    await page.goto(url.href)
    assert.ok((await page.locator('meta[name=ani-rss-webui]').getAttribute('content'))?.endsWith('|acceptance|||demo'))
    await page.locator('.demo-note').first().waitFor({state: 'attached'})
    await act(role('button', '添加订阅'))
    await act(role('button', '粘贴 RSS'))
    const source = box('RSS 来源')
    const rss = role('textbox', 'RSS 地址')
    await source.waitFor()
    await page.waitForTimeout(300)
    assert.equal(await value('RSS 来源'), 'Mikan')
    await rss.fill('https://example.org/local.xml')
    if (!native) {
      await open('RSS 来源', true)
      await page.keyboard.type('aniB')
      assert.equal(await active('RSS 来源'), 'AniBT')
      await press('Escape')
      await closed()
      await focused(source)
      assert.equal(await value('RSS 来源'), 'Mikan')
    }
    await choose('RSS 来源', '其它 RSS', async () => {
      await press('End')
      await press('Enter')
    })
    await role('textbox', 'Bangumi 条目地址').waitFor()
    await choose('RSS 来源', 'Mikan')
    if (!native) await focused(source)
    assert.equal(await rss.inputValue(), 'https://example.org/local.xml')
    await act(role('button', '关闭添加订阅'))
    await act(role('button', '列表视图'))
    await page.locator('.library-list').waitFor()
    if (touch) {
      await choose('排序方式', '标题', async () => {
        await press('ArrowDown')
        await press('Enter')
      })
      if (!native) await focused(box('排序方式'))
    }
    await pagination(false)
    url.hash = '/downloads'
    await page.goto(url.href)
    await page.locator('.transfers ul').waitFor()
    await page.evaluate(() => {
      const torrents = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('torrents')
      torrents.stopPolling()
      torrents.items = Array.from({length: 720}, (_, i) => ({
        ...torrents.items[0], name: 'Example ' + i, rowKey: 'example-' + i, size: i * 100,
      }))
    })
    await paint()
    if (touch) {
      await choose('排序方式', '总大小', async () => {
        await page.keyboard.type('size')
        assert.equal(await active('排序方式'), '总大小')
        await press('Enter')
      })
      // 选择同一项和原生 select 一致，不能再次触发上层的升降序切换。
      if (!native) {
        await focused(box('排序方式'))
        await choose('排序方式', '总大小')
        await role('button', '升序').waitFor()
      }
    }
    await pagination(true)
    assert.deepEqual(errors, [])
    console.log(JSON.stringify({engine, width, height, mode, checks, errors}))
  } catch (error) {
    console.error({engine, width, height, mode, checks, errors})
    throw error
  } finally {
    await page.close()
  }
}

for (const engine of process.argv[3] === 'edge' ? ['edge'] : ['chromium', 'webkit']) {
  const browser = await (engine === 'webkit' ? webkit : chromium).launch(engine === 'edge' ? {channel: 'msedge'} : {})
  try {
    await test(browser, engine, 390, 844, 'on')
    await test(browser, engine, 1320, 860, 'on')
    await test(browser, engine, 320, 568, 'solid')
    await test(browser, engine, 320, 568, 'off')
  } finally {
    await browser.close()
  }
}
