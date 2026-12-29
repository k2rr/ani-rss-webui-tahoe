import {defineStore} from 'pinia'
import {ref, shallowRef} from 'vue'
import * as api from '@shared/api'
import type {Config} from '@shared/types'
import {aria2Issue, configIssue} from '@shared/configGuard'
import {staleSettings} from '@shared/configCommit'
import {useUiStore} from './ui'

/** 全局配置。设置页的 10 个标签页共用这一份，保存是整体提交（后端只有 setConfig 一个写接口） */
export const useConfigStore = defineStore('config', () => {
    const config = ref<Config>({})
    const savedConfig = shallowRef<Config>()
    const loaded = ref(false)
    const loading = ref(false)
    const saving = ref(false)

    let epoch = 0
    let writeId = 0
    let pending: Promise<Config> | undefined

    function invalidate() {
        epoch++
        writeId++
        pending = undefined
        savedConfig.value = undefined
        if (config.value.login) config.value.login.password = ''
        config.value = {}
        loaded.value = false
        loading.value = false
        saving.value = false
    }

    async function load(force = false) {
        if (loaded.value && !force) return config.value
        if (pending && !force) return pending
        const request = ++epoch
        loading.value = true
        pending = api.getConfig().then(next => {
            if (request !== epoch) return config.value
            // 密码输入框只属于本次编辑。服务端回传的凭证占位或摘要也不能成为修改草稿。
            if (next.login) next.login.password = ''
            savedConfig.value = structuredClone(next)
            config.value = next
            loaded.value = true
            return config.value
        }).finally(() => {
            if (request === epoch) {
                loading.value = false
                pending = undefined
            }
        })
        return pending
    }

    async function save() {
        if (saving.value || loading.value || !loaded.value || !savedConfig.value) return
        const original = config.value
        const saved = savedConfig.value
        const snapshot = JSON.stringify(original)
        const problem = configIssue(original)
        if (problem) return useUiStore().error(problem)
        saving.value = true
        const write = ++writeId
        try {
            const latest = await api.getConfig()
            if (original !== config.value || saved !== savedConfig.value) return
            if (snapshot !== JSON.stringify(original)) return useUiStore().warn('核对期间设置发生了变化，请重新确认后保存')
            if (staleSettings(original, saved, latest)) {
                return useUiStore().warn('其他窗口已更改服务器设置。请先记录需要保留的改动，重新读取后再保存')
            }
            await api.setConfig(original, saved)
            if (original !== config.value) return
            if (original.login) original.login.password = ''
            loaded.value = false
            try {
                await load(true)
                if (loaded.value) useUiStore().success('设置已保存')
            } catch (error) {
                // 写入已成功。登录信息变更后，原会话可能在这次重新读取时失效。
                useUiStore().warn((error as {code?: number})?.code === 403
                    ? '设置已保存，请使用新的登录信息重新登录'
                    : '设置已保存，未能重新读取。请重试读取设置。')
            }
        } finally {
            if (writeId === write) saving.value = false
        }
    }

    async function canContactDownloader() {
        if (!loaded.value || loading.value || saving.value) return false
        const draft = config.value
        if (draft.downloadToolType !== 'Aria2') return true
        const issue = aria2Issue(draft, savedConfig.value)
        if (issue) {
            useUiStore().warn(issue)
            return false
        }
        // 容器或另一台设备也可能已改变地址，不能只凭进入设置时的一份快照。
        const current = await api.getConfig()
        if (config.value !== draft || draft.downloadToolType !== 'Aria2' || saving.value || loading.value) return false
        if (aria2Issue(draft, current) || aria2Issue(draft, savedConfig.value)) {
            useUiStore().warn('服务器上的下载器地址已变更，请重新读取设置后再试')
            return false
        }
        return true
    }

    return {config, savedConfig, loaded, loading, saving, load, save, invalidate, canContactDownloader}
})
