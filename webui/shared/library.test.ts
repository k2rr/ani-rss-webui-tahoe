import assert from 'node:assert/strict'
import {resolveObjectURL} from 'node:buffer'
import {broadcastWeek} from '../src/presets/apple/libraryCalendar.ts'
import {coverSources} from '../src/presets/apple/coverSources.ts'

// 4.1.7 从服务器今天倒排，演示版从今天顺排。页眉日期取设备日期，隔天与跨时区也要对齐。
const week = '日一二三四五六'
for (const direction of [-1, 1]) {
    for (let serverDay = 0; serverDay < 7; serverDay++) {
        const groups = Array.from({length: 7}, (_, index) => {
            const day = (serverDay + direction * index + 7) % 7
            const name = week[day]
            return {
                weekLabel: direction < 0 ? '星期' + name : '周' + name + (index === 0 ? '（今天）' : ''),
                items: [{id: name, enable: true}, {id: '停用', enable: false}],
            }
        })
        for (let deviceDay = 0; deviceDay < 7; deviceDay++) {
            const days = broadcastWeek(groups, deviceDay)
            assert.equal(days.length, 7)
            for (let n = 0; n < days.length; n++) {
                const name = week[(deviceDay + n) % 7]
                assert.equal(days[n].day, n ? '周' + name : '今天')
                assert.deepEqual(days[n].items.map(a => a.id), [name])
            }
        }
    }
}
assert.deepEqual(broadcastWeek([], 0)[0], {day: '今天', items: []})

// 使用内存 Blob，模拟同一路径的多处引用、重抓、旧请求晚到、切换用户和最后一处引用卸载。
const requests: {signal: AbortSignal; ready: (data: Blob) => void; fail: () => void}[] = []
const files = coverSources((filename, signal) => new Promise<Blob>((resolve, reject) => {
    assert.equal(filename, 'cover.png')
    requests.push({signal, ready: resolve, fail: () => reject(new Error('offline'))})
}))
const art = files.acquire('cover.png', 'a')
const thumb = files.acquire('cover.png', 'a')
assert.equal(requests.length, 1)
requests[0].ready(new Blob(['1']))
await Promise.resolve()
const first = art.source.value!
assert.ok(first)
assert.equal(thumb.source.value, first)
assert.equal(await resolveObjectURL(first)?.text(), '1')
art.release()
assert.ok(resolveObjectURL(first))
files.invalidate('cover.png')
assert.equal(resolveObjectURL(first), undefined)
assert.equal(thumb.source.value, undefined)
files.invalidate('cover.png')
assert.ok(requests[1].signal.aborted)
requests[2].ready(new Blob(['2']))
await Promise.resolve()
requests[1].ready(new Blob(['3']))
await Promise.resolve()
const refreshed = thumb.source.value!
assert.equal(await resolveObjectURL(refreshed)?.text(), '2')

const next = files.acquire('cover.png', 'b')
assert.equal(resolveObjectURL(refreshed), undefined)
thumb.release()
assert.ok(!requests[3].signal.aborted)
requests[3].fail()
await Promise.resolve()
assert.equal(next.source.value, null)
files.invalidate('cover.png')
next.release()
assert.ok(requests[4].signal.aborted)
requests[4].ready(new Blob(['4']))
await Promise.resolve()
assert.equal(next.source.value, undefined)
files.invalidate('cover.png')
assert.equal(requests.length, 5)
console.log('Apple 订阅库 · 98 组日历场景与封面生命周期检查通过')
