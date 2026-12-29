import assert from 'node:assert/strict'
import {crc32, deflateRawSync} from 'node:zlib'
import {checkBackup} from './backupCheck.ts'

/** 合成与 Java ZipOutputStream 相同的数据描述符，运行过程中不使用用户备份。 */
function zip(entries: Array<[string,string]>, compressed = true) {
    const body = [], catalog = []
    let offset = 0
    for (const [path, source] of entries) {
        const plain = Buffer.from(source), data = compressed ? deflateRawSync(plain) : plain
        const name = Buffer.from(path)
        const local = Buffer.alloc(30)
        local.writeUInt32LE(0x04034b50)
        local.writeUInt16LE(20, 4)
        local.writeUInt16LE(compressed ? 0x808 : 0x800, 6)
        local.writeUInt16LE(compressed ? 8 : 0, 8)
        local.writeUInt16LE(name.length, 26)
        const descriptor = Buffer.alloc(16)
        descriptor.writeUInt32LE(0x08074b50)
        descriptor.writeUInt32LE(crc32(plain), 4)
        descriptor.writeUInt32LE(data.length, 8)
        descriptor.writeUInt32LE(plain.length, 12)
        if (!compressed) descriptor.copy(local, 14, 4)
        const central = Buffer.alloc(46)
        central.writeUInt32LE(0x02014b50)
        local.copy(central, 6, 4)
        descriptor.copy(central, 16, 4)
        central.writeUInt32LE(offset, 42)
        const part = Buffer.concat([local, name, data, ...(compressed ? [descriptor] : [])])
        offset += part.length
        body.push(part)
        catalog.push(central, name)
    }
    const directory = Buffer.concat(catalog)
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50)
    end.writeUInt16LE(entries.length, 8)
    end.writeUInt16LE(entries.length, 10)
    end.writeUInt32LE(directory.length, 12)
    end.writeUInt32LE(offset, 16)
    return new File([Buffer.concat([...body, directory, end])], 'ani-rss.backup.4.1.7.zip')
}
const cfg: [string,string] = ['config.v2.json','{"configBackupDay":7,"downloadToolType":"qBittorrent"}']
for (const method of [true, false]) {
    const normal = zip([cfg,['ani.v2.json','[{"id":"a","title":"示例"}]'],['passkeys.json','[]'],
        ['plugins/fixture.jar','package'],['files/测试.png','cover'],['torrents/cache.torrent','seed']], method)
    assert.deepEqual(await checkBackup(normal), {subscriptions:1, passkeys:0, plugins:1,torrents:1})
    await assert.rejects(checkBackup(normal, () => false), /取消/)
    await assert.rejects(checkBackup(new File([normal.slice(0, -1)], 'bad.zip')))
    const bad = new Uint8Array(await normal.arrayBuffer())
    bad[55] ^= 1
    await assert.rejects(checkBackup(new File([bad], 'broken.zip')))
}
assert.deepEqual(await checkBackup(zip([cfg])), {plugins:0, torrents:0})
const library = [{id:'a',title:'同名作品',season:1},{id:'b',title:'同名作品',season:2}]
assert.equal((await checkBackup(zip([cfg,['ani.v2.json',JSON.stringify(library)]]))).subscriptions, 2)
await assert.rejects(checkBackup(zip([cfg,['ani.v2.json',JSON.stringify([...library,{id:'a',title:'另一部'}])]])),
    /第 1 条和第 3 条订阅 ID 重复/)
assert.equal((await checkBackup(zip([cfg,['passkeys.json',
    '[{"credentialId":"example","rpId":"example.test","attestedCredentialData":"test"}]']]))).passkeys, 1)
for (const login of [{username:'', password:'example'}, {username:'user', password:'  '}, null, {}]) {
    await assert.rejects(checkBackup(zip([['config.v2.json',JSON.stringify({configBackupDay: 7, login})]])), /登录/)
}
for (const item of [
    [cfg,['ani.v2.json','[{}]']], [cfg,['passkeys.json','[{}]']],
    [cfg,['ani.v2.json','[{"id":"a","title":" "}]']], [cfg,['passkeys.json','[{"credentialId":"id"}]']],
    [['plugin.json', '{}']], [['webui/package.json','{}']], [cfg, cfg], [cfg, ['ani.v2.json', '{}']],
    [cfg, ['passkeys.json', 'broken']], [cfg, ['files/../other','x']],
    [['config.v2.json','{"configBackupDay":0,"downloadToolType":"qBittorrent"}']],
]) await assert.rejects(checkBackup(zip(item as Array<[string,string]>)))
console.log('✓ 本地检查备份结构、ZIP 内容、CRC、目录、混用插件包、损坏包及选取取消')
