import { resolve } from 'node:path'
if (process.env.ANI_LOCAL_LAB !== resolve('isolated')) throw Error('请从 exercise.py 启动本机临时服务')
import { chromium, webkit } from 'playwright'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { APP_NAME, APP_TAGLINE, APP_DESCRIPTION } from '../../../shared/appProfile.ts'
const engine = process.env.ENGINE || 'chromium'
const sub = process.env.PATHMODE || 'sub'
const base = 'http://localhost:18793/' + ({ sub: 'ani/', index: 'ani/index.html', root: '' }[sub] ?? 'ani/')
const prefix = 'lab-' + engine + '-' + sub
const browser = await { chromium, webkit }[engine].launch({ headless: true })
const context = await browser.newContext({
  locale: 'zh-CN',
  viewport: { width: Number(process.env.W || 1280), height: Number(process.env.H || 880) },
  colorScheme: process.env.DARK ? 'dark' : 'light',
  serviceWorkers: process.env.SW ? 'allow' : 'block',
})
const page = await context.newPage()
let errors = [],
  requests = [],
  log = [],
  blocked = []
const username = JSON.parse(fs.readFileSync('isolated/sandbox/account.json')).username
const secret = fs.readFileSync('isolated/sandbox/login-text', 'utf8')
const note = (n, x = '') => {
  log.push([n, x])
  console.log(n, x)
}
const wait = async (n = 370) => page.waitForTimeout(n)
const snap = async (n) => {
  await wait(180)
  await page.screenshot({
    type: 'jpeg',
    quality: 90,
    path: 'proofs/' + prefix + '-' + n + '.jpg',
    timeout: 4000,
  })
}
const b = (name) => page.getByRole('button', { name, exact: typeof name === 'string' })
const click = async (loc) => {
  await loc.first().click()
  await wait()
}
const button = async (name) => click(b(name))
const route = async (r) => {
  await page.goto(base + '#/' + r, { waitUntil: 'domcontentloaded' })
  await wait(520)
}
const assertLoaded = async () => {
  await page.locator('meta[name="ani-rss-webui"]').waitFor({ state: 'attached' })
  assert.equal(
    await page.locator('meta[name="ani-rss-webui"]').getAttribute('content'),
    process.env.ANI_TEST_MARKER || 'ani-rss-webui-appui|0.9.0|acceptance||',
  )
}
const email = page.locator('#sign-in-user'),
  pass = page.locator('#sign-in-password')
page.setDefaultTimeout(5600)
page.on('pageerror', (e) => errors.push(e.name + ': ' + e.message.slice(0, 190)))
await context.route('**/*', (r) => {
  const req = r.request(),
    url = new URL(req.url())
  if (url.origin !== 'http://localhost:18793') {
    blocked.push(url.hostname)
    return r.abort()
  }
  if (sub !== 'root' && !url.pathname.startsWith('/ani/')) errors.push('wrong-subpath ' + url.pathname)
  if (url.searchParams.has('s')) errors.push('token-in-url ' + url.pathname)
  return r.continue()
})
page.on('response', (r) => {
  const url = new URL(r.url()),
    req = r.request()
  if (url.pathname.includes('/api/'))
    requests.push([req.method(), url.pathname.split('/api/').pop(), r.status()])
  else if (r.status() >= 400) errors.push('http ' + r.status() + ' ' + url.pathname)
})
const login = async () => {
  await email.fill(username)
  await pass.fill(secret)
  await button('登录')
  await page.locator('.sign-in').waitFor({ state: 'detached' })
  await page.locator('h1').first().waitFor()
  await wait(420)
  assert.ok(await page.evaluate(() => !!localStorage.getItem('authorization')))
}
const logout = async () => {
  await button('外观与账户')
  await click(page.getByRole('menuitem', { name: '退出登录' }))
  await email.waitFor()
  await wait()
  assert.ok(await page.evaluate(() => !localStorage.getItem('authorization')))
  assert.equal((await pass.inputValue()) === '', true)
}
try {
  const cmd = process.argv[2] || 'initial'
  if (cmd === 'passkey') {
    const session = await context.newCDPSession(page)
    await session.send('WebAuthn.enable')
    await session.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    })
  }
  if (cmd === 'initial')
    await context.addInitScript(() => {
      if (sessionStorage.getItem('first-lab-visit')) return
      localStorage.setItem(
        'rememberThePassword',
        JSON.stringify({ remember: true, username: 'Old test', password: 'synthetic-do-not-store' }),
      )
      sessionStorage.setItem('first-lab-visit', 'done')
    })
  await route('settings/login')
  await assertLoaded()
  await email.waitFor()
  if (cmd === 'initial') {
    assert.equal(await email.inputValue(), 'Old test')
    assert.equal((await pass.inputValue()) === '', true)
    assert.ok(await page.evaluate(() => !localStorage.getItem('rememberThePassword')))
    await email.fill('')
    await snap('login')
    await button('登录')
    assert.ok(await page.getByRole('alert').first().isVisible())
    await snap('login-validation')
    note('Legacy migration + empty field focus OK')
  }
  await login()
  assert.ok(page.url().endsWith('/settings/login'))
  assert.ok(!(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).includes(secret))
  note('Sign in + return to settings + storage OK')
  await snap('security')
  if (cmd === 'initial') {
    const glass = page.getByRole('switch', { name: '动态玻璃', exact: true })
    const saved = () => requests.filter(([, path]) => path === 'setConfig').length
    const writesBefore = saved()
    await route('settings/basic')
    await glass.waitFor({ state: 'attached' })
    assert.equal(await glass.isChecked(), false)
    assert.equal(await page.locator('.lg-layer').count(), 0)
    await glass.press('Space')
    await page.waitForSelector('html[data-tahoe-glass="on"] .rail .lg-layer')
    assert.equal(await b('保存全部服务器设置').isDisabled(), true)
    await snap('glass')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await assertLoaded()
    await page.waitForSelector('html[data-tahoe-glass="on"] .rail .lg-layer')
    await glass.waitFor({ state: 'attached' })
    assert.equal(await glass.isChecked(), true)
    assert.equal(saved(), writesBefore)
    note('Glass enabled locally, kept across reload without writing config')
    // 服务使用 exercise.py 创建的空库和本机插件源。实际加载安装包，确认单装时的指引。
    const desktop = page.viewportSize()
    await page.setViewportSize({width: 390, height: 844})
    await route('settings')
    await page.locator('.apl-pref-large').waitFor()
    await page.evaluate(() => scrollTo(0, 180))
    await page.locator('.has-inline-title .apl-pref-inline').filter({hasText: '设置'}).waitFor()
    await snap('compact-title')
    await click(page.locator('.apl-pref-links a[href$="/settings/download"]'))
    await page.locator('.apl-pref-intro').filter({hasText: '选择下载器'}).waitFor()
    assert.equal(await page.locator('.apl-prefs.has-inline-title').count(), 0)
    await snap('compact-download')
    await page.evaluate(() => scrollTo(0, 320))
    await page.locator('.has-inline-title .apl-pref-inline').filter({hasText: '下载设置'}).waitFor()
    await page.setViewportSize(desktop)
    await route('subscriptions')
    await button('添加订阅')
    await page.locator('.ani-add-card > [data-glass="sheet"]').waitFor()
    await snap('add-source')
    await button('粘贴 RSS')
    await page.locator('.ani-add-card').getByLabel('RSS 地址').waitFor()
    await button('关闭添加订阅')
    const start = requests.length
    const origins = []
    const inspectOrigin = req => {
      const url = new URL(req.url())
      if (!/\/api\/(config|downloadPlugins|plugins)$/.test(url.pathname)) return
      const {origin, referer} = req.headers()
      origins.push((!origin || origin === url.origin) && (!referer || referer === url.origin + '/'))
    }
    page.on('request', inspectOrigin)
    await button('订阅选项')
    await click(page.getByRole('menuitem', {name: '合集下载'}))
    await button('磁力链接')
    const guide = page.locator('.magnet-input .guide')
    await guide.getByText(/请手动安装/).waitFor()
    assert.equal(await guide.locator('a').count(), 0)
    await button('查看安装说明')
    await guide.getByText('ani-rss-plugin-collection-magnet.jar').waitFor()
    const release = guide.getByRole('link', {name: /插件发布页/})
    assert.equal(await release.getAttribute('href'), 'https://github.com/k2rr/ani-rss-plugin-collection-magnet/releases')
    assert.equal(await release.getAttribute('target'), '_blank')
    const pluginLink = await guide.locator('ol a').getAttribute('href')
    assert.ok(pluginLink.endsWith('#/settings/plugin'))
    await snap('resolver-guide')
    await button('选择种子文件')
    await page.locator('.collection-card .choose .prompt').waitFor()
    await button('关闭合集下载')
    page.off('request', inspectOrigin)
    assert.ok(origins.length >= 3 && origins.every(Boolean), '核对状态时不应空置 Origin 或携带页面路径')
    const checks = requests.slice(start).map(([, path]) => path)
    for (const path of ['config', 'downloadPlugins', 'plugins']) assert.ok(checks.includes(path), path)
    assert.ok(!checks.some(path => /^(?:startCollection|collection-magnet|plugins\/|setConfig)/.test(path)))
    assert.equal(saved(), writesBefore)
    note('Large and inline titles, subscription glass, resolver guide and file fallback OK')
    for (const r of [
      'dashboard',
      'subscriptions',
      'downloads',
      'logs',
      'settings/plugin',
      'settings/about',
    ]) {
      await route(r)
      await page.locator('h1').first().waitFor()
      if (r === 'settings/plugin') {
        const card = page.locator('.plugin-card').filter({ has: page.getByRole('heading', { name: APP_NAME, exact: true }) })
        await card.getByText(APP_DESCRIPTION, { exact: true }).waitFor()
      }
      if (r === 'settings/about') {
        await page.getByRole('heading', { name: APP_NAME, exact: true }).waitFor()
        await page.getByText(APP_TAGLINE, { exact: true }).waitFor()
        if (process.env.ANI_TEST_MARKER?.includes('|store|')) {
          const [, version, , owner, repo] = process.env.ANI_TEST_MARKER.split('|')
          await page.getByText(version + ' · 正式版', { exact: true }).waitFor()
          const homepage = page.getByRole('link', { name: owner + '/' + repo })
          assert.equal(await homepage.getAttribute('href'), 'https://github.com/' + owner + '/' + repo)
          const license = page.getByRole('link', { name: '开源许可', exact: true })
          assert.equal(await license.getAttribute('href'), 'https://github.com/' + owner + '/' + repo + '/blob/v' + version + '/THIRD_PARTY.md')
          await page.getByText(/FFmpeg 5\.1\.11.*LGPL 2\.1/).waitFor()
        }
        await b('卸载界面').waitFor()
      }
      if (r === 'settings/plugin' || r === 'settings/about') {
        const host = page.locator(r === 'settings/plugin' ? '.plugin-card' : '.release-about')
        const repository = host.getByRole('link', {name: '合集磁力解析仓库', exact: true})
        await repository.waitFor()
        assert.equal(await repository.count(), 1)
        assert.equal(await repository.getAttribute('href'), 'https://github.com/k2rr/ani-rss-plugin-collection-magnet')
        assert.equal(await repository.getAttribute('rel'), 'noopener noreferrer')
        assert.equal(await repository.getAttribute('target'), '_blank')
      }
      await snap(r.replace('/', '-'))
      note(r, await page.locator('h1').first().textContent())
    }
    await button('卸载界面')
    const modal = page.getByRole('dialog')
    const file = process.env.ANI_TEST_MARKER?.includes('|store|')
      ? 'ani-rss-plugin-webui-tahoe.jar' : 'ani-rss-webui-appui.jar'
    assert.ok((await modal.innerText()).includes(file))
    await snap('remove-dialog')
    await button('取消')
    for (const name of ['重启服务', '停止服务']) {
      await button(name)
      await modal.waitFor()
      await snap(name === '重启服务' ? 'restart-dialog' : 'stop-dialog')
      await page.keyboard.press('Escape')
      await wait()
    }
    const avatar = b('外观与账户')
    await click(avatar)
    const menu = page.getByRole('menu', { name: '外观与账户' })
    await menu.waitFor()
    await page.locator('.apl-account-surface > [data-glass="menu"]').waitFor()
    await snap('glass-account')
    assert.equal(await menu.locator('[role="menuitemradio"][aria-checked="true"] .tick').count(), 1)
    assert.equal(await menu.locator('.account-row:focus').count(), 0)
    const reboot = menu.getByRole('menuitem', { name: '重启服务', exact: true })
    await reboot.hover()
    assert(await reboot.evaluate((el) => el === document.activeElement))
    // PluginDialog 在入场结束时聚焦取消。核对第一个获得焦点的按钮，不能只在固定延时后抽样。
    await page.evaluate(() => {
      document.addEventListener('focusin', function firstButton(event) {
        if (!event.target.matches('.plugin-dialog button')) return
        document.removeEventListener('focusin', firstButton)
        event.target.closest('.plugin-dialog').dataset.firstButton =
          event.target.matches('.plugin-cancel') ? 'cancel' : 'other'
      })
    })
    await reboot.click()
    await modal.waitFor()
    await modal.locator('.plugin-cancel:focus').waitFor({ timeout: 1600 })
    assert.equal(await modal.locator('.plugin-dialog').getAttribute('data-first-button'), 'cancel')
    assert(await b('取消').evaluate((el) => el === document.activeElement))
    await page.keyboard.press('Escape')
    await modal.waitFor({ state: 'hidden' })
    await avatar.and(page.locator(':focus')).waitFor({ timeout: 1600 })
    assert(await avatar.evaluate((el) => el === document.activeElement))
    note('Account checkmark, pointer selection and cancelled restart returned to avatar')
    assert.ok(!requests.some((row) => ['plugins/delete', 'service/stop', 'service/restart'].includes(row[1])))
    await route('settings/basic')
    await glass.press('Space')
    await page.waitForFunction(() => !document.querySelector(
      'html[data-tahoe-glass], .lg-layer, .lg-projection, filter[id^="tahoe-lens-"]',
    ))
    assert.equal(await glass.isChecked(), false)
    assert.equal(await b('保存全部服务器设置').isDisabled(), true)
    assert.equal(saved(), writesBefore)
    note('Glass disabled and effects removed without writing config')
    await logout()
    assert.equal(await email.inputValue(), username)
    note('Uninstall and service dialogs cancelled, logout OK')
  } else if (cmd === 'passkey') {
    const name = 'Test device ' + Date.now().toString().slice(-6)
    await button('添加通行密钥')
    const input = page.locator('#passkey-name')
    await snap('passkey-add')
    await input.fill(name)
    await button('继续验证')
    await b('重命名 ' + name).waitFor()
    await button('重命名 ' + name)
    await input.fill(name + ' QA')
    await snap('passkey-rename')
    await button('保存名称')
    await b('移除 ' + name + ' QA').waitFor()
    await logout()
    await b('使用通行密钥登录').waitFor()
    await snap('passkey-sign-in')
    await button('使用通行密钥登录')
    await page.locator('.sign-in').waitFor({ state: 'detached' })
    await route('settings/login')
    await button('移除 ' + name + ' QA')
    await snap('passkey-remove')
    await button('确认移除')
    await b('移除 ' + name + ' QA').waitFor({ state: 'hidden' })
    note('Register, rename, sign in, remove OK (virtual WebAuthn authenticator)')
  } else if (cmd === 'change') {
    assert.equal(new URL(page.url()).origin, 'http://localhost:18793')
    assert.ok(username === 'studio-test')
    await route('settings/basic')
    const field = page.getByRole('spinbutton', { name: '备份保留天数' })
    const save = () => button('保存全部服务器设置')
    const ready = () => page.getByRole('dialog')
    const fetchLocal = (payload) =>
      page.evaluate(async (body) => {
        if (location.origin !== 'http://localhost:18793') throw Error('test proxy only')
        const res = await fetch(new URL('api/' + (body ? 'setConfig' : 'config'), document.baseURI), {
          method: 'POST',
          body: body ? JSON.stringify(body) : undefined,
          headers: {
            ...(localStorage.getItem('authorization')
              ? { Authorization: localStorage.getItem('authorization') }
              : {}),
            'Content-Type': 'application/json',
          },
        })
        const json = await res.json()
        if (json.code !== 200) throw Error('fixture request ' + json.code)
        if (!body)
          return {
            day: json.data.configBackupDay,
            rotated:
              json.data.bgmToken === 'renewed-sample' &&
              json.data.bgmRefreshToken === 'renewed-refresh-sample',
            login: json.data.login.username,
          }
      }, payload)
    const fixture = (data) => fetchLocal({ ...data, login: { username, password: '' } })
    await field.waitFor()
    assert.equal((await fetchLocal(null)).login, username)
    const calls = []
    page.on('request', (req) => {
      if (req.url().endsWith('api/setConfig')) {
        const obj = req.postDataJSON()
        calls.push(Object.keys(obj).sort())
      }
    })
    const before = (await fetchLocal(null)).day
    await field.fill('0')
    await save()
    await wait(220)
    assert.equal(calls.length, 0)
    await snap('zero-days')
    note('Zero retention blocked before write')
    try {
      await fixture({ bgmToken: 'renewed-sample', bgmRefreshToken: 'renewed-refresh-sample' })
      await field.fill(String(before + 1))
      await save()
      if (await ready().count()) await click(ready().getByRole('button', { name: '保存全部' }))
      await wait(420)
      const changed = await fetchLocal(null)
      if (changed.day !== before + 1) {
        const matches = await page
          .locator('[role=alert],.v-snackbar__content,.v-messages,.v-chip')
          .allTextContents()
        console.log(
          'Validation notices',
          matches
            .filter(Boolean)
            .map((s) => s.slice(0, 60))
            .slice(-6),
        )
      }
      assert.equal(changed.day, before + 1)
      assert.equal(changed.rotated, true)
      assert.deepEqual(calls.at(-1), ['configBackupDay', 'login'])
      note('Saved changed fields only. Server renewal token intact')
      await field.fill(String(before + 2))
      await fixture({ configBackupDay: before + 3 })
      const count = calls.length
      await save()
      await wait()
      assert.equal(calls.length, count)
      assert.equal((await fetchLocal(null)).day, before + 3)
      await snap('stale-settings')
      note('Concurrent edit detected, no write')
    } finally {
      await fixture({ configBackupDay: before, bgmToken: '', bgmRefreshToken: '' })
    }
    await route('settings/basic')
    await page.reload()
    await field.waitFor()
    await wait()
    assert.equal(await field.inputValue(), String(before))
    const pick = page.locator('.backup-panel input[type="file"]')
    await pick.setInputFiles({
      name: 'invalid.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from('invalid'),
    })
    await page.locator('.backup-error').waitFor()
    assert.ok(await b('导入设置').isDisabled())
    await snap('bad-archive')
    const filePromise = page.waitForEvent('download')
    await button('导出设置')
    const file = await filePromise
    assert.ok(file.suggestedFilename().endsWith('zip'))
    await pick.setInputFiles({
      name: 'known-good.zip',
      mimeType: 'application/zip',
      buffer: fs.readFileSync(await file.path()),
    })
    await page
      .locator('.backup-import')
      .getByText(/个插件/)
      .waitFor({ timeout: 15000 })
    await button('导入设置')
    await ready().waitFor()
    assert.match(await ready().innerText(), /恢复 1 个插件/)
    await snap('restore-confirm')
    await button('取消')
    assert.ok(!requests.some((r) => r[1] === 'importBackup'))
    note('Real ZIP export + preflight passed. Bad fixture blocked. Confirmation cancelled')
    await page.route('**/api/config', async (r) => {
      const res = await r.fetch(),
        json = await res.json()
      json.data.configBackupDay = 0
      await r.fulfill({ response: res, json })
    })
    await button('导入设置')
    await button('确认恢复')
    await page.locator('.backup-error').filter({ hasText: '服务器的备份保留天数无效' }).waitFor()
    await page.unroute('**/api/config')
    await snap('server-retention')
    assert.ok(!requests.some((r) => r[1] === 'importBackup'))
    assert.equal((await fetchLocal(null)).day, before)
    note('Server retention conflict simulated: blocked before upload')
    // 仅改动 exercise.py 创建的本机空库。代理始终拒绝客户端发起的真实导入。
    await fixture({ ipWhitelist: true, ipWhitelistStr: '127.0.0.1' })
    try {
      await logout()
      await b('通过 IP 白名单登录').waitFor()
      await snap('whitelist')
      await button('通过 IP 白名单登录')
      await route('settings/basic')
      await field.waitFor()
      assert.equal(await page.evaluate(() => localStorage.getItem('authorization')), null)
      assert.equal((await fetchLocal(null)).day, before)
      const prepare = async () => {
        await pick.setInputFiles({
          name: 'known-good.zip',
          mimeType: 'application/zip',
          buffer: fs.readFileSync(await file.path()),
        })
        await page
          .locator('.backup-import')
          .getByText(/个插件/)
          .waitFor({ timeout: 15000 })
        await button('导入设置')
        await ready().waitFor()
      }
      let intended = 0
      await page.route('**/api/importBackup*', async (r) => {
        assert.equal(r.request().method(), 'POST')
        assert.equal(r.request().headers().authorization, undefined)
        intended++
        await r.fulfill({ json: { code: 200, data: null, message: '本机预检' } })
      })
      const other = await context.newPage()
      await other.goto(base + '#/settings/basic')
      await other.locator('h1').first().waitFor()
      await prepare()
      await page.route(
        '**/api/config',
        async (r) => {
          const response = await r.fetch()
          await other.evaluate(() => localStorage.setItem('authorization', 'fixture-other-window'))
          await r.fulfill({ response })
        },
        { times: 1 },
      )
      await button('确认恢复')
      await page
        .locator('.backup-error')
        .filter({ hasText: /会话或设置已变更|登录状态已变更/ })
        .waitFor()
      assert.equal(intended, 0)
      await other.evaluate(() => localStorage.removeItem('authorization'))
      await other.close()
      note('Second browser tab changed identity during server preflight. No upload')
      await page.reload()
      await field.waitFor()
      await prepare()
      await button('确认恢复')
      await ready().waitFor({ state: 'hidden' })
      assert.equal(intended, 1)
      note('Loopback whitelist manual + automatic login. One intercepted import, no token')
      await page.unroute('**/api/importBackup*')
    } finally {
      await fixture({ ipWhitelist: false, ipWhitelistStr: '' })
    }
  } else if (cmd === 'receipts') {
    await route('logs')
    await button('下载日志')
    await b('下载 ZIP').waitFor()
    assert.ok(!requests.some((r) => r[1] === 'downloadLogs'))
    await snap('log-export')
    const saveLog = page.waitForEvent('download', { timeout: 12000 })
    await button('下载 ZIP')
    const logZip = await saveLog,
      archive = fs.readFileSync(await logZip.path())
    assert.ok(logZip.suggestedFilename().endsWith('.zip'))
    assert.ok(archive.length >= 22 && archive[0] === 0x50 && archive[1] === 0x4b)
    await logZip.delete()
    note('Log ZIP downloaded and checked in disposable context')
    let callbacks = 0,
      profiles = 0
    await page.route('**/api/bgm/oauth/callback*', async (r) => {
      assert.equal(new URL(r.request().url()).searchParams.get('code'), 'local-simulation')
      callbacks++
      await r.fulfill({ json: { code: 200, data: null } })
    })
    await page.route('**/api/meBgm', async (r) => {
      profiles++
      await r.fulfill({
        json:
          profiles === 1
            ? { code: 502, message: 'fixture' }
            : { code: 200, data: { id: 11, username: 'demo', nickname: '试映' } },
      })
    })
    const back = new URL('bgm-oauth-callback', base)
    back.search = new URLSearchParams({ code: 'local-simulation', state: 'local-first-tab' }).toString()
    await page.evaluate((path) => {
      sessionStorage.setItem(
        'ani-rss:bgm:' + path,
        JSON.stringify({ state: 'local-first-tab', time: Date.now(), path: path + 'bgm-oauth-callback' }),
      )
    }, new URL('.', base).pathname)
    await page.goto(back.href, { waitUntil: 'domcontentloaded' })
    await b('重试读取资料').waitFor()
    await snap('profile-unavailable')
    assert.ok(!page.url().includes('local-simulation'))
    assert.ok(
      !(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).includes(
        'local-simulation',
      ),
    )
    assert.equal(callbacks, 1)
    await button('重试读取资料')
    await page.getByText('已连接 试映').waitFor()
    await snap('profile-returned')
    assert.equal(profiles, 2)
    await page.goto(back.href, { waitUntil: 'domcontentloaded' })
    await page.getByText('授权未完成').waitFor()
    await snap('oauth-expired')
    assert.equal(callbacks, 1)
    await button('返回基本设置')
    await logout()
    note('Local callback mock: profile retry does not repeat authorization, reused state rejected')
  } else if (cmd === 'settings') {
    await route('settings/basic')
    console.log(
      (await page.locator('main').last().ariaSnapshot())
        .split('\n')
        .filter((line) => line.match(/备份|保存全部|重命名|设置.*tab|保留/))
        .map((s) => s.slice(0, 95))
        .join('\n')
        .slice(0, 800),
    )
  }
  if (process.env.SW)
    note(
      'Service worker scopes',
      await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map((r) => r.scope)),
    )
  assert.equal(errors.length, 0)
} catch (e) {
  console.log('FAIL', e.message.slice(0, 290).replaceAll(secret, '[private]'))
  console.log(
    'alerts',
    (await page.locator('[role=alert]').allTextContents()).map((s) => s.slice(0, 100)),
  )
  await snap('failure').catch(() => {})
  process.exitCode = 1
} finally {
  const report = { engine, sub, log, requests, errors, blocked }
  const key = process.argv[2] || 'initial'
  fs.writeFileSync('records/' + prefix + '-' + key + '.json', JSON.stringify(report, null, 2))
  console.log(
    'requests',
    requests.length,
    'last',
    requests.slice(-4),
    'errors',
    errors.slice(0, 4),
    'off-site blocked',
    blocked.slice(0, 4),
  )
  await context.close()
  await browser.close()
}
