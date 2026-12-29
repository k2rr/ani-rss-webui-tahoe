import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium, webkit } from 'playwright'

// 本地合成固定种子的噪声样本，不连接 NAS 或打开扬声器。
// FFmpeg 不提供 Layer I 编码器。这里构造单声道 192kbps 48kHz MPEG-1 Layer I 帧，
// 只给第 3 子带分配二位码字，逐帧改变样本。其余子带及填充位为零。
function layer1() {
  const data = Buffer.alloc(192 * 120)
  for (let i = 0; i < 120; i++) {
    const off = i * 192
    data.writeUInt32BE(0xffff64c0, off)
    data[off + 5] = 0x10
    data[off + 20] = 12 << 2
    for (let j = 0; j < 12; j++) {
      const k = 6 + j * 2
      data[off + 20 + (k >> 3)] |= (j + 2 * i) % 3 << (6 - (k % 8))
    }
  }
  return data
}
const samples = new Map([['mp1', layer1()]])
for (const [key, encoder] of Object.entries({
  ac3: 'ac3',
  eac3: 'eac3',
  dts: 'dca',
  mlp: 'mlp',
  truehd: 'truehd',
  mp2: 'mp2',
  mp3: 'libmp3lame',
})) {
  const buffer = execFileSync(process.env.FFMPEG || 'ffmpeg', [
    '-nostdin',
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'anoisesrc=r=48000:d=1.1:a=0.08:s=37',
    '-ac',
    '2',
    '-ar',
    '48000',
    '-c:a',
    encoder,
    '-strict',
    '-2',
    '-f',
    key,
    'pipe:1',
  ])
  samples.set(key, buffer)
}
const roots = process.argv.slice(2)
assert(roots.length === 2, '需要两个包含 vendor/ 和 src/audio/decode.js 的播放器目录')
const server = createServer((req, res) => {
  if (req.headers.host !== '127.0.0.1:' + server.address().port || req.method !== 'GET')
    return res.writeHead(400).end()
  const url = req.url
  const js = 'text/javascript'
  let data,
    type = 'application/octet-stream'
  if (url === '/') {
    data = '<!doctype html><title>解码验证</title>'
    type = 'text/html'
  }
  if (/^\/samples\/[A-Za-z0-9]+$/.test(url)) data = samples.get(url.slice(9))
  if (/^\/[01]\/(?:vendor\/ffmpeg(?:-worker|-core)?\.(js|wasm)|src\/audio\/decode\.js)$/.test(url)) {
    const p = resolve(roots[Number(url[1])], url.slice(3))
    if (existsSync(p)) data = readFileSync(p)
    type = url.endsWith('.wasm') ? 'application/wasm' : js
  }
  if (data === undefined) {
    res.writeHead(404)
    res.end()
    return
  }
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' })
  res.end(data)
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
try {
  for (const browserType of [chromium, webkit]) {
    const b = await browserType.launch()
    try {
      const p = await b.newPage({ serviceWorkers: 'block' })
      const errors = []
      p.on('pageerror', (e) => errors.push(String(e)))
      p.on('console', (m) => {
        if (m.type() === 'error') console.log('error', m.text().slice(0, 180))
      })
      await p.goto('http://127.0.0.1:' + server.address().port)
      const result = await p.evaluate(
        async (keys) => {
          const modules = await Promise.all([0, 1].map((n) => import('/' + n + '/src/audio/decode.js')))
          const log = []
          const decoders = modules.map(
            (m, n) =>
              new m.SoftwareAudioDecoder({
                vendor: '/' + n + '/vendor/',
                log: (v) => log.push([n, String(v).slice(0, 220)]),
              }),
          )
          const rows = []
          try {
            for (const k of [...keys, 'ac3']) {
              const buf = await (await fetch('/samples/' + k)).arrayBuffer()
              const vals = []
              for (const dec of decoders) {
                try {
                  const job = dec.decode(new Uint8Array(buf.slice(0)), k === 'mp1' || k === 'mp2' ? 'mp3' : k)
                  vals.push(
                    await Promise.race([
                      job,
                      new Promise((_, fail) => setTimeout(() => fail(Error('20s timeout')), 20000)),
                    ]),
                  )
                } catch (e) {
                  return { rows, error: String(e), index: vals.length, which: k, log }
                }
              }
              const [a, c] = vals
              const rms = Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length)
              const delta = Math.sqrt(c.reduce((s, v, i) => s + (a[i] - v) ** 2, 0) / a.length)
              let peak = 0
              for (let i = 0; i < a.length; i++) peak = Math.max(peak, Math.abs(a[i] - c[i]))
              rows.push({ codec: k, original: a.length, actual: c.length, rms, delta, peak })
            }
            return { rows, log }
          } finally {
            await Promise.all(decoders.map((d) => d.destroy()))
          }
        },
        [...samples.keys()],
      )
      console.log(browserType.name(), JSON.stringify(result.error ? result : result.rows))
      assert.ok(!result.error)
      assert.equal(result.rows.length, 9)
      assert.equal(errors.length, 0, JSON.stringify(errors))
      for (const r of result.rows) {
        assert(
          r.original > 48000 && r.original === r.actual && r.rms > 0.0001 && r.delta === 0 && r.peak === 0,
          JSON.stringify(r),
        )
      }
    } finally {
      await b.close()
    }
  }
} finally {
  server.close()
}
