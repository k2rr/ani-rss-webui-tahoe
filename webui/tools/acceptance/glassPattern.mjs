import { crc32, deflateSync } from 'node:zlib'

// 两个独立颜色通道，分别测量水平和垂直方向的偏移。
export function stripes(width, offset) {
  function chunk(name, bytes) {
    const body = Buffer.concat([Buffer.from(name), bytes])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(bytes.length)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(160, 4)
  header[8] = 8
  header[9] = 2
  const data = Buffer.alloc(160 * (1 + width * 3))
  for (let y = 0; y < 160; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * (1 + width * 3) + 1 + x * 3
      data[i] = (x + offset) % 16 < 8 ? 255 : 0
      data[i + 1] = y % 16 < 8 ? 255 : 0
    }
  }
  return 'data:image/png;base64,' + Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(data)), chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64')
}

// 在实际的订阅页保留光照、磨砂和文字，单独关闭位移，比较最终合成像素。
// 只使用上面的本地条纹。分别计算倒角与内侧的平均偏折和峰值，字框单独比较。
export async function displacement(page, filter) {
  const shot = async () => {
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
    const clip = await filter.boundingBox()
    const png = await page.screenshot({scale: 'css', clip})
    return 'data:image/png;base64,' + png.toString('base64')
  }
  const before = await shot()
  const findLabels = () => filter.locator('.statuses button').evaluateAll(buttons => buttons.map(el => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const {x, y, width, height} = range.getBoundingClientRect()
    return [x, y, width, height]
  }))
  const labels = await findLabels()
  const id = await filter.locator('.lg-layer').evaluate(el => el.style.getPropertyValue('--lg-image-filter').match(/#tahoe-lens-\d+/)?.[0])
  if (!id) throw Error('订阅页没有安装折射贴图')
  const map = page.locator(id + ' feDisplacementMap')
  const scale = await map.getAttribute('scale')
  let after
  try {
    await map.evaluate(el => el.setAttribute('scale', '0'))
    after = await shot()
    if (!labels.length || JSON.stringify(labels) !== JSON.stringify(await findLabels())) throw Error('订阅筛选文字移动')
  } finally {
    await map.evaluate((el, value) => el.setAttribute('scale', value), scale)
  }
  return page.evaluate(async urls => {
    const [a, b] = await Promise.all(urls.map(async url => {
      const img = new Image()
      img.src = url
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      const ctx = canvas.getContext('2d')
      ctx.drawImage(img, 0, 0)
      return ctx.getImageData(0, 0, img.width, img.height)
    }))
    let edgePeak = 0, centerPeak = 0, edge = 0
    let outer = 0, inner = 0, outerN = 0, innerN = 0
    for (let y = 1; y < a.height - 1; y++) {
      const d = Math.min(y, a.height - y - 1)
      for (let x = 32; x < a.width - 32; x++) {
        const i = (a.width * y + x) * 4
        const delta = Math.max(...[0, 1, 2].map(k => Math.abs(a.data[i + k] - b.data[i + k])))
        if (d < 6) {
          outer += delta
          outerN++
          if (delta > 24) edge++
          edgePeak = Math.max(edgePeak, delta)
        }
        if (d >= 12) {
          inner += delta
          innerN++
          centerPeak = Math.max(centerPeak, delta)
        }
      }
    }
    return {edge, edgePeak, centerPeak, edgeMean: outer / outerN, centerMean: inner / innerN}
  }, [before, after])
}

// 取清除前景后的实际合成像素，覆盖浅深模式和选区的明暗渐变。
export async function contrast(button) {
  const color = await button.evaluate(el => {
    el.style.setProperty('-webkit-text-fill-color', 'transparent')
    return getComputedStyle(el).color.match(/\d+/g).slice(0, 3).map(Number)
  })
  const image = await button.screenshot({
    scale: 'css',
    style: '.current :is(svg, .badge), .apl-segments button svg { visibility: hidden !important }',
  })
  return button.evaluate(async (el, {url, color}) => {
    el.style.removeProperty('-webkit-text-fill-color')
    const img = new Image()
    img.src = url
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.width
    canvas.height = img.height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const lum = (rgb) => [0.2126, 0.7152, 0.0722].reduce((acc, w, i) => {
      const c = rgb[i] / 255
      return acc + w * (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)
    }, .05)
    const ratios = []
    for (const x of [.25, .5, .75]) for (const y of [.2, .5, .8]) {
      const v = lum(ctx.getImageData(img.width * x, img.height * y, 1, 1).data) / lum(color)
      ratios.push(Math.max(v, 1 / v))
    }
    return Math.min(...ratios)
  }, {url: 'data:image/png;base64,' + image.toString('base64'), color})
}
