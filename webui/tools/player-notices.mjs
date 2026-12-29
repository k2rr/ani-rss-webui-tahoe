import {createHash} from 'node:crypto'
import {existsSync, readFileSync, readdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {PLAYER_SOURCE} from '../shared/appProfile.ts'

const hash = data => createHash('sha256').update(data).digest('hex')
const lockHash = '0d0658ed3edc84d307915eb3ea1bd59f40eadb86c1ee4638c7f199344988f88e'

// tools/build-vendor.mjs 直接复制的文件。升级二进制时需重新核对构建源、子模块和通知。
const copied = {
    'ffmpeg-core.wasm': '9f57947a5bd530d8f00c5b3f2cb2a3492faa7e5d823315342d6a8656d0a6b7b7',
    'ffmpeg-core.js': '67a48f11645f85439f3fde4f2119042c16b374b910206b7a7a24f342e28dcae3',
    'jassub-worker.wasm': 'ed0c99500f7e102171ac1d43fcbaff9d72e13d93659ba1b4e64f068582091e4e',
    'jassub-worker-modern.wasm': 'cd3485062db7ad2ab3803ba511bc065256ac903ffdcaaa3e26c5d8625311d6bb',
    'default.woff2': '886929903707c5bb28b07cd2eed69921b3d5ef5c49c73a0dd1e187ebf6546a4c',
    'libpgs.js': '94289644c75d6eb9d6924ecb7510b414af00dcfbaf71474ebb60c24d748778d6',
    'libpgs.worker.js': '79438672e345ad6213c6d44cb0c3fc890fe24d56a3f75dce8f660a62caece2dd',
    'danmaku.js': '66adfd9a3c663caf9efc32b75b277a298a59d7a7b45d2b4e28ec8a9aa1bfdc16',
}
const bundled = ['anime4k.js', 'ffmpeg.js', 'ffmpeg-worker.js', 'jassub.js', 'jassub-worker.js']

const shipped = {
    '@ffmpeg/core': ['ffmpeg-core.js, ffmpeg-core.wasm', '71aa99d37c02a7b4c435275ca9ef50e612f6efa1'],
    '@ffmpeg/ffmpeg': ['ffmpeg.js, ffmpeg-worker.js', 'f78aed147c4185484da8eba1d97c51354a5e3352'],
    abslink: ['jassub.js, jassub-worker.js', 'a1f6f8b7e09489f4de348650fd3dba4ea6022279'],
    'anime4k-webgpu': ['anime4k.js', '58580db9e920d6c9801beacfbf80092ae77a7bdb'],
    danmaku: ['danmaku.js', '5b9d925b6fee0dbba805616941b0b2e195caf380'],
    jassub: ['jassub*.js, jassub*.wasm, default.woff2', '70a5a234cbd3884e3d618bb0f1372d9ba4eb7cc5'],
    'lfa-ponyfill': ['jassub-worker.js', '04df5337c76fe031ed06c7949fe7675ac2baa27b'],
    libpgs: ['libpgs.js, libpgs.worker.js', '9c06f0fd00b7a66afbe16394504a22c796bb71cb'],
    'rvfc-polyfill': ['jassub.js', 'df03ea79b785098712156b1b0f6b7d6bf2b920c7'],
    throughput: ['jassub.js', 'f03e2e8b87853c86273ed2100546d24b6b3e046a'],
    esbuild: ['generated JS helpers only', 'v0.28.1'],
}
const supplemental = [
    'GPL-2.0.txt', 'LGPL-2.1.txt', 'OFL-1.1.txt', 'ffmpeg.wasm-MIT.txt', 'NATIVE-SOURCES.txt',
    'FFmpeg-NOTICES.txt', 'JASSUB-NOTICES.txt', 'WASM-NOTICES.txt', 'JS-NOTICES.txt',
]

/** 发行包不回落到含通用视频编码器的 npm 核心。WebAssembly 和 JS 必须一起替换。 */
export function audioCore() {
    const dir = resolve(import.meta.dirname, '../dist-rc/audio')
    const result = new Map()
    for (const ext of ['js', 'wasm']) {
        const name = 'ffmpeg-core.' + ext
        const path = resolve(dir, name)
        if (!existsSync(path)) throw new Error('缺少音频核心，请先运行 bash tools/audio/build.sh')
        const data = readFileSync(path)
        if (ext === 'wasm') {
            if (!WebAssembly.validate(data) || !data.includes('--disable-gpl') || !data.includes('--disable-nonfree') ||
                /--enable-(?:gpl|nonfree|libx26[45])/.test(data.toString('latin1')))
                throw new Error('音频核心配置与发行说明不符')
        } else if (!data.includes('createFFmpegCore')) throw new Error('无法识别音频核心的 JS 入口')
        result.set('vendor/' + name, data)
    }
    return result
}

/** 将锁定的依赖和实际分发的文件分开记录。只读本地构建输入，打包期间不联网。 */
export function playerNotices(playerDir, audio, profile) {
    const root = resolve(playerDir, '..')
    const lock = readFileSync(resolve(root, 'package-lock.json'))
    if (hash(lock) !== lockHash)
        throw new Error('播放器依赖锁定文件与已核对的版本不一致，请核对 PLAYER_SOURCE 和 package-lock.json。')
    const packages = JSON.parse(lock).packages
    const result = []
    function add(name, data) {
        if (!data.length) throw new Error('缺少播放器许可或源码 ' + name)
        result.push({name: 'META-INF/licenses/player/' + name, data})
    }
    const list = [
        'Player source and build instructions', 'https://github.com/zzzwannasleep/webplayer/tree/' + PLAYER_SOURCE,
        'npm ci --ignore-scripts, restore the pinned font metadata, then npm run build (see BUILD.md).',
        'Entry point and room UI adapted in webui/tools/local-player.mjs and webui/tools/player/',
        'package-lock.json  SHA-256  ' + lockHash,
        'The original webplayer license describes its source repository. This JAR also includes vendor builds.',
        'See NATIVE-SOURCES.txt for native build inputs. These references do not replace corresponding source.',
        'libpgs bundles core-js 3.38.1 and whatwg-fetch 3.6.20. See JS-NOTICES.txt.',
        'The JASSUB bundle includes GPL-3.0 rvfc-polyfill. See rvfc-polyfill/LICENSE and index.js.txt.',
        'The default.woff2 file is Liberation Sans Regular 2.00.5. See OFL-1.1.txt.',
        '', 'Components bundled under apple-player/vendor/. Package licenses are upstream metadata.',
    ]
    const included = {...shipped}
    if (audio) {
        delete included['@ffmpeg/core']
        list.push('FFmpeg 5.1.11 audio only, LGPL-2.1-or-later, linked in webui/tools/audio/build.sh.',
            'Source, patches, install and relink instructions at ' + profile.homepage + '/releases/tag/v' + profile.version,
            'The npm @ffmpeg/core files in the original player build are replaced before packaging.')
        add('build-audio.sh', readFileSync(resolve(import.meta.dirname, 'audio/build.sh')))
    }
    for (const [name, [outputs, revision]] of Object.entries(included)) {
        const dir = resolve(root, 'node_modules', name)
        const data = JSON.parse(readFileSync(resolve(dir, 'package.json')))
        const pkg = packages['node_modules/' + name]
        if (data.name !== name || data.version !== pkg.version) throw new Error('播放器依赖版本不一致 ' + name)
        const repo = (data.repository.url || data.repository).replace(/^git\+/, '').replace(/\.git$/, '')
        list.push('', name + '@' + pkg.version + '  ' + pkg.license + '  ' + outputs, repo + '/tree/' + revision,
            pkg.resolved, pkg.integrity)
        for (const file of readdirSync(dir).sort().filter(f => /^(?:licen[cs]e|copying|notice)(?:\.\w+)?$/i.test(f)))
            add(name + '/' + file, readFileSync(resolve(dir, file)))
    }
    list.push('', 'In package-lock.json but not shipped as runtime code by this build')
    for (const [dir, pkg] of Object.entries(packages)) {
        if (dir && !pkg.dev && !Object.hasOwn(included, dir.slice('node_modules/'.length)))
            list.push(dir.slice('node_modules/'.length) + '@' + pkg.version + '  ' + pkg.license + '  ' + pkg.resolved)
    }
    for (const name of supplemental) {
        const custom = audio && ['NATIVE-SOURCES.txt', 'FFmpeg-NOTICES.txt', 'WASM-NOTICES.txt'].includes(name)
        add(name, readFileSync(resolve(import.meta.dirname, custom ? '../licenses/store' : '../licenses/player', name)))
    }
    const polyfill = readFileSync(resolve(root, 'node_modules/rvfc-polyfill/index.js'))
    if (hash(polyfill) !== '84f3b7715e364a622237cf852f513482fdd37c1b80b53d5140ad0ac86c1397ed')
        throw new Error('rvfc-polyfill 源码与已核对的发布版本不符')
    add('rvfc-polyfill/index.js.txt', polyfill)

    const vendor = resolve(playerDir, 'vendor')
    const names = readdirSync(vendor).filter(f => !f.startsWith('.')).sort()
    if (names.join('\n') !== [...Object.keys(copied), ...bundled].sort().join('\n'))
        throw new Error('播放器 vendor 文件列表已改变，请重新核对第三方组件')
    list.push('', 'SHA-256 of vendor files')
    for (const name of names) {
        const replacement = audio?.get('vendor/' + name)
        const data = replacement ?? readFileSync(resolve(vendor, name))
        const digest = hash(data)
        if (!data.length || (!replacement && copied[name] && copied[name] !== digest))
            throw new Error('播放器依赖与已审查文件不一致 ' + name)
        if (name === 'jassub-worker.js') {
            // lfa-ponyfill 的 postinstall 会刷新字体目录，须保存打入本次 worker 的实际快照。
            const fonts = readFileSync(resolve(root, 'node_modules/lfa-ponyfill/fonts.json'))
            const inline = data.toString().match(/^    fonts_default = (\[.*\]);$/m)?.[1]
            if (!inline || JSON.stringify(JSON.parse(inline)) !== JSON.stringify(JSON.parse(fonts)))
                throw new Error('字幕 worker 与本机 lfa-ponyfill 字体目录不符，请重新构建播放器')
            add('lfa-ponyfill/fonts.json.txt', fonts)
        }
        list.push(digest + '  ' + name)
    }
    add('SOURCES.txt', Buffer.from(list.join('\n') + '\n'))
    return result
}
