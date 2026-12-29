<script setup lang="ts">
import Segments from './Segments.vue'
import {computed, nextTick, ref, useId, watch} from 'vue'
import {canResolveMikan, subjectAddress, subscriptionIssue, type FormIssue} from '@shared/subscription'
import type {Ani} from '@shared/types'
import StringListField from '@/components/common/StringListField.vue'
import DisclosureGroup from './DisclosureGroup.vue'
import Reveal from './Reveal.vue'
import FormSwitch from './FormSwitch.vue'
import SymbolIcon from './Symbol.vue'
import LibraryMenu from './LibraryMenu.vue'

type Source = 'mikan' | 'anibt' | 'garden'
const props = defineProps<{
  isNew?: boolean
  busy: string
  sources: {id: Source; name: string}[]
  standbyOff: boolean
  tmdbUrl: string
}>()
const form = defineModel<Ani>({required: true})
const groupId = defineModel<string>('groupId', {required: true})
const move = defineModel<boolean>('move', {required: true})

const emit = defineEmits<{
  browse: [source: Source, target: 'main' | 'standby']
  addStandby: []
  moveStandby: [index: number, delta: -1 | 1]
  bgmTitle: []
  tmdbName: []
  tmdbId: []
  groups: []
  defaultPath: []
}>()

const id = useId()
const sourceSection = ref<InstanceType<typeof DisclosureGroup>>()
const metadataSection = ref<InstanceType<typeof DisclosureGroup>>()
const attempted = ref(false)
const directIssue = ref<FormIssue>()
watch(form, () => { directIssue.value = undefined }, {deep: true})
const error = computed(() => directIssue.value || (attempted.value ? subscriptionIssue(form.value) : undefined))
const sourceError = computed(() => !!error.value && ['url', 'standby', 'standbyOffset'].includes(error.value.field))
const metadataError = computed(() => !!error.value &&
    ['releaseDate', 'bgm', 'offset', 'customEpisodeStr', 'customEpisodeGroupIndex'].includes(error.value.field))

function focusField(key: string) {
  const field = document.getElementById(id + '-' + key)
  if (!field || field.closest('[inert]')) return
  field.focus({preventScroll: true})
  const viewport = field.closest('.apl-editor-scroll')
  if (!viewport) return
  const outer = viewport.getBoundingClientRect(), inner = field.getBoundingClientRect()
  if (inner.top >= outer.top + 36 && inner.bottom <= outer.bottom - 56) return
  viewport.scrollTo({
    top: viewport.scrollTop + inner.top - outer.top - Math.max(12, (viewport.clientHeight - inner.height) / 2),
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  })
}

function focusIssue(issue: FormIssue) {
  attempted.value = true
  directIssue.value = issue
  const focus = () => focusField(issue.field + (issue.index == null ? '' : '-' + issue.index))
  if (sourceError.value) sourceSection.value?.show(focus)
  else if (metadataError.value) metadataSection.value?.show(focus)
  else void nextTick(focus)
}

function addStandby() {
  const index = form.value.standbyRssList?.length ?? 0
  emit('addStandby')
  void nextTick(() => focusField('standby-' + index))
}

function reorder(index: number, delta: -1 | 1) {
  emit('moveStandby', index, delta)
  const target = index + delta
  const next = target + delta
  const limit = form.value.standbyRssList?.length ?? 0
  const direction = next < 0 || next >= limit ? -delta : delta
  void nextTick(() => focusField('move-' + target + '-' + direction))
}

function removeStandby(index: number) {
  const rows = form.value.standbyRssList
  if (!rows) return
  rows.splice(index, 1)
  void nextTick(() => focusField(rows.length ? 'standby-' + Math.min(index, rows.length - 1) : 'add-source'))
}
defineExpose({focusIssue, focusField})
const titleActions = () => [
  {title: '使用 Bangumi 标题', icon: 'bookmark', run: () => emit('bgmTitle')},
  {title: '使用 TMDB 标题', icon: 'film', run: () => { form.value.title = form.value.themoviedbName },
    disabled: !form.value.themoviedbName || form.value.title === form.value.themoviedbName},
]
const sourceActions = (target: 'main' | 'standby') => props.sources.map(src => ({
  title: src.name, icon: 'globe', run: () => emit('browse', src.id, target),
}))

// 摘要只显示主机名和规则数，不在折叠行暴露 RSS 参数、令牌或本地路径。
const sourceLabel = computed(() => {
  if (error.value?.field === 'url') return '检查主 RSS'
  if (error.value?.field === 'standby' || error.value?.field === 'standbyOffset') return '检查备用源 ' + ((error.value.index ?? 0) + 1)
  const a = form.value
  let host = ''
  try { host = new URL(a.url || '').hostname } catch { /* 允许手动填写 */ }
  const count = a.standbyRssList?.length ?? 0
  return [
    a.url ? (a.subgroup || host || '已填写') : '未填写主 RSS',
    count ? count + ' 个备用' + (props.standbyOff ? '（已停用）' : '') : '',
  ].filter(Boolean).join(' · ')
})
const filters = computed(() => {
  const a = form.value
  return [
    a.match?.length && a.match.length + ' 条匹配',
    a.exclude?.length && a.exclude.length + ' 条排除',
    a.globalExclude && '全局排除',
    a.customPriorityKeywordsEnable && '优先保留',
  ].filter(Boolean).join(' · ') || '未设规则'
})
const metadata = computed(() => {
  if (error.value?.field === 'releaseDate') return '检查放送日期'
  if (error.value?.field === 'offset') return '检查集数偏移'
  if (error.value?.field === 'bgm') return '检查条目地址'
  const a = form.value
  return [
    !a.ova && a.offset && '偏移 ' + (a.offset > 0 ? '+' : '') + a.offset,
    a.customEpisode && '自定义集数',
    groupId.value && '剧集组',
    a.themoviedbName || (a.bgmUrl && 'Bangumi'),
  ].filter(Boolean).join(' · ') || 'Bangumi 与 TMDB'
})
const files = computed(() => {
  const a = form.value
  return [
    move.value && '保存时移动文件', a.customDownloadPath && '下载位置',
    a.customUploadEnable && '上传', a.customCompleted && '迁移',
    a.customRenameTemplateEnable && '重命名', a.customTagsEnable && '标签',
  ].filter(Boolean).join(' · ') || '使用全局设置'
})
const options = [
  {key: 'downloadNew', title: '只下载最新集'},
  {key: 'omit', title: '遗漏检测', help: '发现疑似缺集时提醒'},
  {key: 'upload', title: '自动上传', help: '下载完成后上传到网盘'},
  {key: 'completed', title: '完结迁移', help: '完结后移至归档目录'},
  {key: 'procrastinating', title: '摸鱼检测', help: '字幕组长期未更新时提醒'},
  {key: 'message', title: '通知'},
] as const
const active = computed(() => options.filter(o => form.value[o.key]).map(o => o.title))
const regexDoc = {text: '正则语法', href: 'https://www.runoob.com/regexp/regexp-syntax.html'}
</script>

<template>
  <div class="editor">
    <section class="surface basics" aria-label="订阅信息">
      <div class="field">
        <div class="label-line">
          <label :for="id + '-title'">标题</label>
          <LibraryMenu v-slot="{trigger}" :actions="titleActions">
            <button v-bind="trigger" type="button" :disabled="!!busy" class="link">
              {{ busy === 'bgm' ? '获取中…' : '选用标题' }}<SymbolIcon name="chevron-down" :size="14"/>
            </button>
          </LibraryMenu>
        </div>
        <div class="growing-title" :data-value="form.title">
          <textarea :id="id + '-title'" v-model="form.title" rows="1" required placeholder="番剧名称"
                    :aria-invalid="!form.title?.trim() || error?.field === 'title'"
                    :aria-describedby="!form.title?.trim() || error?.field === 'title' ? id + '-error' : undefined"
                    @keydown.enter="!$event.isComposing && $event.preventDefault()"/>
        </div>
        <small v-if="!form.title?.trim() || error?.field === 'title'" :id="id + '-error'" role="alert" class="attention">
          {{ error?.field === 'title' ? error.message : '请填写订阅标题' }}
        </small>
      </div>
      <div class="episode-row">
        <div class="field kind">
          <span>类型</span>
          <Segments role="group" aria-label="类型">
            <button type="button" :aria-pressed="!form.ova" @click="form.ova = false">剧集</button>
            <button type="button" :aria-pressed="!!form.ova" @click="form.ova = true">剧场版</button>
          </Segments>
        </div>
        <label v-if="!form.ova || error?.field === 'season'" class="field">季数
          <input :id="id + '-season'" v-model.number="form.season" type="number" inputmode="numeric" min="0" placeholder="未设"
                 :aria-invalid="error?.field === 'season'" :aria-describedby="error?.field === 'season' ? id + '-season-error' : undefined"/>
          <small v-if="error?.field === 'season'" :id="id + '-season-error'" role="alert" class="attention">{{ error.message }}</small>
        </label>
        <label class="field">总集数
          <input :id="id + '-totalEpisodeNumber'" v-model.number="form.totalEpisodeNumber" type="number" inputmode="numeric"
                 min="0" placeholder="未知填 0" :aria-invalid="error?.field === 'totalEpisodeNumber'"
                 :aria-describedby="error?.field === 'totalEpisodeNumber' ? id + '-total-error' : undefined"/>
          <small v-if="error?.field === 'totalEpisodeNumber'" :id="id + '-total-error'" role="alert" class="attention">{{ error.message }}</small>
        </label>
      </div>
      <FormSwitch v-model="form.enable" label="启用订阅"/>
    </section>

    <section class="surface groups" aria-label="订阅选项">
      <DisclosureGroup ref="sourceSection" title="字幕组与 RSS" icon="link" :summary="sourceLabel"
                       :attention="!form.url || sourceError" :initial="!form.url">
        <div class="field">
          <div class="label-line">
            <label :for="id + '-fansub'">字幕组</label>
            <LibraryMenu v-slot="{trigger}" :actions="() => sourceActions('main')">
              <button v-bind="trigger" :id="id + '-change-source'" type="button" class="link" :disabled="!!busy">
                更换字幕组<SymbolIcon name="chevron-down" :size="14"/>
              </button>
            </LibraryMenu>
          </div>
          <input :id="id + '-fansub'" v-model="form.subgroup" placeholder="未知字幕组"/>
        </div>
        <label class="field">主 RSS
          <textarea :id="id + '-url'" v-model="form.url" rows="2" placeholder="RSS 地址" inputmode="url"
                    :aria-invalid="error?.field === 'url'" :aria-describedby="error?.field === 'url' ? id + '-rss-error' : undefined"
                    required spellcheck="false" autocapitalize="off" autocorrect="off"/>
          <small v-if="error?.field === 'url'" class="attention" :id="id + '-rss-error'" role="alert">{{ error.message }}</small>
        </label>
        <div class="subsection">
          <div class="label-line">
            <h3>备用 RSS</h3>
            <LibraryMenu v-slot="{trigger}" :actions="() => [
              {title: '手动填写', icon: 'edit', run: addStandby},
              ...sourceActions('standby'),
            ]">
              <button v-bind="trigger" :id="id + '-add-source'" type="button" class="link" :disabled="!!busy">
                <SymbolIcon name="plus" :size="17"/>添加备用源
              </button>
            </LibraryMenu>
          </div>
          <small v-if="standbyOff">全局备用 RSS 已关闭。在设置中启用后，备用源才会生效。</small>
          <small v-else>依次读取主来源和备用源，再去除重复项。</small>
          <section v-for="(source, i) in form.standbyRssList" :key="i" class="standby"
                   :aria-label="'备用源 ' + (i + 1)">
            <div class="label-line">
              <h4>备用源 {{ i + 1 }}</h4>
              <div class="reorder">
                <button type="button" :id="id + '-move-' + i + '--1'" :aria-label="'上移备用源 ' + (i + 1)"
                        title="上移" :disabled="i === 0" @click="reorder(i, -1)">
                  <SymbolIcon name="arrow-up" :size="18"/>
                </button>
                <button type="button" :id="id + '-move-' + i + '-1'" :aria-label="'下移备用源 ' + (i + 1)" title="下移"
                        :disabled="i + 1 === form.standbyRssList?.length" @click="reorder(i, 1)"><SymbolIcon name="arrow-down" :size="18"/></button>
                <button type="button" :aria-label="'删除备用源 ' + (i + 1)" title="删除备用源" class="attention"
                        @click="removeStandby(i)"><SymbolIcon name="trash" :size="18"/></button>
              </div>
            </div>
            <div class="pair">
              <label class="field">名称<input v-model="source.label" placeholder="未知字幕组"/></label>
              <label class="field">集数偏移
                <input :id="id + '-standbyOffset-' + i" v-model.number="source.offset" type="number" placeholder="0"
                       :aria-invalid="error?.field === 'standbyOffset' && error.index === i"
                       :aria-describedby="error?.field === 'standbyOffset' && error.index === i ? id + '-offset-error' : undefined"/>
                <small v-if="error?.field === 'standbyOffset' && error.index === i" :id="id + '-offset-error'"
                       role="alert" class="attention">{{ error.message }}</small>
              </label>
            </div>
            <label class="field">备用 RSS 地址
              <textarea :id="id + '-standby-' + i" v-model="source.url" rows="2" inputmode="url" spellcheck="false"
                        :aria-invalid="error?.field === 'standby' && error.index === i" :aria-describedby="error?.field === 'standby' && error.index === i ? id + '-standby-error' : undefined"
                        autocapitalize="off"/>
              <small v-if="error?.field === 'standby' && error.index === i" class="attention" :id="id + '-standby-error'" role="alert">{{ error.message }}</small>
            </label>
          </section>
        </div>
      </DisclosureGroup>

      <DisclosureGroup title="匹配与排除" icon="funnel" :summary="filters">
        <StringListField external-label v-model="form.match" :doc="regexDoc" label="匹配"/>
        <StringListField external-label v-model="form.exclude" :doc="regexDoc" import-key="exclude" label="排除"/>
        <div class="switches">
          <FormSwitch v-model="form.globalExclude" label="全局排除"/>
          <FormSwitch v-model="form.customPriorityKeywordsEnable" label="自定义优先保留关键词"/>
          <Reveal :show="form.customPriorityKeywordsEnable">
            <div class="dependent">
              <StringListField external-label v-model="form.customPriorityKeywords" label="关键词" import-key="priorityKeywords"
                               hint="种子有多个文件时，排在前面的关键词优先匹配。"/>
            </div>
          </Reveal>
        </div>
      </DisclosureGroup>

      <DisclosureGroup ref="metadataSection" title="条目与集数" icon="film" :summary="metadata"
                       :attention="metadataError">
        <div class="pair">
          <label class="field">放送日期
            <input :id="id + '-releaseDate'" v-model="form.releaseDate" placeholder="YYYY-MM-DD" required
                   :aria-invalid="error?.field === 'releaseDate'"
                   :aria-describedby="error?.field === 'releaseDate' ? id + '-date-error' : undefined"/>
            <small v-if="error?.field === 'releaseDate'" class="attention" :id="id + '-date-error'" role="alert">{{ error.message }}</small>
          </label>
          <label v-if="!form.ova || error?.field === 'offset'" class="field">集数偏移
            <input :id="id + '-offset'" v-model.number="form.offset" type="number" placeholder="0"
                   :aria-invalid="error?.field === 'offset'" :aria-describedby="error?.field === 'offset' ? id + '-offset-error' : undefined"/>
            <small v-if="error?.field === 'offset'" :id="id + '-offset-error'" class="attention" role="alert">{{ error.message }}</small>
          </label>
        </div>
        <div class="field">
          <div class="label-line">
            <label :for="id + '-bgm'">Bangumi 地址</label>
            <a v-if="subjectAddress(form.bgmUrl)" :href="subjectAddress(form.bgmUrl)"
               rel="noopener noreferrer" target="_blank" class="link" aria-label="在 Bangumi 打开">
              打开<SymbolIcon name="open" :size="15"/>
            </a>
          </div>
          <input :id="id + '-bgm'" v-model="form.bgmUrl" placeholder="https://bgm.tv/subject/12345"
                 inputmode="url" spellcheck="false" autocapitalize="off"
                 :aria-invalid="error?.field === 'bgm'" :aria-describedby="error?.field === 'bgm' ? id + '-bgm-error' : undefined"/>
          <small v-if="error?.field === 'bgm'" class="attention" :id="id + '-bgm-error'" role="alert">{{ error.message }}</small>
          <small v-else-if="canResolveMikan(form)">预览或保存时会从 Mikan 获取条目地址。</small>
          <small v-else-if="form.bgmUrl && /[?#]/.test(form.bgmUrl) && subjectAddress(form.bgmUrl)">将使用 {{ subjectAddress(form.bgmUrl) }}</small>
        </div>
        <div class="field">
          <div class="label-line">
            <label :for="id + '-tmdb'">TMDB 名称</label>
            <a v-if="tmdbUrl" :href="tmdbUrl" class="link" target="_blank" rel="noopener noreferrer"
               aria-label="在 TMDB 打开">打开<SymbolIcon name="open" :size="15"/></a>
          </div>
          <input :id="id + '-tmdb'" v-model="form.themoviedbName" placeholder="未设置"/>
          <div class="row">
            <button type="button" class="link" :disabled="!!busy" @click="emit('tmdbName')">
              {{ busy === 'tmdb' ? '获取中…' : '按标题获取' }}
            </button>
            <button type="button" class="link" :disabled="!!busy" @click="emit('tmdbId')">按 TMDB ID 查找</button>
          </div>
        </div>
        <div v-if="!form.ova" class="field">
          <div class="label-line">
            <label :for="id + '-group'">剧集组</label>
            <button type="button" class="link" :disabled="!!busy" @click="emit('groups')">选择剧集组</button>
          </div>
          <input :id="id + '-group'" v-model="groupId" placeholder="默认播出顺序"/>
        </div>
        <div class="switches">
          <FormSwitch v-model="form.customEpisode" label="自定义集数规则"/>
          <Reveal :show="form.customEpisode">
            <div class="dependent">
              <label class="field">正则表达式
                <input :id="id + '-customEpisodeStr'" v-model="form.customEpisodeStr" spellcheck="false"
                       :aria-invalid="error?.field === 'customEpisodeStr'"
                       :aria-describedby="error?.field === 'customEpisodeStr' ? id + '-episode-error' : undefined"/>
                <small v-if="error?.field === 'customEpisodeStr'" :id="id + '-episode-error'" class="attention" role="alert">{{ error.message }}</small>
              </label>
              <label class="field">捕获组序号
                <input :id="id + '-customEpisodeGroupIndex'" v-model.number="form.customEpisodeGroupIndex" type="number"
                       min="0" step="1" inputmode="numeric" :aria-invalid="error?.field === 'customEpisodeGroupIndex'"
                       :aria-describedby="error?.field === 'customEpisodeGroupIndex' ? id + '-group-error' : undefined"/>
                <small v-if="error?.field === 'customEpisodeGroupIndex'" :id="id + '-group-error'" class="attention" role="alert">{{ error.message }}</small>
              </label>
            </div>
          </Reveal>
        </div>
      </DisclosureGroup>

      <DisclosureGroup title="下载与文件" icon="folder" :summary="files" :attention="move">
        <div class="switches">
          <FormSwitch v-model="form.customDownloadPath" label="自定义下载位置"/>
          <Reveal :show="form.customDownloadPath">
            <div class="dependent">
              <label class="field">路径模板<textarea v-model="form.customDownloadPathTemplate" spellcheck="false" rows="2"/></label>
              <div class="row">
                <button type="button" class="link" :disabled="!!busy" @click="emit('defaultPath')">
                  {{ busy === 'path' ? '获取中…' : '填入默认位置' }}
                </button>
                <small>在「预览」中核对最终路径</small>
              </div>
            </div>
          </Reveal>
          <FormSwitch v-model="form.customUploadEnable" label="自定义上传位置"/>
          <Reveal :show="form.customUploadEnable">
            <label class="field dependent">上传目标路径
              <input v-model="form.customUploadPathTarget" spellcheck="false"/>
            </label>
          </Reveal>
          <FormSwitch v-model="form.customCompleted" label="自定义完结迁移位置"/>
          <Reveal :show="form.customCompleted">
            <label class="field dependent">完结后迁移路径模板
              <textarea v-model="form.customCompletedPathTemplate" spellcheck="false" rows="2"/>
            </label>
          </Reveal>
          <FormSwitch v-model="form.customRenameTemplateEnable" label="自定义重命名模板"/>
          <Reveal :show="form.customRenameTemplateEnable">
            <div class="dependent">
              <label class="field">命名模板
                <textarea v-model="form.customRenameTemplate" spellcheck="false" rows="2"/>
              </label>
              <a class="link" href="https://docs.wushuo.top/config/basic/rename#rename-template"
                 target="_blank" rel="noopener noreferrer">查看可用占位符<SymbolIcon name="open" :size="15"/></a>
            </div>
          </Reveal>
          <FormSwitch v-model="form.customTagsEnable" label="自定义标签"/>
          <Reveal :show="form.customTagsEnable">
            <div class="dependent">
              <StringListField external-label v-model="form.customTags" label="标签"/>
            </div>
          </Reveal>
          <FormSwitch v-if="!isNew" v-model="move" :class="{attention: move}" label="同时移动已下载的文件"
                      help="保存前会核对两个目录。移动会重定位下载任务并覆盖目标目录中的同名文件。"/>
        </div>
      </DisclosureGroup>

      <DisclosureGroup title="自动化与通知" icon="bell" :summary="active.length ? active.join('、') : '已关闭'">
        <div class="switches">
          <FormSwitch v-for="o in options" :key="o.key" v-model="form[o.key]"
                      :label="o.title" :help="'help' in o ? o.help : undefined"/>
        </div>
      </DisclosureGroup>
    </section>
  </div>
</template>

<style scoped>
.editor {
  --field-height: 44px;
  display: grid;
  gap: 22px;
  grid-template-columns: minmax(0, 1fr);
  font-size: var(--apl-body);
  line-height: 1.45;
}
.surface { border-radius: 17px; background: var(--apl-surface); }
.basics {
  padding: 15px 18px 6px;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 18px;
}
.field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.field, .label-line, h3, h4 { font-size: var(--apl-label); font-weight: 550; }
.label-line, .row, .reorder { display: flex; align-items: center; }
.label-line { gap: 12px; justify-content: space-between; flex-wrap: wrap; }
.label-line:has(> .link) { min-height: 32px; margin: -5px 0 -4px; }
.row { flex-wrap: wrap; gap: 4px 20px; }
.link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 32px;
  text-decoration: none;
  color: var(--apl-accent);
  font-size: var(--apl-label);
  font-weight: 500;
}
button:disabled { opacity: .45; }
input, textarea, .growing-title::after {
  width: 100%;
  min-width: 0;
  border: 0;
  outline: none;
  min-height: var(--field-height);
  border-radius: 11px;
  padding: 10px 13px;
  font-size: var(--apl-body);
  line-height: 24px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
  color: var(--apl-text);
  background-color: var(--apl-fill);
  caret-color: var(--apl-accent);
  overflow-wrap: anywhere;
  appearance: none;
}
input:focus, textarea:focus {
  box-shadow: inset 0 0 0 1px var(--apl-accent), 0 0 0 3px color-mix(in srgb, var(--apl-accent) 18%, transparent);
}
:is(input, textarea)[aria-invalid=true] { box-shadow: inset 0 0 0 1px var(--apl-danger); }
:is(input, textarea)[aria-invalid=true]:focus, button:focus-visible, a:focus-visible {
  outline: 2px solid var(--apl-accent);
  outline-offset: 2px;
}
label.field { align-self: start; }
.editor :deep(.v-combobox .v-chip) { max-width: 100%; }
.editor :deep(.v-combobox .v-chip__content) { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.editor :deep(.v-combobox .v-combobox__selection) { max-width: 100%; min-width: 0; }
input::placeholder, textarea::placeholder { color: var(--apl-tertiary); opacity: 1; }
textarea { resize: vertical; }
.growing-title { display: grid; grid-template-columns: minmax(0, 1fr); }
.growing-title::after, .growing-title textarea {
  grid-area: 1 / 1;
  font-size: 1rem;
  text-autospace: no-autospace;
  white-space: pre-wrap;
  text-wrap: pretty;
  max-height: 120px;
  resize: none;
}
.growing-title::after { content: attr(data-value) " "; visibility: hidden; overflow: hidden; }
.episode-row, .pair { display: grid; gap: 16px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.episode-row { grid-template-columns: minmax(165px, 1.45fr) repeat(2, minmax(0, 1fr)); }
.episode-row .field:last-child { grid-column-end: -1; }
.episode-row .kind + .field:last-child { grid-column: 2 / -1; }
.apl-segments { min-height: var(--field-height); }
.apl-segments > button { flex: 1 1 50%; font-size: var(--apl-label); white-space: nowrap; }
.basics > .switch-row { border-top: 1px solid var(--apl-separator); min-height: 51px; padding-top: 5px; }
small { text-wrap: pretty; overflow-wrap: anywhere; font-size: var(--apl-caption); font-weight: 400; line-height: 1.55; color: var(--apl-secondary); }
.attention { color: var(--apl-danger); }
.subsection, .standby { padding-top: 18px; border-top: 1px solid var(--apl-separator); }
.standby {
  display: grid;
  margin-top: 14px;
  gap: 14px;
  grid-template-columns: minmax(0, 1fr);
  padding-top: 8px;
}
.standby .pair { grid-template-columns: minmax(0, 1.7fr) minmax(95px, 1fr); }
.reorder button { width: 40px; height: 40px; border-radius: 50%; }
.switches > .switch-row { min-height: 52px; }
.switches > .switch-row:not(:first-child) { border-top: 1px solid var(--apl-separator); }
.dependent { padding: 2px 0 18px; }
div.dependent { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
@media (hover: hover) {
  .link:hover { text-decoration: underline; text-underline-offset: 3px; }
  .reorder button:enabled:hover { background: var(--apl-fill); }
}
@media (max-width: 600px), (pointer: coarse) {
  .link { min-height: 44px; }
  input, textarea { font-size: 1rem; }
  .reorder button { height: 44px; width: 44px; }
}
@media (max-width: 540px) {
  .basics { gap: 16px; padding: 10px 14px 6px; }
  .editor { gap: 20px; }
  .episode-row, .pair { gap: 14px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .episode-row .kind, .episode-row .kind + .field:last-child { grid-column: 1 / -1; }
}
@media (max-width: 412px) {
  .pair:not(.standby .pair) { grid-template-columns: minmax(0, 1fr); }
  .label-line { gap: 2px 10px; }
}
</style>
