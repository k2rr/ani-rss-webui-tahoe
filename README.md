# Tahoe WebUI

**一湖光影，四季新番。**

为 [ANI-RSS](https://github.com/wushuo894/ani-rss) 重新设计的 macOS 风格 WebUI。太浩湖的清透留给界面，最动人的色彩留给番剧。

[下载 Tahoe](https://github.com/k2rr/ani-rss-webui-tahoe/releases/latest/download/ani-rss-plugin-webui-tahoe.jar) · [合集磁力解析仓库](https://github.com/k2rr/ani-rss-plugin-collection-magnet) · [构建说明](BUILD.md) · [项目来源与许可](THIRD_PARTY.md)

[v1.3.0](https://github.com/k2rr/ani-rss-webui-tahoe/releases/tag/v1.3.0) 为添加订阅窗口加入[动态玻璃](docs/liquid-glass.md)，重新设计设置页标题，修复文件列表滚动条遮住圆角的问题。使用磁力链接时，可按[安装说明](docs/magnet-guide.md)添加独立解析插件。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/desktop-dark-subscriptions.jpg">
  <img src="docs/images/desktop-light-subscriptions.jpg" alt="桌面端订阅清单，侧栏按开播月份筛选，海报上显示评分和集数进度">
</picture>

有时，一部番就能让人记住一整个夏天。想找回那个夏天，从侧栏的七月翻起就好。

## 订阅与播放

- **订阅清单**　海报随窗口宽度排列。在「正在追番」中选择月份，查看近一年里该月开播、仍启用的订阅。
- **放送日历**　按星期查看更新安排，看看今晚轮到哪一部。
- **订阅与预览**　分组设置订阅源、字幕组和匹配规则。逐集对照原始标题、重命名结果和本地文件，检查有没有漏掉一话。
- **内置播放**　内置 [webplayer](https://github.com/zzzwannasleep/webplayer)，可在浏览器里切换音轨、选择字幕，支持 ASS 特效字幕。

## 设置

在左侧搜索或选择分类，右侧先显示功能说明，再列出具体选项。外观、评分和分组方式只保存在当前浏览器，服务器设置单独保存。支持浅色、深色和跟随系统，转场尊重系统的「减少动态效果」偏好。

在「设置 → 基本设置 → 外观与显示 → 本机偏好」打开[动态玻璃](docs/liquid-glass.md)。滚动订阅清单时，封面色彩会透过悬浮的筛选栏，随滚动轻轻变化。动态玻璃默认关闭，可以搭配原有主题和明暗模式使用。

点「全部月份」筛选放送月份。可以用方向键移动高亮，也可以直接键入六位年月，按回车确认，按 Esc 取消。输入的月份没有订阅时，保留原来的选择。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/desktop-dark-settings.jpg">
  <img src="docs/images/desktop-light-settings.jpg" alt="桌面端设置，左侧为分类与搜索，右侧为下载设置说明与连接信息">
</picture>

## 手机版

订阅清单改为双列，常用入口移到底部。设置首页的大标题随列表滚动，离开屏幕后由顶部居中的小标题接替。进入分类后，可用左上角的分组菜单跳到想改的选项。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/phone-dark-subscriptions.jpg">
    <img width="256" src="docs/images/phone-light-subscriptions.jpg" alt="手机端订阅清单和底部导航">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/phone-dark-settings-index.jpg">
    <img width="256" src="docs/images/phone-light-settings-index.jpg" alt="手机端设置分类和搜索">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/phone-dark-settings.jpg">
    <img width="256" src="docs/images/phone-light-settings.jpg" alt="手机端下载设置的功能说明与连接信息">
  </picture>
</p>

截图使用演示数据。番剧条目和封面来自 [Bangumi](https://bgm.tv/)，作品及图像的权利归各自权利人所有。

## 安装与使用

适用于 **ANI-RSS 4.1.7 及以上版本**，当前测试版本为 4.1.7。

- **插件市场**　在「设置 → 插件」中搜索 **Tahoe WebUI** 并安装。
- **手动安装**　从 [Releases](https://github.com/k2rr/ani-rss-webui-tahoe/releases) 下载 [ani-rss-plugin-webui-tahoe.jar](https://github.com/k2rr/ani-rss-webui-tahoe/releases/latest/download/ani-rss-plugin-webui-tahoe.jar)，在「设置 → 插件 → 上传插件」选择该文件，或将它放入 `{configDir}/plugins/`。

任选一种方式安装，完成后重启 ANI-RSS 并刷新页面。

> 同时只能启用一款 WebUI。通过插件管理安装 Tahoe 会替换原有 WebUI。切换前建议备份配置，保留原插件安装包。手动放置 JAR 时请先移出其他 WebUI 插件。

要恢复自带界面，在「设置 → 插件」卸载 Tahoe WebUI 后重启。要换回之前的第三方界面，重新安装原插件并重启。

## 合集下载

在「订阅 → 订阅选项 → 合集下载」中选择 `.torrent` 文件和 Bangumi 条目，按需调整字幕组、匹配规则、保存位置和重命名模板。点「预览剧集」核对文件与目录，再点「完成核对」和「开始下载」。

- 合集下载沿用 [ANI-RSS 的流程](https://docs.wushuo.top/collection)，需要在「设置 → 下载」中选择内置 **qBittorrent**。建议使用 5.2.0 或更高版本，按[下载设置说明](https://docs.wushuo.top/config/download/)配置以 `qbt_` 开头的 API Key。使用其他下载器时仍可预览种子文件。
- **提交前请确认 qBittorrent 中没有相同任务。** 直接上传种子文件时不会自动检查已有任务，重复提交可能改动已有文件。预览成功也不代表下载器已经连接。
- **同名文件保护**　[ANI-RSS 4.1.7](https://github.com/wushuo894/ani-rss/blob/74ef25d441efc21052f0f368268f597538f195d0/ani-rss-application/src/main/java/ani/rss/service/CollectionService.java#L80-L91) 会按末级文件名和字节数查找文件。例如 `SPs/01.mkv` 和 `Main/01.mkv` 同名且大小相同时，即使排除了特典目录，也可能选错文件。Tahoe 会核对完整种子清单，阻止提交有歧义的文件。可以排除整组冲突文件，继续下载其他剧集。
- 开始下载前会再次核对文件与保存位置。更改筛选规则后需要重新预览。若登录状态变更，请刷新页面并重新选取种子文件。

### 磁力链接（可选）

已有 `.torrent` 文件时，单装 Tahoe 即可。要从磁力链接选集，请使用内置 **qBittorrent 5.2.0 或更高版本**，并手动安装独立的「合集磁力解析」插件。

打开「合集下载 → 磁力链接 → 查看安装说明」，点「插件发布页」下载 `ani-rss-plugin-collection-magnet.jar`。在「设置 → 插件」上传，重启 ANI-RSS 后刷新页面。未安装时也能点「选择种子文件」继续，已选的 Bangumi 条目会保留。

[合集磁力解析仓库](https://github.com/k2rr/ani-rss-plugin-collection-magnet) · [插件发布页](https://github.com/k2rr/ani-rss-plugin-collection-magnet/releases) · [安装与常见问题](docs/magnet-guide.md)

## 播放说明

无需另装网页播放器。视频能否播放取决于浏览器和设备支持的格式。内置播放器按需使用 [FFmpeg](https://ffmpeg.org/) 5.1.11 音频解码组件（LGPL-2.1-or-later），不对视频转码。详见[源码与替换方法](BUILD.md)。

加载封面、查询条目等操作可能访问第三方服务。外部播放器需要能访问媒体地址，请勿公开分享带有访问凭据的链接。

## 致谢

本项目基于 [zzzwannasleep/ASSP 的 WebUI 工程](https://github.com/zzzwannasleep/ASSP/tree/001c3277694b1dd8887413fbce120c8e2c1bfac2/webui) 开发，沿用 [ANI-RSS](https://github.com/wushuo894/ani-rss) 的服务和订阅数据，独立维护与发布。感谢原作者和各项目贡献者。

界面代码沿用 [MIT 许可](LICENSE)。播放器、标志、字体及其他第三方组件遵循[各自的许可](THIRD_PARTY.md)。macOS 是 Apple Inc. 的商标。本项目为第三方插件，与 Apple Inc. 无隶属关系。
