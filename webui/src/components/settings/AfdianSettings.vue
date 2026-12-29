<script setup lang="ts">
import {computed, nextTick, onDeactivated, ref, useId, watch} from 'vue'
import type {Config} from '@shared/types'
import * as api from '@shared/api'
import {formatTime} from '@shared/format'

const props = defineProps<{config: Config}>()
const demo = __DEMO__
const busy = ref(false)
const order = ref('')
const error = ref('')
const uid = useId()
const heading = ref<HTMLElement>()
const form = ref<HTMLFormElement>()

// verifyExpirationTime 表示仍有效。未返回标志和未捐赠是两种状态。
const state = computed(() => {
  const {tryOut, verifyExpirationTime: valid} = props.config
  if (typeof valid !== 'boolean' || typeof tryOut !== 'boolean') return 'unknown'
  return tryOut ? (valid ? 'trial' : 'expired') : (valid ? 'donated' : 'none')
})
const statuses = {
  unknown: {title: '暂时无法确认赞助状态', icon: 'mdi-information-outline'},
  donated: {title: '已捐赠', icon: 'mdi-heart'},
  trial: {title: '试用中', icon: 'mdi-clock-outline'},
  expired: {title: '试用已过期', icon: 'mdi-clock-alert-outline'},
  none: {title: '未捐赠', icon: 'mdi-heart-outline'},
}
const dueDate = computed(() => {
  const time = props.config.expirationTime
  // 订单激活后服务端写入当前日期加 999 年。
  if (!time || !Number.isFinite(new Date(time).getTime()) || time - Date.now() > 50 * 365 * 864e5) return ''
  return formatTime(time)
})

watch(() => props.config, () => {
  order.value = error.value = ''
  busy.value = false
})
onDeactivated(() => { order.value = error.value = '' })

async function verify() {
  if (busy.value || demo || state.value === 'donated' || state.value === 'unknown') return
  const no = order.value.trim()
  if (!no) {
    error.value = '请填写爱发电订单号。'
    form.value?.querySelector('input')?.focus()
    return
  }
  const original = props.config
  busy.value = true
  error.value = ''
  try {
    await api.verifyNo(no)
    // 接口已写入订单，返回的是空 data。丢弃试用日期，不在编辑草稿里保存订单原文。
    original.verifyExpirationTime = true
    original.tryOut = false
    delete original.expirationTime
    if (original !== props.config) return
    order.value = ''
    await nextTick()
    heading.value?.focus({preventScroll: true})
  } catch {
    if (original === props.config) error.value = '未能确认订单。请检查订单号和服务连接后重试。'
  } finally {
    if (original === props.config) busy.value = false
  }
}
</script>

<template>
  <div class="sponsorship">
    <section class="sponsor-panel" :aria-labelledby="uid + '-status'">
      <div class="sponsor-state" :class="'is-' + state" role="status">
        <span class="status-icon"><v-icon :icon="statuses[state].icon" size="23"/></span>
        <div>
          <h2 :id="uid + '-status'" ref="heading" tabindex="-1">{{ statuses[state].title }}</h2>
          <p v-if="state === 'unknown'">服务未返回完整状态，请重新读取设置后再查看。</p>
          <p v-else-if="state === 'donated'">{{ dueDate ? '订单有效期至 ' + dueDate : '订单已激活，长期有效。' }}</p>
          <p v-else-if="state === 'trial'">
            <template v-if="dueDate">试用至 {{ dueDate }}。</template>试用期间不提供赞助者专属的评分数据。
          </p>
          <p v-else-if="state === 'expired'">试用已经结束。已有赞助订单可以在这里验证。</p>
          <p v-else>如果已在爱发电赞助 ANI-RSS，请验证订单。</p>
        </div>
      </div>

      <form v-if="state !== 'donated' && state !== 'unknown'" ref="form" class="order" :aria-busy="busy"
            @submit.prevent="verify">
        <label :for="uid + '-order'">爱发电订单号</label>
        <div class="order-row">
          <v-text-field :id="uid + '-order'" v-model="order" :disabled="busy || demo" :error="!!error"
                        autocomplete="off" :spellcheck="false" autocapitalize="off" density="comfortable"
                        :aria-describedby="uid + '-note'" hide-details placeholder="粘贴订单号"
                        @update:model-value="error = ''"/>
          <v-btn type="submit" :disabled="busy || demo" :loading="busy" variant="flat" color="primary">验证订单</v-btn>
        </div>
        <p v-if="error" role="alert" class="problem">{{ error }}</p>
        <p :id="uid + '-note'">{{ demo ? '演示模式不验证订单，请勿输入真实订单号。' :
          '验证时，服务会将订单号提交给 ANI-RSS 作者的验证服务。成功后立即生效。' }}</p>
      </form>
    </section>

    <section class="sponsor-panel" :aria-labelledby="uid + '-author'">
      <h2 :id="uid + '-author'">支持 ANI-RSS 作者</h2>
      <p>赞助对象为 ANI-RSS 原作者 wushuo894。验证有效订单后，可在蜜柑计划和 AnimeGarden 的番剧列表查看可用的评分数据。</p>
      <a href="https://ifdian.net/a/wushuo894" rel="noopener noreferrer" target="_blank">
        <span>在爱发电赞助 wushuo894</span>
        <v-icon icon="mdi-open-in-new" size="17"/>
      </a>
      <a href="https://github.com/wushuo894/ani-rss/discussions/260" rel="noopener noreferrer" target="_blank">
        <span>在 GitHub 阅读作者的捐赠说明</span>
        <v-icon icon="mdi-open-in-new" size="17"/>
      </a>
    </section>
  </div>
</template>

<style scoped>
.sponsorship {
    --divider: var(--apl-separator, rgba(var(--v-border-color), var(--v-border-opacity)));
    --link: var(--apl-link, rgb(var(--v-theme-primary)));
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 20px;
    line-height: 1.5;
    overflow-wrap: anywhere;
    container-type: inline-size;
}
.sponsor-panel {
    padding: var(--pref-gutter, 18px);
    border-radius: 14px;
    background: var(--pref-group, rgba(var(--v-theme-on-surface), .045));
}
.sponsor-panel h2 { font-size: 1rem; line-height: 1.45; font-weight: 600; }
.sponsor-panel p {
    margin-top: 5px;
    max-width: 42rem;
    font-size: var(--apl-label, .875rem);
    line-height: 1.6;
    color: var(--apl-secondary, rgba(var(--v-theme-on-surface), .75));
    font-variant-numeric: tabular-nums;
}
.sponsor-state { display: flex; align-items: start; gap: 12px; }
.status-icon {
    flex: none;
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    color: var(--link);
    background: rgba(var(--v-theme-primary), .10);
    border-radius: 50%;
}
.is-donated .status-icon { color: var(--apl-danger, rgb(var(--v-theme-error))); background: rgba(var(--v-theme-error), .09); }
.order { border-top: 1px solid var(--divider); margin-top: 16px; padding-top: 16px; }
.order label { font-size: var(--apl-body, .9375rem); font-weight: 550; }
.order-row { display: flex; gap: 12px; margin: 8px 0; align-items: center; }
.order-row .v-input { flex: 1; min-width: 0; }
.order-row .v-btn { min-height: 46px; }
.order p { font-size: var(--apl-caption, .8125rem); }
.order .problem { color: var(--apl-danger, rgb(var(--v-theme-error))); }
.sponsor-panel a {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    min-height: 48px;
    padding-block: 8px;
    color: var(--link);
    font-size: var(--apl-body, .9375rem);
    text-decoration: none;
    border-top: 1px solid var(--divider);
}
.sponsor-panel p + a { margin-top: 16px; }
.sponsor-panel a:last-child { margin-bottom: -8px; }
.sponsor-panel a:focus-visible { outline: 2px solid var(--link); outline-offset: 2px; border-radius: 6px; }
@media (hover: hover) { .sponsor-panel a:hover span { text-decoration: underline; text-underline-offset: .2em; } }
@container (max-width: 27rem) {
    .order-row { align-items: stretch; flex-direction: column; }
    .order-row :deep(input) { font-size: 1rem; }
}
</style>
