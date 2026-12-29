/**
 * ANI-RSS 文件地址只在实际播放时附带登录凭据。页面地址以及播放器的分享参数只包含文件名。
 * 仅处理当前服务的固定文件接口，不向其他地址追加会话信息。打包工具也会内联此纯函数。
 */
export function mediaFileUrl(value: string, endpoint: string, session = ''): string {
    if (!value || !value.startsWith(endpoint + '?')) return value
    const u = new URL(value)
    if (!u.searchParams.has('filename')) return value
    if (session) u.searchParams.set('s', session)
    else u.searchParams.delete('s')
    return u.href
}
