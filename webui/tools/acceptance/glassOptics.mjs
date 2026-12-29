import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium, webkit } from 'playwright'
import ts from 'typescript'

// node tools/acceptance/glassOptics.mjs。独立加载光学模块，页面及条纹均由测试创建。
const source = readFileSync(new URL('../../src/presets/apple/glass/optics.ts', import.meta.url), 'utf8')
const script = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const html = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
.stripes {
  background: repeating-linear-gradient(90deg, red 0 8px, black 8px 16px),
              repeating-linear-gradient(180deg, lime 0 8px, black 8px 16px);
  background-blend-mode: screen;
}
section { position: fixed; top: 16px; left: 16px; width: 304px; height: 96px }
.glass { isolation: isolate; z-index: 15; border-radius: var(--radius) }
i { position: absolute; inset: 0; z-index: -1; border-radius: inherit }
#back { backdrop-filter: var(--lg-refraction, none) }
#copy { filter: var(--lg-image-filter, none) }
</style>
<section class="stripes"></section>
<section class="glass"><i id="back"></i></section>
<section class="glass" style="top:128px"><i id="copy" class="stripes"></i></section>`

// 读取最终合成的截图。第一个矩形透过页面，第二个使用指定的背景副本。
async function sample(page, points) {
  const png = await page.screenshot({ scale: 'css', clip: { x: 16, y: 16, width: 304, height: 208 } })
  return page.evaluate(async ({ url, points }) => {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0)
    return [0, 112].map((top) => points.map(([x, y]) => {
      const [r, g] = ctx.getImageData(x, top + y, 1, 1).data
      return [r, g]
    }))
  }, { url: 'data:image/png;base64,' + png.toString('base64'), points })
}

async function check(page, native, radius) {
  const d = radius === 999 ? 15 : 6
  const points = [
    [2, 50], [301, 50], [148, 2], [148, 93],
    [d, d], [303 - d, d], [d, 95 - d], [303 - d, 95 - d],
    [78, 52], [225, 52], [150, 30], [150, 64],
    [150, 50], [152, 48], [153, 46], [149, 47],
  ]
  await page.evaluate((r) => document.body.style.setProperty('--radius', r + 'px'), radius)
  const before = await sample(page, points)
  await page.evaluate((r) => {
    window.release = Array.from(document.querySelectorAll('i'), (el) =>
      window.mountLens(el, { radius: r, rim: 16, depth: 8 }))
  }, radius)
  await page.waitForFunction(() => document.querySelectorAll('i:is([data-lens="native"],[data-lens="image"])').length === 2)
  assert.equal(await page.locator('filter').count(), 1)
  assert.equal(await page.locator('#back').getAttribute('data-lens'), native ? 'native' : 'image')
  await page.evaluate((r) => { location.hash = '/settings?radius=' + r }, radius)
  const after = await sample(page, points)
  // 直边仅翻转法线方向的条纹，四角同时翻转红绿两组。
  // 8–11 位于倒角以内的浅凸面，仍沿各自轴向偏折。12–15 紧邻光轴，不应偏移。
  for (const layer of [0, 1]) {
    for (const [i, point] of points.entries()) {
      for (const channel of [0, 1]) {
        const bends = i < 4 ? (i >> 1) === channel : i < 8 || (i < 12 && ((i - 8) >> 1) === channel)
        const shifted = (native || layer === 1) && bends
        const delta = Math.abs(before[layer][i][channel] - after[layer][i][channel])
        assert.ok(shifted ? delta > 200 : delta < 8,
          `radius=${radius} layer=${layer} xy=${point} channel=${channel} delta=${delta} shifted=${shifted}`)
      }
    }
  }
  await page.evaluate(() => {
    const copy = document.querySelector('#copy')
    copy.style.width = '640px'
    copy.style.height = '280px'
  })
  await page.waitForFunction(() => document.querySelectorAll('filter').length === 2)
  const area = await page.evaluate(async () => {
    const png = new Image()
    png.src = document.querySelectorAll('feImage')[1].getAttribute('href')
    await png.decode()
    return png.naturalWidth * png.naturalHeight
  })
  assert.ok(area > 0 && area <= 384 * 384)
  await page.evaluate(() => {
    window.release[0]()
    const copy = document.querySelector('#copy')
    copy.style.removeProperty('width')
    copy.style.removeProperty('height')
  })
  assert.equal(await page.locator('filter').count(), 1)
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => {
    window.release[1]()
    done()
  })))
  await page.waitForTimeout(140) // 验证调整尺寸后的延迟任务也已取消。
  assert.equal(await page.locator('svg, [data-lens], i[style*="--lg-"]').count(), 0)
}

async function checkBlockedCanvas(page) {
  await page.evaluate(() => {
    HTMLCanvasElement.prototype.toDataURL = () => {
      window.blocked = true
      throw new DOMException('Blocked in test', 'SecurityError')
    }
    window.dispose = window.mountLens(document.querySelector('#copy'), { radius: 16, rim: 8, depth: 4 })
  })
  await page.waitForFunction(() => window.blocked)
  assert.equal(await page.locator('#copy').getAttribute('data-lens'), 'plain')
  assert.equal(await page.locator('svg, i[style*="--lg-"]').count(), 0)
  await page.evaluate(() => window.dispose())
}

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch()
  try {
    for (const mobile of [false, true]) {
      const width = mobile ? 390 : 1320
      const page = await browser.newPage({
        viewport: { width, height: 740 }, deviceScaleFactor: mobile ? 3 : 1, isMobile: mobile, hasTouch: mobile,
      })
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.route('**/*', (route) => {
        if (route.request().isNavigationRequest()) return route.fulfill({ contentType: 'text/html', body: html })
        errors.push(route.request().url())
        return route.abort()
      })
      await page.goto('https://fixture.invalid/ani/index.html?device=lab#/subscriptions')
      await page.addScriptTag({ type: 'module', content: script + '\nwindow.mountLens = mountLens' })
      for (const radius of [16, 999]) await check(page, engine === chromium, radius)
      await checkBlockedCanvas(page)
      assert.deepEqual(errors, [])
      await page.close()
      console.log(`${engine.name()} ${browser.version()} ${width}px: passed`)
    }
  } finally {
    await browser.close()
  }
}
