import { createServer, request } from 'node:http'
const allowed = new Set(['localhost:18793', '127.0.0.1:18793'])
const server = createServer((req, res) => {
  const host = req.headers.host
  if (!allowed.has(host) || (req.headers.origin && req.headers.origin !== 'http://' + host))
    return res.writeHead(403).end()
  const url = new URL(req.url, 'http://' + host)
  let path = url.pathname
  if (path === '/ani') return res.writeHead(301, { location: '/ani/' }).end()
  if (path.startsWith('/ani/')) path = path.slice(4)
  if (
    path.startsWith('//') ||
    path.includes('..') ||
    path.includes('\\') ||
    !['GET', 'HEAD', 'POST', 'PUT', 'DELETE'].includes(req.method)
  )
    return res.writeHead(400).end()
  // No remote downloads, live jobs, real requests to external players or Java self-update in this fixture.
  if (
    /^\/api\/(?:service|update$|plugins\/(?:install|updateAll)|importBackup|startCollection|refreshAni|refreshAll|startDownload|scrape|testProxy|downloadLoginTest|trackersUpdate)/i.test(
      path,
    )
  )
    return res.writeHead(403).end()
  const headers = { ...req.headers, host, 'x-forwarded-host': host, 'x-forwarded-proto': 'http' }
  delete headers.connection
  const p = request(
    { host: '127.0.0.1', port: 18789, path: path + url.search, method: req.method, headers },
    (response) => {
      res.writeHead(response.statusCode, response.headers)
      response.pipe(res)
    },
  )
  p.on('error', () => res.writeHead(502).end())
  req.pipe(p)
})
server.listen(18793, '127.0.0.1', () => console.log('Test-only root and /ani/ proxy ready'))
