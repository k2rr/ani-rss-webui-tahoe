# Tahoe WebUI

**一湖光影，四季新番。**

为 [ANI-RSS](https://github.com/wushuo894/ani-rss) 重新设计的 macOS 风格 WebUI。太浩湖的清透留给界面，最动人的色彩留给番剧。

[下载插件](https://github.com/k2rr/ani-rss-webui-tahoe/releases/latest/download/ani-rss-plugin-webui-tahoe.jar) · [构建说明](BUILD.md) · [项目来源与许可](THIRD_PARTY.md)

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

在左侧搜索或选择分类，右侧调整具体选项。外观、评分和分组方式只保存在当前浏览器，服务器设置单独保存。支持浅色、深色和跟随系统，转场尊重系统的「减少动态效果」偏好。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/desktop-dark-settings.jpg">
  <img src="docs/images/desktop-light-settings.jpg" alt="桌面端设置，左侧为分类与搜索，右侧为外观与显示选项">
</picture>

## 手机版

订阅清单改为双列，常用入口移到底部。设置按层级展开，每次专注于一组选择。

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
    <img width="256" src="docs/images/phone-light-settings.jpg" alt="手机端基本设置中的外观与显示选项">
  </picture>
</p>

截图使用演示数据。番剧条目和封面来自 [Bangumi](https://bgm.tv/)，作品及图像的权利归各自权利人所有。

## 安装与使用

适用于 **ANI-RSS 4.1.7 及以上版本**，当前测试版本为 4.1.7。

1. 下载 [ani-rss-plugin-webui-tahoe.jar](https://github.com/k2rr/ani-rss-webui-tahoe/releases/latest/download/ani-rss-plugin-webui-tahoe.jar)。其他版本见 [Releases](https://github.com/k2rr/ani-rss-webui-tahoe/releases)。
2. 打开 ANI-RSS 的「设置 → 插件 → 上传插件」，选择该文件。也可以将它放入 `{configDir}/plugins/` 目录。
3. 重启 ANI-RSS，刷新页面。

> 同时只能启用一款 WebUI。通过插件管理安装 Tahoe 会替换原有 WebUI。切换前建议备份配置，保留原插件安装包。手动放置 JAR 时请先移出其他 WebUI 插件。

要恢复自带界面，在「设置 → 插件」卸载 Tahoe WebUI 后重启。要换回之前的第三方界面，重新安装原插件并重启。

## 合集下载与磁力链接

本分支基于 Tahoe 1.0.0，当前本地验收组合为 Tahoe 1.1.1 和合集磁力解析 1.0.1。上面的公开版下载链接暂不包含这项功能。使用过旧验收包的用户请同时更新两个 JAR。

使用种子文件时，直接在「订阅 → 订阅选项 → 合集下载」选择 `.torrent` 即可。要粘贴磁力链接，另装独立插件「合集磁力解析」。

1. 在「设置 → 下载」选择内置 **qBittorrent**，填入 WebUI 地址和以 `qbt_` 开头的 API Key，测试并保存。已有可用连接时跳过这一步。qBittorrent 需 5.2.0 或更高版本，详见 [ANI-RSS 下载设置](https://docs.wushuo.top/config/download/)。
2. 在「设置 → 插件 → 上传插件」依次上传 `ani-rss-plugin-collection-magnet.jar` 和新版 `ani-rss-plugin-webui-tahoe.jar`，重启 ANI-RSS 一次后刷新。下载器保持为内置 qBittorrent。
3. 打开「合集下载 → 磁力链接」，粘贴一条以 `magnet:?` 开头的链接，点「解析磁力」。等待时可以搜索、选择 Bangumi 条目。
4. 按需修改字幕组、匹配与排除、保存位置和重命名模板。点「预览剧集」核对文件与目录，点「完成核对」后，再点「开始下载」。

**同名文件保护**　[ANI-RSS 4.1.7 的合集下载](https://github.com/wushuo894/ani-rss/blob/74ef25d441efc21052f0f368268f597538f195d0/ani-rss-application/src/main/java/ani/rss/service/CollectionService.java#L80-L91)以末级文件名和字节数查找文件。即使已排除 `SPs/`，当 `SPs/01.mkv` 与 `Main/01.mkv` 同名且大小相同时，仍可能下载到错误文件。Tahoe 会核对完整种子，在预览和提交复核时阻止选中这组文件。要下载其他剧集，请排除整个冲突组。要下载这组文件，请另选没有同名同大小冲突的资源。仅更改目录规则、重命名模板或上传同一份种子都无法消除歧义。同名但大小不同的文件可以正常使用。

解析插件只向已配置的 qBittorrent 获取元数据、导出种子并检查重复任务。qBittorrent 可能联系链接里的 tracker 和节点。取消解析会停止界面轮询，下载器可能继续短暂缓存元数据。Tahoe 不把原始链接写入浏览器存储，也不向第三方转换服务提交链接。

没有可用节点时，界面最多等待 90 秒。部分 v2 或混合种子缺少分片校验信息，qBittorrent 可以列出文件但无法导出完整种子。此时点「选择种子文件」改用原始 `.torrent`，已选条目会保留。检测到同一任务时会停止磁力提交流程，避免改动已有文件。

若 qBittorrent 复用了相同哈希的旧缓存，种子可能包含当前链接未指定的 tracker 或 Web Seed。为避免泄露其他链接中的凭据，解析插件会拦截这类结果，并提示改用原始 `.torrent`。连接 qBittorrent 时沿用 ANI-RSS 的代理设置，支持 WebUI 子路径。请填写无需再跳转的最终 WebUI 地址。

卸载「合集磁力解析」并重启后仍可正常使用种子文件。服务端插件是独立项目 `ani-rss-plugin-collection-magnet`，本仓库只打包 WebUI。

## 播放说明

无需另装网页播放器。视频能否播放取决于浏览器和设备支持的格式。内置播放器按需使用 [FFmpeg](https://ffmpeg.org/) 5.1.11 音频解码组件（LGPL-2.1-or-later），不对视频转码。详见[源码与替换方法](BUILD.md)。

加载封面、查询条目等操作可能访问第三方服务。外部播放器需要能访问媒体地址，请勿公开分享带有访问凭据的链接。

## 致谢

本项目基于 [zzzwannasleep/ASSP 的 WebUI 工程](https://github.com/zzzwannasleep/ASSP/tree/001c3277694b1dd8887413fbce120c8e2c1bfac2/webui) 开发，沿用 [ANI-RSS](https://github.com/wushuo894/ani-rss) 的服务和订阅数据，独立维护与发布。感谢原作者和各项目贡献者。

界面代码沿用 [MIT 许可](LICENSE)。播放器、标志、字体及其他第三方组件遵循[各自的许可](THIRD_PARTY.md)。macOS 是 Apple Inc. 的商标。本项目为第三方插件，与 Apple Inc. 无隶属关系。
