/** 从添加订阅进入字幕组并展开具体文件，全程使用本机模拟数据。 */
import assert from 'node:assert/strict'
import {classic, matrix} from './demoMatrix.mjs'

await matrix([
  {width: 1320, height: 740, track: true},
  {width: 1024, height: 640, dark: true, glass: false, track: true},
  {width: 390, height: 844, dark: true},
  {width: 360, height: 680, glass: false},
  {width: 844, height: 390, touch: true, reduce: true},
  {width: 640, height: 320, track: true, dark: true},
], async ({page, name, goto, button, glass, track, touch, width, height, reduce}) => {
  const full = width <= 700 || height <= 520
  const report = {checks: [], material: []}
  const focus = el => document.activeElement === el
  const settle = async el => {
    await el.waitFor()
    await el.evaluate(async element => {
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
      const animations = element.closest('.v-overlay')?.getAnimations({subtree: true}) ?? []
      await Promise.allSettled(animations.filter(a => a.effect?.getComputedTiming().iterations === 1).map(a => a.finished))
    })
  }
  async function verify(selector, fullscreen) {
    const card = page.locator(selector)
    await settle(card)
    const layer = card.locator(':scope > [data-glass=sheet]')
    if (glass && !fullscreen) await layer.waitFor()
    assert.equal(await layer.count(), Number(glass && !fullscreen))
    const data = await card.evaluate(el => {
      const host = el.parentElement
      const box = host.getBoundingClientRect()
      const surface = el.querySelector(':scope > .lg-layer')
      const c = getComputedStyle(host)
      return {radius: parseFloat(c.borderTopRightRadius), bottom: parseFloat(c.borderBottomRightRadius),
        clip: c.overflowY, card: parseFloat(getComputedStyle(el).borderTopRightRadius), mode: surface?.dataset.lens,
        inside: box.left >= -1 && box.top >= -1 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1,
        overX: el.scrollWidth - el.clientWidth, overY: el.scrollHeight - el.clientHeight,
        innerScroll: [...el.querySelectorAll(':scope > .body,:scope > .detail-scroll')].some(child =>
          child.scrollHeight > child.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(child).overflowY)),
        transitions: getComputedStyle(el).transitionProperty.split(',').map(s => s.trim()),
        fit: !surface || Math.abs(el.clientHeight - surface.clientHeight) <= 1}
    })
    // 横屏的全屏番剧列表允许筛选栏随整卡滚出，此时正文不能再有滚动容器。
    const outer = fullscreen && height <= 500 && selector === '.apl-source'
    assert.ok(data.inside && data.fit && data.overX <= 1 && (outer ? !data.innerScroll : data.overY <= 1), selector + ' 窗口不应出现第二层滚动 ' + JSON.stringify(data))
    if (!fullscreen) {
      assert.ok(!data.transitions.some(p => ['all','background','background-color'].includes(p)), selector + ' 实底不能延迟出现')
      assert.equal(data.radius, data.card)
      assert.ok(data.radius >= 12 && ['clip', 'hidden'].includes(data.clip), JSON.stringify(data))
      if (glass) assert.ok(data.bottom >= 24, JSON.stringify(data))
    } else assert.equal(data.card, 0)
    report.material.push([selector, data.mode || 'solid', data.radius])
    return card
  }
  await goto('#/subscriptions')
  await button('添加订阅').waitFor()
  if (track) await page.addStyleTag({content: classic})
  const trigger = button('添加订阅')
  await trigger.click()
  const add = await verify('.ani-add-card', false)
  const sameFill = (el, selector) => getComputedStyle(el, '::after').backgroundColor ===
    getComputedStyle(el.querySelector(selector)).backgroundColor
  assert.ok(await add.evaluate(sameFill, '.scroll-area'), '添加窗口的轨道留白不应有色带')
  if (glass) {
    const box = await add.boundingBox()
    await page.mouse.move(box.x + box.width * .35, box.y + 24, {steps: 5})
    const lit = add.locator('[data-glass=sheet][data-lit]')
    if (!reduce) await lit.waitFor()
    else assert.equal(await lit.count(), 0)
    await page.mouse.move(0, 0)
    await lit.waitFor({state: 'hidden'})
    report.checks.push(reduce ? '减少动态效果' : '指针高光与释放')
  }
  await button('粘贴 RSS').click()
  await add.getByLabel('RSS 地址').waitFor()
  await button('搜索条目').click()
  await add.locator('input[type=search]').fill('的')
  await button('搜索').click()
  await add.locator('.result-bar').waitFor()
  await button('浏览番剧').click()
  await add.locator('.browse').first().click()
  const first = page.locator('.apl-source .poster-btn,.apl-source .tile-head').first()
  await first.waitFor()
  await verify('.apl-source', full)
  await first.click()
  const recent = page.locator('.apl-source-detail .apl-source-recent').first()
  await recent.waitFor()
  const detail = await verify('.apl-source-detail', full)
  if (!full) assert.ok(await detail.evaluate(sameFill, '.detail-scroll'), '字幕组窗口末端应延续列表底色')
  await recent.click()
  await detail.locator('.res-row').first().waitFor()
  await settle(detail)
  const area = page.getByRole('region', {name: '字幕组与最近资源'})
  const offsets = () => area.evaluate(el => {
    const r = el.getBoundingClientRect(), host = el.parentElement
    const title = host.querySelector('.v-card-title').getBoundingClientRect()
    return {range: el.scrollHeight - el.clientHeight, offset: el.scrollTop, gutter: el.offsetWidth - el.clientWidth,
      top: r.top, bottom: r.bottom, safe: host.getBoundingClientRect().bottom - r.bottom,
      titleTop: title.top, titleBottom: title.bottom, outer: host.scrollHeight - host.clientHeight}
  })
  const start = await offsets()
  report.track = start
  assert.ok(start.range > 30 && start.titleBottom <= start.top + 1 && start.outer <= 1, JSON.stringify(start))
  if (!full) assert.ok(start.safe >= 14, '滚动条末端被切入圆角')
  assert.equal(await recent.getAttribute('aria-expanded'), 'true')
  await area.focus()
  assert.ok(await area.evaluate(focus))
  const atEnd = () => page.waitForFunction(() => {
    const e = document.querySelector('.detail-scroll')
    return e.scrollTop >= e.scrollHeight - e.clientHeight - 2
  })
  const home = () => page.waitForFunction(() => document.querySelector('.detail-scroll').scrollTop < 1)
  await page.keyboard.press('End')
  await atEnd()
  const end = await offsets()
  assert.ok(Math.abs(start.titleTop - end.titleTop) < .5 && end.outer <= 1)
  await page.waitForTimeout(130)
  await page.keyboard.press('Home')
  await home().catch(async e => {
    console.error('Home', await offsets(), await page.evaluate(() => document.activeElement.className))
    throw e
  })
  report.checks.push('展开资源、单层滚动、键盘首尾、固定标题')
  if (track && name !== 'webkit') {
    assert.equal(start.gutter, 15)
    const box = await area.boundingBox()
    const x = box.x + box.width - start.gutter / 2
    const thumb = box.height * box.height / (box.height + start.range)
    await page.mouse.move(x, box.y + thumb / 2)
    await page.mouse.down()
    await page.mouse.move(x, box.y + box.height - 1, {steps: 15})
    await page.mouse.up()
    report.drag = (await offsets()).offset
    assert.ok(report.drag >= start.range - 2, JSON.stringify(report))
    await area.focus()
    await page.keyboard.press('Home')
    await home()
    report.checks.push('15px 常驻滑块拖到底')
  }
  if (touch && name !== 'webkit') {
    const cdp = await page.context().newCDPSession(page)
    const x = Math.floor(width / 2), dy = Math.min(140, start.bottom - start.top - 60)
    const point = y => ({x, y: Math.floor(y)})
    const send = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints})
    await send('touchStart', point(start.bottom - 25))
    for (let i = 1; i <= 6; i++) await send('touchMove', point(start.bottom - 25 - dy * i / 6))
    await send('touchEnd')
    await page.waitForFunction(() => document.querySelector('.detail-scroll').scrollTop > 24)
    await cdp.detach()
    report.checks.push('触摸滑动')
  }
  const pick = detail.locator('.group input[type=checkbox]').first()
  await pick.focus()
  await page.keyboard.press('Space')
  const match = await verify('.apl-source-match', false)
  await match.getByRole('button', {name: '取消'}).click()
  await match.waitFor({state: 'detached'})
  await page.waitForFunction(() => document.activeElement?.matches('.group input[type=checkbox]'))
  assert.equal(await pick.isChecked(), false)
  await page.keyboard.press('Space')
  await match.getByRole('button', {name: '确定'}).click()
  await match.waitFor({state: 'detached'})
  await detail.locator('.apl-choice-summary').click()
  const review = await verify('.apl-source-review', false)
  await review.locator('.review-back').click()
  await review.waitFor({state: 'detached'})
  await detail.locator('.v-card-title button').first().click()
  await detail.waitFor({state: 'detached'})
  await page.locator('.apl-source .apl-source-back').click()
  await page.locator('.apl-source').waitFor({state: 'detached'})
  await button('关闭添加订阅').click()
  await add.waitFor({state: 'detached'})
  await page.waitForFunction(() => !document.querySelector('[data-glass=sheet]'))
  assert.ok(await trigger.evaluate(focus), '关闭最后一个窗口后还原焦点')
  report.checks.push('键盘选组、取消、确认、核对、逐层返回、释放材质')
  // 走通另一条路径，确认交接给编辑器后只保留一个窗口，关闭时不提交。
  await trigger.click()
  await add.locator('.browse').first().click()
  await first.click()
  await pick.focus()
  await page.keyboard.press('Space')
  await match.getByRole('button', {name: '确定'}).click()
  await match.waitFor({state: 'detached'})
  await detail.locator('.basket').getByRole('button', {name: '下一步'}).click()
  await page.locator('.ani-batch-card .apl-editor-scroll').waitFor()
  const batch = await verify('.ani-batch-card', full)
  await detail.waitFor({state: 'detached'})
  assert.equal(await page.locator('.v-dialog.v-overlay--active:not([inert])').count(), 1)
  await batch.getByRole('button', {name: '关闭确认订阅'}).click()
  await batch.waitFor({state: 'detached'})
  await page.waitForFunction(() => !document.querySelector('[data-glass=sheet]'))
  report.afterClose = await trigger.evaluate(focus)
  assert.ok(report.afterClose, '关闭确认订阅后还原焦点')
  report.checks.push('确认订阅信息、关闭且不提交')
  return report
})
