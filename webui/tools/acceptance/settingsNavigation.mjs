/** 运行 node --run demo:apple，再执行本文件。测标题实际交接位置、导航、键盘及放大字号。 */
import assert from 'node:assert/strict'
import {matrix} from './demoMatrix.mjs'

const categories = {
  download: '下载设置', basic: '基本设置', exclude: '全局排除', proxy: '代理', login: '安全',
  notification: '通知', plugin: '插件', afdian: '捐赠', about: '关于',
}

await matrix([
  {width: 390, height: 844},
  {width: 1320, height: 824, dark: true},
  {width: 820, height: 1024, glass: false, dark: true, touch: true},
  {width: 320, height: 600, large: true, reduce: true},
  {width: 1024, height: 640, glass: false, reduce: true},
], async ({page, goto, button, width, height, large, glass, reduce}) => {
  const compact = width <= 960
  const head = page.locator('.apl-pref-head')
  const big = page.locator('.apl-pref-large')
  const small = page.locator('.apl-pref-inline')
  const links = page.locator('.apl-pref-links a')
  const search = page.getByRole('searchbox', {name: '搜索设置'})
  const frames = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  const scroll = async y => {
    await page.evaluate(y => scrollTo({top: y, behavior: 'instant'}), y)
    await frames()
  }
  const seen = new Set()
  const checks = []
  const label = async (value, visible) => {
    await page.waitForFunction(([value, show]) => {
      const el = document.querySelector('.apl-pref-inline')
      return el?.textContent === value && Number(getComputedStyle(el).opacity) === Number(show)
    }, [value, visible])
    assert.equal(await page.locator('.apl-prefs h1').count(), 1)
    assert.equal(await small.getAttribute('aria-hidden'), 'true')
    const bar = await head.boundingBox()
    const title = await small.boundingBox()
    assert.ok(Math.abs(title.x + title.width * .5 - bar.x - bar.width * .5) < 1, '标题偏离栏中央')
    assert.equal(await head.locator(':scope > .lg-layer').count(), 0, '不应有整栏玻璃')
    if (visible) {
      for (const control of await head.locator('.pref-controls,.apl-pref-avatar').all()) {
        const group = await control.boundingBox()
        assert.ok(group.x + group.width <= title.x || title.x + title.width <= group.x,
            '标题与按钮碰撞 ' + JSON.stringify([group, title]))
      }
      const passed = await head.evaluate(el => {
        const r = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(r.left + r.width * .5, r.top + r.height * .5))
      })
      assert.ok(passed, '工具栏不可点透')
    }
    if (reduce) assert.ok(await small.evaluate(el => parseFloat(getComputedStyle(el).transitionDuration) <= .000001))
    const overflow = await page.evaluate(() => {
      if (document.documentElement.scrollWidth <= innerWidth + 1) return null
      return [innerWidth, document.documentElement.scrollWidth, ...Array.from(document.querySelectorAll('.apl-prefs *'))
        .filter(el => el.getBoundingClientRect().right > innerWidth + 1).slice(0, 4).map(el => [el.className, el.getBoundingClientRect().right])]
    })
    assert.equal(overflow, null, '页面横向越界 ' + JSON.stringify(overflow))
  }
  async function handoff(nested, value) {
    await scroll(0)
    const title = nested ? page.locator('.apl-pref-intro h1') : big
    const box = await title.boundingBox()
    const edge = Math.ceil(box.y + box.height - (nested ? (await head.boundingBox()).height : 0))
    await label(value, false)
    await scroll(edge - 5)
    await label(value, false)
    await scroll(edge + 2)
    const y = await page.evaluate(() => scrollY)
    assert.ok(y >= edge, '无法滚过标题 ' + JSON.stringify({edge, y}))
    await label(value, true)
    if (glass) {
      assert.equal(await head.locator('.pref-controls').count(), await head.locator('.pref-controls > [data-glass=bar]').count())
    } else assert.equal(await head.locator('.lg-layer').count(), 0)
    await scroll(edge - 5)
    await label(value, false)
    await scroll(0)
    return edge
  }
  await goto('#/settings')
  await links.first().waitFor()
  if (large) await page.addStyleTag({content: 'html {font-size: 24px !important}'})
  await page.waitForFunction(() => document.querySelector('.apl-prefs')?.style.getPropertyValue('--pref-bar'))
  await frames()
  assert.equal((await big.innerText()).trim(), '设置')
  assert.ok((await big.boundingBox()).width < (await head.boundingBox()).width / 2)
  assert.ok(Math.abs((await big.boundingBox()).x - (await head.boundingBox()).x) <= 1)
  assert.equal(await links.count(), 9)
  const threshold = await handoff(false, '设置')
  checks.push('左对齐、居中、反向交接与点击保护')
  let detailEdge
  for (const [id, text] of Object.entries(categories)) {
    const link = page.locator('.apl-pref-links a[href$="/settings/' + id + '"]')
    const keys = id === 'basic'
    if (keys) {
      await link.focus()
      await page.keyboard.press('Enter')
    } else if (width === 390 && id === 'download') await link.tap()
    else await link.click()
    const heading = page.locator('.apl-pref-intro ' + (compact ? 'h1' : 'h2'))
    await heading.filter({hasText: text}).waitFor()
    await page.waitForFunction(() => scrollY === 0)
    await frames()
    assert.equal((await heading.innerText()).trim(), text)
    const description = (await page.locator('.apl-pref-intro p').innerText()).trim()
    assert.ok(description.length > 15 && !seen.has(description))
    seen.add(description)
    assert.equal(await page.locator('.apl-pref-intro .apl-pref-icon svg').count(), 1)
    if (keys || id === 'download') {
      await page.waitForFunction(() => document.activeElement?.matches('.apl-pref-pane'))
      const ring = await heading.evaluate(title => ({
        pane: getComputedStyle(document.activeElement).outlineStyle,
        title: getComputedStyle(title).outlineStyle,
      }))
      assert.equal(ring.pane, 'none', '分类切换后不应沿整页绘制焦点')
      assert.equal(ring.title, keys ? 'solid' : 'none', '键盘进入应在标题处呈现焦点')
      if (keys) {
        await page.keyboard.press('Tab')
        assert.ok(await page.evaluate(() => document.activeElement?.closest('.apl-pref-pane') &&
          !document.activeElement.matches('.apl-pref-pane')), 'Tab 应继续进入分类控件')
        await scroll(0)
      }
    }
    await label(compact ? text : '设置', false)
    if (id === 'download') {
      detailEdge = await handoff(compact, compact ? text : '设置')
      if (large) {
        const field = page.locator('[data-pref-target=downloadToolHost] input').first()
        await field.fill('https://sample.invalid')
        await page.locator('.apl-pref-save .apl-pref-cancel[aria-label*="还原"]').waitFor()
        await handoff(true, text)
      }
      await page.locator('.apl-pref-jump').click()
      await page.locator('.apl-pref-jump-menu .v-list-item').filter({hasText: '下载路径'}).first().click()
      await page.waitForFunction(() => document.activeElement?.textContent?.trim() === '下载路径')
      const y = (await page.locator('[data-pref-target="保存位置"]').boundingBox()).y
      assert.ok(y >= (await head.boundingBox()).height - 1, '分组滚到了操作栏后')
      checks.push('分组定位')
    }
    if (compact) {
      if (id === 'basic') await page.goBack()
      else await button('返回设置').click()
      await big.waitFor()
      await page.waitForFunction(id => document.activeElement?.getAttribute('href')?.endsWith('/settings/' + id), id)
      const inView = await link.evaluate(el => {
        const r = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(r.left + 30, r.top + r.height / 2))
      })
      assert.ok(inView, '返回分类应可见 ' + id)
    }
  }
  checks.push('九类说明、鼠标与触控无整页描边、键盘标题焦点和返回')
  await search.fill('动态玻璃')
  await search.press('ArrowDown')
  await page.keyboard.press('Enter')
  const field = page.locator('[data-pref-target=liquidGlass]')
  await field.waitFor()
  await page.waitForFunction(() => document.activeElement?.closest('[data-pref-target=liquidGlass]'))
  await frames()
  assert.ok((await field.boundingBox()).y >= (await head.boundingBox()).height - 1)
  if (compact) {
    await button('返回设置').click()
    await search.waitFor()
    assert.equal(await search.inputValue(), '动态玻璃')
    await search.press('Escape')
    await links.nth(8).waitFor()
    assert.equal(await search.inputValue(), '')
    assert.ok(await search.evaluate(el => document.activeElement === el))
    assert.equal(await links.count(), 9)
  }
  checks.push('键盘搜索定位')
  if (width === 390) {
    await page.locator('.apl-pref-links a[href$="/settings/download"]').click()
    await page.locator('.apl-pref-intro h1').waitFor()
    await page.waitForFunction(() => document.activeElement?.matches('.apl-pref-pane') && scrollY === 0)
    await scroll(370)
    await label('下载设置', true)
    await page.setViewportSize({width: 1200, height})
    await big.waitFor()
    await label('设置', true)
    await page.setViewportSize({width, height})
    await page.locator('.apl-pref-intro h1').waitFor()
    await scroll(0)
    await label('下载设置', false)
    checks.push('分屏切换')
  }
  return {threshold, detailEdge, summaries: seen.size, checks}
})
