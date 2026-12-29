import assert from 'node:assert/strict'
import {idleRss, normalizeRss, rssObserver} from './rssStatus.ts'

const job = {running: true, total: 8, completed: 2, currentTitle: '演示'}
assert.deepEqual(normalizeRss({...job, completed: 30}), {...job, completed: 8})
assert.deepEqual(normalizeRss({...job, running: false}), idleRss())
assert.equal(normalizeRss({...job, total: -1}).completed, 0)
assert.throws(() => normalizeRss('invalid'))
let scheduled: (() => void) | undefined
let delay = -1, hidden = false, refreshes = 0, calls = 0
let status = idleRss()
let next = async () => idleRss()
const observer = rssObserver({
    read() {calls++; return next()},
    changed(s) {status = s},
    refresh() {refreshes++},
    hidden: () => hidden,
    defer(task, after) {
        assert.equal(scheduled, undefined)
        scheduled = task
        delay = after
        return () => {scheduled = undefined}
    },
})
const flush = () => new Promise(resolve => setImmediate(resolve))
async function tick() {
    assert.ok(scheduled)
    const run = scheduled
    scheduled = undefined
    run()
    await flush()
}
observer.start()
observer.start()
await tick()
assert.equal(calls, 1)
assert.equal(delay, 20000)
observer.submitted()
assert.ok(status.running)
await tick()
assert.equal(refreshes, 0)
await tick()
assert.equal(refreshes, 1)
assert.ok(!status.running)
next = async () => job
await tick()
assert.equal(delay, 1000)
assert.equal(status.completed, 2)
hidden = true
observer.visible()
assert.ok(!scheduled)
hidden = false
observer.visible()
next = async () => idleRss()
await tick()
assert.equal(refreshes, 2)
await tick()
assert.equal(refreshes, 2)
const slow = Promise.withResolvers<typeof job>()
next = () => slow.promise
await tick()
observer.visible()
assert.ok(!scheduled)
observer.stop()
slow.resolve(job)
await flush()
assert.deepEqual(status, idleRss())
assert.ok(!scheduled)
next = async () => {throw {code: 404}}
observer.start()
await tick()
assert.ok(!scheduled)
observer.submitted()
assert.equal(refreshes, 3)
observer.stop()
console.log('✓ RSS 后台暂停、单一请求、短作业、任务收尾、退出及旧服务器回退')
