import assert from 'node:assert/strict'
import {chromium, webkit} from 'playwright'
import {stripes} from './glassPattern.mjs'

// node tools/acceptance/glassCenter.mjs [待测演示站] [c1 演示站] [--mobile] [--popup] [--edge] [--observe]
// 默认测吸顶栏。--popup 改测实际月份菜单。--observe 在采基线时保留指标和判定，不因阈值退出。
const args = process.argv.slice(2)
const sites = args.filter(arg => !arg.startsWith('--'))
if (!sites.length) sites.push('http://127.0.0.1:18794/')
assert.ok(sites.length <= 2 && args.every(a => sites.includes(a) || ['--edge', '--mobile', '--popup', '--observe'].includes(a)))
const urls = sites.map(site => {
  const url = new URL(site)
  assert.ok(url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname) && !url.username && !url.password)
  return new URL('#/subscriptions', url)
})
const mobile = args.includes('--mobile')
const edge = args.includes('--edge')
const popup = args.includes('--popup')
const viewport = mobile ? {width: 390, height: 844} : {width: 1320, height: 866}
const pattern = Buffer.from(stripes(160, 0).split(',')[1], 'base64')
const frame = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
const round = value => Math.round(value * 100) / 100

// 真实字框与最终前景色。仅在测试页将颜色转成 sRGB，计入祖先的不透明度。
function labels(surface) {
  const ctx = document.createElement('canvas').getContext('2d')
  return [...surface.querySelectorAll('.statuses button, .month-trigger span, .summary button, .summary [role=status], .months [role=option] > span')].map(el => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const {x, y, width, height} = range.getBoundingClientRect()
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = getComputedStyle(el).color
    ctx.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
    let alpha = a / 255
    for (let p = el; p; p = p.parentElement) alpha *= Number(getComputedStyle(p).opacity)
    return {text: el.innerText.trim(), x, y, width, height, rgb: [r, g, b], alpha}
  })
}

// 只读取合成场景最终截图。中心与上下边带共用同一横坐标，避开选中片及海报间隙。
async function analyze({shots, clip, bands, words, stripes}) {
  const frames = await Promise.all(shots.map(async png => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + png
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.width
    canvas.height = img.height
    const ctx = canvas.getContext('2d', {willReadFrequently: true})
    ctx.drawImage(img, 0, 0)
    return ctx
  }))
  function pixels(rect, ctx = frames[0]) {
    const x = Math.ceil(rect.x - clip.x), y = Math.ceil(rect.y - clip.y)
    const w = Math.floor(rect.x + rect.width - clip.x) - x, h = Math.floor(rect.y + rect.height - clip.y) - y
    if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > ctx.canvas.width || y + h > ctx.canvas.height) throw Error('采样区超出截图')
    return ctx.getImageData(x, y, w, h).data
  }
  // 同一画面的白字减黑字，消除背景色。两份字形覆盖率逐像素比较，能发现只移动像素、不改布局的滤镜。
  if (frames.length === 4) return Math.max(...words.map(word => {
    const [a, b, c, d] = frames.map(ctx => pixels(word, ctx))
    let diff = 0, ink = 0
    for (let i = 0; i < a.length; i++) {
      const on = Math.max(0, b[i] - a[i]), off = Math.max(0, d[i] - c[i])
      diff += Math.abs(on - off)
      ink += Math.max(on, off)
    }
    if (!ink) throw Error('未检测到字形 ' + word.text)
    return diff / ink
  }))
  // 红蓝纯色用于测透色。两张反相竖条用于量出残留细节，逐像素取绝对值，避免条纹均值相消。
  if (frames.length === 2) return bands.map(band => {
    const [a, b] = frames.map(ctx => pixels(band, ctx))
    let sum = 0
    for (let i = 0; i < a.length; i += 4) {
      if (stripes) sum += (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3
      else sum += ((a[i] - b[i]) + (b[i + 2] - a[i + 2])) / 2
    }
    return sum * 4 / a.length
  })
  function lum(rgb) {
    return [.2126, .7152, .0722].reduce((sum, w, i) => {
      const c = rgb[i] / 255
      return sum + w * (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)
    }, .05)
  }
  let ratio = Infinity, label
  for (const word of words) {
    const data = pixels(word)
    for (let p = 0; p < data.length; p += 4) {
      const bg = data.subarray(p, p + 3)
      const fg = word.rgb.map((c, i) => word.alpha * c + (1 - word.alpha) * bg[i])
      const v = lum(fg) / lum(bg)
      if (Math.max(v, 1 / v) < ratio) {
        ratio = Math.max(v, 1 / v)
        label = word.text
      }
    }
  }
  return {ratio, label}
}

async function measure(browser, url, colorScheme) {
  const context = await browser.newContext({
    viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1,
    locale: 'zh-CN', colorScheme, serviceWorkers: 'block',
  })
  try {
    const errors = []
    await context.routeWebSocket('**/*', ws => ws.close())
    await context.route('**/*', route => {
      const req = route.request(), target = new URL(req.url())
      if (req.method() !== 'GET' || /\/api(\/|$)/i.test(target.pathname)) {
        errors.push(req.method() + ' ' + target.pathname)
        return route.abort()
      }
      if (req.resourceType() === 'image') return route.fulfill({contentType: 'image/png', body: pattern})
      return target.origin === url.origin ? route.continue() : route.abort()
    })
    await context.addInitScript(() => localStorage.setItem('ani-webui-tahoe-liquid-glass', 'true'))
    const page = await context.newPage()
    page.setDefaultTimeout(6000)
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(url.href)
    await page.locator('.demo-note').first().waitFor({state: 'attached'})
    assert.equal(await page.locator('html').getAttribute('data-ani-mode'), colorScheme)
    const bar = page.locator('.library .filters.can-pin')
    if (!popup) {
      await bar.locator('.statuses button').nth(1).evaluate(el => el.click())
      await bar.locator('.summary button').waitFor()
    } else {
      // 手机选择状态后会出现第二行，菜单顶边下方将多一层玻璃。改用未筛选状态打开。
      await bar.locator('.month-trigger').waitFor()
    }
    await page.evaluate(() => document.fonts.ready)
    // 菜单需要更大的纵向空间，选第二个完整网格行，给打开后重新对齐留出滚动距离。
    const row = await page.locator('.shelf .cover-paint image').evaluateAll((images, popup) => {
      const rows = new Map()
      for (const image of images) {
        const rect = image.getBoundingClientRect()
        const y = Math.round(scrollY + rect.top)
        if (!rows.has(y)) rows.set(y, [])
        rows.get(y).push({x: rect.x, y, width: rect.width, height: rect.height})
      }
      return [...rows.values()].sort((a, b) => b.length - a.length)[popup ? 1 : 0]
    }, popup)
    assert.ok(row?.length >= 2)
    const top = await bar.evaluate(el => parseFloat(getComputedStyle(el).top) + el.offsetHeight / 2)
    await page.evaluate(y => scrollTo({top: y, behavior: 'instant'}), row[0].y + row[0].height * .45 - top)
    await page.locator('.filters.pinned .lg-layer:visible').waitFor()
    await page.waitForTimeout(450)
    const surface = popup ? page.locator('.apl-month-overlay .lg-popover') : bar
    if (popup) {
      const open = async () => {
        await bar.locator('.month-trigger').evaluate(el => el.click())
        await surface.locator('.months').waitFor()
        await page.waitForTimeout(355)
      }
      // 不改菜单的原生定位。先量实际展开位置，再把同一整排海报滚到菜单下，避开底部的进度渐变。
      await open()
      const box = await surface.boundingBox()
      await page.keyboard.press('Escape')
      await surface.waitFor({state: 'hidden'})
      const y = row[0].y + Math.max(6, (row[0].height - box.height) * .25) - box.y
      await page.evaluate(top => scrollTo({top, behavior: 'instant'}), y)
      await frame(page)
      await open()
    }
    const rect = await surface.boundingBox()
    const clip = {x: Math.floor(rect.x), y: Math.floor(rect.y), width: Math.ceil(rect.width) + 1, height: Math.ceil(rect.height) + 1}
    const target = rect.x + rect.width / 2
    const centers = popup ? [] : row.map(r => r.x + r.width / 2)
    if (popup) {
      const filters = await bar.boundingBox()
      assert.ok(rect.y >= filters.y + filters.height - 1, '菜单上沿被筛选栏遮挡')
      for (const r of row) {
        const left = Math.max(rect.x + 40, r.x + 38)
        const right = Math.min(rect.x + rect.width - 40, r.x + r.width - 38)
        if (left <= right) centers.push(Math.min(right, Math.max(left, target)))
      }
      assert.ok(centers.length, '找不到连续的海报采样区')
    }
    const x = centers.sort((a, b) => Math.abs(a - target) - Math.abs(b - target))[0]
    const sample = {x: Math.round(x) - 16, y: Math.round(rect.y + rect.height / 2) - 6, width: 32, height: 12}
    assert.ok(sample.x >= rect.x + 12 && sample.x + sample.width <= rect.x + rect.width - 12 &&
      sample.y >= rect.y + 12 && sample.y + sample.height <= rect.y + rect.height - 12)
    // 跳过最外侧亮线，采上边第 1–4px 和下边倒数第 1–4px，以免两种方向的高光互相抵消。
    const bands = [sample, {...sample, y: Math.round(rect.y) + 1, height: 4},
      {...sample, y: Math.round(rect.y + rect.height) - 5, height: 4}]
    const words = await surface.evaluate(labels)
    assert.equal(words.length, popup ? 4 : 6)
    async function shot(color) {
      const root = popup ? '.month-menu' : '.library .filters'
      const png = await page.screenshot({clip, scale: 'css', style: `
        ${root}, ${root} * { -webkit-text-fill-color: ${color} !important }
        ${root} svg { visibility: hidden !important }
        ${popup ? '.shelf .art :is(.score, .play, .progress) { visibility: hidden !important }' : ''}
      `})
      return png.toString('base64')
    }
    // 暂停实际滤镜位移，核对文字框。允许中心有比边缘更弱的折射。
    const id = await surface.locator('.lg-layer').evaluate(el => el.style.getPropertyValue('--lg-image-filter').match(/#tahoe-lens-\d+/)?.[0])
    assert.ok(id)
    const map = page.locator(id + ' feDisplacementMap')
    const scale = await map.getAttribute('scale')
    assert.ok(Number(scale) > 0)
    const shots = [await shot('black'), await shot('white')]
    await map.evaluate(el => el.setAttribute('scale', '0'))
    await frame(page)
    assert.deepEqual(await surface.evaluate(labels), words)
    shots.push(await shot('black'), await shot('white'))
    await map.evaluate((el, value) => el.setAttribute('scale', value), scale)
    const glyphDiff = await page.evaluate(analyze, {shots, clip, words})
    assert.ok(glyphDiff < .02, '开关位移时最差字形差异 ' + glyphDiff)

    async function capture(fill) {
      // 只改当前演示标签页中与采样面相交的封面，不访问或导出应用的投影缓冲。
      const count = await page.evaluate(async ({clip, fill}) => {
        const tile = document.createElement('canvas')
        tile.width = tile.height = 160
        const ctx = tile.getContext('2d')
        if (typeof fill === 'string') {
          ctx.fillStyle = fill
          ctx.fillRect(0, 0, 160, 160)
        } else {
          for (let x = 0; x < 160; x += 3) {
            ctx.fillStyle = ((x / 3) + fill) % 2 ? 'white' : 'black'
            if (fill < 2) ctx.fillRect(x, 0, 3, 160)
            else ctx.fillRect(0, x, 160, 3)
          }
        }
        const src = tile.toDataURL()
        const covers = [...document.querySelectorAll('.shelf .cover-paint image')].filter(el => {
          const rect = el.getBoundingClientRect()
          return rect.top <= clip.y && rect.bottom >= clip.y + clip.height
        })
        await Promise.all(covers.map(el => new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('合成封面未加载')), 3000)
          el.addEventListener('load', () => {clearTimeout(timer); resolve()}, {once: true})
          el.setAttribute('href', src)
        })))
        return covers.length
      }, {clip, fill})
      assert.equal(count, row.length)
      await frame(page)
      await page.waitForTimeout(110)
      assert.deepEqual(await surface.evaluate(labels), words)
      assert.deepEqual(await surface.boundingBox(), rect)
      return shot('transparent')
    }
    const pair = async (a, b, stripes, regions = bands) => page.evaluate(analyze, {
      shots: [await capture(a), await capture(b)], clip, bands: regions, stripes,
    })
    const [delta, upper, lower] = await pair('#f00', '#00f', false)
    const [centerHF, upperHF, lowerHF] = await pair(0, 1, true)
    const contrast = async fill => page.evaluate(analyze, {shots: [await capture(fill)], clip, words})
    const black = await contrast('#000'), white = await contrast('#fff')
    // 吸顶栏比画廊宽，右边通常正好落在海报外。上面的测量完成后，再将一张合成海报平移至右边下方。
    // 同一幅图上，从右向内 1–4px 和 24–35px 对照。保留前景、浮层和滤镜的原始尺寸及定位。
    const right = Math.round(rect.x + rect.width)
    const side = [{...sample, x: right - 36, width: 12}, {...sample, x: right - 5, width: 4}]
    await page.evaluate(({clip, right}) => {
      const center = right - 20
      const images = [...document.querySelectorAll('.shelf .cover-paint image')].map(el => {
        const r = el.getBoundingClientRect()
        return {el, r, dx: center - (r.x + r.width / 2)}
      }).filter(({r}) => r.top <= clip.y && r.bottom >= clip.y + clip.height)
      const {el, dx} = images.sort((a, b) => Math.abs(a.dx) - Math.abs(b.dx))[0]
      el.closest('.art').style.zIndex = '1'
      const holder = el.closest('.cover-hit')
      holder.style.setProperty('transition', 'none', 'important')
      holder.style.left = dx + 'px'
      const r = el.getBoundingClientRect()
      if (r.left > right - 40 || r.right < right + 8) throw Error('右侧没有完整的测试底图 ' + JSON.stringify({r, dx, right}))
    }, {clip, right})
    await frame(page)
    const [rightBody, rightDelta] = await pair('#f00', '#00f', false, side)
    // 测沿右边的横条及垂直于右边的竖条，区分纹理泄露与窄采样带内一块纯色的偏移。
    const [, rightAcross] = await pair(0, 1, true, side)
    const [, rightHF] = await pair(2, 3, true, side)
    assert.deepEqual(errors, [])
    const low = v => [round(v.ratio), v.label]
    return {sample, bands: [...bands, ...side], delta, upper, lower, rightBody, rightDelta, rightHF, rightAcross,
      rimDelta: (upper + lower) / 2,
      gap: (Math.abs(upper - delta) + Math.abs(lower - delta)) / 2,
      centerHF, rimHF: (upperHF + lowerHF) / 2, peakHF: Math.max(upperHF, lowerHF),
      min: Math.min(black.ratio, white.ratio), black: low(black), white: low(white), glyphDiff}
  } finally {
    await context.close()
  }
}

function metrics(m) {
  return {delta: round(m.delta), rimDelta: round(m.rimDelta), topBottom: [round(m.upper), round(m.lower)],
    gap: round(m.gap), centerHF: round(m.centerHF), rimHF: round(m.rimHF), peakHF: round(m.peakHF),
    rightBody: round(m.rightBody), rightDelta: round(m.rightDelta), rightHF: round(m.rightHF), rightAcross: round(m.rightAcross)}
}

function checks(now, base) {
  // 红蓝通道差至少为满幅四分之一。双站保留 c1 中心透色，不以压低整体对比来消除边带。
  const center = now.delta >= 64 && (!base || Math.abs(now.delta - base.delta) <= Math.max(2, base.delta * .05))
  // 上下边带分别算到中心的距离。原本就偏淡的边带，允许高光抵消一部分色差改善，
  // 此时需要绝对差仍下降且细条残留至少减半。各边独立设限，避免一边完全遮住后被平均值掩盖。
  const close = now.gap <= Math.max(5, now.delta * .06)
  const softer = base && now.rimDelta <= now.delta && base.rimDelta <= base.delta &&
    now.gap < base.gap && now.rimHF <= base.rimHF * .5
  const rim = Math.max(Math.abs(now.upper - now.delta), Math.abs(now.lower - now.delta)) <= now.delta / 3 &&
    (!base || close || now.gap <= base.gap * .75 || softer)
  const detail = now.peakHF <= now.delta * (popup ? .2 : .35) && (!base || now.rimHF <= Math.max(5, base.rimHF * .75))
  const right = now.rightBody >= 64 && Math.abs(now.rightDelta - now.rightBody) <= now.rightBody / 4 &&
    now.rightHF <= now.rightBody * .35 && now.rightAcross <= now.rightBody * .4
  return {center, rim, detail, right, contrast: now.min >= 4.5}
}

for (const engine of edge ? [chromium] : [chromium, webkit]) {
  const browser = await engine.launch(edge ? {channel: 'msedge'} : {})
  try {
    for (const mode of ['light', 'dark']) {
      const now = await measure(browser, urls[0], mode)
      const base = urls[1] && await measure(browser, urls[1], mode)
      if (base) assert.deepEqual(now.bands, base.bands)
      const gain = base && round(100 * (now.delta / base.delta - 1))
      const result = checks(now, base)
      const failed = Object.keys(result).filter(k => !result[k])
      const passed = failed.length === 0
      console.log(JSON.stringify({engine: edge ? 'edge' : engine.name(), width: viewport.width, mode, surface: popup ? 'popup' : 'bar',
        sample: now.sample, ...metrics(now), base: base && metrics(base), gainPct: gain,
        black: now.black, white: now.white, labelsStable: true, glyphDiffPct: round(now.glyphDiff * 100), failed, passed}))
      if (!passed && !args.includes('--observe')) process.exitCode = 1
    }
  } finally {
    await browser.close()
  }
}
