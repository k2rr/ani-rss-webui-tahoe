/** 运行 node --run demo:apple 后执行本文件。只使用本地演示数据，不连接下载器。 */
import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { serve } from './serve.mjs'

const hash = 'ab'.repeat(20)
const source = 'magnet:?xt=urn:btih:' + hash + '&dn=Demo&tr=https%3A%2F%2Fexample.invalid%2Ffixture-passkey'
const metadata = 'collection-magnet/metadata'

// 演示版会自己替换 fetch。页面就绪后再包一层，成功流程仍走演示版的实际处理函数。
function instrument(endpoint) {
  const demo = window.fetch
  const test = (window.test = { calls: [], replies: [], violations: [], installed: false, discoveries: 0 })
  window.fetch = async (input, init = {}) => {
    const url = new URL(input.url ?? input, location.href)
    const path = url.pathname.slice('/api/'.length)
    const headers = Object.fromEntries(new Headers(init.headers))
    if (url.origin !== location.origin || /\/api\/v2\/|demo\.invalid:8080|fixture-|magnet(?:%3a|:)|x-api-key/i.test(
      JSON.stringify([url.href, headers, path === endpoint ? null : init.body]),
    )) test.violations.push('链接或凭据出现在非预期请求中')
    if (path === 'downloadPlugins') {
      test.discoveries++
      if (!test.installed) return Response.json({ code: 200, data: [{id: 'Gopeed'}] })
    }
    if (path === test.delay) {
      test.delay = null
      await new Promise((resolve) => { test.unblock = resolve })
      test.unblock = null
    }
    if (![endpoint, 'getCollectionSubgroup', 'previewCollection', 'startCollection'].includes(path)) return demo(input, init)
    if (headers.authorization !== 'demo-token') test.violations.push('使用新会话提交了旧来源')
    const body = JSON.parse(init.body)
    test.calls.push({ path, body })
    if (path === 'previewCollection' && test.rows) return Response.json({ code: 200, data: test.rows })
    if (path !== endpoint) return demo(input, init)
    if (!test.installed) test.violations.push('未安装解析插件时调用了解析接口')
    if (init.method !== 'POST' || headers.authorization !== 'demo-token' || url.search || init.mode !== 'same-origin' || init.cache !== 'no-store' ||
        init.redirect !== 'error' || init.referrerPolicy !== 'strict-origin') test.violations.push('解析请求缺少隐私保护')

    switch (test.replies.shift()) {
      case 'collision':
        return Response.json({ code: 200, data: {
          state: 'ready', hash: test.hash, v1: test.hash, v2: '', name: '同名测试', size: 200, files: 2,
          torrent: test.badTorrent, ambiguousFiles: [{ name: '01.mkv', length: 100 }],
        } })
      case 'normalized':
        return Response.json({ code: 200, data: {
          state: 'ready', hash: test.hash, v1: test.hash, v2: '', name: '下载器文件名测试', size: 201, files: 2,
          torrent: test.goodTorrent, ambiguousFiles: [{ name: '01.mkv', length: 100 }],
        } })
      case 'missing':
        return new Response('fixture-key', { status: 404 })
      case 'pending':
        return Response.json({ code: 202, data: { state: 'pending' } }, { status: 202 })
      case 'duplicate':
        return Response.json({ code: 409, data: { issue: 'duplicate' }, message: 'fixture-key' })
      case 'export':
        return Response.json({ code: 422, data: { issue: 'export' }, message: 'fixture-key' })
      case 'sources':
        return Response.json({ code: 422, data: { issue: 'sources' }, message: 'fixture-key' })
      case 'hold':
        // 即使请求取消，也故意在用户完成下一步之后返回成功响应。
        await new Promise((resolve) => { test.release = resolve })
        test.release = null
        test.aborted = init.signal.aborted
        return Response.json({ code: 200, data: { state: 'ready', hash: '0'.repeat(40), name: '过期合集',
          size: 123, files: 1, torrent: btoa('d1:ai1ee') } })
    }
    const response = await demo(input, init)
    if (body.source) test.torrent = (await response.clone().json()).data.torrent
    return response
  }
}

async function run(browser, mobile, glass) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 360, height: 740 } : { width: 1280, height: 820 },
    isMobile: mobile, hasTouch: mobile, reducedMotion: glass ? 'no-preference' : 'reduce',
    colorScheme: mobile ? 'dark' : 'light', serviceWorkers: 'block',
  })
  if (glass) await page.addInitScript(() => localStorage.setItem('ani-webui-tahoe-liquid-glass', 'true'))
  page.setDefaultTimeout(6500)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (event) => {
    if (/fixture-|magnet:\?/i.test(event.text())) errors.push('控制台泄露敏感信息')
  })
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (/fixture-|magnet(?:%3a|:)|\/api\/v2\//i.test(url.href)) errors.push('请求地址泄露链接或直连下载器')
    if (url.origin === base) return route.continue()
    // 演示订阅带有 Bangumi 封面，测试时同样拦截。
    if (url.origin !== 'https://lain.bgm.tv' || route.request().resourceType() !== 'image') errors.push('尝试访问外部地址')
    return route.abort()
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog', { name: '合集下载' })
  const preview = page.getByRole('dialog', { name: '合集预览' })
  const input = page.getByRole('textbox', { name: '合集磁力链接' })
  const magnet = page.getByRole('region', { name: '磁力解析' })
  const previewButton = button('预览剧集')
  const start = button('开始下载')
  const replies = (...list) => page.evaluate((items) => window.test.replies.push(...items), list)
  const takeCalls = () => page.evaluate(() => window.test.calls.splice(0))
  const delay = path => page.evaluate(name => { window.test.delay = name }, path)
  const switchLogin = changed => page.evaluate(other => {
    localStorage.setItem('ani-rss-demo-authorization', other ? 'other-session' : 'demo-token')
  }, changed)
  const resolveCall = { path: metadata, body: { source } }
  async function privacy() {
    const stored = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, document.cookie, location.href, document.body.innerText]))
    assert.doesNotMatch(stored, /fixture-|magnet:\?/i)
  }
  async function open() {
    await button('订阅选项').click()
    await page.getByRole('menuitem', { name: '合集下载' }).click()
    await dialog.waitFor()
    assert.equal(await button('种子文件').getAttribute('aria-pressed'), 'true')
    assert.ok(await start.isDisabled())
  }
  async function pick() {
    await dialog.getByRole('searchbox').fill('测试')
    await button('搜索').click()
    await dialog.getByRole('group', { name: '搜索结果' }).getByRole('button').first().click()
    await dialog.getByLabel('标题', { exact: true }).waitFor()
  }
  async function fits() {
    const overflow = await magnet.evaluate((element) => {
      const nodes = [document.documentElement, element.closest('.v-card-text'), element, ...element.querySelectorAll('button, textarea')]
      return nodes.some((el) => el.scrollWidth > el.clientWidth + 1 ||
        el.getBoundingClientRect().right > innerWidth + 1 || el.getBoundingClientRect().left < -1)
    })
    assert.equal(overflow, false, '磁力输入区超出屏幕')
  }
  async function review() {
    assert.ok(await start.isDisabled())
    await previewButton.click()
    await preview.getByRole('list', { name: '合集文件' }).getByRole('listitem').first().waitFor()
    await button('完成核对').click()
    await preview.waitFor({ state: 'hidden' })
    assert.ok(await start.isEnabled())
  }

  await page.goto(base + '/#/subscriptions')
  await button('订阅选项').waitFor()
  assert.equal(await page.locator('html').getAttribute('data-tahoe-glass'), glass ? 'on' : null)
  await page.evaluate(instrument, metadata)
  // 旧入口仍能读取文件并预览，切换来源必须清空上次预览的确认状态。
  await open()
  await pick()
  const buffer = Buffer.from('d4:infod6:lengthi18e4:name8:file.mkvee')
  await dialog.locator('input[type=file]').setInputFiles({ name: 'file.torrent', mimeType: 'application/x-bittorrent', buffer })
  await review()
  const fileCalls = await takeCalls()
  assert.deepEqual(fileCalls.map(({ path }) => path), ['getCollectionSubgroup', 'previewCollection'])
  assert.equal(fileCalls.at(-1).body.torrent, buffer.toString('base64'))
  assert.equal(await page.evaluate(() => window.test.discoveries), 0, '种子预览不探测磁力插件')

  // 单装时可先选条目，再从安装提示直接打开文件选择器。保留条目，重新核对种子。
  const initialTitle = await dialog.getByLabel('标题', { exact: true }).inputValue()
  await button('磁力链接').click()
  await magnet.getByRole('status').filter({hasText: '安装'}).waitFor()
  assert.equal(await input.count(), 0)
  assert.ok(await start.isDisabled())
  assert.ok(await previewButton.isDisabled())
  await fits()
  const fileSelection = page.waitForEvent('filechooser')
  await button('选择种子文件').click()
  await (await fileSelection).setFiles({name: 'standalone.torrent', mimeType: 'application/x-bittorrent', buffer})
  assert.equal(await dialog.getByLabel('标题', { exact: true }).inputValue(), initialTitle)
  assert.equal(await button('种子文件').getAttribute('aria-pressed'), 'true')
  await previewButton.click()
  await preview.getByText(/请确认 qBittorrent 中没有相同/).waitFor()
  await button('完成核对').click()
  await preview.waitFor({state:'hidden'})
  await start.click()
  await dialog.waitFor({state:'hidden'})
  assert.equal(await page.evaluate(() => window.test.discoveries), 1)
  const standalone = await takeCalls()
  assert.deepEqual(standalone.map(({path}) => path),
    ['getCollectionSubgroup', 'previewCollection', 'previewCollection', 'startCollection'])
  assert.deepEqual(standalone[1].body, standalone[3].body)
  assert.deepEqual(standalone[2].body, standalone[3].body)
  await page.evaluate(() => { window.test.installed = true })
  await open()
  await pick()

  // SPs 先出现但已被排除，预览服务只返回 Main。两条入口都必须阻止 4.1.7 选错文件。
  const sample = size => Buffer.from('d4:infod5:filesld6:lengthi' + size +
    'e4:pathl3:SPs6:01.mkveed6:lengthi100e4:pathl4:Main6:01.mkveee4:name4:Testee')
  await page.evaluate(data => Object.assign(window.test, data), {
    hash, badTorrent: sample(100).toString('base64'), goodTorrent: sample(101).toString('base64'),
    rows: [{ title: 'Main/01.mkv', length: 100, episode: 1, reName: 'S01E01.mkv' }],
  })
  async function expectBlocked() {
    await previewButton.click()
    await preview.getByRole('alert').filter({ hasText: '同名且大小相同' }).waitFor()
    assert.ok((await preview.innerText()).includes('Main/01.mkv'))
    assert.equal(await button('完成核对').count(), 0)
    await button('返回调整').click()
    await preview.waitFor({ state: 'hidden' })
    assert.ok(await start.isDisabled())
    assert.ok(!(await takeCalls()).some(call => call.path === 'startCollection'))
  }
  for (const kind of ['collision', 'normalized']) {
    await button('磁力链接').click()
    await replies(kind)
    await input.fill(source)
    await button('解析磁力').click()
    await magnet.getByText(/已解析/).waitFor()
    await expectBlocked()
    await button('种子文件').click()
  }
  for (const size of [100, 101]) {
    await dialog.locator('input[type=file]').setInputFiles({
      name: 'same.torrent', mimeType: 'application/x-bittorrent', buffer: sample(size),
    })
    if (size === 100) await expectBlocked()
    else await review()
  }
  await takeCalls()
  await page.evaluate(() => { delete window.test.rows })
  await page.evaluate(() => { window.test.installed = false })
  await button('磁力链接').click()
  await magnet.getByRole('status').filter({ hasText: '安装' }).waitFor()
  assert.equal(await input.count(), 0)
  assert.deepEqual(await takeCalls(), [])
  await button('种子文件').click()
  await page.evaluate(() => { window.test.installed = true })
  await button('磁力链接').click()
  assert.ok(await previewButton.isDisabled())
  assert.ok(await start.isDisabled())
  await input.fill('https://example.invalid/foo.torrent')
  await input.press('Enter')
  await magnet.getByRole('alert').waitFor()
  assert.deepEqual(await takeCalls(), [], '非法链接不得发起解析')
  await replies('missing')
  await input.fill(source)
  await button('解析磁力').click()
  await magnet.getByRole('alert').filter({ hasText: '安装' }).waitFor()
  await fits()
  await privacy()
  assert.deepEqual(await takeCalls(), [resolveCall])

  // 分片信息缺失时 qB 不能导出完整种子。原条目和上传流程都应继续可用。
  const selected = await dialog.getByLabel('标题', { exact: true }).inputValue()
  await replies('sources', 'export')
  await button('重新解析').click()
  await magnet.getByRole('alert').filter({ hasText: '未指定的下载来源' }).waitFor()
  await fits()
  await privacy()
  assert.ok(await button('选择种子文件').isEnabled())
  assert.ok(await start.isDisabled())
  assert.ok(await previewButton.isDisabled())
  assert.deepEqual(await takeCalls(), [resolveCall])
  // 换成另一条链接后可以重新解析，无需清空已选条目。
  const another = source.replace('dn=Demo', 'dn=another')
  await input.fill(another)
  await button('解析磁力').click()
  await magnet.getByRole('alert').filter({ hasText: '请改用 .torrent 文件' }).waitFor()
  await fits()
  assert.ok(await start.isDisabled())
  assert.ok(await previewButton.isDisabled())
  assert.deepEqual(await takeCalls(), [{ path: metadata, body: { source: another } }])
  const choosing = page.waitForEvent('filechooser')
  await button('选择种子文件').click()
  await (await choosing).setFiles({ name: 'original.torrent', mimeType: 'application/x-bittorrent', buffer })
  await review()
  assert.equal(await dialog.getByLabel('标题', { exact: true }).inputValue(), selected)
  assert.deepEqual((await takeCalls()).map(({ path }) => path), ['getCollectionSubgroup', 'previewCollection'])
  await button('磁力链接').click()

  for (const action of ['取消解析', '种子文件', '关闭合集下载']) {
    await replies('pending', 'hold')
    await input.fill(source)
    await input.press('Enter')
    await page.waitForFunction(() => !!window.test.release)
    assert.ok(await button('取消解析').isVisible())
    assert.ok(await previewButton.isDisabled())
    await button(action).click()
    if (action === '关闭合集下载') {
      await dialog.waitFor({ state: 'hidden' })
      await open()
    }
    if (action !== '取消解析') await button('磁力链接').click()
    assert.equal(await input.inputValue(), action === '取消解析' ? source : '')
    await input.fill('新输入')
    await page.evaluate(() => window.test.release())
    await page.waitForFunction(() => !window.test.release)
    assert.ok(await page.evaluate(() => window.test.aborted))
    assert.equal(await input.inputValue(), '新输入')
    assert.deepEqual(await takeCalls(), [resolveCall, resolveCall], action + '后不应继续轮询')
    assert.ok(await previewButton.isDisabled())
  }

  // 在同一浏览器中分别覆盖先选条目和先解析两种顺序。
  if (!mobile) {
    await pick()
    await delay('getThemoviedbName')
    await button('按标题获取').click()
    await page.waitForFunction(() => !!window.test.unblock)
  }
  await replies('pending')
  await input.fill(source)
  await button('解析磁力').click()
  await magnet.getByText(/已解析/).waitFor()
  await fits()
  await privacy()
  if (mobile) {
    assert.ok(await previewButton.isDisabled())
    await switchLogin(true)
    await pick()
    await dialog.getByRole('alert').filter({ hasText: '登录状态已更改' }).waitFor()
    assert.deepEqual(await takeCalls(), [resolveCall, resolveCall], '不能用新会话发送旧种子')
    await switchLogin(false)
    assert.ok(await previewButton.isDisabled())
    await replies('pending')
    await input.fill(source)
    await button('解析磁力').click()
    await magnet.getByText(/已解析/).waitFor()
  } else {
    assert.deepEqual(await page.evaluate(() => window.test.calls), [resolveCall, resolveCall])
    await page.evaluate(() => window.test.unblock())
    await page.waitForFunction(() => window.test.calls.some(call => call.path === 'getCollectionSubgroup'))
    assert.equal(await dialog.getByLabel('TMDB 名称').inputValue(), '演示番剧 (2026)')
  }
  await delay('downloadPath')
  await previewButton.click()
  await page.waitForFunction(() => !!window.test.unblock)
  await switchLogin(true)
  await page.evaluate(() => window.test.unblock())
  await preview.getByRole('alert').filter({ hasText: '登录状态已更改' }).waitFor()
  await button('关闭合集预览').click()
  await preview.waitFor({ state: 'hidden' })
  await switchLogin(false)
  assert.deepEqual((await takeCalls()).map(call => call.path), [metadata, metadata, 'getCollectionSubgroup'])
  assert.ok(await previewButton.isDisabled())
  await replies('pending')
  await input.fill(source)
  await button('解析磁力').click()
  await magnet.getByText(/已解析/).waitFor()
  await review()
  await replies('duplicate')
  await start.click()
  await dialog.getByRole('alert').filter({ hasText: '已有' }).waitFor()
  assert.ok(await start.isDisabled())
  await privacy()
  const blocked = await takeCalls()
  assert.deepEqual(blocked.slice(0, 2), [resolveCall, resolveCall])
  assert.deepEqual(blocked.slice(2).map(({ path }) => path), [
    'getCollectionSubgroup', 'previewCollection', 'previewCollection', metadata,
  ], '已有任务必须阻止提交')
  await review()
  await start.click()
  await dialog.waitFor({ state: 'hidden' })

  const submitted = await takeCalls()
  assert.deepEqual(submitted.map(({ path }) => path), [
    'previewCollection', 'previewCollection', metadata, 'startCollection',
  ])
  const payload = submitted.at(-1).body
  for (const { path, body } of [...blocked.slice(2), ...submitted]) {
    if (path === metadata) assert.deepEqual(body, { check: hash })
    else if (path === 'previewCollection') assert.deepEqual(body, payload)
  }
  assert.ok(payload.torrent)
  assert.equal(payload.torrent, await page.evaluate(() => window.test.torrent))
  assert.ok(payload.ani.customDownloadPathTemplate && payload.ani.bgmUrl)
  await privacy()

  // 预览完成后，分别在点击时、等待路径、等待复核或等待已有任务检查时切换登录。
  for (const kind of ['file', 'magnet']) {
    await page.evaluate(present => { window.test.installed = present }, kind === 'magnet')
    for (const delayed of ['', 'downloadPath', 'previewCollection', ...(kind === 'magnet' ? [metadata] : [])]) {
      await open()
      await pick()
      if (kind === 'file') {
        await dialog.locator('input[type=file]').setInputFiles({
          name: 'different.torrent', mimeType: 'application/x-bittorrent', buffer: sample(101),
        })
      } else {
        await button('磁力链接').click()
        await input.fill(source)
        await button('解析磁力').click()
        await magnet.getByText(/已解析/).waitFor()
      }
      await review()
      await takeCalls()
      if (delayed) await delay(delayed)
      else await switchLogin(true)
      await start.click()
      if (delayed) {
        await page.waitForFunction(() => !!window.test.unblock)
        await switchLogin(true)
        await page.evaluate(() => window.test.unblock())
      }
      await dialog.getByRole('alert').filter({ hasText: '登录状态已更改' }).waitFor()
      assert.ok(await start.isDisabled())
      const submitted = await takeCalls()
      assert.deepEqual(submitted.map(call => call.path), delayed === metadata ? ['previewCollection', metadata]
        : delayed === 'previewCollection' ? ['previewCollection'] : [], kind + ' ' + delayed)
      await switchLogin(false)
      assert.ok(await previewButton.isDisabled(), '恢复同一令牌也不能再用已经作废的来源')
      await button('关闭合集下载').click()
      await dialog.waitFor({ state: 'hidden' })
    }
  }
  assert.deepEqual(await page.evaluate(() => window.test.violations), [])
  assert.deepEqual(errors, [])
  await page.close()
}

const server = await serve({ ephemeral: true })
const base = 'http://127.0.0.1:' + server.address().port
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch()
    try {
      for (const glass of [false, true]) for (const mobile of [false, true]) {
        await run(browser, mobile, glass)
        console.log('✓ 单装、安装与卸载、磁力解析、取消、复核、会话变更与提交', engine.name(), mobile ? '360px' : '1280px', glass ? '玻璃开' : '玻璃关')
      }
    } finally {
      await browser.close()
    }
  }
} finally {
  server.close()
}
