import type {Ani, ListAniWeekAni} from '@shared/types'
import {releaseMonth} from '../../../shared/subscription.ts'

export interface FollowingMonth {
  key: string
  label: string
  count: number
  cover?: string
}

// 用月序号而非毫秒跨年，避免月末进位和 ISO 时间在本地跨日。
export function calendarMonth(date: Date): number {
  return date.getFullYear() * 12 + date.getMonth()
}

export function monthLabel(key: string): string {
  return /^(\d{4})-(0[1-9]|1[0-2])$/.test(key)
    ? key.slice(0, 4) + '年' + Number(key.slice(5)) + '月'
    : key
}

export function followingMonths(
  subscriptions: readonly Ani[], current: number, previous: readonly FollowingMonth[] = [],
  random: () => number = Math.random,
): FollowingMonth[] {
  const buckets = new Map<string, {count: number; covers: string[]}>()
  for (const item of subscriptions) {
    if (!item.enable) continue
    const key = releaseMonth(item.releaseDate)
    if (!key) continue
    const age = current - (Number(key.slice(0, 4)) * 12 + Number(key.slice(5)) - 1)
    if (age < 0 || age >= 12) continue
    let bucket = buckets.get(key)
    if (!bucket) {
      bucket = {count: 0, covers: []}
      buckets.set(key, bucket)
    }
    bucket.count++
    if (item.cover?.trim()) bucket.covers.push(item.cover)
  }
  // 在本次使用期间保留随机的封面。订阅移出该月、被停用或失去封面才重选。
  return [...buckets.keys()].sort().reverse().map(key => {
    const {count, covers} = buckets.get(key)!
    const old = previous.find(group => group.key === key)?.cover
    const cover = old && covers.includes(old) ? old : covers.length ? covers[Math.floor(random() * covers.length)] : undefined
    return {key, label: monthLabel(key), count, cover}
  })
}

// 4.1.7 把服务端的今天排在最前，后面是昨天、前天。日历按页眉所示的设备日期向前看七天。
export function broadcastWeek(groups: ListAniWeekAni[], today: number) {
  const weekdays = '日一二三四五六'
  const days = new Map(groups.map((group, index) => {
    const label = group.weekLabel?.match(/(?:星期|周)([日天一二三四五六])/)?.[1]
    const day = label ? weekdays.indexOf(label.replace('天', '日')) : (today + index) % 7
    return [day, (group.items || []).filter(a => a.enable)]
  }))
  return Array.from({length: 7}, (_, i) => {
    const day = (today + i) % 7
    return {day: i ? '周' + weekdays[day] : '今天', items: days.get(day) || []}
  })
}
