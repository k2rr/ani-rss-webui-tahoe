import assert from 'node:assert/strict'
import {relayProblem,roomMedia} from '../tools/player/rooms.js'

for (const ok of ['media.example:1234','https://media.example/relay','wss://media.example'])
    assert.equal(relayProblem(ok,'https:'),'')
for (const bad of ['','ws://media.example','wss://user:pass@media.example','https://media.example/?token=example',
    'https://media.example/#id','file:///x','host:bad-port'])
    assert.ok(relayProblem(bad,'https:'))

for (const path of ['/', '/ani/']) {
    const location = {origin:'https://media.example', pathname:path + 'apple-player/play.html', href:''}
    const endpoint = location.origin + path + 'api/file'
    const video = endpoint + '?filename=YQ%3D%3D'
    const sub = endpoint + '?filename=Yg%3D%3D'
    const params = new URLSearchParams({url: video + '&s=demo&extra=private', suburl:sub + '&s=demo',
        title:'测试 · 02', subkind:'ass', sublabel:'简体', pass:'never', unrelated:'private'})
    const current = roomMedia(params, endpoint, location)
    const {href,want} = current.describe()
    assert.deepEqual(want,{url:video,suburl:sub,title:'测试 · 02',sublabel:'简体',subkind:'ass'})
    assert.ok(href.startsWith(location.pathname + '?'))
    assert.doesNotMatch(href,/demo|private|never/)
    assert.ok(current.same(want))
    assert.ok(current.same(null,href))
    assert.ok(!current.same(null,'//external.example/'))
    const incoming = {url:sub + '&s=foreign'}
    assert.ok(!current.same(incoming))
    current.open(incoming,'','#together=1234')
    assert.ok(location.href.endsWith('#together=1234'))
    assert.doesNotMatch(location.href,/foreign/)
    const known = location.href
    for (const url of [endpoint,endpoint+'?bad',video.replace('media.example','other.example'),
        'https://other.example/video.mkv','//other.example/file','blob:fixture']) {
        assert.equal(roomMedia(new URLSearchParams({url}),endpoint,location).describe(),null)
        assert.throws(()=>current.open({url},'',null),/同一台/)
        assert.throws(()=>current.open({url:video,suburl:url},'',null),/同一台/)
    }
    assert.throws(()=>current.open(null,'//other.example/video',''))
    assert.equal(location.href,known)
}
console.log('✓ 房间只传同一实例文件信息，邀请与后续切换不含会话')
