import assert from 'node:assert/strict'
import {discoverResolver, resolverFilename, resolverId, resolverReleasePage, type ResolverState} from './magnetSetup.ts'
import type {PluginInfo, PluginSource} from './types'

assert.equal(resolverFilename, 'ani-rss-plugin-collection-magnet.jar')
assert.equal(resolverReleasePage('v1.0.1'), 'https://github.com/k2rr/' + resolverId + '/releases/tag/v1.0.1')
for (const tag of [undefined, '', 'latest', 'v0.2.1', '1.2.0', 'v1.03.0', 'v2.0.0-beta', 'v1.1.1?test',
    'v3.5.1#link', '//example.invalid', 'v2.1.3/../x', 'v1.0.1\n']) assert.equal(resolverReleasePage(tag), '')

const ready = [{id: 'CollectionMagnet'}]
const other = [{id: 'Gopeed'}]
const installed = {id: resolverId, filename: resolverFilename, installed: true}
const failure = new Error('服务暂时不可用')
let checks = 0

async function verify(expected: ResolverState, runtime: PluginInfo[] | Error, inventory?: PluginSource | Error,
    interrupt?: 'before' | 'account' | 'runtime' | 'inventory') {
    const ctrl = new AbortController()
    let current = true
    const calls: string[] = []
    if (interrupt === 'before') ctrl.abort()
    const actual = await discoverResolver({
        async runtime(signal) {
            assert.equal(signal, ctrl.signal)
            calls.push('runtime')
            if (interrupt === 'account') current = false
            if (interrupt === 'runtime') ctrl.abort()
            if (runtime instanceof Error) throw runtime
            return runtime
        },
        async inventory(signal) {
            assert.equal(signal, ctrl.signal)
            calls.push('inventory')
            if (interrupt === 'inventory') ctrl.abort()
            if (inventory instanceof Error) throw inventory
            return inventory!
        },
    }, ctrl.signal, () => current)
    assert.deepEqual(calls, interrupt === 'before' ? [] : inventory ? ['runtime', 'inventory'] : ['runtime'])
    assert.equal(actual, expected)
    checks++
}

await verify('ready', ready)
await verify('ready', [...other, ...ready])
await verify('unknown', failure)
await verify('unknown', [{}])
await verify('unknown', [{id: '  '}])
await verify('unloaded', [], failure)
await verify('unloaded', other, {})
await verify('unloaded', [], {plugins: [{}]})
await verify('unloaded', [], {plugins: [{filename: resolverFilename}]})
await verify('missing', other, {plugins: []})
await verify('missing', [], {plugins: [{...installed, installed: false}]})
await verify('missing', [{id: resolverId}], {plugins: [{filename: 'example.jar', name: '合集磁力解析', installed: true}]})
await verify('installed', [], {plugins: [{filename: resolverFilename, installed: true}]})
await verify('installed', [], {plugins: [{id: resolverId, installed: true}]})
await verify('incompatible', other, {plugins: [{...installed, compatible: false}]})
await verify('unknown', ready, undefined, 'before')
await verify('unknown', ready, undefined, 'account')
await verify('unknown', other, undefined, 'runtime')
await verify('unloaded', other, {plugins: [installed]}, 'inventory')
console.log('✓ 磁力安装引导：版本链接限制及', checks, '组运行状态、安装清单与过期响应')
