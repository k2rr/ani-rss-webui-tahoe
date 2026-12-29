<script setup lang="ts">
import {computed, nextTick, onActivated, onDeactivated, ref, watch} from 'vue'
import {logTime, logTimeFull} from '@shared/logs'
import {logArchive, useLogsStore} from '@/stores/logs'
import {useUiStore} from '@/stores/ui'
import {saveBlob} from '@/composables/saveBlob'
import {useReturnFocus} from '@/composables/useReturnFocus'
import AppleActivity from '@/presets/apple/ActivityView.vue'

const ActivityView = __PRESET__ === 'apple' ? AppleActivity : null
const demo = __DEMO__
const logs = useLogsStore()
const ui = useUiStore()
const follow = ref(true)
const manual = ref(false)
const box = ref<HTMLElement | null>(null)
let active = false
let savedTop = 0
let observer: ResizeObserver | undefined

function position(top?: number) {
  const el = box.value
  if (!active || !el) return
  el.scrollTop = top ?? el.scrollHeight
  savedTop = el.scrollTop
}

function onScroll() {
  const el = box.value
  if (!active || !el || Math.abs(el.scrollTop - savedTop) < 1) return
  savedTop = el.scrollTop
  follow.value = el.scrollHeight - savedTop - el.clientHeight < 40
}

watch(follow, enabled => { if (enabled) position() }, {flush: 'post'})

// 512 条满队列会从头移除旧记录。暂停跟随时定位当前首个可见行，
// 用它距视口的偏移还原阅读位置，不假定每条日志（含堆栈）等高。
function firstVisible(el: HTMLElement) {
  const rows = el.querySelectorAll<HTMLElement>('.log-line')
  const top = el.scrollTop + (el.querySelector<HTMLElement>('.headings')?.offsetHeight ?? 0)
  let start = 0, end = rows.length
  while (start < end) {
    const mid = (start + end) >> 1
    if (rows[mid].offsetTop + rows[mid].offsetHeight <= top) start = mid + 1
    else end = mid
  }
  const row = rows[start]
  return row && {row, offset: row.offsetTop - el.scrollTop}
}

watch(() => logs.filtered, async () => {
  const el = box.value
  if (!active || !el) return
  const anchor = !follow.value && firstVisible(el)
  await nextTick()
  if (follow.value) position()
  else if (anchor) position(el.contains(anchor.row) ? anchor.row.offsetTop - anchor.offset : 0)
})

onActivated(() => {
  active = true
  logs.startPolling(5000)
  // KeepAlive 把页面移出文档时，浏览器可能把容器的 scrollTop 重置为 0。
  position(follow.value ? undefined : savedTop)
  if (box.value) {
    observer = new ResizeObserver(() => { if (follow.value) position() })
    observer.observe(box.value)
  }
})
onDeactivated(() => {
  active = false
  observer?.disconnect()
  logs.stopPolling()
  confirm.value = false
  operation++
  submitting.value = manual.value = false
})

function refresh() {
  if (manual.value || logs.clearing) return
  manual.value = true
  void logs.reload()
}
watch(() => logs.loading, busy => { if (!busy) manual.value = false }, {flush: 'sync'})

const confirm = ref(false)
const action = ref<'clear' | 'download'>('clear')
const submitting = ref(false)
const failure = ref('')
let operation = 0
useReturnFocus(() => confirm.value)

function ask(mode: 'clear' | 'download') {
  if (logs.clearing || submitting.value || confirm.value) return
  action.value = mode
  failure.value = ''
  confirm.value = true
}

async function submit() {
  if (demo || !confirm.value || submitting.value || logs.clearing) return
  const current = ++operation
  failure.value = ''
  submitting.value = true
  try {
    if (action.value === 'clear') {
      const done = await logs.clear()
      if (!done || current !== operation) return
      ui.success('服务当前的日志列表已清空')
    } else {
      const archive = await logArchive()
      if (current !== operation || !confirm.value) return
      saveBlob(archive, 'logs.zip')
    }
    confirm.value = false
  } catch {
    if (current !== operation) return
    failure.value = action.value === 'clear'
      ? '未能确认清空结果。可取消并刷新列表，核对后再试。'
      : '未能下载日志压缩包。请检查服务连接后重试。'
  } finally {
    if (current === operation) submitting.value = false
  }
}

/** 类名太长，下拉里只显示最后一段（org.x.y.AniService → AniService） */
const short = (n: string) => n.slice(n.lastIndexOf('.') + 1)
const loggerItems = computed(() => logs.allLoggers.map(n => ({title: short(n), subtitle: n, value: n})))

function levelColor(l?: string) {
  switch ((l || '').toUpperCase()) {
    case 'ERROR':
      return 'error'
    case 'WARN':
      return 'warning'
    case 'INFO':
      return 'info'
    default:
      return undefined
  }
}
</script>

<template>
  <div :class="ActivityView ? 'activity-page' : 'pa-4 d-flex flex-column logs-page'">
    <ActivityView v-if="ActivityView" :follow="follow" :short="short" :refreshing="manual" @ready="box = $event"
                  @scroll="onScroll" @refresh="refresh" @toggle-follow="follow = !follow" @action="ask"/>
    <div v-else class="d-flex align-center flex-wrap ga-2 mb-3">
      <v-text-field v-model="logs.keyword" class="flex-grow-1 log-search" clearable density="compact" hide-details
                    placeholder="过滤日志内容" prepend-inner-icon="mdi-magnify" style="min-width: 176px; max-width: 320px"/>
      <!-- 级别和类名都能多选：查一次问题通常要「WARN + ERROR」一起看，
           或者只盯住某个类。单选筛不出这两种最常用的组合。 -->
      <v-select v-model="logs.level" :items="logs.levels" chips closable-chips density="compact" hide-details
                multiple placeholder="全部级别" style="min-width: 128px; max-width: 200px"/>
      <v-select v-model="logs.loggerNames" :items="loggerItems" density="compact" hide-details
                item-props multiple placeholder="全部类名" style="min-width: 128px; max-width: 220px">
        <template #selection="{item, index}">
          <span v-if="index === 0" class="text-caption">{{ short(item.value) }}</span>
          <span v-else-if="index === 1" class="text-caption text-medium-emphasis ml-1">
            +{{ logs.loggerNames.length - 1 }}
          </span>
        </template>
      </v-select>
      <v-chip variant="tonal">{{ logs.filtered.length }} 条</v-chip>
      <v-chip :color="follow ? 'primary' : undefined" size="small" variant="tonal"
              @click="follow = !follow">
        {{ follow ? '跟随最新' : '已暂停跟随' }}
      </v-chip>
      <v-spacer/>
      <v-btn :loading="manual" icon="mdi-refresh" title="立刻刷新" aria-label="立刻刷新" variant="text" @click="refresh"/>
      <v-btn prepend-icon="mdi-download" variant="tonal" @click="ask('download')">下载</v-btn>
      <v-btn color="error" prepend-icon="mdi-delete-sweep-outline" variant="tonal" @click="ask('clear')">
        清空
      </v-btn>
    </div>

    <v-alert v-if="!ActivityView && logs.error" class="mb-2" density="compact" type="error" variant="tonal">
      {{ logs.error }}{{ logs.items.length ? '当前显示上次读取的日志。' : '' }}
    </v-alert>
    <v-card v-if="!ActivityView" class="flex-grow-1 overflow-hidden" variant="flat">
      <div ref="box" class="log-box" tabindex="0" role="region" aria-label="日志内容" @scroll="onScroll">
        <div v-for="l in logs.filtered" :key="l.rowKey"
             :class="`log-line--${(l.level || 'info').toLowerCase()}`" class="log-line">
          <!-- 时间自己占一列。3.2.28 以前它藏在 message 里跟着正文一起显示，
               新版本拆出来成了 ts —— 不单独摆一列的话，升级完时间就整个没了。
               认不出时间的行留空，那一列宽度是定的，正文左边缘不会跟着错位。 -->
          <span class="log-time flex-shrink-0" :title="logTimeFull(l.ts)">{{ logTime(l.ts) }}</span>
          <v-chip :color="levelColor(l.level)" class="log-level-chip mr-2 flex-shrink-0" label size="x-small"
                  variant="tonal">
            {{ l.level }}
          </v-chip>
          <span v-if="l.loggerName" class="log-logger flex-shrink-0" :title="l.loggerName">
            {{ short(l.loggerName) }}
          </span>
          <span class="log-msg">{{ l.message }}</span>
        </div>
        <div v-if="!logs.filtered.length && !logs.error" role="status" class="pa-6 text-center text-medium-emphasis">
          {{ !logs.loaded ? '正在读取日志…' : logs.items.length ? '没有匹配的日志' : '暂无日志' }}
        </div>
      </div>
    </v-card>

    <v-dialog v-model="confirm" :persistent="submitting" max-width="420" scrollable
              aria-labelledby="log-action-title" aria-describedby="log-action-description">
      <v-card>
        <v-card-title id="log-action-title">{{ action === 'clear' ? '清空日志' : '下载日志' }}</v-card-title>
        <v-card-text>
          <p id="log-action-description">
            <template v-if="action === 'clear'">清空服务当前列表中所有级别和来源的日志，包括筛选隐藏的记录。磁盘上的日志文件会保留。</template>
            <template v-else>下载磁盘上的全部日志文件，当前筛选不会限制范围。日志可能包含私人订阅地址、访问凭据和文件路径，分享前请检查。</template>
          </p>
          <p v-if="demo" class="mt-3 text-medium-emphasis">演示模式不提供服务器日志的下载或清空操作。</p>
          <p v-if="failure" class="mt-3 text-error" role="alert">{{ failure }}</p>
        </v-card-text>
        <v-card-actions>
          <v-spacer/>
          <v-btn :disabled="submitting" variant="text" @click="confirm = false">{{ demo ? '关闭' : '取消' }}</v-btn>
          <v-btn v-if="!demo" :color="action === 'clear' ? 'error' : 'primary'" variant="flat"
                 :disabled="submitting" :loading="submitting" @click="submit">
            {{ action === 'clear' ? '清空' : '下载 ZIP' }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<style scoped>
/*
 * 让日志区域自己占满视口剩余高度，内部滚动，页面本身不滚。
 * 高度按 Vuetify 实际算出来的布局边距扣，别写死 64 —— 各款顶栏不一样高。
 * 外壳自己额外占掉的（悬浮岛、底部导航垫片）写在 --ani-page-*，Vuetify 算不到。
 * dvh 是为了地址栏收起时不把底部顶出屏幕。
 */
.logs-page {
    height: calc(100vh - var(--v-layout-top, 0px) - var(--v-layout-bottom, 0px)
    - var(--ani-page-top, 0px) - var(--ani-page-bottom, 0px));
    height: calc(100dvh - var(--v-layout-top, 0px) - var(--v-layout-bottom, 0px)
    - var(--ani-page-top, 0px) - var(--ani-page-bottom, 0px));
}

/* 同 SettingsView：能滚的那一段必须允许缩到 0，否则日志一多就把上面的筛选栏压扁 */
.logs-page > .v-card {
    flex: 1 1 0;
    min-height: 0;
}

.logs-page > :not(.v-card) {
    flex: 0 0 auto;
}

/*
 * 窄屏上筛选栏那一行让搜索框独占一整行。
 *
 * 不让的话四个控件挤一行：搜索框只剩 71px（占位文字要 97），
 * 两个下拉各 82px（「全部级别」要 65，扣掉箭头只剩 40）——
 * 三个控件里的字全被截断，看着像三个坏掉的框。
 * 两个下拉给了 min-width：宁可换行，也不要挤到看不出是什么。
 */
@media (max-width: 599.98px) {
    .logs-page .log-search {
        flex: 1 1 100%;
        max-width: none;
    }
}

.log-box {
    position: relative;
    overflow-anchor: none;
    height: 100%;
    overflow-y: auto;
    padding: 8px 12px;
    /*
     * 等宽字体走主题变量，别在这儿写死。
     *
     * base.css 里本来就有一条 `html[data-ani-theme] .log-box { font-family: var(--ani-font-mono) }`，
     * 但这条是 scoped 的（带 data-v 属性，权重 0,2,0），压过那边的 0,1,1 ——
     * 结果是十一款皮肤给的 fontMono 一个都没生效，日志框永远是浏览器默认的等宽字。
     * 直接在这里读变量最省事，缺省值还是原来那串。
     */
    font-family: var(--ani-font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
    font-size: .8125rem;
    line-height: 1.6;
}

.log-line {
    display: flex;
    align-items: flex-start;
    padding: 3px 6px;
    border-radius: 6px;
    border-left: 3px solid transparent;
    transition: background-color .14s ease;
}

.log-line:hover {
    background: rgba(var(--v-theme-on-surface), .05);
}

.log-line--info {
    border-left-color: rgba(var(--v-theme-info), .45);
}

.log-line--warn {
    border-left-color: rgb(var(--v-theme-warning));
}

.log-line--error {
    border-left-color: rgb(var(--v-theme-error));
}

.log-level-chip {
    min-width: 52px;
    justify-content: center;
}

/* 时间和类名一个待遇：压暗当次要信息，定宽（HH:mm:ss 正好 8ch）让各行对齐。
   老后端上认不出时间的行这一列是空的，宽度照占，正文不会跟着往左窜 */
.log-time {
    width: 8ch;
    margin-right: 8px;
    opacity: .55;
}

/* 类名放在级别和正文之间，压暗当次要信息；定宽让多行的正文左边缘对齐 */
.log-logger {
    width: 13ch;
    margin-right: 8px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    opacity: .55;
}

/* 长路径和堆栈要能换行，否则整行横向溢出 */
.log-msg {
    white-space: pre-wrap;
    word-break: break-word;
}
</style>
