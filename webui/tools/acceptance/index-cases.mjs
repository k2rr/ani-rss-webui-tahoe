/** 仅对临时索引做新增、升级和冲突回归，不向 GitHub 或服务端发送请求。 */
import { mkdtempSync, mkdirSync, readFileSync, copyFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'

assert(process.argv[2], '需提供已核对的官方索引检出目录')
const web = resolve(import.meta.dirname, '../..')
const index = resolve(process.argv[2])
const store = resolve(web, 'dist-rc/store')
const read = (f) => JSON.parse(readFileSync(f, 'utf8'))
const upstream = read(join(index, 'plugins.json'))
const [entry] = read(join(store, 'plugins.json')).plugins
assert.equal(entry.version, '1.0.0', '这些升级与回退样例针对 1.0.0 设计')
assert.equal(entry.id, 'ani-rss-plugin-webui-tahoe')
assert.equal(entry.filename, entry.id + '.jar')
if (process.argv[3] === '--store') {
  assert.ok(entry.repo && entry.owner && entry.owner !== 'fixture-only', '需要本地正式构建')
} else {
  assert.deepEqual([entry.owner, entry.repo], ['fixture-only', 'ui-test'], '正式构建请显式指定 --store')
}
const root = mkdtempSync(join(tmpdir(), 'apple-ui-index-'))
try {
  mkdirSync(join(root, 'scripts'))
  copyFileSync(join(index, 'scripts/validate.mjs'), join(root, 'scripts/validate.mjs'))
  const existing = { ...entry, version: '0.9.0' }
  const file = join(root, 'plugins.json')
  const cases = [
    ['新条目', []],
    ['同一仓库从 0.9.0 升级至 1.0.0', [existing]],
    ['版本号未变', [entry], /更新版本需递增/],
    ['版本号倒退', [{ ...existing, version: '1.0.1' }], /更新版本需递增/],
    ['其他仓库使用同名附件', [{ ...existing, id: 'another-app', repo: 'other' }], /与现有条目冲突 repo/],
    ['同一仓库的另一插件使用同名附件', [{ ...existing, id: 'another-app' }], /与现有条目冲突 id/],
    ['相同 ID 的附件名改变', [{ ...existing, filename: 'different.jar' }], /与现有条目冲突 filename/],
    ['更换发布者', [{ ...existing, owner: 'other-author' }], /与现有条目冲突 owner/],
    ['更换仓库', [{ ...existing, repo: 'different-repo' }], /与现有条目冲突 repo/],
    ['混入两个来源', [existing, { ...existing, id: 'another-app' }], /重复的发行标识或附件名/],
  ]
  for (const [title, added, expected] of cases) {
    const input = JSON.stringify({ ...upstream, plugins: [...upstream.plugins, ...added] })
    writeFileSync(file, input)
    const run = spawnSync(process.execPath, [join(web, 'tools/check-store-index.mjs'), root, store], {
      cwd: web,
      encoding: 'utf8',
      timeout: 12000,
    })
    assert.ifError(run.error)
    if (expected) {
      assert.notEqual(run.status, 0, title)
      assert.match(run.stderr, expected)
    } else assert.equal(run.status, 0, run.stderr)
    assert.equal(readFileSync(file, 'utf8'), input, '输入索引不应被修改')
    console.log('通过', title, expected ? '已阻止' : '校验成功')
  }
} finally {
  rmSync(root, { recursive: true, force: true })
}
