import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync, readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {buildMarker, distribution, storeEntry} from '../shared/appProfile.ts'
import {verifyArchive} from '../shared/archive.ts'

const profile = distribution(process.env)
assert.ok(profile, '请明确设置 ANI_RSS_CHANNEL')
const dir = resolve(process.argv[2] || 'dist-rc/' + profile.channel)
const read = f => readFileSync(resolve(dir, f))
const jar = read(profile.filename)
const sha256 = createHash('sha256').update(jar).digest('hex')
assert.equal(read('checksums-jar.txt').toString().trim(), sha256 + '  ' + profile.filename)
const files = await verifyArchive(new Blob([jar]), {keep: () => true, maxKept: 140 * 1024 ** 2})
const file = name => {
    assert.ok(files.get(name)?.length, '缺少文件 ' + name)
    return Buffer.from(files.get(name))
}
const root = 'META-INF/resources/'
const page = file(root + 'index.html').toString()
assert.equal(file(root + 'bgm-oauth-callback.html').toString(), page)
assert.ok(page.includes('content="' + buildMarker(profile) + '"'))
const meta = JSON.parse(file('plugin.json'))
const {channel, ...profileMeta} = profile
assert.deepEqual(JSON.parse(read('plugins-manifest.json')), [profileMeta])
if (channel === 'store') {
    assert.deepEqual(meta, storeEntry(profile))
    assert.deepEqual(JSON.parse(read('plugins.json')), {tags: profile.tags, plugins: [meta]})
    const vendor = root + 'apple-player/vendor/'
    const notice = file('META-INF/licenses/player/SOURCES.txt').toString()
    file('META-INF/licenses/player/build-audio.sh')
    for (const path of files.keys()) {
        if (!path.startsWith(vendor)) continue
        const hash = createHash('sha256').update(file(path)).digest('hex')
        assert.ok(notice.includes(hash + '  ' + path.slice(vendor.length) + '\n'), '依赖与清单不符 ' + path)
    }
    for (const ext of ['wasm','js']) {
        const name = 'ffmpeg-core.' + ext
        assert.deepEqual(file(vendor + name), readFileSync(resolve(import.meta.dirname, '../dist-rc/audio', name)))
    }
    assert.match(file('META-INF/licenses/player/FFmpeg-NOTICES.txt').toString(), /5\.1\.11/)
} else {
    const {filename, ...previewMeta} = profileMeta
    assert.deepEqual(meta, previewMeta)
    assert.ok(!existsSync(resolve(dir, 'plugins.json')))
}
const sources = [...page.matchAll(/\b(?:src|href)="([^"]+)"/g)].map(m => m[1])
assert.ok(sources.some(p => p.endsWith('.js')) && sources.some(p => p.endsWith('.css')))
for (const asset of sources) {
    if (/^data:/.test(asset)) continue
    assert.ok(/^\.\//.test(asset), '无法从子目录解析 ' + asset)
    file(root + asset.split(/[?#]/)[0].slice(2))
}
for (const name of files.keys()) {
    assert.ok(!name.startsWith(root + 'player/') && !name.endsWith('.map'), name)
    if (name.startsWith(root + 'assets/') && name.endsWith('.js')) {
        const js = file(name).toString()
        assert.ok(!js.includes('demo-token') && !js.includes('demo-draft-'), '误打包演示逻辑')
    }
}
for (const name of ['ASSP.txt','ANI-RSS-logo.txt','webplayer.txt','player/SOURCES.txt','vue.txt','vuetify.txt',
    'ui/SOURCES.txt','ui/symbols-MIT.txt','ui/Noto-Emoji.txt','ui/Apache-2.0.txt','ui/ress.txt'])
    file('META-INF/licenses/' + name)
for (const name of ['manifest.json','sw.js','apple-player/play.html']) file(root + name)
for (const page of ['index.html','emby.html','404.html']) assert.ok(!files.has(root+'apple-player/'+page))
const play = file(root+'apple-player/play.html').toString()
assert.match(play, /presentPlayer\(/)
assert.ok(!play.includes('EmbyClient.restore()') && !play.includes('tg.join(invite.code'))
const module = play.match(/<script type="module">([\s\S]+?)<\/script>/)?.[1]
assert.ok(module, '无法定位播放器入口')
const streams = file(root+'apple-player/src/player.js').toString()
assert.match(streams, /queue\.waitForTracks = true;/)
assert.match(streams, /if \(this\.waitForTracks\) return;/)
assert.match(streams, /for \(const stream of this\.streams\) stream\.queue\.releaseTracks\(\);/)
assert.match(play, /NO_SOURCEBUFFER/)
for (const input of [module, streams, file(root+'apple-player/src/together/panel.js').toString()])
    execFileSync(process.execPath, ['--check','--input-type=module'], {input})
for (const name of ['ffmpeg-core', 'jassub-worker', 'jassub-worker-modern'])
    assert.equal(file(root + 'apple-player/vendor/' + name + '.wasm').subarray(0,4).toString('hex'), '0061736d')
console.log('✓ 完整性、发行身份、子路径、资源、许可和播放器检查通过，共', files.size, '个文件，SHA-256', sha256)
