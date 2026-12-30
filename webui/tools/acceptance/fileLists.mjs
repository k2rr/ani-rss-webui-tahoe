/** 检查已订阅条目的预览与剧集窗口。长文件列表使用固定 15px 的压力样式。 */
import assert from 'node:assert/strict'
import {matrix, classic} from './demoMatrix.mjs'

await matrix([
  {width: 1320, height: 866, glass: false},
  {width: 1160, height: 675, dark: true},
  {width: 390, height: 750},
], async ({page, goto, button, width, height, name}) => {
  await goto('#/subscriptions')
  const more = page.locator('.shelf .more').first()
  await more.waitFor()
  await page.addStyleTag({content: classic})
  // 每一轮都使用同一条目与确定的集数，覆盖横向超长与纵向超长。
  await page.evaluate(() => {
    const mock = window.fetch
    window.fetch = async (input, init) => {
      const path = new URL(input.url ?? input, location.href).pathname
      if (path.endsWith('/previewAni')) return mock(input, {...init,
        body: JSON.stringify({...JSON.parse(init.body), currentEpisodeNumber: 30})})
      const response = await mock(input, init)
      if (!path.endsWith('/playDetail')) return response
      const envelope = await response.clone().json()
      const items = envelope.data?.items
      if (!items?.length) return response
      envelope.data.items = Array.from({length: 28}, (_, i) => ({...items[i % items.length],
        url: '/fixture/' + i + '.mkv', name: '长文件名样本'.repeat(15) + i + '.mkv'}))
      return Response.json(envelope)
    }
  })
  const results = []
  for (const [action, card, region, close] of [
    ['预览匹配结果', '.resource-sheet', '.resource-scroll', '关闭预览'],
    ['查看剧集', '.play-detail', '.episode-scroll', '关闭视频列表'],
  ]) {
    await more.click()
    await page.getByRole('menuitem', {name: action, exact: true}).click()
    const view = page.locator(card)
    const area = view.locator(region)
    await area.locator('li').first().waitFor()
    await page.waitForTimeout(360)
    const data = await area.evaluate(el => {
      const card = el.parentElement, host = card.parentElement
      const pos = el.getBoundingClientRect(), rect = host.getBoundingClientRect()
      const rows = [...el.querySelectorAll('li')]
      return {gap: rect.bottom - pos.bottom, gutter: el.offsetWidth - el.clientWidth,
        radius: parseFloat(getComputedStyle(host).borderBottomRightRadius), clip: getComputedStyle(host).overflowY,
        outer: card.scrollHeight - card.clientHeight, overX: el.scrollWidth - el.clientWidth,
        range: el.scrollHeight - el.clientHeight, rows: rows.length,
        rowsInView: rows.filter(li => li.getBoundingClientRect().bottom <= pos.bottom + .5).length,
        viewport: [innerWidth, innerHeight]}
    })
    assert.ok(data.overX <= 1 && data.outer <= 1, JSON.stringify(data))
    if (width > 700) {
      assert.ok(data.radius >= 15 && ['clip','hidden'].includes(data.clip) && data.gap >= 12, JSON.stringify(data))
      if (name !== 'webkit' && data.range > 1) assert.equal(data.gutter, 15)
    } else assert.equal(data.radius, 0)
    assert.ok(data.range > 20, '需要可滚动的长文件清单 ' + JSON.stringify(data))
    if (width === 1320 && height === 866 && card === '.resource-sheet') assert.ok(data.rowsInView >= 8, JSON.stringify(data))
    await area.focus()
    await page.keyboard.press('End')
    // Edge 的 End 动画可能先停在距底部 1px 的一帧。滚动距离是整数，
    // 行边界却含小数，在同一帧同时检查距离和可见范围，避免提前取样。
    await page.waitForFunction(selector => {
      const el = document.querySelector(selector)
      const rect = el.getBoundingClientRect()
      const last = el.querySelector('li:last-child').getBoundingClientRect()
      return el.scrollTop >= el.scrollHeight - el.clientHeight - 1 &&
        last.top > rect.top && last.bottom <= rect.bottom + 1
    }, region)
    if (card === '.resource-sheet') {
      await view.getByRole('button', {name: '选择', exact: true}).click()
      await view.locator('.selection').waitFor()
      await view.getByRole('button', {name: '完成', exact: true}).click()
      await view.locator('.selection').waitFor({state: 'detached'})
    }
    await button(close).click()
    await view.waitFor({state: 'detached'})
    results.push({action, ...data})
  }
  return {results}
})
