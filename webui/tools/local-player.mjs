import {mediaFileUrl} from '../shared/mediaRoute.ts'

// 只在本地版打包时适配指定版本的 webplayer。原播放器源码和其它预设保持原样。
// P 供播放器生成房间邀请，WANT 只用于实际播放。旧版播放器链接也先去掉个人凭据。
export function localPlayer(html) {
    const marker = 'const P = new URLSearchParams(location.search);'
    const play = 'if (!WANT.series || !WANT.ep) {'
    if (html.split(marker).length !== 2 || html.split(play).length !== 2 || !html.includes('const WANT = {')) {
        throw new Error('播放器入口与本地适配不匹配，请使用 shared/appProfile.ts 中 PLAYER_SOURCE 指定的版本。')
    }
    const prepare = `
${mediaFileUrl.toString()}
const aniFileEndpoint = new URL('../api/file', location.href).href;
let aniChanged = false;
for (const key of ['url', 'suburl']) {
  const raw = P.get(key);
  if (!raw) continue;
  const clean = mediaFileUrl(raw, aniFileEndpoint);
  if (clean !== raw) { P.set(key, clean); aniChanged = true; }
}
if (aniChanged) history.replaceState(history.state, '', location.pathname + '?' + P + location.hash);
`
    const open = `
for (const key of ['url', 'suburl']) {
  if (WANT[key]) WANT[key] = mediaFileUrl(WANT[key], aniFileEndpoint, localStorage.getItem('authorization') || '');
}
`
    return html.replace(marker, () => marker + prepare)
        .replace(play, () => open + play)
        .replace("dropKey(WANT.url || '')", "dropKey(P.get('url') || '')")
}
