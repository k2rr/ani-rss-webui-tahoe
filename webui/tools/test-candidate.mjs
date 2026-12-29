import {execFileSync} from 'node:child_process'
import {readdirSync} from 'node:fs'
import {resolve} from 'node:path'

// 每组测试都有独立的浏览器存储和 fetch 模拟，放在单独的进程运行。
const cwd = resolve(import.meta.dirname, '..')
const baseTests = new Set(['apple', 'device', 'externalPlayers', 'github', 'http', 'logs', 'markdown'])
const suites = readdirSync(resolve(cwd, 'shared')).filter(name => name.endsWith('.test.ts') &&
    !baseTests.has(name.slice(0, -'.test.ts'.length))).sort()
if (!suites.length) throw new Error('未找到候选版测试')
for (const suite of suites) {
    execFileSync(process.execPath, ['--experimental-strip-types', 'shared/' + suite], {cwd, stdio:'inherit'})
}
console.log('✓ 候选版测试通过，共', suites.length, '组')
