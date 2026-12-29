# 项目来源与第三方许可

Tahoe WebUI 是独立维护的 ANI-RSS 第三方 WebUI。主界面基于 [ASSP 001c327](https://github.com/zzzwannasleep/ASSP/tree/001c3277694b1dd8887413fbce120c8e2c1bfac2/webui)，保留 zzzwannasleep 的[版权声明和 MIT 许可](LICENSE)。本项目重新设计了导航、订阅清单、表单、预览、设置、弹窗和转场，并调整了播放器接入、插件管理和构建流程。

JAR 中的 `META-INF/licenses/` 收录上游原文、版权声明、来源和摘要。各组件按各自许可分发，根目录许可仅涵盖相应代码。

## 界面与图形

| 来源 | 使用与许可 |
| --- | --- |
| Vue、Vue Router、Pinia、Vuetify、js-md5 | MIT。运行时与生成代码的出处见 `ui/SOURCES.txt` 及相应通知 |
| Ionicons、Phosphor、Material Design Icons | 界面图标采用 MIT 或 Apache-2.0 等许可。符号与出处见 [symbols.svg](webui/src/presets/apple/symbols.svg) 及 [UI 许可](webui/licenses/ui/) |
| [ANI-RSS](https://github.com/wushuo894/ani-rss/tree/b35513bf3bd001221fbc07e9726fa6a7954abbed/ani-rss-ui/public) | 沿用[应用标志](webui/src/presets/apple/ani-rss.svg)和 ASSP 提供的网站图标。保留 [ANI-RSS 原许可](webui/licenses/ANI-RSS-logo.txt)、[Noto Emoji 声明](webui/licenses/ui/Noto-Emoji.txt)和 [Apache-2.0 许可](webui/licenses/ui/Apache-2.0.txt) |
| 系统字体 | 使用设备已有字体，未随包分发 Apple 字体 |

README 中的截图用于展示界面，演示条目和封面来自 [Bangumi](https://bgm.tv/)。番剧海报不适用本项目的代码许可，未作为独立素材收入插件。源代码中保留了 ASSP 其他预设的字体及其 [OFL 许可](webui/src/fonts/)，这些字体未打入 Tahoe 的界面资源。

## 播放器

[webplayer a1c570b](https://github.com/zzzwannasleep/webplayer/tree/a1c570bb8db4929cbb410093595143c8efcbacbd) 的自有代码采用 MIT 许可。Tahoe 在[打包脚本](webui/tools/local-player.mjs)和[播放器适配文件](webui/tools/player/)中调整了路径、媒体会话、音轨初始化及放映室交互。播放器依赖版本、入口文件及其 SHA-256 见 JAR 的 `META-INF/licenses/player/SOURCES.txt`。

- **FFmpeg 5.1.11**　采用 LGPL-2.1-or-later。按需加载的音频模块由[构建脚本](webui/tools/audio/build.sh)从源代码生成。使用 ffmpeg.wasm 的绑定和命令行适配层，保留其许可。没有启用 GPL 专用或 nonfree 选项。参见 [FFmpeg 声明](webui/licenses/store/FFmpeg-NOTICES.txt)和 [LGPL-2.1](webui/licenses/player/LGPL-2.1.txt)。
- **JASSUB 2.5.7**　分发标准和 SIMD 两种字幕 Worker，采用上游构建。包含 libass、FreeType、FriBidi、HarfBuzz 和 Brotli 等组件。FreeType 采用 FTL。随附的 Liberation Sans Regular 2.00.5 使用 [OFL 1.1](webui/licenses/player/OFL-1.1.txt)。详见 [JASSUB 声明](webui/licenses/player/JASSUB-NOTICES.txt)及[原生库声明](webui/licenses/store/WASM-NOTICES.txt)。
- **rvfc-polyfill**　JASSUB 的 JavaScript 包中包含 [rvfc-polyfill](https://github.com/ThaUnknown/rvfc-polyfill/tree/df03ea79b785098712156b1b0f6b7d6bf2b920c7)。包含该组件的组合脚本按 GPLv3 条款提供，原文件、许可全文另见 JAR 的 `META-INF/licenses/player/rvfc-polyfill/`。
- **其他组件**　包括 libpgs、Danmaku、Anime4K、abslink、throughput、lfa-ponyfill 等。各自的上游地址、锁定版本和许可见 `player/SOURCES.txt`、对应包目录和 [JS 声明](webui/licenses/player/JS-NOTICES.txt)。

## 源码、修改与替换

[v1.0.0 的配套源码包](https://github.com/k2rr/ani-rss-webui-tahoe/releases/download/v1.0.0/tahoe-webui-1.0.0-sources.zip)与 JAR 同页提供。内含本项目源码、上游播放器、音频及字幕模块的源码和构建资料。[sources.json](sources.json) 记录上游提交和归档摘要。前端与播放器的其余依赖由锁文件固定。

[构建说明](BUILD.md)包括如何修改和重新链接音频、字幕组件，以及安装修改后的 JAR。允许依据各组件的许可进行修改、替换和为调试这些修改而进行的逆向工程。安装修改版本无需发行者的签名密钥。
