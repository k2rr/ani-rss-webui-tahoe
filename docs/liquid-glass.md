# Tahoe 的动态玻璃

在「设置 → 基本设置 → 外观与显示 → 本机偏好」打开「动态玻璃」。也可以在设置里搜「液态玻璃」或 Liquid Glass。偏好只存在当前浏览器的当前站点，刷新后保留。无需保存服务器设置，也无需重启。默认关闭。

## 看哪里

- **订阅**　向下滚动，让海报从筛选栏下方滑过。整块玻璃跟随下方的颜色变化，边缘柔和折转，文字留在原位。进多选模式后，顶边留给批量操作。横屏太矮或筛选项占用过高时，筛选栏随内容滚动。
- **放送月份**　点「全部月份」展开圆角菜单。勾号标记已选月份，指针悬停或方向键移动只改变高亮。按回车确认，按 Escape 取消。月份较多时可直接键入年月，例如 202607。若当月没有订阅，回车保留原选择，也可以直接重输六位年月或用方向键另选。关闭动态玻璃时也可使用。
- **其他选项**　开启动态玻璃后，订阅和下载列表的排序、每页条数、页码，以及添加订阅时的 RSS 来源都沿用月份选单。关闭后这七处继续使用浏览器原有选择器。设置下拉列表、日志来源、订阅操作、编辑器和本机播放器菜单也采用相同的圆角和高亮。打开菜单不改变选值。
- **头像菜单**　菜单从头像展开，连接处逐渐收窄、分开。按 Escape 退回，或在展开中途收起，焦点回到头像。屏幕空间不足时直接就位，菜单内部可滚动。
- **导航和分段**　在「总览」切换放送日，在「订阅」切换启用状态，再连续往回点。选中片从屏幕上的当前位置接续，图标和文字保持清楚。多个选项同时选中的场景分别高亮。
- **总览**　让指针经过封面上的箭头，再按住、移开。光线随位置改变，松开后外缘回弹。手机底栏也能响应触摸，滚动取消触摸时释放按压状态。

## 设计取舍

[Apple 的材料指南](https://developer.apple.com/design/human-interface-guidelines/materials)和 [Meet Liquid Glass](https://developer.apple.com/videos/play/wwdc2025/219/) 把这种材质放在内容上方的操作与导航层。Tahoe 让侧栏轻轻带上当前海报的颜色，把较强的透光留给总览上的圆形按钮。整排工具共用一块玻璃。海报、订阅编辑表单、预览表格、弹窗正文和播放器保留原有底色与层次。

[Apple 的自定义控件示例](https://developer.apple.com/documentation/swiftui/applying-liquid-glass-to-custom-views)展示了相邻形状如何融合。[动效指南](https://developer.apple.com/design/human-interface-guidelines/motion)也强调动作要传达状态变化。这里用短暂的形变交代菜单从哪里来、选择移向哪里。手势只改变装饰层，不放大命中区，也没有持续循环的高光。

网页实现参考了 [Kube 的折射模型](https://kube.io/blog/liquid-glass-css-svg/)、[shuding 的 SVG 实验](https://github.com/shuding/liquid-glass)和 [rdev 的交互示例](https://github.com/rdev/liquid-glass-react)。实现位于 [glass 目录](../webui/src/presets/apple/glass/)，使用现有 Vue、CSS、SVG 和 Web Animations API，没有新增运行时依赖。

筛选栏滑过封面时，可以看到色块向外缘轻微弯折。菜单的边缘还会多柔化一次，避免透出标题笔画。进入设置，打开「启动页」，可以观察勾号和键盘高亮的区别。展开菜单、恢复实色或关闭时，玻璃与列表共用一个轮廓。外框圆角 18 像素，留白 5 像素，选项圆角 13 像素。窄屏和触控环境下，单行的点击高度至少为 44 像素。

## 浏览器与辅助功能

| 情况 | 界面表现 |
| --- | --- |
| 关闭 | 卸下玻璃层、位移贴图和相关监听。原来的「Liquid Glass」渐变主题仍可单独选择。 |
| Chromium、Edge 支持背景位移 | 用圆角截面和折射角计算位移贴图，内侧叠加浅凸面，光轴上位移归零。先柔化背景，再施加位移，文字和图标在最后绘制。相同大小共用贴图，尺寸稳定后再更新。 |
| WebKit 等不能直接折射页面背景的浏览器 | 只投影已显示的总览图和海报，单独柔化低分辨率的封面图层。不会截取网页、表单或对话框内容。没有海报或菜单悬在对话框上时，保留渐变和反光，不借用被遮挡的封面。 |
| 无法生成位移贴图 | 保留基础材质与可读的操作控件。 |
| 系统开启「减少动态效果」 | 保留静态玻璃，停用追光、按压回弹和流体形变。 |
| 系统要求减少透明度、增强对比度或强制颜色 | 玻璃切成实色，撤掉位移和动态反馈。恢复系统偏好后重新生效。 |

系统偏好以浏览器实际报告的媒体查询为准。网页无法调用原生系统的材质合成器。手机尺寸的浏览器测试也无法代替真机触感、耗电和 GPU 表现。

## 本地复核

使用 Node.js 24 和 pnpm 11。在仓库根目录执行以下命令。演示站只绑定本机，展示示例订阅，不连接自己的 ANI-RSS 实例。实际打开演示时，封面来自示例数据标注的公开图片地址。

```sh
cd webui
pnpm install --frozen-lockfile
(cd tools/acceptance && pnpm install --frozen-lockfile && pnpm exec playwright install chromium webkit)
node --run typecheck
node --run test
node --run demo:apple
node tools/acceptance/serve.mjs
```

浏览器打开 [本机演示](http://127.0.0.1:18794/#/settings/basic)。保留服务，在另一个终端的 `webui` 目录执行以下检查。常规测试使用合成条纹或占位图。加 `swap` 可对调桌面和窄屏的系统明暗偏好。Edge 相关命令需要本机安装 Microsoft Edge。

```sh
node tools/acceptance/glassOptics.mjs
node tools/acceptance/glassImageLens.mjs
node tools/acceptance/glassMenu.mjs
node tools/acceptance/glassMonth.mjs
node tools/acceptance/glassSelection.mjs
node tools/acceptance/glassOptions.mjs
node tools/acceptance/glassChoices.mjs
node tools/acceptance/glassChoices.mjs --swap
node tools/acceptance/glassChoices.mjs --repeat
node tools/acceptance/glassCenter.mjs
node tools/acceptance/glassCenter.mjs --popup
node tools/acceptance/glassCenter.mjs --mobile
node tools/acceptance/glassCenter.mjs --mobile --popup
for browser in chromium-webkit edge
do
  node tools/acceptance/glass.mjs http://127.0.0.1:18794/ "$browser"
  node tools/acceptance/glass.mjs http://127.0.0.1:18794/ "$browser" swap
done
node tools/acceptance/glassMonth.mjs http://127.0.0.1:18794/ edge
node tools/acceptance/glassOptions.mjs http://127.0.0.1:18794/ edge
node tools/acceptance/glassChoices.mjs --edge
node tools/acceptance/glassChoices.mjs --edge --swap
node tools/acceptance/glassPerf.mjs http://127.0.0.1:18794/ light
node tools/acceptance/glassPerf.mjs http://127.0.0.1:18794/ dark
```

月份检查先使用演示订阅，再用 72 个月的候选验证滚动、跨年定位和后台刷新。选单检查的 `--repeat` 模式在 320 和 390 像素宽的 WebKit 窗口中快速打开启动页菜单，切换系统对比度，核对说明高度、控件位置和焦点。折射检查比较页面实际合成的像素。它将同一张位移贴图的强度归零，分别测量边缘和中央的色差，并检查文字边界未变。性能检查覆盖冷加载、滚动、按压、空闲和关闭后的清理。布局次数与帧间隔应在同机比较。

`glassCenter.mjs` 用红、蓝色块测透色，用两张黑白相反的条纹图测量边缘还能看到多少细节。两项数值分开核对，防止把整块玻璃调白后看似消除了漏图。也会在纯黑和纯白背景上测文字对比度，并检查开关位移前后的字形。可传入两个本机演示地址，依次为待测版和中央透色相同的早期样本。增加 `--edge` 在 Edge 中运行。

按[构建说明](../BUILD.md)生成插件后，可以用 `tools/acceptance/isolated/exercise.py` 的临时 ANI-RSS 4.1.7 检查真实登录、不同挂载路径和设置写入。执行 `node tools/acceptance/isolated/upgrade.mjs --store - /path/to/ani-rss-plugin-webui-tahoe.jar` 时，末尾传入已发布 v1.0.0 的原包，脚本按摘要校验并核对切换前后实际加载的脚本。不要在生产实例执行这些回归。
