# 从源码构建 Tahoe WebUI

本页对应 Tahoe WebUI `v1.3.0`。从 [配套源码包](https://github.com/k2rr/ani-rss-webui-tahoe/releases/download/v1.3.0/tahoe-webui-1.3.0-sources.zip) 解压后，进入 `tahoe-webui-1.3.0/` 目录。若从 Git 获取本项目，请检出 `v1.3.0`，再从配套源码包取出 `archives/` 目录，或按 [sources.json](sources.json) 逐项下载到 `archives/` 并核对 SHA-256。

本次发布的 WebUI 可单独构建和运行。[动态玻璃](docs/liquid-glass.md)和使用种子文件的合集下载均不需要额外插件。磁力链接需要单独安装[合集磁力解析](https://github.com/k2rr/ani-rss-plugin-collection-magnet)。[插件发布页](https://github.com/k2rr/ani-rss-plugin-collection-magnet/releases)提供独立的 JAR。下方浏览器测试使用本地演示数据，不调用真实下载器。

## 准备

只预览界面时，在 `webui` 目录执行 `pnpm install --frozen-lockfile` 和 `pnpm run dev`。开发服务器使用内置演示数据，订阅和设置不会写入 ANI-RSS。公开截图也以示例数据演示，未使用个人服务器的业务数据。

在 macOS 或 Linux 上准备 Bash、tar、make、Node.js 24、npm、pnpm 11 和 [Emscripten SDK](https://emscripten.org/docs/getting_started/downloads.html) 5.0.7。先激活工具链并载入 `emsdk_env.sh`，确认 `emcc -v` 和 `node -v`。安装 npm 与 pnpm 依赖仍需联网或本地缓存。校验命令在 macOS 使用 `shasum -a 256`，Linux 也可以用 `sha256sum`。

```sh
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
for (const {file, sha256} of JSON.parse(readFileSync('sources.json', 'utf8'))) {
  const bytes = readFileSync('archives/' + file)
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw Error(file)
}
JS
```

## 构建播放器

使用 [webplayer a1c570b](https://github.com/zzzwannasleep/webplayer/tree/a1c570bb8db4929cbb410093595143c8efcbacbd)。在新的目录中解压，保留 `package-lock.json`。跳过安装时的远程字体列表更新，恢复随项目提供的字体目录快照。

```sh
mkdir webplayer
tar -xzf archives/zzzwannasleep-webplayer-a1c570bb8db4929cbb410093595143c8efcbacbd.tar.gz -C webplayer --strip-components=1
(
  cd webplayer
  npm ci --ignore-scripts --no-audit --no-fund
  cp ../webui/tools/player-data/lfa-ponyfill-1.1.1-fonts.json node_modules/lfa-ponyfill/fonts.json
  node --run build
)
```

## 构建音频模块与插件

进入 `webui` 目录，后续命令均在这里执行。音频构建选用 FFmpeg 5.1.11 和 ffmpeg.wasm 绑定，生成一对独立的 JS 与 WebAssembly 文件。只保留所需的音频解码、重采样与 PCM 输出能力。省略 `../archives` 时，脚本会从提交固定的上游地址下载两份源码并核对摘要。

```sh
cd webui
pnpm install --frozen-lockfile
bash tools/audio/build.sh ../archives
node --run test
export ANI_RSS_PLAYER="$PWD/../webplayer/dist"
export ANI_RSS_REPOSITORY=k2rr/ani-rss-webui-tahoe
export ANI_RSS_RELEASE_VERSION=1.3.0
node --run bundle:store
(cd dist-rc/store && shasum -a 256 -c checksums-jar.txt)
```

`bundle:store` 执行类型检查、界面构建、播放器适配、音频核心替换、许可收集和 JAR 校验。结果为 `dist-rc/store/ani-rss-plugin-webui-tahoe.jar`。在「设置 → 插件 → 上传插件」安装并重启即可。此过程只生成本地文件，安装自己修改的构建无需签名密钥。独立发布分支时请配置自己的仓库、版本、插件 ID 和文件名，避免与原有更新通道冲突。

## 修改、链接与替换

- **音频**　[build.sh](webui/tools/audio/build.sh) 会打印工作目录 `dist-rc/audio-src.XXXXXXXX`。修改其中的 `ffmpeg/` 或 `ffwasm/` 后，执行 `bash tools/audio/build.sh --rebuild 工作目录`。脚本重新编译静态库，并将它们和适配层重新链接到 `dist-rc/audio/ffmpeg-core.{js,wasm}`。与原版一样执行 `node --run bundle:store` 即可替换。若改变输出格式或许可选项，请相应调整接口、校验和许可材料。
- **字幕**　发行版沿用 JASSUB 2.5.7 自带的标准及 SIMD 版本，两份 WASM 和默认字体均可与其源码归档直接比对。重新构建时将归档中的 `ThaUnknown-jassub-*.tar.gz` 去掉顶层目录解开，将 brotli、freetype、fribidi、harfbuzz 和 libass 的五个归档同样解入各自的 `lib/<名称>/`。[原生组件清单](webui/licenses/store/NATIVE-SOURCES.txt) 列出了准确提交。使用上游的 Dockerfile 和 Makefile，先移走 `src/wasm/` 内预构建的 Worker 输出，保留类型文件。运行 `make` 和 `MODERN=1 make`，再按上游锁文件安装依赖并运行 `pnpm run build`。将更新的脚本、WASM、字体等放回 `webplayer/node_modules/jassub/dist/` 对应位置，保留未修改的资源，再从 `webplayer/` 运行 `node --run build`。
- **脚本**　JASSUB 所用 rvfc-polyfill 等模块的源码在配套归档中。可在 `webplayer/node_modules/` 替换对应模块后重新构建播放器。适配修改位于 [local-player.mjs](webui/tools/local-player.mjs) 和 [player/](webui/tools/player/)。
- **重新打包**　如果替换了固定版本的文件，先对照 [player-notices.mjs](webui/tools/player-notices.mjs) 更新相应的文件摘要、版本、源码和许可。重新执行 `node --run bundle:store` 并安装新 JAR。请保留修改记录和对应源码。

## 可选验证

前端浏览器验证使用 [Playwright](https://playwright.dev/)，另需本机 FFmpeg 命令行工具生成测试数据。该命令行工具不会进入 JAR。下面的对照测试用合成信号检查八种音频格式和重复解码，不要求系统扬声器出声。

```sh
(cd tools/acceptance && pnpm install --frozen-lockfile && pnpm exec playwright install chromium webkit)
node --run demo:apple
node tools/acceptance/magnetGuide.mjs
node tools/acceptance/settingsNavigation.mjs
node tools/acceptance/collection-magnet.mjs
unzip -q dist-rc/store/ani-rss-plugin-webui-tahoe.jar -d dist-rc/expanded
node tools/acceptance/compare.mjs ../webplayer/dist dist-rc/expanded/META-INF/resources/apple-player
node tools/acceptance/isolated/upgrade.mjs --store
```

`magnetGuide.mjs` 检查手动安装提示、发布页链接与插件状态切换。`settingsNavigation.mjs` 检查设置标题的滚动交接、分类说明、键盘和触控操作。默认使用 Chromium 和 WebKit，本机有 Microsoft Edge 时可在这两条命令后追加 `chromium webkit edge`。

`collection-magnet.mjs` 在 Chromium、WebKit 的桌面和手机视口分别开关动态玻璃，用本地演示数据检查单装、安装与卸载解析器、种子上传、导出失败后改用文件、取消轮询、复核期间更换登录及重复任务保护。脚本只监听临时环回端口。真实验收请在隔离实例中使用自制种子，核对预览前后任务数、选集和重命名结果。

单独运行 `node shared/collectionSources.test.ts` 可检查完整清单与筛选后预览的差异。合成种子含 `SPs/01.mkv` 和 `Main/01.mkv`，预览中只保留后者。两者同为 100 字节时，磁力与普通文件入口都应阻止提交。将前者改成 101 字节应能完成核对。两者大小相同时，只选其他不冲突剧集也应能正常复核。请勿在真实下载器提交冲突样本。

要验证浏览器缓存升级和回退，可将 [v1.2.0 的 JAR](https://github.com/k2rr/ani-rss-webui-tahoe/releases/download/v1.2.0/ani-rss-plugin-webui-tahoe.jar) 绝对路径设为 `TAHOE_120_JAR`，然后运行 `node tools/acceptance/isolated/upgrade.mjs --store - "$TAHOE_120_JAR"`。脚本检查回退包摘要、发行身份和版本递增。每组在同一浏览器和子路径依次加载候选、回退包、候选，三次分别比对安装包中的版本标记和入口脚本摘要。

如需连同服务端验证，请准备 Python 3.10+、JDK 25 和原版 [ANI-RSS 4.1.7](https://github.com/wushuo894/ani-rss/releases/tag/v4.1.7) 的服务端 JAR。以实际文件路径替换下方 `ANI_JAR`。脚本核对后端摘要，在临时目录和环回地址上启动独立实例，退出时清理测试服务。请勿传入自己的配置目录。

```sh
python3 tools/acceptance/isolated/exercise.py --store --jar "$ANI_JAR" --webplayer ../webplayer
python3 tools/acceptance/isolated/exercise.py --store --jar "$ANI_JAR" --webplayer ../webplayer --check-pcm
```

复现本版索引更新校验时，使用[官方插件源 0c97cea](https://github.com/wushuo894/ani-rss-plugins-sources/tree/0c97cea3e4fc00883b826836470fef0922cd0a74) 的干净检出目录作为 `INDEX`。代码会核对校验脚本的版本并在临时副本中运行，不改写输入索引。后续更新需对照当时的最新索引，已收录的同一版本会被判为重复提交。

```sh
node tools/check-store-index.mjs "$INDEX"
node tools/acceptance/index-cases.mjs "$INDEX" --store
```
