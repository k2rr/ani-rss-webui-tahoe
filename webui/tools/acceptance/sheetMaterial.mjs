/** 用合成海报检查添加订阅的中心透色与正文对比度，并切换系统辅助显示偏好。 */
import assert from 'node:assert/strict'
import {matrix} from './demoMatrix.mjs'
import {contrast} from './glassPattern.mjs'

async function replacePosters(color) {
  const tile = document.createElement('canvas')
  const ctx = tile.getContext('2d')
  ctx.fillStyle = color
  ctx.fillRect(0, 0, tile.width, tile.height)
  const posters = [...document.querySelectorAll('.shelf .cover-paint image')].filter(el => {
    const rect = el.getBoundingClientRect()
    return rect.top <= innerHeight && rect.bottom > 0
  })
  const url = tile.toDataURL()
  await Promise.all(posters.map(el => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('合成图未加载')), 4000)
    el.addEventListener('load', () => {clearTimeout(timer); resolve()}, {once: true})
    el.setAttribute('href', url)
  })))
  return posters.length
}

async function colorChange(shots) {
  const data = await Promise.all(shots.map(async src => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + src
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.width
    canvas.height = img.height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0)
    return ctx.getImageData(0, 0, img.width, img.height)
  }))
  const [a, b] = data
  const bands = {center: [], side: []}
  // 只在两张截图的同一位置比较，避开圆角外部、按钮和动态高光。
  for (let y = Math.floor(a.height * .39); y < a.height * .9; y++) {
    for (let x = 4; x < a.width - 4; x++) {
      const band = x <= 12 || x >= a.width - 12 ? bands.side
        : x >= a.width * .24 && x < a.width * .76 ? bands.center : null
      if (band) {
        const i = (x + y * a.width) * 4
        band.push((a.data[i] - b.data[i] + b.data[i + 2] - a.data[i + 2]) / 2)
      }
    }
  }
  return Object.fromEntries(Object.entries(bands).map(([k, v]) => [k, +(v.reduce((s, n) => s + n, 0) / v.length).toFixed(2)]))
}

await matrix([
  {width: 1320, height: 800},
  {width: 1320, height: 800, dark: true},
  {width: 390, height: 844},
  {width: 390, height: 844, dark: true},
], async ({page, goto, button}) => {
  await goto('#/subscriptions')
  await page.locator('.shelf .cover-paint image').first().waitFor({state: 'attached'})
  await button('添加订阅').click()
  const card = page.locator('.ani-add-card')
  const layer = card.locator('[data-glass=sheet]')
  await layer.waitFor()
  await page.mouse.move(0, 0)
  await page.waitForTimeout(520)
  const rect = await card.boundingBox()
  const label = card.locator('.browse .secondary').first()
  const subject = card.locator('.browse strong').first()
  const paths = async () => Promise.all([label.boundingBox(), subject.boundingBox()])
  const words = await paths()
  const mode = await layer.getAttribute('data-lens')
  assert.ok(['native','image'].includes(mode))
  async function paint(color) {
    assert.ok(await page.evaluate(replacePosters, color))
    await page.waitForTimeout(235)
    assert.deepEqual(await paths(), words)
    assert.deepEqual(await card.boundingBox(), rect)
  }
  const capture = async color => {
    await paint(color)
    return (await page.screenshot({clip: rect, scale: 'css'})).toString('base64')
  }
  const change = await page.evaluate(colorChange, [await capture('#f00'), await capture('#00f')])
  assert.ok(change.center > 3 && change.side > 3, '透色不明显 ' + JSON.stringify(change))
  const ratios = []
  for (const color of ['#000', '#fff']) {
    await paint(color)
    for (const text of [subject, label]) ratios.push(+(await contrast(text)).toFixed(2))
  }
  assert.ok(Math.min(...ratios) >= 4.5, '黑白背景字色不足 ' + JSON.stringify(ratios))
  // 等待截图会错过切换初期。记录玻璃层刚卸下时的底色，确保没有一帧把标题直接画在海报上。
  await card.evaluate(el => {
    const observer = new MutationObserver(() => {
      if (el.querySelector('[data-glass=sheet]')) return
      observer.disconnect()
      const ctx = document.createElement('canvas').getContext('2d')
      ctx.fillStyle = getComputedStyle(el).backgroundColor
      ctx.fillRect(0, 0, 1, 1)
      el.dataset.firstSolidAlpha = String(ctx.getImageData(0, 0, 1, 1).data[3])
    })
    observer.observe(el, {childList: true})
  })
  await page.emulateMedia({contrast: 'more'})
  await page.waitForSelector('html[data-tahoe-glass=solid]')
  await layer.waitFor({state: 'detached'})
  assert.equal(await page.locator('.lg-layer').count(), 0)
  const firstSolidAlpha = Number(await card.getAttribute('data-first-solid-alpha'))
  assert.equal(firstSolidAlpha, 255, '移除玻璃时应立即恢复不透明底色')
  const solid = await page.evaluate(colorChange, [await capture('#f00'), await capture('#00f')])
  assert.ok(Math.abs(solid.center) < .5 && Math.abs(solid.side) < .5)
  await page.emulateMedia({contrast: 'no-preference', reducedMotion: 'reduce'})
  await layer.waitFor()
  assert.equal(await layer.getAttribute('data-lit'), null)
  await button('关闭添加订阅').click()
  await card.waitFor({state: 'detached'})
  // 从另一处入口打开并关闭，复核焦点与玻璃清理。
  await goto('#/dashboard')
  const open = page.locator('.dashboard [aria-label="添加订阅"]')
  await open.click()
  await layer.waitFor()
  await button('关闭添加订阅').click()
  await card.waitFor({state: 'detached'})
  assert.ok(await open.evaluate(el => document.activeElement === el))
  assert.equal(await page.locator('[data-glass="sheet"]').count(), 0)
  return {mode, change, ratios, firstSolidAlpha, solid}
})
