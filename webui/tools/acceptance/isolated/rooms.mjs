import { resolve } from 'node:path'
if (process.env.ANI_LOCAL_LAB !== resolve('isolated')) throw Error('请从 exercise.py 启动本机临时服务')
/* 仅供有独立沙箱、两名虚构观看者的本地集成测试。中转和客户端均只连环回地址。 */
import { chromium, webkit } from 'playwright'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
const { server } = await import(pathToFileURL(process.env.LOCAL_WEBPLAYER + '/tools/together-server.mjs'))
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const relay = 'ws://127.0.0.1:' + server.address().port
const engine = process.env.ENGINE || 'chromium'
const browser = await { webkit, chromium }[engine].launch({ headless: true })
const base = 'http://localhost:18793/ani/'
const testPass = 'only-a-fixture'
const localFile = (ext) =>
  new URL('api/file?filename=' + encodeURIComponent(Buffer.from('proof.' + ext).toString('base64')), base).href
const src = new URLSearchParams({
  url: localFile('mp4'),
  suburl: localFile('srt'),
  sublabel: '简体中文',
  title: '片段 · 海岸试映',
})
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const state = { engine, sockets: 0, blocked: 0, errors: [], requests: 0, extra: [] }
const accounts = new Set()
const report = (k) => {
  state[k] = true
  console.log('✓', k)
}
const privateIn = (s) => [...accounts, testPass].filter(Boolean).some((x) => s.includes(x))
let scenario = 'start'
async function getViewer(width, height) {
  const context = await browser.newContext({
    locale: 'zh-CN',
    viewport: { width, height },
    colorScheme: 'dark',
    serviceWorkers: 'block',
  })
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (t) => {
          window.invitation = t
        },
      },
    })
    // 无头 WebKit 有时完全不提供 mediaDevices。始终替换成拒绝权限的模拟对象。
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: async () => {
          window.deniedAudio = true
          throw new DOMException('已在演示中禁用', 'NotAllowedError')
        },
      },
    })
  })
  await context.route('**/*', (r) => {
    const q = r.request(),
      u = new URL(q.url())
    state.requests++
    if (u.origin !== new URL(base).origin || (u.protocol !== 'blob:' && !u.pathname.startsWith('/ani/'))) {
      state.blocked++
      return r.abort()
    }
    if (
      u.pathname.endsWith('/api/file') &&
      ![localFile('mp4'), localFile('srt')].some((f) => q.url().startsWith(f + '&'))
    )
      return r.abort()
    return r.continue()
  })
  const page = await context.newPage()
  page.on('pageerror', (e) => state.errors.push(e.name))
  page.on('websocket', (ws) => {
    state.sockets++
    if (!ws.url().startsWith(relay + '/room/')) state.errors.push('other relay')
    ws.on('framesent', ({ payload }) => {
      const data = JSON.parse(payload)
      if ([...accounts].some((secret) => secret && payload.includes(secret))) state.errors.push('session in frame')
      if (data.t !== 'hello' && payload.includes(testPass)) state.errors.push('pass in frame')
    })
  })
  page.setDefaultTimeout(6800)
  await page.goto(base + '#/login', { waitUntil: 'domcontentloaded' })
  assert.equal(
    await page.locator('meta[name=ani-rss-webui]').getAttribute('content'),
    process.env.ANI_TEST_MARKER || 'ani-rss-webui-appui|0.9.0|acceptance||',
  )
  await page.locator('#sign-in-user').fill(JSON.parse(fs.readFileSync('isolated/sandbox/account.json')).username)
  await page.locator('#sign-in-password').fill(fs.readFileSync('isolated/sandbox/login-text', 'utf8'))
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.locator('#sign-in-user').waitFor({ state: 'detached' })
  await page.locator('h1').first().waitFor()
  accounts.add(await page.evaluate(() => localStorage.getItem('authorization')))
  return page
}
async function load(page, url) {
  assert.ok(url.startsWith(base + 'apple-player/play.html?'))
  await page.goto(url)
  await page.waitForFunction(() => window.tg && document.querySelector('video').readyState > 1)
  await page.evaluate(() => {
    const v = document.querySelector('video')
    v.pause()
    v.muted = true
  })
}
async function shot(page, label) {
  await wait(340)
  await page.screenshot({ type: 'jpeg', quality: 90, path: 'proofs/room-' + engine + '-' + label + '.jpg' })
  const res = await page.evaluate(() => [
    document.documentElement.scrollWidth - innerWidth,
    ...[...document.querySelectorAll('aside,.tgp,.tgp-row')].map((e) => e.scrollWidth - e.clientWidth),
  ])
  if (Math.max(...res) > 1) state.extra.push([label, res])
}
try {
  const a = await getViewer(1224, 800)
  const b = await getViewer(390, 844)
  scenario = 'old invite'
  await load(
    a,
    base +
      'apple-player/play.html?' +
      src +
      '#' +
      new URLSearchParams({ together: 'SCREEN', relay, pass: testPass }),
  )
  await wait(330)
  assert.equal(state.sockets, 0)
  assert.ok(!privateIn(a.url()))
  assert.equal((await a.locator('.tgp input[type=password]').inputValue()) === testPass, true)
  await shot(a, 'prefill')
  report('inviteRequiresAction')
  scenario = 'host'
  await a.locator('.tgp .tgp-go:visible').first().click()
  await a.waitForFunction(() => tg.room.connected && tg.room.isHost)
  assert.ok(!privateIn(a.url()))
  await a.getByRole('button', { name: '复制邀请', exact: true }).click()
  const invite = await a.evaluate(() => window.invitation)
  assert.ok(invite && invite.includes('together=SCREEN') && !privateIn(decodeURIComponent(invite)))
  report('sessionlessCopy')
  scenario = 'guest'
  await load(b, invite)
  await wait(320)
  assert.equal(state.sockets, 1)
  await b.locator('.tgp .tgp-go:visible').first().click()
  await b.locator('.tgp input[type=password]').waitFor()
  assert.ok(!(await b.locator('.tgp input[type=password]').inputValue()))
  await shot(b, 'locked')
  await b.locator('.tgp input[type=password]').fill(testPass)
  await b.locator('.tgp input[type=password]').press('Enter')
  await b.waitForFunction(() => tg.room.connected && tg.room.members.length === 2)
  await a.waitForFunction(() => tg.room.members.length === 2)
  report('twoViewers')
  scenario = 'chat'
  await a.locator('.tgp input[placeholder*="回车发送"]').fill('海岸线的镜头从这里开始。')
  await a.locator('.tgp input[placeholder*="回车发送"]').press('Enter')
  await b.locator('.tgp-log').getByText('海岸线的镜头从这里开始。', { exact: false }).first().waitFor()
  await shot(a, 'conversation')
  await shot(b, 'guest')
  report('chat')
  scenario = 'sync'
  await a.evaluate(() => {
    document.querySelector('video').currentTime = 5.25
  })
  await b.waitForFunction(
    () => document.querySelector('video').currentTime >= 5 && !document.querySelector('video').seeking,
  )
  await a.locator('#ppBtn').click()
  await b.waitForFunction(
    () => !document.querySelector('video').paused && document.querySelector('video').currentTime >= 5,
  )
  await wait(500)
  await a.locator('#ppBtn').click()
  await b.waitForFunction(() => document.querySelector('video').paused)
  const t = await Promise.all([a, b].map((p) => p.evaluate(() => document.querySelector('video').currentTime)))
  state.drift = Math.abs(t[0] - t[1])
  assert.ok(state.drift < 1.25)
  report('syncSeekPlayPause')
  scenario = 'micDenied'
  await a.locator('button.tgp-mic').click()
  assert.ok(await a.evaluate(() => !!window.deniedAudio))
  await a
    .locator('.tgp-log')
    .getByText(/已在演示中禁用|不支持语音/)
    .first()
    .waitFor()
  report('microphoneDenied')
  scenario = 'leave'
  await b.getByRole('button', { name: '退出', exact: true }).click()
  await a.waitForFunction(() => tg.room.members.length === 1)
  await a.getByRole('button', { name: '退出', exact: true }).click()
  report('exit')
  assert.equal(state.errors.length + state.blocked + state.extra.length, 0)
} catch (e) {
  state.failed = scenario
  console.log(
    '×',
    scenario,
    e.name,
    privateIn(e.message) ? 'private' : e.message.slice(0, 180).replace(/(https?:|wss?:)\/\/\S+/g, '[address]'),
  )
  process.exitCode = 1
} finally {
  await browser.close()
  await new Promise((resolve) => server.close(resolve))
  fs.writeFileSync('records/room-' + engine + '.json', JSON.stringify(state, null, 2))
  console.log(state)
}
