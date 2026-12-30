/** 只向本地演示版发送静态资源 GET 请求。模拟封面、阻止服务请求和外部网络。 */
import assert from 'node:assert/strict'
import {chromium, webkit} from 'playwright'
import {stripes} from './glassPattern.mjs'
import {serve} from './serve.mjs'

export const classic = `
  .v-dialog * { scrollbar-color: auto !important; }
  .v-dialog *::-webkit-scrollbar { width: 15px; height: 15px; }
  .v-dialog *::-webkit-scrollbar-track { background: #c6c6cc; }
  .v-dialog *::-webkit-scrollbar-thumb { background: #89898f; border: 3px solid #c6c6cc; border-radius: 20px; }`

export async function matrix(scenarios, run) {
  const server = await serve({ephemeral: true})
  const base = 'http://127.0.0.1:' + server.address().port
  const poster = Buffer.from(stripes(160, 4).split(',')[1], 'base64')
  try {
    for (const name of process.argv.slice(2).length ? process.argv.slice(2) : ['chromium', 'webkit']) {
      assert.ok(['chromium', 'webkit', 'edge'].includes(name))
      const browser = await (name === 'webkit' ? webkit : chromium).launch(name === 'webkit' ? {} : {
        channel: name === 'edge' ? 'msedge' : undefined,
        ignoreDefaultArgs: ['--hide-scrollbars'], args: ['--disable-features=OverlayScrollbar'],
      })
      try {
        for (const spec of scenarios) {
          const {width, height, dark, glass = true, touch = width <= 760, reduce = false} = spec
          const page = await browser.newPage({
            viewport: {width, height}, deviceScaleFactor: 1, isMobile: touch, hasTouch: touch,
            locale: 'zh-CN', serviceWorkers: 'block', colorScheme: dark ? 'dark' : 'light',
            reducedMotion: reduce ? 'reduce' : 'no-preference',
          })
          const errors = []
          const key = [name, width, height, dark ? 'dark' : 'light', glass ? 'glass' : 'default', reduce ? 'still' : 'motion'].join('-')
          const button = label => page.getByRole('button', {name: label, exact: true}).first()
          const goto = async path => {
            await page.goto(base + '/' + path)
            await page.locator('.demo-note').first().waitFor({state: 'attached'})
          }
          await page.addInitScript(on => localStorage.setItem('ani-webui-tahoe-liquid-glass', String(on)), glass)
          page.setDefaultTimeout(6000)
          page.on('pageerror', error => errors.push(error.message))
          await page.routeWebSocket('**/*', ws => ws.close())
          await page.route('**/*', route => {
            const req = route.request()
            const u = new URL(req.url())
            if (req.method() === 'GET' && !u.pathname.includes('/api/')) {
              if (u.origin === base) return route.continue()
              if (req.resourceType() === 'image') return route.fulfill({contentType: 'image/png', body: poster})
            }
            errors.push('演示环境有非静态网络请求 ' + req.resourceType())
            return route.abort()
          })
          try {
            const data = await run({page, key, base, name, button, goto, ...spec, glass, touch, reduce})
            assert.deepEqual(errors, [])
            console.log(JSON.stringify({key, ...data, errors}))
          } catch (e) {
            console.error(key, page.url().split('#').at(-1), errors)
            throw e
          } finally {
            await page.close()
          }
        }
      } finally {
        await browser.close()
      }
    }
  } finally {
    server.close()
  }
}
