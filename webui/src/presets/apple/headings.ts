// 书名中的全角波浪号常包住副标题。只在明确的分隔处换行，不改动订阅名或搜索值。
export function splitHeading(title: string) {
  const parts = title.match(/^(.{2,}?)\s+([～〜].+[～〜]|[—–-]\s+.+)$/u)
  return parts ? {primary: parts[1], secondary: parts[2]} : {primary: title, secondary: ''}
}
