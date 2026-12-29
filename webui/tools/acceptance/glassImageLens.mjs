import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripes } from './glassPattern.mjs'
import { webkit } from 'playwright'
import ts from 'typescript'

// node tools/acceptance/glassImageLens.mjs。双色条纹由本机生成，页面、图片均不联网。
const js = ['optics', 'imageLens'].map((name) => {
  const source = readFileSync(new URL('../../src/presets/apple/glass/' + name + '.ts', import.meta.url), 'utf8')
  return ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText
}).join('\n')

function fixture(img) {
  return `<!doctype html><meta name=viewport content="width=device-width, initial-scale=1">
  <style>
  body{background:#0000ff;margin:0;height:1800px}
  .spotlight,.poster,.art,form{position:absolute;left:16px;width:304px;height:160px;overflow:hidden}
  .spotlight{top:16px}.poster{top:176px}.art{top:496px}form{top:864px}
  .background,.picture,.cover-hit,.cover-paint,img,canvas{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
  .lg-layer{display:block;position:fixed;left:16px;width:304px;height:64px;border-radius:32px;background:#00f}
  .lg-layer[data-glass=media]{top:48px}.lg-layer[data-glass=dock]{bottom:16px}
  canvas{filter:var(--lg-image-filter);pointer-events:none}
  </style>
  <div class=apl-shell><main>
  <section class=spotlight><div class=background><img class=key-art src="${img}"></div></section>
  <div class=poster><span class=picture><img src="${img}"></span></div>
  <div class=art><div class=cover-hit><svg class=cover-paint><image width="100%" height="100%"
    preserveAspectRatio="xMidYMid slice" href="${stripes(320, 0)}"></image></svg></div></div>
  <form><div class=poster style="top:0"><span class=picture><img src="${img}"></span></div></form>
  </main>
  <span class=lg-layer data-glass=media><canvas></canvas></span>
  <span class=lg-layer data-glass=dock><canvas></canvas></span></div>`
}

// 只分析离线合成条纹的最终浏览器截图，不碰应用投影缓冲。
async function read(page, y, x = 148, dy = 32) {
  const png = await page.screenshot({ scale: 'css', clip: { x: 16 + x, y: y + dy, width: 1, height: 1 } })
  return page.evaluate(async (url) => {
    const image = new Image()
    image.src = url
    await image.decode()
    const probe = document.createElement('canvas').getContext('2d')
    probe.drawImage(image, 0, 0)
    return [...probe.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => Number(v > 127)).join('')
  }, 'data:image/png;base64,' + png.toString('base64'))
}

async function check(browser, mobile) {
  const page = await browser.newPage({
    viewport: { width: mobile ? 390 : 1320, height: 320 }, deviceScaleFactor: mobile ? 3 : 1,
    isMobile: mobile, hasTouch: mobile,
  })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', (r) => {
    if (r.request().isNavigationRequest()) return r.fulfill({ contentType: 'text/html', body: fixture(stripes(304, 0)) })
    errors.push(r.request().url())
    return r.abort()
  })
  await page.goto('https://fixture.invalid/ani/#/dashboard')
  await page.addScriptTag({ type: 'module', content: js + `
    window.draws = 0
    const draw = CanvasRenderingContext2D.prototype.drawImage
    CanvasRenderingContext2D.prototype.drawImage = function(source, ...args) {
      if (this.canvas.isConnected) {
        if (!source.matches('.key-art, .poster img, .cover-paint image') || source.closest('form')) throw Error('unexpected image')
        window.draws++
      }
      return draw.call(this, source, ...args)
    }
    window.release = Array.from(document.querySelectorAll('.lg-layer'), el => {
      let stop
      return mountLens(el, { radius: 999, rim: 16, depth: 8 }, mode => {
        stop?.()
        stop = mode === 'image' ? bindImageLens(el, el.querySelector('canvas')) : undefined
      })
    })
  ` })
  await page.waitForFunction(() => window.draws >= 2, null, { timeout: 3000 })
  assert.equal(await read(page, 48), '110')
  assert.equal(await read(page, 48, 2), '010')
  assert.equal(await read(page, 240, 148, 2), '100')
  await page.evaluate(() => {
    const art = document.querySelector('.key-art')
    art.style.translate = '-8px 0'
    art.dispatchEvent(new Event('touchmove', { bubbles: true }))
  })
  await page.waitForTimeout(50)
  assert.equal(await read(page, 48), '010')
  await page.evaluate((src) => {
    const current = document.querySelector('.background')
    const next = current.cloneNode(true)
    next.firstElementChild.style.translate = ''
    next.firstElementChild.src = src
    current.replaceWith(next)
  }, stripes(304, 0))
  await page.waitForTimeout(90)
  assert.equal(await read(page, 48), '110')
  await page.evaluate(() => scrollTo(0, 8))
  await page.waitForTimeout(50)
  assert.equal(await read(page, 240), '100')
  // SVG 原图比画框宽 16px，应居中裁掉两边各 8px。
  await page.evaluate(() => scrollTo(0, 288))
  await page.waitForTimeout(120)
  assert.equal(await read(page, 240), '010')
  await page.evaluate(() => scrollTo(0, 656))
  await page.waitForTimeout(75)
  assert.equal(await read(page, 240), '001')
  await page.evaluate(() => scrollTo(0, 0))
  await page.waitForTimeout(100)
  // 模拟 KeepAlive 卸下再装回路由，确认浮在页面外的底栏不保留上一页封面。
  await page.evaluate(() => {
    const main = document.querySelector('main')
    window.parked = [...main.children]
    main.replaceChildren(document.createElement('form'))
    location.hash = '/settings'
  })
  await page.waitForTimeout(60)
  assert.equal(await read(page, 240), '001')
  await page.evaluate(() => {
    document.querySelector('main').replaceChildren(...window.parked)
    location.hash = '/dashboard'
  })
  await page.waitForTimeout(100)
  assert.equal(await read(page, 240), '110')
  const count = await page.evaluate(() => window.draws)
  await page.waitForTimeout(120)
  assert.equal(await page.evaluate(() => window.draws), count)
  await page.evaluate(() => { window.release.forEach(stop => stop()); scrollTo(0, 288) })
  await page.waitForTimeout(80)
  assert.equal(await page.evaluate(() => window.draws), count)
  assert.equal(await page.locator('canvas[width="0"]').count(), 2)
  assert.deepEqual(errors, [])
  await page.close()
  console.log('WebKit ' + browser.version(), mobile ? '390px 3x' : '1320px 1x', 'passed')
}

const browser = await webkit.launch()
try {
  await check(browser, false)
  await check(browser, true)
} finally {
  await browser.close()
}
