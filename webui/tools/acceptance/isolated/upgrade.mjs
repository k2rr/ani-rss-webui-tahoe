/** 只提供本地 JAR 内的静态资源和未登录响应。用真实 worker 验证多路径缓存、升级及回退。 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, resolve } from 'node:path'
import { chromium } from 'playwright'

const root = resolve(import.meta.dirname, '../../..')
const result = resolve(root, 'dist-rc/qa/records')
mkdirSync(result, { recursive: true })
const jar = (path) => {
  const files = new Map()
  const digest = createHash('sha256').update(readFileSync(path)).digest('hex')
  const list = execFileSync('unzip', ['-Z1', path], { encoding: 'utf8' }).split('\n')
  const get = (file) => {
    if (!list.includes(file) || !/^[\w.@/-]+$/.test(file)) return
    if (!files.has(file))
      files.set(file, execFileSync('unzip', ['-p', path, file], { maxBuffer: 16 * 1024 * 1024 }))
    return files.get(file)
  }
  const { id, version, owner, repo } = JSON.parse(get('plugin.json'))
  return { digest, version, id, owner, repo, resource: (path) => get('META-INF/resources/' + path) }
}
const store = process.argv[2] === '--store'
const args = process.argv.slice(store ? 3 : 2)
const expectedId = store ? 'ani-rss-plugin-webui-tahoe' : 'ani-rss-webui-appui'
const next = jar(resolve(root, 'dist-rc', store ? 'store' : 'acceptance', expectedId + '.jar'))
assert.equal(next.id, expectedId)
if (store) {
  assert.ok(next.owner && next.repo && next.owner !== 'fixture-only')
  assert.match(next.version, /^[1-9]\d*\.\d+\.\d+$/)
} else assert.equal(next.version, '0.9.0')
const markerOf = (build) => [
  build.id, build.version, build.id === 'ani-rss-plugin-webui-tahoe' ? 'store' : 'acceptance', build.owner, build.repo,
].join('|')
const marker = markerOf(next)
// 第一个位置传 "-" 时只核对回退包和当前包，不依赖更早的 local.3。
const legacy = args[0] && args[0] !== '-' ? jar(resolve(args[0])) : null
if (legacy) assert.equal(legacy.digest, 'c60c5754f320bdccd264d4b9422dabf46c28a71c5d9d78e5a9fbc16f2af2622a')
const previousBuild = args[1] ? jar(resolve(args[1])) : null
if (previousBuild) {
  const accepted = new Set([
    '4761167ad97be3702e6eaca94d7c0d96f6b772c4f973d84c3ce7df07926a518d',
    'ff9e258786f1980a4eae5320b76e5089fbf10ac89c1ae370777ecb92d4d73c62',
    '18ab8950e2d38b3fcc4476d736c631198d377894bffdc4de5bfdf83bbf609f85',
  ])
  assert.notEqual(previousBuild.digest, next.digest)
  if (store && previousBuild.id === next.id) {
    // 公开版与动态玻璃预览使用同一版本号。旧磁力包只用于离线切换，不能只检查元数据。
    const known = new Map([
      ['93513c535bab9729383ee3a06103f06352f8c0479a61398662ecad44418e6213', '1.0.0'],
      ['a221afb7ee6fce877462d8cba529d3f20f6063f0f805f0f5b388f147d3687844', '1.0.0'],
      ['5d03c0f2df2fca9655400d9ec7c0232ce09f63df08cff68b3282d76e3c4c2109', '1.1.0'],
      ['aa4f6bdf1e639c9e4acbd2d112f63b223ce1b45f711d86a894714dd2518aa7c9', '1.1.1'],
      ['bc965ed04afca777f3d1ec36a83d5b02252bf8a927dfcbc023e0792a3839873b', '1.2.0'],
    ])
    assert.ok(known.has(previousBuild.digest), '只接受已核对的 Tahoe 回退包')
    assert.equal(previousBuild.version, known.get(previousBuild.digest))
    assert.equal(previousBuild.owner, next.owner)
    assert.equal(previousBuild.repo, next.repo)
    if (next.version === '1.0.0') assert.equal(previousBuild.version, next.version)
    else assert.ok(next.version.localeCompare(previousBuild.version, 'en', { numeric: true }) > 0, '跨版本升级必须递增')
  } else {
    assert(accepted.has(previousBuild.digest), '只接受已核对的 0.9.0 回退包')
    assert.equal(previousBuild.id, 'ani-rss-webui-appui')
    assert.equal(previousBuild.version, '0.9.0')
  }
}
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
}
let site = legacy || next,
  down = false
const server = createServer((req, res) => {
  if (down) return req.socket.destroy()
  if (req.headers.host !== new URL(base).host) return res.writeHead(400).end()
  const url = new URL(req.url, base)
  if (!url.pathname.startsWith('/ani/')) return res.writeHead(404).end()
  const file = url.pathname.slice(5) || 'index.html'
  if (file.startsWith('api/'))
    return res
      .writeHead(200, { 'Content-Type': 'application/json' })
      .end(JSON.stringify({ code: 403, message: '登录后继续' }))
  const body = site.resource(file)
  if (!body) return res.writeHead(404).end()
  const type = mime[extname(file)] || 'application/octet-stream'
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Content-Length': body.length })
  res.end(body)
})
await new Promise((ok, fail) => {
  server.once('error', fail)
  server.listen(0, '127.0.0.1', ok)
})
const base = 'http://127.0.0.1:' + server.address().port + '/ani/'
const browser = await chromium.launch({ headless: true })
const report = { previous: legacy?.digest, candidate: next.digest, events: [], errors: [] }
try {
  const context = await browser.newContext({ serviceWorkers: 'allow', locale: 'zh-CN' })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (err) => report.errors.push(err.message))
  const login = async () => {
    await page.goto(base + '#/login', { waitUntil: 'domcontentloaded' })
    await page.getByRole('button', { name: '登录', exact: true }).first().waitFor()
  }
  const read = () =>
    page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready
      const prefix = 'ani-rss:' + reg.scope + ':'
      const all = await caches.keys()
      const current = all.filter((key) => key.startsWith(prefix))
      const paths = (
        await Promise.all(
          current.map(async (key) =>
            (await (await caches.open(key)).keys()).map(
              (req) => new URL(req.url).pathname + new URL(req.url).search,
            ),
          ),
        )
      ).flat()
      const meta = document.querySelector('meta[name="ani-rss-webui"]')?.content
      return {
        scope: new URL(reg.scope).pathname,
        controlled: !!navigator.serviceWorker.controller,
        buckets: current.map((k) => k.slice(prefix.length)),
        neighbor: all.includes('sibling-fixture') && all.some((k) => k.endsWith('/sibling/:v2')),
        meta,
        paths,
      }
    })
  // 在 Node 端等待异步检查的返回值。不能将 Promise 对象本身当成检查结果。
  const eventually = async (description, check) => {
    const start = Date.now()
    do {
      if (await check() === true) return
      await page.waitForTimeout(50)
    } while (Date.now() - start < 15000)
    assert.fail('等待超时：' + description)
  }
  const waitForVersion = version => eventually('激活缓存 ' + version, () => page.evaluate(async target => {
    const registration = await navigator.serviceWorker.getRegistration()
    const active = navigator.serviceWorker.controller
    if (!active || active.state !== 'activated' || active !== registration?.active ||
        registration.installing || registration.waiting) return false
    const names = (await caches.keys()).filter(k => k.startsWith('ani-rss:' + location.origin + '/ani/:'))
    return names.length === 1 && names[0].endsWith(':' + target)
  }, version))
  const waitForLegacyRoutes = async () => {
    if (site !== legacy) return
    // local.3 在登录页空闲时预取四个路由。等旧页实际读到它们再切换静态目录，
    // 否则会在旧页尚未加载完成时抽走全部旧资源。任何预取异常仍须使测试失败。
    const loaded = await page.waitForFunction(() => {
      const names = performance.getEntriesByType('resource').filter(e => e.responseEnd > 0)
        .map(e => new URL(e.name).pathname.split('/').pop())
      const files = ['SubsView', 'DownloadsView', 'LogsView', 'SettingsView']
        .map(prefix => names.find(name => name.startsWith(prefix + '-') && name.endsWith('.js')))
      return files.every(Boolean) && files
    }, undefined, { timeout: 15000 })
    report.events.push({ name: 'legacy-ready', routes: await loaded.jsonValue() })
    await loaded.dispose()
  }
  const change = async (target) => {
    await waitForLegacyRoutes()
    // 等本次导航和后台模块预取完成。切目录相当于重启，不能在旧资源请求中途切。
    await page.waitForLoadState('networkidle')
    site = target
    await page.evaluate(async () => {
      const worker = await navigator.serviceWorker.ready
      await worker.update()
    })
    await waitForVersion(target === legacy ? 'v3' : 'v5')
    await page.reload({ waitUntil: 'load' })
    await page.getByRole('button', { name: '登录', exact: true }).first().waitFor()
    await page.waitForLoadState('networkidle')
    const current = await read()
    assert.equal(current.scope, '/ani/')
    assert.deepEqual(current.buckets, [target === legacy ? 'v3' : 'v5'])
    assert.ok(current.controlled && current.neighbor)
    if (target === next) assert.equal(current.meta, marker)
    else assert.equal(current.meta, undefined)
    report.events.push({
      name: 'update',
      version: site.version,
      buckets: current.buckets,
      sibling: current.neighbor,
    })
  }
  await login()
  await waitForVersion(legacy ? 'v3' : 'v5')
  await page.evaluate(async () => {
    await caches.open('sibling-fixture')
    await caches.open('ani-rss:' + location.origin + '/sibling/:v2')
  })
  if (legacy) await change(next)
  else await page.reload()
  await page.evaluate(async () => {
    for (const path of [
      './manifest.json',
      './api/ping',
      './apple-player/play.html',
      './index.html?state=fixture',
      './bgm-oauth-callback.html',
      './assets/not-a-module.js',
    ])
      await fetch(path).catch(() => {})
  })
  await eventually('主脚本进入缓存', () => page.evaluate(async () => {
    const cache = await caches.open('ani-rss:' + location.origin + '/ani/:v5')
    const paths = (await cache.keys()).map((r) => new URL(r.url).pathname)
    return paths.some((p) => p.includes('/assets/') && p.endsWith('.js'))
  }))
  const state = await read()
  assert(state.neighbor)
  assert(
    state.paths.every(
      (p) =>
        !p.includes('?') &&
        !p.includes('/api/') &&
        !p.includes('player/') &&
        !p.includes('oauth') &&
        !p.includes('not-a-module'),
    ),
  )
  const html = await page.evaluate(async () => await (await caches.match('./index.html')).text())
  assert(html.includes(marker))
  report.events.push({ name: 'cache', ...state })
  down = true
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: '登录', exact: true }).first().waitFor()
  assert.equal((await read()).meta, state.meta)
  report.events.push({ name: 'offline', login: true })
  down = false
  if (legacy) {
    await change(legacy)
    await change(next)
  }
  // 新旧安装包共用缓存版本，比较实际入口文件及其内容。
  if (previousBuild) {
    const history = []
    for (const build of [next, previousBuild, next]) {
      await page.waitForLoadState('networkidle')
      site = build
      await page.reload({ waitUntil: 'load' })
      await page.getByRole('button', { name: '登录', exact: true }).waitFor()
      const script = await page.locator('script[type="module"][src]').getAttribute('src')
      assert.match(script, /^\.\/assets\/appui-main-[\w-]+\.js$/)
      assert(build.resource('index.html').toString().includes('src="' + script + '"'))
      const served = await page.evaluate(async (src) => {
        const response = await fetch(src)
        if (!response.ok) throw Error('入口脚本读取失败')
        const digest = await crypto.subtle.digest('SHA-256', await response.arrayBuffer())
        return Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('')
      }, script)
      assert.equal(served, createHash('sha256').update(build.resource(script.slice(2))).digest('hex'))
      const current = await read()
      assert(current.controlled && current.neighbor)
      assert.equal(current.meta, markerOf(build))
      history.push({ jar: build.digest, script, served, meta: current.meta })
    }
    assert.notEqual(history[0].script, history[1].script)
    assert.notEqual(history[0].served, history[1].served)
    assert.deepEqual(history[0], history[2])
    report.events.push({ name: store ? 'store-transition' : 'same-version', version: next.version, history })
    console.log('✓ 前后两次构建互换，主脚本与安装包逐次一致')
  }
  assert.deepEqual(report.errors, [])
  console.log('✓ 缓存范围、排除项、离线登录页' + (legacy ? '、旧版本升级与回退' : ''))
} finally {
  writeFileSync(resolve(result, 'service-worker.json'), JSON.stringify(report, null, 2))
  await browser.close()
  server.close()
  server.closeAllConnections()
}
