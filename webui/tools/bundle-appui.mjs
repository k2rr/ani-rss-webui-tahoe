/**
 * 在本机完成 Tahoe WebUI 的完整构建。不发布、不推送、不修改外部插件索引。
 * node --experimental-strip-types tools/bundle-appui.mjs acceptance --player ../../webplayer/dist
 * ANI_RSS_REPOSITORY=… ANI_RSS_RELEASE_VERSION=1.0.0 node --experimental-strip-types tools/bundle-appui.mjs store --player …
 */
import {execFileSync} from 'node:child_process'
import {existsSync, readFileSync, mkdirSync, mkdtempSync, renameSync, rmSync} from 'node:fs'
import {resolve} from 'node:path'
import {distribution} from '../shared/appProfile.ts'

const root = resolve(import.meta.dirname, '..')
const [channel, ...args] = process.argv.slice(2)
if (!['acceptance', 'store', 'demo'].includes(channel)) throw new Error('通道应为 acceptance、demo 或 store')
if (args.length && !(args.length === 2 && args[0] === '--player' && args[1] && !args[1].startsWith('-')))
    throw new Error('可选参数 --player <webplayer/dist>')
const demo = channel === 'demo'
const env = {...process.env, VITE_PRESET: 'apple', VITE_DEMO: demo ? '1' : '0', VITE_LOCAL_APPLE: '',
    ANI_RSS_CHANNEL: demo ? 'acceptance' : channel}
const profile = distribution(env)
const player = resolve(args[1] || process.env.ANI_RSS_PLAYER || resolve(root, '../../webplayer/dist'))
if (!demo && !existsSync(resolve(player, 'play.html'))) throw new Error('请先构建 webplayer，或通过 --player 指定包含 play.html 的构建目录')
const bin = pkg => resolve(root, 'node_modules', pkg, JSON.parse(
    readFileSync(resolve(root, 'node_modules', pkg, 'package.json'), 'utf8')).bin[pkg])
function run(...argv) {
    execFileSync(process.execPath, argv, {cwd: root, env, stdio: 'inherit'})
}
run(bin('vue-tsc'), '--noEmit', '-p', 'tsconfig.json')
if (channel === 'store') run('--run', 'test')
run(bin('vite'), 'build')
if (demo) process.exit(0)
const out = resolve(root, 'dist-rc', channel)
mkdirSync(out, {recursive: true})
const staging = mkdtempSync(resolve(root, 'dist-rc', '.stage-'))
try {
    run('--experimental-strip-types', 'tools/pack-plugins.mjs', '--distribution', '--out', staging, '--player', player)
    run('--experimental-strip-types', 'tools/verify-appui.mjs', staging)
    for (const name of [profile.filename, 'checksums-jar.txt', 'plugins-manifest.json', ...(channel === 'store' ? ['plugins.json'] : [])])
        renameSync(resolve(staging, name), resolve(out, name))
    console.log('✓ 本地构建通过', profile.name, profile.version, out)
} finally {
    rmSync(staging, {recursive: true, force: true})
}
