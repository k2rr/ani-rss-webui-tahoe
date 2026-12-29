import {shallowRef} from 'vue'

/** undefined 为请求中，null 为读取失败。最后一张引用图卸载时一并取消请求并释放地址。 */
function entry(session: string) {
  return {session, users: 0, source: shallowRef<string | null>(), request: new AbortController()}
}
type Entry = ReturnType<typeof entry>

export function coverSources(fetchCover: (name: string, signal: AbortSignal) => Promise<Blob>) {
  const files = new Map<string, Entry>()

  function clear(file: Entry) {
    file.request.abort()
    if (file.source.value) URL.revokeObjectURL(file.source.value)
    file.source.value = undefined
  }

  async function load(name: string, file: Entry) {
    const {signal} = file.request
    try {
      const blob = await fetchCover(name, signal)
      if (!signal.aborted) file.source.value = URL.createObjectURL(blob)
    } catch {
      if (!signal.aborted) file.source.value = null
    }
  }

  function invalidate(name: string) {
    const file = files.get(name)
    if (!file) return
    clear(file)
    file.request = new AbortController()
    void load(name, file)
  }

  function acquire(name: string, session: string) {
    const previous = files.get(name)
    const file = previous?.session === session ? previous : entry(session)
    if (previous !== file) {
      if (previous) clear(previous)
      files.set(name, file)
      void load(name, file)
    }
    file.users++
    return {
      source: file.source,
      release() {
        if (--file.users || files.get(name) !== file) return
        clear(file)
        files.delete(name)
      },
    }
  }

  return {acquire, invalidate}
}
