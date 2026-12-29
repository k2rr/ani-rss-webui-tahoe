import {copyFileSync, readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath, URL} from 'node:url'
import {defineConfig} from 'vite'
import vue from '@vitejs/plugin-vue'
import vuetify from 'vite-plugin-vuetify'
import {mdiUsedIcons} from './shared/vite-mdi-svg'
import {APPLE_LOCAL, localAppleVersion, PRESET_IDS} from './src/presets/ids'
import {APP_TARGET, buildMarker, distribution} from './shared/appProfile'

/**
 * Tahoe 独立构建与上游六个预设共用源码。
 *
 *   VITE_PRESET=apple pnpm run build     → dist/apple/
 *
 * 各预设的外壳、订阅页与控件密度由 src/presets/<id>/ 提供，
 * 通过 @preset 别名接入。状态、接口、弹窗与设置页可以复用。
 */
const preset = process.env.VITE_PRESET || 'acg'
if (!PRESET_IDS.includes(preset)) {
    throw new Error(`未知预设 ${preset}，可选：${PRESET_IDS.join(' / ')}`)
}

/** 演示模式：拦掉所有请求用内置假数据顶上，给 GitHub Pages 预览用 */
const demo = process.env.VITE_DEMO === '1'
const profile = distribution(process.env)
if (profile && (preset !== 'apple' || process.env.VITE_LOCAL_APPLE === '1' || (demo && profile.channel === 'store'))) {
    throw new Error(`独立的发行通道只用于 ${profile.name}，正式构建不能混入演示数据或本地预设`)
}
const localApple = !!profile || (preset === 'apple' && !demo && process.env.VITE_LOCAL_APPLE === '1')

/* 读 package.json 而不是 import：JSON 导入属性（with {type:'json'}）在 vite.config 这层
   还要看 esbuild / tsconfig 脸色，读文件永远能跑 */
const version = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8')).version

export default defineConfig({
    /**
     * JAR 的 META-INF/resources/ 由服务端挂载。
     * 使用相对路径，使反代子目录下的 assets/ 也能加载。
     */
    base: './',

    define: {
        __PRESET__: JSON.stringify(preset),
        // 独立构建与 JAR 的 plugin.json 共用发行版本，标准预设保留上游版本。
        __VERSION__: JSON.stringify(profile?.version ?? (localApple ? localAppleVersion(version) : version)),
        __DISTRIBUTION__: JSON.stringify(profile),
        __DEMO__: JSON.stringify(demo),
        __LOCAL_APPLE__: JSON.stringify(localApple),
    },

    plugins: [
        {
            name: 'ani-rss-bangumi-return',
            writeBundle(output, bundle) {
                if (output.dir && bundle['index.html']) {
                    copyFileSync(resolve(output.dir, 'index.html'), resolve(output.dir, 'bgm-oauth-callback.html'))
                }
            },
        },
        preset === 'apple' && {
            name: 'apple-private-covers',
            // 画廊中的 SVG image 继承文档的来源策略。
            transformIndexHtml: (html: string) => html.replace('name="referrer" content="strict-origin"',
                'name="referrer" content="no-referrer"'),
        },
        profile && {
            name: 'appui-build-id',
            transformIndexHtml: () => [{
                tag: 'meta', attrs: {name: 'ani-rss-webui', content: buildMarker(profile) + (demo ? '|demo' : '')},
            }],
        },
        vue(),
        /* 只把用到的图标打进产物。也扫 Vuetify 自己的图标别名表 ——
           $collapse / $close 这些名字不出现在我们的源码里，漏了组件上的箭头就空着 */
        mdiUsedIcons(['src', 'shared', 'node_modules/vuetify/lib/iconsets/mdi.js']),
        // 按需引入 Vuetify 组件与样式，顺带让 SASS 变量覆盖生效
        vuetify({autoImport: true, styles: {configFile: 'src/styles/settings.scss'}}),
    ],

    resolve: {
        alias: {
            '@': fileURLToPath(new URL('./src', import.meta.url)),
            '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
            '@preset': fileURLToPath(new URL(`./src/presets/${preset}`, import.meta.url)),
        },
    },

    server: {
        /*
         * 本地开发把 /api 打到跑着的 ani-rss 上。地址走环境变量，不写进仓库：
         *   VITE_API_TARGET=http://<host>:<port> pnpm run dev
         * 或写在不进版本控制的 .env.local 里。
         */
        proxy: process.env.VITE_API_TARGET
            ? {'/api': {target: process.env.VITE_API_TARGET, changeOrigin: true}}
            : undefined,
    },

    build: {
        outDir: `dist/${profile ? (demo ? APP_TARGET + '-demo' : APP_TARGET) : localApple ? APPLE_LOCAL : preset}`,
        emptyOutDir: true,
        // VMain 依赖入口导出的组合函数。异步页面加载时，入口已经执行过，
        // 无需再次预载它。不要过滤同名的其他 index 模块或它们的样式。
        ...(profile && {
            rollupOptions: {output: {entryFileNames: 'assets/appui-main-[hash].js'}},
            modulePreload: {
                resolveDependencies(_url: string, deps: string[], {hostType}: {hostType: string}) {
                    return hostType === 'js' ? deps.filter(path => !/^assets\/appui-main-[\w-]+\.js$/.test(path)) : deps
                },
            },
        }),
        // 后端只按文件名找文件，没有 SPA fallback，产物必须是老实的 index.html + assets/
        assetsDir: 'assets',
        chunkSizeWarningLimit: 1200,
    },
})
