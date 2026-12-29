/** 地址会进入邀请链接。带凭据或查询参数的地址不能作为中转前缀。 */
export function relayProblem(value, protocol) {
  const address = String(value || '').trim()
  if (!address) return '请填写中转地址。'
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(address) ? address :
        (protocol === 'https:' ? 'wss://' : 'ws://') + address)
    if (!['ws:', 'wss:', 'http:', 'https:'].includes(url.protocol) || !url.hostname) throw Error()
    if (url.username || url.password || /[?#]/.test(address)) return '请使用不含账号、密码或查询参数的中转地址。'
    if (protocol === 'https:' && ['ws:', 'http:'].includes(url.protocol)) return '当前页面需要 wss:// 或 https:// 中转地址。'
    return ''
  } catch {
    return '无法识别中转地址，请核对主机名和端口。'
  }
}

/** 仅交换同一实例上的媒体引用。房间里的其他成员必须有自己的 ANI-RSS 会话。 */
export function roomMedia(params, endpoint, location) {
  function clean(source) {
    const result = new URLSearchParams()
    for (const field of ['url', 'suburl']) {
      const value = source.get(field)
      if (!value && field === 'suburl') continue
      if (!value?.startsWith(endpoint + '?')) return
      const filename = new URL(value).searchParams.get('filename')
      if (!filename) return
      const address = new URL(endpoint)
      address.searchParams.set('filename', filename)
      result.set(field, address.href)
    }
    for (const field of ['title', 'sublabel', 'subkind']) {
      const value = source.get(field)
      if (value) result.set(field, value)
    }
    return result
  }
  function fromRoom(want, href) {
    if (want?.url) return clean(new URLSearchParams(want))
    if (typeof href !== 'string' || !href.startsWith(location.pathname + '?')) return
    return clean(new URL(href, location.origin).searchParams)
  }
  return {
    describe() {
      const query = clean(params)
      if (!query) return null
      return {want: Object.fromEntries(query), href: location.pathname + '?' + query}
    },
    same(want, href) {
      const other = fromRoom(want,href)
      return !!other && other.get('url') === clean(params)?.get('url')
    },
    open(want, href, hash) {
      const query = fromRoom(want, href)
      if (!query) throw Error('请在同一台 ANI-RSS 上打开视频，无法直接跟随其他地址。')
      location.href = location.pathname + '?' + query + (hash?.startsWith('#') ? hash : '')
    },
  }
}
