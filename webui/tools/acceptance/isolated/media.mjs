import { resolve } from 'node:path'
if (process.env.ANI_LOCAL_LAB !== resolve('isolated')) throw Error('请从 exercise.py 启动本机临时服务')
import { createRequire } from 'node:module'
import { chromium, webkit } from 'playwright'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { channelProbe } from './pcm.mjs'
const env = process.env
const engine = env.ENGINE || 'chromium',
  width = Number(env.W || 1320),
  height = Number(env.H || 850)
const base = 'http://localhost:18793/' + (env.ROOT ? '' : 'ani/')
const [video = 'mkv', sub = 'srt'] = process.argv.slice(2)
if (!['mkv', 'mp4', 'webm', 'none'].includes(video) || !['srt', 'ass', 'none'].includes(sub))
  throw new Error('Unknown test')
const prefix = env.LABEL || 'media-' + engine + '-' + width + '-' + video + '-' + sub
if (env.CHECK_PCM) assert.equal(engine, 'chromium')
const browser = await { chromium, webkit }[engine].launch({
  headless: true,
  ...(env.CHECK_PCM ? { args: ['--mute-audio'] } : {}),
})
const context = await browser.newContext({
  locale: 'zh-CN',
  viewport: { width, height },
  colorScheme: 'dark',
  hasTouch: width <= 900,
  isMobile: width <= 900,
  reducedMotion: env.REDUCE ? 'reduce' : 'no-preference',
  serviceWorkers: 'block',
})
const page = await context.newPage()
if (env.REJECT_AUDIO) {
  await page.addInitScript(() => {
    if (!location.pathname.endsWith('/apple-player/play.html')) return
    const add = MediaSource.prototype.addSourceBuffer
    let denied = false
    MediaSource.prototype.addSourceBuffer = function (type) {
      if (!denied && type.startsWith('audio/')) {
        denied = true
        throw new DOMException('Synthetic audio unavailable', 'QuotaExceededError')
      }
      return add.call(this, type)
    }
  })
}
const jitter = Number(env.AUDIO_DELAY || 0)
if (jitter) {
  // 保持消息内容与先后顺序。只把音轨初始化及紧随的消息延后，复现慢设备的分发时序。
  await page.addInitScript((lag) => {
    if (!location.pathname.endsWith('/apple-player/play.html')) return
    window.testBufferLog = []
    const WorkerBase = window.Worker
    window.Worker = class extends WorkerBase {
      constructor(url, options) {
        super(url, options)
        if (!String(url).includes('/src/player.worker.js')) return
        let pending = null
        this.addEventListener('message', (event) => {
          const { type, mime } = event.data
          if (type === 'init' && mime.startsWith('audio') && !pending) {
            pending = []
            setTimeout(() => {
              const queued = pending
              pending = null
              for (const item of queued) this.onmessage?.(item)
            }, lag)
          }
          if (pending) {
            event.stopImmediatePropagation()
            pending.push(event)
          }
        })
      }
    }
    const add = MediaSource.prototype.addSourceBuffer
    MediaSource.prototype.addSourceBuffer = function (mime) {
      const kind = mime.split('/')[0]
      window.testBufferLog.push('add ' + kind)
      const result = add.call(this, mime)
      const push = result.appendBuffer
      result.appendBuffer = function (data) {
        window.testBufferLog.push('append ' + kind)
        this.appendBuffer = push
        return push.call(this, data)
      }
      return result
    }
  }, jitter)
}
const b = (name) => page.getByRole('button', { name, exact: true })
const wait = async (n = 380) => page.waitForTimeout(n)
const shots = [],
  errors = [],
  media = [],
  blocks = [],
  uploads = [],
  warnings = []
const snap = async (name) => {
  await wait(160)
  await page.screenshot({
    type: 'jpeg',
    quality: 90,
    path: 'proofs/' + prefix + '-' + name + '.jpg',
    timeout: 8500,
  })
  shots.push(name)
}
const u = (ext) => {
  const url = new URL('api/file', base)
  url.searchParams.set('filename', Buffer.from('proof.' + ext).toString('base64'))
  url.searchParams.set('s', 'retired-session')
  return url.href
}
const title = '夏日试映 · 第 1 集　海岸线 Horizon 01'
const src = new URLSearchParams({
  src: u(video),
  title,
  ...(sub === 'none'
    ? {}
    : { suburl: u(sub), sublabel: '简体中文', subkind: sub === 'ass' ? 'ass' : 'text' }),
})
const state = { engine, width, height, video, sub, shots, errors, media, blocks, uploads, warnings }
const save = () => fs.writeFileSync('records/' + prefix + '.json', JSON.stringify(state, null, 2))
const note = (k, v) => {
  state[k] = v
  console.log(k, JSON.stringify(v).slice(0, 590))
}
let auth = ''
const redact = (s) =>
  [auth, 'retired-session']
    .filter(Boolean)
    .reduce((s, v) => s.replaceAll(v, '[private]'), s)
    .replace(/([&?]s=|%26s%3D)[^& %]+/g, '…')
page.on('pageerror', (e) => errors.push(redact(String(e.name + ' ' + e.message)).slice(0, 120)))
page.on('console', (m) => {
  if (['warning', 'error'].includes(m.type())) warnings.push(redact(m.text()).slice(0, 122))
})
page.setDefaultTimeout(6500)
await context.route('**/*', (r) => {
  const req = r.request(),
    url = new URL(req.url())
  if (url.origin !== new URL(base).origin) {
    blocks.push(url.hostname)
    return r.abort()
  }
  if (url.protocol === 'blob:') return r.continue()
  if (!env.ROOT && !url.pathname.startsWith('/ani/')) {
    errors.push('path')
    return r.abort()
  }
  if (url.pathname.endsWith('/api/file')) {
    const file = Buffer.from(url.searchParams.get('filename') || '', 'base64').toString('utf8')
    if (!['proof.srt', 'proof.ass', 'proof.none', 'proof.mp4', 'proof.mkv', 'proof.webm'].includes(file))
      return r.abort()
    const session = url.searchParams.get('s')
    if (!auth || session !== auth) errors.push('missing file auth')
    media.push({ file, range: req.headers()['range'], auth: !!auth && auth === session })
  } else if (
    url.searchParams.has('s') ||
    req.url().includes('retired-session') ||
    (auth && req.url().includes(auth))
  )
    errors.push('inappropriate param ' + url.pathname)
  if (!['GET', 'HEAD'].includes(req.method())) uploads.push(url.pathname)
  return r.continue()
})
page.on('response', (r) => {
  const url = new URL(r.url())
  if (url.pathname.endsWith('/api/file')) {
    const file = Buffer.from(url.searchParams.get('filename') || '', 'base64').toString()
    const row = media.find((x) => x.file === file && !x.status)
    if (row) row.status = r.status()
  }
})
try {
  await page.goto(base + '#/login', { waitUntil: 'domcontentloaded' })
  assert.equal(
    await page.locator('meta[name="ani-rss-webui"]').getAttribute('content'),
    process.env.ANI_TEST_MARKER || 'ani-rss-webui-appui|0.9.0|acceptance||',
  )
  await page
    .locator('#sign-in-user')
    .fill(JSON.parse(fs.readFileSync('isolated/sandbox/account.json')).username)
  await page.locator('#sign-in-password').fill(fs.readFileSync('isolated/sandbox/login-text', 'utf8'))
  await b('登录').click()
  await page.locator('#sign-in-user').waitFor({ state: 'detached' })
  await page.locator('h1').first().waitFor()
  auth = await page.evaluate(() => localStorage.getItem('authorization'))
  assert.ok(auth)
  await page.goto(base + '#/play?' + src)
  const el = page.locator('iframe.frame')
  await el.waitFor()
  await wait(500)
  const frame = await (await el.elementHandle()).contentFrame()
  assert.ok(frame)
  await frame.locator('video').waitFor({ state: 'attached' })
  const safe = () =>
    !decodeURIComponent(page.url() + frame.url()).includes('retired-session') &&
    !decodeURIComponent(page.url() + frame.url()).includes(auth)
  assert.ok(safe(), '页面历史带有会话')
  const status = async () =>
    frame.evaluate(() => {
      const v = document.querySelector('video')
      return {
        w: v.videoWidth,
        h: v.videoHeight,
        t: v.currentTime,
        end: v.duration,
        state: v.readyState,
        paused: v.paused,
        audioBytes: v.webkitAudioDecodedByteCount,
        audioTracks: v.audioTracks?.length,
        bufferOrder: window.testBufferLog?.slice(),
        error: v.error?.code,
        captions: [...v.textTracks].map((t) => [t.label, t.mode, t.cues?.length]),
        ass: document.querySelectorAll('canvas.JASSUB').length,
        placeholder: document.querySelector('#placeholder')?.innerText.slice(0, 80),
        header: getComputedStyle(document.querySelector('header')).display,
        overflow: document.documentElement.scrollWidth - innerWidth,
        scroll: document.documentElement.scrollHeight - innerHeight,
        leaked:
          !!localStorage.getItem('authorization') &&
          document.body.innerText.includes(localStorage.getItem('authorization')),
      }
    })
  if (env.REJECT_AUDIO) {
    const warning = frame.locator('#phText[role="alert"]')
    await warning.waitFor()
    assert.match(await warning.innerText(), /无法载入所选轨道.*切换音轨/)
    assert.ok(await frame.locator('#ppBtn').isDisabled())
    await snap('unavailable')
    await frame.locator('#stage').hover()
    await frame.locator('#gearBtn').click()
    await frame.locator('[data-group="track"]').click()
    await frame.locator('select[data-row="audio"]').selectOption('1')
    await frame.waitForFunction(() => document.querySelector('video').readyState >= 2, null, {
      timeout: 8000,
    })
    await warning.waitFor({ state: 'hidden' })
    assert.ok(await frame.locator('#ppBtn').isEnabled())
    await frame.evaluate(async () => {
      const el = document.querySelector('video')
      if (el.paused) {
        el.muted = true
        await el.play()
      }
    })
    note('recovered', await status())
    await wait(960)
    note('resumed', await status())
    assert(state.resumed.audioBytes > state.recovered.audioBytes)
    assert(state.resumed.t > state.recovered.t + 0.2)
    if (env.CHECK_PCM) state.pcmRecovered = await channelProbe(frame, 1)
    assert.equal(warnings.filter((w) => /SourceBuffer/.test(w)).length, 1)
    assert.ok(safe())
  } else if (video === 'none') {
    await wait(1000)
    await snap('failed')
    note('failed', await status())
    assert.ok(!(await status()).w)
  } else {
    await frame
      .waitForFunction(() => document.querySelector('video').readyState >= 2, null, { timeout: 8500 })
      .catch(() => {})
    note('start', await status())
    if (!state.start.w) {
      await snap('failed')
      throw Error('无法读取画面')
    }
    const at = await frame.evaluate(async () => {
      const v = document.querySelector('video')
      if (v.paused) {
        v.muted = true
        await v.play()
      }
      return v.currentTime
    })
    await wait(950)
    note('playing', await status())
    assert.ok(state.playing.t > at + 0.25)
    if (engine === 'chromium' && video === 'mkv') {
      assert.ok(
        !warnings.some((w) => /SourceBuffer|QuotaExceeded|append failed/i.test(w)),
        '音频或视频缓冲区未成功建立',
      )
      assert.ok(state.playing.audioBytes > state.start.audioBytes, '音频解码字节数没有增长')
    }
    if (jitter) {
      assert.deepEqual(state.playing.bufferOrder, ['add video', 'add audio', 'append video', 'append audio'])
      if (env.CHECK_PCM) state.pcmFirst = await channelProbe(frame, 0)
      await frame.locator('#stage').hover()
      await frame.locator('#gearBtn').click()
      await frame.locator('[data-group="track"]').click()
      const menu = frame.locator('select[data-row="audio"]')
      assert.equal(await menu.inputValue(), '0')
      const previous = await frame.evaluate(() => document.querySelector('video').currentSrc)
      await menu.selectOption('1')
      await frame.waitForFunction(
        (old) => {
          const el = document.querySelector('video')
          return el.currentSrc && el.currentSrc !== old && el.readyState >= 2
        },
        previous,
        { timeout: 8000 },
      )
      await frame.evaluate(async () => {
        const el = document.querySelector('video')
        if (el.paused) {
          el.muted = true
          await el.play()
        }
      })
      note('trackStart', await status())
      await wait(1000)
      note('trackPlaying', await status())
      assert.ok(state.trackPlaying.audioBytes > state.trackStart.audioBytes, '切换第二音轨后解码未推进')
      if (env.CHECK_PCM) state.pcmNext = await channelProbe(frame, 1)
      assert.deepEqual(state.trackPlaying.bufferOrder, [
        ...state.playing.bufferOrder,
        ...state.playing.bufferOrder,
      ])
      assert.ok(!warnings.some((w) => /SourceBuffer|QuotaExceeded|append failed/i.test(w)))
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
    }
    await frame.evaluate(() => {
      const v = document.querySelector('video')
      v.pause()
      v.currentTime = 8.3
    })
    await frame.waitForFunction(() => {
      const v = document.querySelector('video')
      return v.currentTime > 8 && !v.seeking
    })
    await wait(600)
    const stage = frame.locator('#stage')
    await stage.hover()
    await snap('playing')
    note('seek', await status())
    const text = await frame.locator('aside').innerText()
    note('options', redact(text).slice(0, 400))
    note(
      'layout',
      await frame.evaluate(() =>
        Object.fromEntries(
          ['#gearBtn', '#fsBtn', '#stage', '.vctl', '.ani-tools', 'aside'].map((name) => {
            const n = document.querySelector(name),
              r = n.getBoundingClientRect()
            return [name, [r.x, r.y, r.width, r.height, n.scrollWidth - n.clientWidth].map(Math.round)]
          }),
        ),
      ),
    )
    await frame.locator('#gearBtn').click()
    await snap('root')
    const keys = await frame
      .locator('#picks [data-group]')
      .evaluateAll((els) => els.map((el) => el.dataset.group))
    note('keys', keys)
    if (env.MORE) {
      if (env.KEYS) {
        const menu = frame.locator('#picks'),
          gear = frame.locator('#gearBtn')
        const focused = () =>
          frame.evaluate(() => document.querySelector('#picks').contains(document.activeElement))
        await page.keyboard.press('Escape')
        await wait(200)
        assert.ok(await menu.isHidden())
        await gear.press('Enter')
        await wait(230)
        assert.ok(await focused(), '键盘打开设置后没有聚焦面板')
        for (const k of ['Shift+Tab', 'Tab', 'Tab', 'Shift+Tab']) {
          await page.keyboard.press(k)
          assert.ok(await focused(), 'Tab 离开设置面板')
        }
        const item = menu.locator('[data-group]').first()
        const selected = await item.getAttribute('data-group')
        await item.press('Enter')
        await menu.locator('[data-back]').waitFor()
        await wait(250)
        assert.ok(await focused(), '进入子菜单后焦点离开')
        await page.keyboard.press('Escape')
        await wait(250)
        assert.ok(await menu.isVisible())
        assert.equal(await frame.evaluate(() => document.activeElement?.dataset.group), selected)
        await page.keyboard.press('Escape')
        await wait(250)
        assert.ok(await menu.isHidden())
        assert.equal(await frame.evaluate(() => document.activeElement?.id), 'gearBtn')
        note('keyboard', 'gear / wrap / child / back / close')
        await gear.press('Enter')
        await wait(250)
      }
      for (const key of keys) {
        await frame.locator('[data-group="' + key + '"]').click()
        await wait(200)
        await snap('panel-' + key)
        console.log(key, (await frame.locator('#picks').innerText()).replaceAll('\n', ' ').slice(0, 140))
        await frame.locator('#picks [data-back]').click()
      }
      await page.keyboard.press('Escape')
      await wait(300)
      note('close', await frame.locator('#picks').isHidden())
      await (
        (await frame.locator('#tgBtn').isVisible())
          ? frame.locator('#tgBtn')
          : frame.locator('[data-panel=room]')
      ).click()
      await wait(480)
      await snap('together')
      const tab = (k) => frame.locator('.ani-tools [data-panel="' + k + '"]')
      await tab('comments').click()
      await wait()
      await snap('comments')
      await frame.locator('.dmkp-more summary').click()
      await frame.locator('.dmkp input[type=file]').setInputFiles({
        name: 'sample.xml',
        mimeType: 'text/xml',
        buffer: Buffer.from('<i><d p="9,1,25,16777215,0,0,a,0">海岸线</d></i>'),
      })
      await wait()
      await snap('comments-local')
      await tab('diagnostics').click()
      await wait()
      await snap('log')
      await tab('info').click()
      await wait()
      await snap('info')
      if (await frame.locator('.ani-close').isVisible()) await frame.locator('.ani-close').click()
      await stage.scrollIntoViewIfNeeded()
      await stage.hover()
      await frame.locator('#fsBtn').click()
      await wait(450)
      await snap('full')
      note(
        'fullscreen',
        await frame.evaluate(() => !!document.fullscreenElement || !!document.querySelector('.pseudo-fs')),
      )
      assert.ok(state.fullscreen)
      await frame.locator('#fsBtn').click()
      await wait()
      if (env.AXE) {
        await frame.addScriptTag({ path: createRequire(import.meta.url).resolve('axe-core/axe.min.js') })
        const findings = await frame.evaluate(async () =>
          (
            await window.axe.run({ runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } })
          ).violations.map((v) => [v.id, v.nodes.map((n) => n.target.join(' '))]),
        )
        note('axe', findings)
        assert.deepEqual(findings, [])
      }
    }
    assert.ok(safe())
    assert.equal(state.seek.leaked, false)
    assert.equal(state.seek.overflow, 0)
    assert.ok(
      media.some((r) => r.file === 'proof.' + video && r.status === 206 && r.auth),
      '没有有效媒体分段',
    )
    if (sub === 'ass') assert.ok(state.seek.ass > 0)
    if (sub === 'srt') assert.ok(state.seek.captions.some((r) => r[2] === 2))
    assert.ok(!warnings.some((w) => /SourceBuffer|QuotaExceeded|append failed/i.test(w)))
  }
} catch (e) {
  console.log('FAIL', redact(e.message).slice(0, 425))
  state.error = redact(e.message).slice(0, 360)
  process.exitCode = 1
} finally {
  console.log(
    'media',
    media.slice(0, 5),
    'alerts',
    errors.slice(0, 3),
    blocks.slice(0, 3),
    warnings.slice(-3),
  )
  if (errors.length || blocks.length) process.exitCode = 1
  save()
  await context.close()
  await browser.close()
}
