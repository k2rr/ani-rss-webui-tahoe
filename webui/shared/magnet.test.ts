import assert from 'node:assert/strict'
import {parseMagnet} from './magnet.ts'

const v1 = '0123456789'.repeat(4)
const base32 = 'AERUKZ4J'.repeat(4)
const v2 = 'abcdef01'.repeat(8)
const link = 'magnet:?xt=urn:btih:' + v1
const second = 'xt=urn:btmh:1220' + v2
const tracker = '&tr=https%3A%2F%2Fexample.invalid%2Fannounce%3Fkey%3Dprivate%252Bvalue%26a%3Db'
const extras = '&dn=%E5%90%88%E9%9B%86+%2B%20A' + tracker + '&tr=udp://example.invalid:80/announce'

assert.deepEqual(parseMagnet(' \t' + link + '\r\n'), {source: link, v1})
assert.deepEqual(parseMagnet('MAGNET:?XT=URN:BTIH:' + base32.toLowerCase()), {source: link, v1})
assert.equal(parseMagnet('magnet:?xt=urn:btih:' + 'AB'.repeat(20)).v1, 'ab'.repeat(20))
assert.equal(parseMagnet('magnet:?xt=urn:btih:' + '7'.repeat(32)).v1, 'f'.repeat(40))
assert.deepEqual(parseMagnet('magnet:?' + second.toUpperCase()), {source: 'magnet:?' + second, v2})
const hybrid = parseMagnet('magnet:?' + second.toUpperCase() + extras +
    '&%78t=urn%3Abtih%3A' + base32 + '&xt=urn:btih:' + v1 + '&' + second)
assert.deepEqual(hybrid, {source: link + '&' + second + extras, v1, v2, name: '合集 + A'})
assert.deepEqual(parseMagnet(hybrid.source), hybrid)
assert.equal(parseMagnet(link + '&DN= &dn=原名 第1季&dn=其他').name, '原名 第1季')

for (const invalid of [
    '', '   ', 'https://example.invalid/a.torrent', 'file:///a.torrent', '/tmp/a.torrent', v1,
    'https://example.invalid/?' + link, 'magnet://?xt=urn:btih:' + v1, 'magnet:?dn=合集',
    'magnet:?xt=urn:btih:' + v1.slice(1), 'magnet:?xt=urn:btih:' + v1 + '0',
    'magnet:?xt=urn:btih:' + '8'.repeat(32), 'magnet:?xt=urn:btmh:1221' + v2,
    'magnet:?' + second.slice(0, -1), 'magnet:?' + second + 'a',
    link + '&xt=', link + '&xt=urn:btih:bad', link + '&xt=urn:unknown:' + v1,
    link + '&XT=urn:btih:' + '0'.repeat(40),
    link + '&' + second + '&xt=urn:btmh:1220' + 'f'.repeat(64),
    link + '\n' + link, link + '#other', link + '&dn=a ' + link.toUpperCase(),
    link + '&tr=' + encodeURIComponent(link), link + '&dn=a\rb', link + '&tr=a%0d%0Ab',
    link + '&dn=%250A', link + '&dn=%00', link + '&tr=a\u2028b', link + '&%09xt=a',
    link + '&dn=%ZZ', link + '&dn=%C3', link + '&dn=%7f',
]) assert.throws(() => parseMagnet(invalid), /磁力链接/)

const prefix = link + '&dn=中'
const full = prefix + 'x'.repeat(16384 - Buffer.byteLength(prefix))
assert.equal(parseMagnet(full).source, full)
assert.throws(() => parseMagnet(full + 'x'), /16384/)
assert.throws(() => parseMagnet(full.replace(v1, base32) + 'x'), /16384/)
assert.throws(() => parseMagnet(link + tracker + '&xt=bad'), (error: Error) =>
    error instanceof Error && !/private|example|magnet:/i.test(error.message))

console.log('✓ 磁力链接 v1、v2、混合哈希、参数保留、输入校验与错误脱敏测试通过')
