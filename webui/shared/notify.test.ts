import assert from 'node:assert/strict'
import {configIssue} from './configGuard.ts'
import {chooseChannel, loadedPlugins, pluginFields, supportsChannel} from './pluginFields.ts'
import type {NotificationConfig} from './types'
import {firstIssue} from '../src/components/settings/preferenceRules.ts'
import {
    channelDraft, channelFields, channelIssue, channelPayload, eventList, GLOBAL_REFERENCE,
    N_STATUS, N_TYPES, usesTemplate,
} from '../src/components/settings/notificationSchema.ts'

const global = {notificationTemplate: '${title}\n' + GLOBAL_REFERENCE}
assert.match(configIssue(global), /不能引用自身/)
assert.equal(firstIssue(global, {}, [])?.target, 'notificationTemplate')
assert.equal(configIssue({notificationTemplate: '${action} · ${title}'}), '')
assert.equal(N_TYPES.filter(t => supportsChannel(t.value, '4.1.7')).length, 7)
assert.equal(N_STATUS.length, 6)
assert.deepEqual(eventList({statusList: ['OMIT', 'OMIT', 'ERROR']}).map(x => x.value), ['OMIT', 'ERROR'])
assert.equal(eventList({}).length, 0)

const stored: NotificationConfig = {enable: true, notificationType: 'TELEGRAM', telegramChatId: '1',
    telegramBotToken: 'fake-token', statusList: ['OMIT'], mailPassword: 'other-secret', pluginParams: {extra: 1}}
const pending = channelDraft(stored)
assert.equal(pending.notificationTemplate, GLOBAL_REFERENCE)
assert.equal(channelIssue(pending, undefined, '${title}'), undefined)
assert.equal(channelIssue(pending, undefined, '')?.key, 'template')
assert.equal(channelIssue(pending, undefined, GLOBAL_REFERENCE)?.key, 'template')
assert.equal(channelIssue({...pending, notificationTemplate: ' '})?.key, 'template')
assert.equal(channelIssue({...pending, telegramChatId: ''})?.key, 'telegramChatId')
assert.equal(channelIssue({...pending, telegramChatId: ''}, undefined, undefined, true), undefined)
assert.equal(channelIssue({...pending, telegramApiHost: 'ftp://demo.invalid'})?.key, 'telegramApiHost')
assert.equal(channelIssue({...pending, telegramFormat: ''}), undefined)
assert.equal(channelPayload({...pending, telegramTopicId: undefined}).telegramTopicId, -1)
assert.equal(channelPayload(pending).mailPassword, undefined)
assert.equal(channelPayload(pending).pluginParams, undefined)
pending.statusList?.push('ERROR')
pending.pluginParams!.extra = 2
assert.deepEqual(stored.statusList, ['OMIT'])
assert.equal(stored.pluginParams!.extra, 1)
for (const retry of [-1, 1.5, 2147483648, NaN, undefined]) {
    assert.equal(channelIssue({...pending, retry})?.key, 'retry')
}
assert.equal(channelIssue({...pending, retry: 0}), undefined)
assert.equal(channelIssue({...pending, sort: 1.5})?.key, 'sort')

const mail = channelDraft({notificationType: 'MAIL', mailFrom: 'qa@example.invalid', mailAddressee: 'a@example.invalid',
    mailPassword: 'fake-password', mailSMTPHost: 'smtp.example.invalid'})
assert.equal(channelIssue(mail), undefined)
for (const mailSMTPPort of [0, 65536, 1.5]) assert.equal(channelIssue({...mail, mailSMTPPort})?.key, 'mailSMTPPort')
assert.equal(channelIssue({...mail, mailFrom: ' '})?.key, 'mailFrom')
const hook = channelDraft({notificationType: 'WEB_HOOK', webHookUrl: 'https://demo.invalid/${title}',
    webHookHeader: 'Content-Type: application/json\n\nTest: yes', notificationTemplate: ''})
assert.equal(usesTemplate(hook), false)
assert.equal(channelIssue(hook), undefined)
assert.match(channelIssue({...hook, webHookHeader: 'ok: valid\nref: https://demo.invalid'})!.message, /第 2 行/)
const astr = channelDraft({notificationType: 'ASTRBOT', astrBotHost: 'https://demo.invalid', astrBotApiKey: 'fake'})
assert.equal(channelIssue(astr)?.key, 'astrBotUmo')
assert.equal(channelIssue({...astr, astrBotUmo: 'test', notificationTemplate: ' '})?.key, 'template')
const bark = channelDraft({notificationType: 'BARK', barkServerUrl: 'https://demo.invalid', barkDeviceKeys: []})
assert.equal(channelIssue(bark)?.key, 'barkDeviceKeys')
assert.equal(channelFields(bark).some(f => f.key === 'barkVolume'), false)
bark.barkDeviceKeys = ['fake']
bark.barkLevel = 'critical'
for (const barkVolume of [-1, 0.5, 11]) assert.equal(channelIssue({...bark, barkVolume})?.key, 'barkVolume')
for (const barkVolume of [0, 10]) assert.equal(channelIssue({...bark, barkVolume}), undefined)
const chan = channelDraft({notificationType: 'SERVER_CHAN', serverChanSendKey: 'fake'})
assert.equal(channelIssue(chan), undefined)
chan.serverChanType = 'SERVER_CHAN_3'
assert.equal(channelIssue(chan)?.key, 'serverChan3ApiUrl')
assert.equal(channelPayload(chan).serverChanSendKey, undefined)
assert.equal(channelPayload(chan, chan).serverChanSendKey, 'fake')
const emby = channelDraft({notificationType: 'EMBY_REFRESH', embyHost: 'https://demo.invalid', embyApiKey: 'fake'})
assert.equal(channelFields(emby).some(f => f.key === 'embyRefresh'), false)
assert.equal(channelIssue(emby)?.key, 'embyRefreshViewIds')
assert.equal(channelIssue(emby, undefined, undefined, true), undefined)
assert.equal(channelIssue({...emby, embyRefreshViewIds: ['1', '2'], embyDelayed: -1})?.key, 'embyDelayed')
assert.equal(channelIssue({...emby, embyRefreshViewIds: ['1'], embyRefresh: false}), undefined)

const [p, other] = loadedPlugins([{id: 'external', name: '插件', params: {template: false, fields: [
    {key: 'key', type: 'password', required: true},
    {key: 'amount', type: 'number', min: 0, max: 2, default: 1},
    {key: 'active', type: 'switch', default: true, required: true},
    {key: 'choice', type: 'select', options: [0, 1], required: true},
    {key: 'constructor', required: true},
]}}, {id: 'extra', name: '插件'}, {id: ''}, {}, {id: 'extra'}])
assert.equal(pluginFields(p).length, 4)
const plugin = channelDraft({notificationType: 'PLUGIN', pluginName: 'external', notificationTemplate: '',
    pluginParams: {active: false, choice: 0, hidden: 'keep'}}, p)
assert.equal(channelIssue(plugin, other)?.key, 'type')
assert.equal(channelIssue(plugin, p)?.key, 'key')
plugin.pluginParams!.key = 'fake'
assert.equal(channelIssue(plugin, p), undefined)
assert.equal(channelPayload(plugin).pluginParams!.hidden, 'keep')
assert.equal(channelPayload(plugin).pluginParams!.active, false)
assert.equal(channelPayload(plugin).pluginParams!.amount, 1)
plugin.pluginParams!.amount = 3
assert.equal(channelIssue(plugin, p)?.key, 'amount')
plugin.pluginParams!.amount = 1
plugin.pluginParams!.choice = 2
assert.equal(channelIssue(plugin, p)?.key, 'choice')
chooseChannel(plugin, 'PLUGIN:extra')
assert.deepEqual(plugin.pluginParams, {})
chooseChannel(plugin, 'PLUGIN:external')
assert.equal(plugin.pluginParams!.key, 'fake')
chooseChannel(pending, 'PLUGIN:extra')
assert.doesNotMatch(JSON.stringify(channelPayload(pending, stored)), /fake-token|other-secret/)
assert.equal(channelIssue(channelDraft({notificationType: 'PLUGIN', pluginName: 'extra'}, other), other), undefined)
console.log('✓ 通知草稿、全局模板、6 种时机、7 类渠道、插件参数及测试请求范围')
