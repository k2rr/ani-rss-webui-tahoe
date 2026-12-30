# 合集磁力解析引导

入口在「订阅 → 订阅选项 → 合集下载 → 磁力链接」。使用种子文件无需另外安装解析插件。提交合集下载需要内置 qBittorrent，解析磁力链接需要 5.2.0 或更高版本。

## 手动安装

ANI-RSS 目前尚未提供磁力解析插件的专用接入方式，请手动安装。独立的[合集磁力解析](https://github.com/k2rr/ani-rss-plugin-collection-magnet)通过 ANI-RSS 4.1.7 的[下载器扩展接口](https://docs.wushuo.top/dev/plugin)加载。其他界面可能会在下载器列表里显示 `CollectionMagnet`，下载器仍应选择内置 qBittorrent。Tahoe 会在自己的下载设置中隐藏解析器。

1. 在「磁力链接」下展开「查看安装说明」，点[插件发布页](https://github.com/k2rr/ani-rss-plugin-collection-magnet/releases)。查看版本要求，下载 `ani-rss-plugin-collection-magnet.jar`，按同一发布页的 `SHA256SUMS.txt` 核对文件。
2. 在「设置 → 插件 → 上传插件」选择该 JAR。保存未完成的改动，重启 ANI-RSS，刷新页面。
3. 再次打开「合集下载 → 磁力链接」，粘贴一条链接，点「解析磁力」。先预览剧集，确认文件和位置，再决定是否下载。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/phone-dark-guide.jpg">
  <img width="300" src="images/phone-light-guide.jpg" alt="展开安装说明后，第一行的插件发布页通往 GitHub Releases">
</picture>

在「设置 → 插件」的 Tahoe WebUI 说明卡或「设置 → 关于 → 了解更多」中，点「合集磁力解析仓库」可查看项目说明和源码。

不安装时，可直接点「选择种子文件」并保留已选番剧。切换来源会清掉上次的解析结果。Tahoe 不会自动安装、重启或添加第三方插件源。

| 看到的提示 | 可以怎么做 |
| --- | --- |
| 安装「合集磁力解析」 | 展开安装说明，或直接选择种子文件。 |
| 插件已安装，尚未加载 | 刚上传时先重启服务。若已重启，请核对插件版本和启动日志。 |
| 请核对插件版本 | 核对安装包需要的 ANI-RSS 版本。 |
| 解析插件尚未加载 | 运行清单里没有解析器，安装清单暂时不可读。先检查插件设置。 |
| 无法确认解析插件状态 | 先重试。确认已安装并重启时可以手动尝试，点「解析磁力」后才发送链接。 |
| 需要内置 qBittorrent | 在新标签页修改并保存下载器，再回到本页点「重新检查」。 |
| 无法访问解析接口 | 核对安装状态和反向代理路径。 |
| qBittorrent 版本不足或接口不可用 | 检查版本、API Key 和网页接口，或切换到种子文件。 |

## 识别与复核

打开合集时只读取服务器已保存的下载器类型，不会覆盖设置页草稿。选磁力入口后，先检查 `downloadPlugins` 中是否注册了 `CollectionMagnet`。只有该列表明确缺失时才读 `plugins?refresh=false`，通过插件 ID 或包名和安装标记区分状态。宿主可能按自己的缓存策略读取插件源。检查状态不会把磁力链接发给服务器，也不会主动连接下载器。版本和网页接口能力由解析插件在实际请求时核对。

状态查询与磁力解析使用同源 POST，禁止重定向和缓存。[来源策略](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Referrer-Policy#strict-origin)采用 `strict-origin`，只提供站点来源，避免 WebKit 发出空来源后被反向代理拒绝。页面路径、查询参数和片段不会写入 Referer。磁力链接只在主动解析时进入请求体。

解析失败后重新检查不会自动重发链接。取消、换来源和关闭窗口会使已发出的检查失效。提交前再次读取下载器类型，发现变化或读取失败会停止提交。登录状态发生变化时请重新打开页面。

展开说明后才显示「插件发布页」，链接固定指向独立仓库的 Releases 列表。点击 Tahoe 插件卡片或「设置 → 关于 → 了解更多」中的「合集磁力解析仓库」可以查看源码、兼容说明和问题反馈。两处地址均由 Tahoe 指定，不读取第三方插件源提供的网址。

## 离线场景

执行 `node --run demo:apple` 和 `node tools/acceptance/serve.mjs`，再打开[单装演示](http://127.0.0.1:18794/?glass=on&resolver=missing#/subscriptions)。可把 `resolver` 依次换成 `installed`、`failed`、`other`、`old` 模拟等待重启、读取失败、其他下载器和旧版下载器。演示不会创建真实任务。
