import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {presentPlayer} from './presentation.js'
import {relayProblem, roomMedia} from './rooms.js'

/**
 * webplayer a1c570b 每收到一条初始化消息便写入。若视频先抵达，Chromium
 * 在解析首段后可能拒绝再加音轨。保留原队列的顺序和背压，先建轨再排空。
 * 视频单轨、原生音轨、软件音轨均经过同一个准备完成点。
 */
export function adaptStreams(source) {
    const expected = 'f1ad56315c3ea4806380579601076c9fa5d7fe156eb3cf6d663bd0b167bedcdb'
    if (createHash('sha256').update(source).digest('hex') !== expected)
        throw new Error('播放器流控制代码已经变化，请复核音视频缓冲区建立顺序')
    return source
        .replace('  _pump() {', `  releaseTracks() { this.waitForTracks = false; this._pump(); }
  _pump() {
    if (this.waitForTracks) return;`)
        .replace('    queue.push(new Uint8Array(data));', `    queue.waitForTracks = true;
    queue.push(new Uint8Array(data));`)
        .replace('    this._audioSetupDone = !transcodeTrack;', '    this._audioSetupDone = false;')
        .replace('    this._audioSetupDone = true;', `    if (this.mediaSource !== ms) return;
    // Wait until every selected SourceBuffer is registered before the first video append.
    for (const stream of this.streams) stream.queue.releaseTracks();
    this._audioSetupDone = true;`)
}

/**
 * 只变更独立发行身份的播放器。上游的单页 HTML 由固定版本构建，
 * 任一锚点有变化立即停止打包，避免静默丢失嵌入模式或媒体会话保护。
 */
export function adaptForShelf(source) {
    let html = source
    function swap(anchor, replacement) {
        if (html.split(anchor).length !== 2) throw new Error('请复核 webplayer 适配点 ' + anchor.slice(0,60))
        html = html.replace(anchor, () => replacement)
    }
    function section(begin, end, replacement) {
        const start = html.indexOf(begin), stop = html.indexOf(end,start)
        if (start < 0 || stop < start) throw new Error('找不到 webplayer 区段 ' + begin)
        swap(html.slice(start,stop),replacement+'\n')
    }
    swap('<meta charset="utf-8">','<html lang="zh-CN"><meta charset="utf-8"><meta name="referrer" content="no-referrer">')
    swap('<title>LinWeb · 播放</title>','<title>ANI-RSS · 播放</title>')
    swap('document.title = `LinWeb · ', 'document.title = `ANI-RSS · ')
    swap('href="./emby.html">← 返回', 'href="../#/subscriptions">返回订阅')
    section('// Back = one step up the history.', "$('#backBtn').addEventListener", '')
    swap("$('#backBtn').addEventListener('click', e => { if (history.length > 1) { e.preventDefault(); history.back(); } });",
        "if (parent !== window) document.querySelector('header').hidden = true;")
    swap('const EM = EmbyClient.restore();', 'const EM = null;')
    swap('info && !info.native && {\n      key: \'track\'', 'info && !info.native && (info.video.length > 1 || info.audio.length) && {\n      key: \'track\'')
    swap("if (t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement) return;",
        "if (e.defaultPrevented || t.closest?.('button,input,select,textarea,summary,a,[contenteditable],#picks')) return;")
    swap("if (menu.open === 'gain') paintMenu();", "if (menu.open === 'gain' && !document.querySelector('#picks:focus-within')) paintMenu();")
    swap("line.append(t, msg);","line.append(t, redactLog(msg));")
    swap('const logEl =',String.raw`
function redactLog(text) {
  return String(text).replace(/(?:https?|wss?):\/\/[^\s"<>]+/gi, '[地址已隐藏]')
    .replace(/([?&](?:s|api_key|token|password)=)[^&\s]+/gi, '$1…');
}
const logEl =`)
    swap("$('#phText').innerHTML = explain(e, [].concat(input).pop());", `$('#phText').textContent = explain(e, [].concat(input).pop());
    $('#meta').textContent = '视频载入失败，暂时无法读取影片信息。';
    $('#vctl').hidden = true;`)
    swap("$('#phText').textContent = '缺少播放地址，请从媒体库重新进入。';", "$('#phText').textContent = $('#meta').textContent = '缺少播放地址，请从订阅列表重新进入。';")
    swap('    await volume.resume().catch(() => {});', `    $('#placeholder').style.display = 'none';
    $('#ppBtn').disabled = false;
    $('#phText').removeAttribute('role');
    await volume.resume().catch(() => {});`)
    swap('const togglePlay = () => video.paused ?', "const togglePlay = () => $('#ppBtn').disabled ? undefined : video.paused ?")
    swap("  } catch (e) { player.log(e.message, 'error'); console.error(e); }", `  } catch (e) {
    player.log(e.message, 'error');
    console.error(redactLog(e.message));
    if (e.code === 'NO_SOURCEBUFFER') {
      $('#vctl').hidden = false;
      $('#stage').classList.remove('idle');
      $('#ppBtn').disabled = true;
      $('#ppBtn').innerHTML = ICON_PLAY;
      $('#phText').setAttribute('role','alert');
      $('#phText').textContent = info?.audio?.length > 1
        ? '无法载入所选轨道。请在播放设置中切换音轨，或用本机播放器打开。'
        : '无法载入所选轨道。请关闭其他播放窗口后重试，或用本机播放器打开。';
      $('#placeholder').style.display = 'flex';
    }
  }`)
    html = html.replaceAll('console.error(e);','console.error(redactLog(e.message));')
    section('function explain(e, input) {','// The native leg reads no bytes',`function explain(e,input) {
  const address = typeof input === 'string' ? input : input?.url;
  if (address?.startsWith(aniFileEndpoint+'?') && !localStorage.getItem('authorization'))
    return '请先返回订阅页面登录 ANI-RSS，然后重新打开本片。';
  if (location.protocol === 'https:' && /^http:/i.test(address))
    return '视频地址使用 HTTP，请使用 HTTPS 地址播放。';
  if (/does not support Range/i.test(e.message))
    return '无法分段读取视频，请核对文件是否存在、格式是否支持及反向代理的 Range 设置。';
  if (/Failed to fetch|NetworkError|CORS/i.test(e.message))
    return '无法连接视频源，请检查网络、登录状态和跨域设置。';
  return '暂时无法播放这个文件。请查看播放日志，或使用本机播放器。';
}`)
    // 不继承独立 Emby 的登录或“房主会话回退”。发给房间的地址只含文件标识。
    section('// WHAT THE ROOM IS WATCHING', 'tg = new TogetherPanel',roomMedia.toString() +
        '\nconst togetherMedia = roomMedia(P, aniFileEndpoint, location);')
    section('  // Auto-join only when', "addEventListener('pagehide', () => tg.destroy());",`  // 邀请只填入房间信息，点击加入前不连接中转服务。
  if (invite) {
    if (invite.relay) { tg.relay.value = invite.relay; tg.edit = 'relay'; }
    tg.codeIn.value = invite.code;
    if (invite.pass) {
      tg.wantPass = true;
      tg.passIn.value = invite.pass;
      const fragment = new URLSearchParams(location.hash.slice(1));
      fragment.delete('pass');
      history.replaceState(history.state, '', location.pathname + location.search + '#' + fragment);
    }
    tg.paint();
  }
}`)
    swap('window.tg = tg;', 'window.tg = tg;\n'+presentPlayer.toString()+
        '\npresentPlayer({stage,video,picks,gear,closeMenu,tg,fs,showInvite:!!TogetherPanel.inviteFromHash()});')
    const css = readFileSync(new URL('./presentation.css',import.meta.url),'utf8')
    swap('textContent: menuStyles() + touchStyles() + panelStyles() + togetherStyles()',
        'textContent: menuStyles() + touchStyles() + panelStyles() + togetherStyles() + '+JSON.stringify('\n'+css))
    return html
}

export function adaptRoom(source) {
    const password = "if (this.room.pass) q.set('pass', this.room.pass);"
    const scroll = "this.el.scrollIntoView({ behavior: 'smooth', block: 'center' })"
    const url = 'const u = new URL(location.href);'
    if (![password,scroll,url].every(key=>source.split(key).length===2))throw Error('请复核一起看适配点')
    const ready = "this.codeIn.value = code; this.relay.value = relay;"
    const stored = "this._save({ relay: this.relay.value.trim() });"
    if (![ready,stored].every(key=>source.split(key).length===2)) throw Error('请复核中转地址校验')
    return relayProblem.toString() + '\n' + source.replace(password,"// 密码单独传达，不放进邀请或历史记录。")
        .replace(ready, `const problem = relayProblem(relay, location.protocol);
    if (problem) { this.edit = 'relay'; this._sys(problem); this.relay.focus(); return; }
    `+ready)
        .replace(stored, "if (!this.relay.value.trim() || !relayProblem(this.relay.value, location.protocol)) " + stored)
        .replace(/   \* The password rides along\.[\s\S]*?   \*\//,'   * The room password is sent separately.\n   */')
        .replaceAll("'开个房间'", "'创建房间'")
        .replace("'不要密码' : '加个密码'", "'取消密码' : '设置密码'")
        .replaceAll("'收起' : '改'", "'收起' : '编辑'")
        .replace("this._sys('邀请链接已复制')", "this._sys(this.room.pass ? '已复制邀请链接，请单独发送房间密码。' : '已复制邀请链接。')")
        .replace(scroll,"this.el.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',block:'center'})")
        .replace(url,`const shared = this.media?.describe();
    if (!shared?.href) { this._sys('这个视频不是当前服务的本地文件，请单独告知朋友房间号。'); return; }
    const u = new URL(shared.href,location.origin);`)
}
