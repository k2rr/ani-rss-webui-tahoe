import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'

const root = resolve(import.meta.dirname, '..')
const read = path => readFileSync(resolve(root, path))
const hash = data => createHash('sha256').update(data).digest('hex')
const lock = 'bbf78d75301af76a0068acde120787f0cee109b0e82392274ad0864a45bdb776'
const upstream = '001c3277694b1dd8887413fbce120c8e2c1bfac2'

// pack-plugins 保留根项目和六个直接依赖自己的许可。这里补图形、样式与生成的运行时代码。
export function uiNotices(name) {
    if (hash(read('pnpm-lock.yaml')) !== lock) throw new Error('WebUI 锁文件变更，请重新核对实际入包依赖和许可')
    const entries = []
    function add(name, data) {
        if (!data?.length) throw new Error('缺少 UI 许可 ' + name)
        entries.push({name: 'META-INF/licenses/' + name, data: Buffer.from(data)})
    }
    for (const name of ['Apache-2.0.txt', 'Noto-Emoji.txt', 'ress.txt']) add('ui/' + name, read('licenses/ui/' + name))
    const versions = {
        '@mdi/js': '7.4.47', 'js-md5': '0.8.3', pinia: '3.0.4', vue: '3.5.41',
        'vue-router': '4.6.4', vuetify: '3.13.2', vite: '7.3.6', '@vitejs/plugin-vue': '6.0.8',
    }
    const lines = [
        name + ' • upstream projects and notices',
        'Modified WebUI based on https://github.com/zzzwannasleep/ASSP/tree/' + upstream + '/webui',
        'See ../ASSP.txt for the original code license and ../player/SOURCES.txt for the embedded player.',
        'pnpm-lock.yaml  SHA-256  ' + lock, '',
        'Runtime packages and generated helpers. Direct dependency notices are in ../<package>.txt.',
        'The Vue MIT notice also covers @vue/{shared,reactivity,runtime-core,runtime-dom} 3.5.41.',
        'Vuetify includes the adapted ress.css 2.0.4 reset, see ress.txt.',
        'https://github.com/filipelinhares/ress/blob/9e5b5e07494f572c32c3c86e78bf85061093e7e5/LICENSE.md',
        'Vite preload and CommonJS helpers and the Vue export helper are generated at build time.',
        'The Vite license file also credits its build dependencies, many of which are absent from the WebUI.',
    ]
    for (const [name, version] of Object.entries(versions)) {
        const pkg = JSON.parse(read('node_modules/' + name + '/package.json'))
        if (pkg.name !== name || pkg.version !== version) throw new Error('UI 依赖版本不符 ' + name)
        lines.push(name + '@' + version + '  ' + pkg.license + '  https://www.npmjs.com/package/' + name + '/v/' + version)
    }
    add('ui/vite-LICENSE.md', read('node_modules/vite/LICENSE.md'))
    add('ui/plugin-vue-LICENSE.txt', read('node_modules/@vitejs/plugin-vue/LICENSE'))

    // 保留来源 SVG 中完整的通知块，避免依赖资源压缩器会保留注释这一假设。
    const sprite = read('src/presets/apple/symbols.svg').toString()
    const credits = [...sprite.matchAll(/<!--([\s\S]*?)-->/g)].map(m => m[1].trim()).filter(s => s.includes('MIT License'))
    if (credits.length !== 2 || !credits[0].includes('Ionic') || !credits[1].includes('Phosphor Icons'))
        throw new Error('缺少 Ionicons 或 Phosphor Icons 的许可')
    add('ui/symbols-MIT.txt', credits.join('\n\n') + '\n')
    lines.push('', 'Icons',
        'Selected SVG path data from Pictogrammers Material Design Icons. No icon font.',
        'See ../@mdi/js.txt and Apache-2.0.txt. Brand marks are not licensed by this notice.',
        'https://pictogrammers.com/docs/general/license/',
        'Ionicons and Phosphor glyphs converted into symbols. See symbols-MIT.txt.',
        'App mark from ANI-RSS, plus the resized and background-adjusted PNG/ICO variants from ASSP.',
        'See ../ANI-RSS-logo.txt, the source tree webui/ICONS.md, and',
        'https://github.com/wushuo894/ani-rss/tree/b35513bf3bd001221fbc07e9726fa6a7954abbed/ani-rss-ui/public',
        'The fries illustration matches Google Noto Emoji U+1F35F with scaled and optimized paths.',
        'https://github.com/googlefonts/noto-emoji/blob/8998f5dd683424a73e2314a8c1f1e359c19e8742/svg/emoji_u1f35f.svg',
        'See Noto-Emoji.txt and Apache-2.0.txt for the image. No Noto font is embedded.',
        'No trademark endorsement or affiliation with Apple or ANI-RSS is implied.',
        '', 'SHA-256 of icon inputs')
    for (const file of ['src/presets/apple/ani-rss.svg', 'src/presets/apple/symbols.svg', 'public/icon-192.png',
        'public/icon-512.png', 'public/icon-maskable-512.png', 'public/apple-touch-icon.png', 'public/favicon.ico', 'public/favicon-32.png'])
        lines.push(hash(read(file)) + '  ' + file)
    add('ui/SOURCES.txt', lines.join('\n') + '\n')
    return entries
}
