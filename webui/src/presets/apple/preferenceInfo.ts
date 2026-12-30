export const preferenceIcons: Record<string, {icon: string; color: string; filled?: boolean}> = {
  download: {icon: 'downloads', color: '#007aff'},
  basic: {icon: 'settings', color: '#787880', filled: true},
  exclude: {icon: 'funnel', color: '#ff9500', filled: true},
  proxy: {icon: 'globe', color: '#30b0c7'},
  login: {icon: 'lock', color: '#5856d6', filled: true},
  notification: {icon: 'bell', color: '#ff3b30', filled: true},
  plugin: {icon: 'puzzle', color: '#34b759', filled: true},
  afdian: {icon: 'heart', color: '#ff2d55', filled: true},
  about: {icon: 'info', color: '#8e8e93'},
}

// 分类目录和详情页共用图标。说明优先交代作用范围，不重复列举下方的字段名。
export const preferenceSummaries: Record<string, string> = {
  download: '选择下载器，设置番剧的保存位置和下载完成后的处理方式。',
  basic: '调整界面和追番偏好。外观在这台设备上立即生效，服务器设置需要保存。',
  exclude: '自动跳过符合规则的资源。你可以在单条订阅中关闭全局排除。',
  proxy: '指定 ANI-RSS 通过代理访问的网站。列表为空时，所有请求都将直连。',
  login: '管理登录账号、通行密钥和免登录访问，控制谁可以使用这台服务器。',
  notification: '选择要接收的通知，以及 ANI-RSS 通过哪些渠道发送消息。',
  plugin: '浏览、安装和管理插件。安装、更新或卸载后，重启 ANI-RSS 让改动生效。',
  afdian: '查看赞助状态。如果你已在爱发电支持 ANI-RSS，可以在这里验证订单。',
  about: '查看界面和服务版本，检查更新或管理 ANI-RSS 的运行状态。',
}
