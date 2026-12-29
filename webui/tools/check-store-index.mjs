/**
 * node tools/check-store-index.mjs ../ani-rss-plugins-sources [dist-rc/store]
 * 仅在临时目录合并，不会写入传入的源码仓库。校验器固定为 cbad0263 的已审版本。
 */
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {APP_ID, APP_FILENAME, APP_NAME} from '../shared/appProfile.ts'

if (!process.argv[2]) throw new Error('请指定官方插件索引的本地路径')
const indexRoot = resolve(process.argv[2])
const builtRoot = resolve(process.argv[3] || 'dist-rc/store')
const validator = resolve(indexRoot, 'scripts/validate.mjs')
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const expected = '4212b449a2b85eddec2bc9a50792acc38f7aa098657d001c25e6c0cfa4b2dfbc'
const source = readFileSync(validator)
assert.equal(sha256(source), expected, '官方校验器已变更，请先复核新版')
const index = JSON.parse(readFileSync(resolve(indexRoot, 'plugins.json'), 'utf8'))
const incoming = JSON.parse(readFileSync(resolve(builtRoot, 'plugins.json'), 'utf8'))
assert.equal(incoming.plugins?.length, 1)
const [item] = incoming.plugins
assert.equal(item.id, APP_ID)
assert.equal(item.filename, APP_FILENAME)
assert.equal(item.name, APP_NAME)
assert.ok(item.owner && item.repo && item.homepage === 'https://github.com/' + item.owner + '/' + item.repo)
assert.deepEqual(JSON.parse(readFileSync(resolve(builtRoot, 'plugins-manifest.json'), 'utf8')), [item])
const existing = index.plugins.filter(p => p.id === item.id || p.filename === item.filename)
if (existing.length) {
    assert.equal(existing.length, 1, '重复的发行标识或附件名')
    const [prev] = existing
    for (const key of ['owner','repo','id','filename','type']) assert.equal(prev[key], item[key], '与现有条目冲突 ' + key)
    assert.ok(/^\d+\.\d+\.\d+$/.test(prev.version), '原版本需要人工核对')
    const versions = [prev.version,item.version].map(v => v.split('.').map(Number))
    const diff = versions[1].map((n,i) => n - versions[0][i]).find(n => n !== 0)
    assert.ok(diff > 0, '更新版本需递增')
}
const cwd = mkdtempSync(resolve(tmpdir(),'appui-index-'))
try {
    mkdirSync(resolve(cwd,'scripts'))
    writeFileSync(resolve(cwd, 'scripts/validate.mjs'), source)
    const target = resolve(cwd, 'plugins.json')
    copyFileSync(resolve(indexRoot,'plugins.json'),target)
    function run() { execFileSync(process.execPath,['scripts/validate.mjs'], {cwd, stdio:'inherit'}) }
    run()
    if (existing.length) index.plugins[index.plugins.indexOf(existing[0])] = item
    else index.plugins.push(item)
    writeFileSync(target,JSON.stringify(index,null,2))
    run()
    console.log('✓ 仅本机校验。提交前仍需核验真实 Release 标签与同名附件。')
} finally {
    rmSync(cwd,{recursive:true,force:true})
}
