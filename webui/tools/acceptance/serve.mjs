/** 只在环回地址提供演示和验收图册。没有生产 API 转发、上传、文件列表或写入功能。 */
import { createServer } from 'node:http'
import { createReadStream, existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { extname, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { pathToFileURL } from 'node:url'
const packaged = existsSync(resolve(import.meta.dirname, 'demo/index.html'))
const site = resolve(import.meta.dirname, packaged ? 'demo' : '../../dist/appui-demo')
const gallery = resolve(import.meta.dirname, packaged ? 'review' : '../../dist-rc/review')
const types = {
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.webp': 'image/webp',
}
export const base = 'http://127.0.0.1:18794'
export async function serve({ ephemeral = false } = {}) {
  let origin = base
  if (!readFileSync(resolve(site, 'index.html'), 'utf8').includes('|acceptance|||demo"'))
    throw Error('只允许启动 Tahoe WebUI 本地演示版，请先运行 node --run demo:apple')
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    try {
      if (
        !['GET', 'HEAD'].includes(req.method) ||
        req.headers.host !== new URL(origin).host ||
        (req.headers.origin && req.headers.origin !== origin)
      )
        return res.writeHead(403).end()
      const url = new URL(req.url, origin)
      const name = decodeURIComponent(url.pathname)
      if (url.origin !== origin || name.includes('..') || name.includes('\\') || name.includes('\0'))
        return res.writeHead(400).end()
      if (name === '/review') return res.writeHead(302, { location: '/review/' }).end()
      const proof = name.startsWith('/review/')
      const root = realpathSync(proof ? gallery : site)
      const route = name.replace(/^\/(review|ani)\//, '/')
      const relative = route === '/' ? '/index.html' : route === '/bgm-oauth-callback' ? route + '.html' : route
      const type = types[extname(relative)]
      if (!type) return res.writeHead(404).end()
      const path = realpathSync(resolve(root, '.' + relative))
      const stat = statSync(path)
      if (!stat.isFile() || !path.startsWith(root + sep)) return res.writeHead(404).end()
      let start = 0,
        end = stat.size - 1
      res.setHeader('Content-Type', type)
      if (type === 'video/mp4' && req.headers.range) {
        const match = req.headers.range.match(/^bytes=(\d+)-(\d*)$/)
        if (match) {
          start = Number(match[1])
          end = match[2] ? Math.min(Number(match[2]), end) : end
          if (start > end) return res.writeHead(416, { 'Content-Range': 'bytes */' + stat.size }).end()
          res.statusCode = 206
          res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + stat.size)
        }
      }
      if (type === 'video/mp4') res.setHeader('Accept-Ranges', 'bytes')
      res.setHeader('Content-Length', end - start + 1)
      if (req.method === 'HEAD' || !stat.size) return res.end()
      await pipeline(createReadStream(path, { start, end }), res)
    } catch {
      if (!res.headersSent && !res.destroyed) res.writeHead(404).end('Not found')
      else res.destroy()
    }
  })
  return new Promise((ok, fail) => {
    server.on('error', fail)
    server.listen(ephemeral ? 0 : 18794, '127.0.0.1', () => {
      origin = 'http://127.0.0.1:' + server.address().port
      ok(server)
    })
  })
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await serve()
  console.log('本机演示 ' + base + '/')
  if (existsSync(gallery)) console.log('验收图册 ' + base + '/review/')
}
