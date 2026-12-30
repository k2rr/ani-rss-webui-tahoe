/** 状态检查、安装引导、修复与跨窗口竞态。浏览器内的模拟服务不会执行安装和下载。 */
import assert from 'node:assert/strict'
import {matrix} from './demoMatrix.mjs'

function instrument() {
  const demo = window.fetch
  const state = window.guide = {tool: 'qBittorrent', runtime: 'missing', installed: 'missing',
    reply: 'unsupported', metadata: 0, inventory: 0, runtimeReads: 0, start: 0, unsafe: []}
  const ok = data => Response.json({code: 200, data})
  const unavailable = () => new Response('private-url-fragment', {status: 502})
  window.fetch = async (input, init) => {
    const url = new URL(input.url ?? input, location.href)
    const path = url.pathname.slice(5)
    if (path === 'startCollection' || path.startsWith('plugins/') || path === 'setConfig') {
      state.start++
      return unavailable()
    }
    if (path === 'collection-magnet/metadata') {
      state.metadata++
      if (state.reply === 'endpoint') return new Response('private-url-fragment', {status: 404})
      return Response.json({code: 422, message: 'private-url-fragment', data: {issue: state.reply}})
    }
    if (['config', 'downloadPlugins', 'plugins'].includes(path)) {
      if (init.body !== '{}' || init.cache !== 'no-store' || init.redirect !== 'error' || !init.signal ||
          init.referrerPolicy !== 'strict-origin' || init.mode !== 'same-origin') state.unsafe.push(path)
      if (state.delay === path) {
        state.delay = ''
        await new Promise(resolve => {state.release = resolve})
        state.release = null
        state.aborted = init.signal.aborted
      }
    }
    if (path === 'config') return state.tool ? ok({downloadToolType: state.tool}) : unavailable()
    if (path === 'downloadPlugins') {
      state.runtimeReads++
      if (state.runtime === 'unknown') return unavailable()
      return ok(state.runtime === 'ready' ? [{id: 'CollectionMagnet'}] : [])
    }
    if (path === 'plugins') {
      state.inventory++
      if (url.searchParams.get('refresh') !== 'false') state.unsafe.push('refresh')
      if (state.installed === 'unloaded') return unavailable()
      return ok({plugins: [{
        id: 'ani-rss-plugin-collection-magnet', filename: 'ani-rss-plugin-collection-magnet.jar',
        installed: state.installed !== 'missing', compatible: state.installed !== 'incompatible',
        homepage: 'https://example.invalid/private-url-fragment',
      }]})
    }
    return demo(input, init)
  }
}

await matrix([
  {width: 1280, height: 780},
  {width: 360, height: 744, dark: true},
  {width: 320, height: 600, glass: false, reduce: true},
], async ({page, goto, button}) => {
  const dialog = page.getByRole('dialog', {name: '合集下载'})
  const panel = page.getByRole('region', {name: '磁力解析'})
  const status = panel.getByRole('status')
  const start = button('开始下载')
  const title = dialog.getByLabel('标题', {exact: true})
  const link = panel.getByRole('textbox', {name: '合集磁力链接'})
  const setup = state => page.evaluate(s => Object.assign(window.guide, s), state)
  const counts = () => page.evaluate(() => {
    const {metadata, start, inventory, runtimeReads, unsafe} = window.guide
    return {metadata, start, inventory, runtimeReads, unsafe}
  })
  const inspect = async text => {
    await status.filter({hasText: text}).waitFor()
    assert.equal(await link.count(), 0)
    assert.ok(await start.isDisabled())
    assert.equal(await panel.locator('a:not([rel~="noopener"]),a:not([rel~="noreferrer"]),a[href*="example.invalid"]').count(), 0)
    assert.ok(await panel.evaluate(el => [el, ...el.querySelectorAll('a,button')].every(x =>
      x.getBoundingClientRect().right <= innerWidth + 1 && x.scrollWidth <= x.clientWidth + 1)))
  }
  const again = async state => {
    await setup(state)
    await button('重新检查').click()
  }
  await goto('#/subscriptions')
  await button('订阅选项').waitFor()
  await page.evaluate(instrument)
  await button('订阅选项').click()
  await page.getByRole('menuitem', {name: '合集下载'}).click()
  await dialog.getByRole('searchbox').fill('测试')
  await button('搜索').click()
  await dialog.getByRole('group', {name: '搜索结果'}).getByRole('button').first().click()
  await title.waitFor()
  const draft = (await title.inputValue()) + ' 草稿'
  await title.fill(draft)
  await button('磁力链接').click()
  await inspect('ANI-RSS 目前尚未提供磁力解析插件的专用接入方式，请手动安装。')
  assert.equal(await panel.locator('a').count(), 0)
  const release = panel.getByRole('link', {name: /插件发布页/})
  const steps = button('查看安装说明')
  assert.equal(await steps.getAttribute('aria-expanded'), 'false')
  await steps.press('Enter')
  await panel.locator('ol code').waitFor()
  await panel.locator('.apl-reveal').evaluate(async el => {
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    await Promise.allSettled(el.getAnimations().map(a => a.finished))
  })
  assert.equal(await panel.locator('ol code').innerText(), 'ani-rss-plugin-collection-magnet.jar')
  assert.equal(await panel.locator('ol li').count(), 3)
  await inspect('使用种子文件可跳过此步')
  assert.equal(await release.count(), 1)
  assert.equal(await release.getAttribute('href'), 'https://github.com/k2rr/ani-rss-plugin-collection-magnet/releases')
  assert.equal(await release.getAttribute('target'), '_blank')
  assert.match(await panel.innerText(), /qBittorrent.*5\.2\.0/)
  assert.equal((await counts()).metadata, 0)
  assert.equal(await title.inputValue(), draft)
  assert.match(await panel.locator('ol a').getAttribute('href'), /#\/settings\/plugin$/)
  assert.equal(await panel.locator('ol a').getAttribute('target'), '_blank')
  assert.equal(await button('收起安装说明').getAttribute('aria-expanded'), 'true')
  await button('收起安装说明').press('Space')
  await steps.waitFor()
  assert.equal(await steps.getAttribute('aria-expanded'), 'false')
  await panel.locator('.steps').waitFor({state: 'detached'})
  assert.equal(await panel.locator('a').count(), 0)
  await steps.click()
  await release.waitFor()
  await again({installed: 'installed'})
  await inspect('已安装，尚未加载')
  assert.equal(await release.count(), 0)
  await again({installed: 'incompatible'})
  await inspect('版本不兼容')
  await again({installed: 'unloaded'})
  await inspect('暂时读不到安装记录')
  const requests = await counts()
  assert.equal(requests.inventory, 4)
  await again({tool: 'Transmission'})
  await inspect('Transmission')
  assert.match(await panel.locator('a').getAttribute('href'), /#\/settings\/download$/)
  await again({tool: ''})
  await inspect('未能读取下载器设置')
  assert.equal((await counts()).runtimeReads, requests.runtimeReads)
  await again({tool: 'qBittorrent', runtime: 'unknown'})
  await inspect('无法确认解析插件状态')
  assert.equal((await counts()).inventory, requests.inventory)
  await button('手动尝试').click()
  await link.waitFor()
  assert.equal((await counts()).metadata, 0, '没有明确提交前不发送磁力内容')
  const source = 'magnet:?xt=urn:btih:' + 'ab'.repeat(20)
  await link.fill(source)
  await button('解析磁力').click()
  await panel.getByRole('alert').filter({hasText: '5.2.0'}).waitFor()
  assert.equal(await panel.getByRole('link', {name: '下载设置'}).count(), 1)
  await again({runtime: 'ready', reply: 'endpoint'})
  await link.waitFor()
  assert.equal(await link.inputValue(), source)
  assert.equal((await counts()).metadata, 1)
  assert.equal((await counts()).inventory, requests.inventory)
  await button('解析磁力').click()
  await panel.getByRole('alert').filter({hasText: '反向代理'}).waitFor()
  assert.equal(await panel.getByRole('link', {name: '插件设置'}).count(), 1)
  assert.doesNotMatch(await dialog.innerText(), /private-url-fragment/)
  await again({delay: 'downloadPlugins'})
  await page.waitForFunction(() => !!window.guide.release)
  await button('种子文件').click()
  await panel.waitFor({state: 'detached'})
  await page.evaluate(() => window.guide.release())
  await page.waitForFunction(() => window.guide.aborted === true)
  assert.equal(await title.inputValue(), draft)
  assert.equal(await link.count(), 0)
  // 已核对后另一标签页更改下载器，提交前读取服务器类型并停止。不能发起下载。
  const buffer = Buffer.from('d4:infod6:lengthi18e4:name8:file.mkvee')
  await dialog.locator('input[type=file]').setInputFiles({name: 'file.torrent', mimeType: 'application/x-bittorrent', buffer})
  await button('预览剧集').click()
  await page.getByRole('list', {name: '合集文件'}).getByRole('listitem').first().waitFor()
  await button('完成核对').click()
  await page.getByRole('dialog', {name: '合集预览'}).waitFor({state: 'hidden'})
  assert.ok(await start.isEnabled())
  await setup({tool: 'Aria2'})
  await start.click()
  await dialog.getByRole('alert').filter({hasText: '下载器已变更'}).waitFor()
  assert.ok(await start.isDisabled())
  await button('磁力链接').click()
  await inspect('Aria2')
  await again({tool: 'qBittorrent', delay: 'plugins', runtime: 'missing'})
  await page.waitForFunction(() => !!window.guide.release)
  await page.evaluate(() => {
    localStorage.setItem('ani-rss-demo-authorization', 'other-session')
    window.guide.release()
  })
  await inspect('登录状态已更改')
  const stats = await counts()
  assert.equal(stats.metadata, 2)
  assert.equal(stats.start, 0)
  assert.deepEqual(stats.unsafe, [])
  return {checks: ['手动安装、展开发布页、收起与状态切换', '已装、未加载、不兼容、读取失败', '更换下载器、禁用与重试',
    '旧版、反代与保留草稿', '迟到响应、跨窗口登录、提交复核'], ...stats}
})
