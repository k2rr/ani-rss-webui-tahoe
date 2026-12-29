/**
 * 在 LinWeb 原模块初始化完毕后装配 ANI-RSS 的信息栏。只移动控制面板，
 * 不重新挂载 video、字幕、音频或渲染器。由打包脚本内联到单独的媒体页面。
 */
export function presentPlayer({stage, video, picks, gear, closeMenu, tg, fs, showInvite}) {
  const main = document.querySelector('main')
  const sidebar = main.querySelector('aside')
  const controls = document.querySelector('.vctl')
  const log = document.querySelector('#logCard')
  const tgButton = document.querySelector('#tgBtn')
  const logHeading = log.querySelector('summary')
  const narrow = matchMedia('(max-width: 940px) and (min-height: 521px)')
  const sheet = matchMedia('(max-width: 630px) and (max-height: 520px)')
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  document.documentElement.lang = 'zh-CN'
  if (parent !== window) document.querySelector('header').hidden = true
  const make = (type, cls, text) => {
    const el = document.createElement(type)
    if (cls) el.className = cls
    if (text) el.textContent = text
    return el
  }
  const toggle = make('div', 'ani-tools')
  toggle.setAttribute('role', 'group')
  toggle.setAttribute('aria-label', '播放面板')
  const dismiss = make('button', 'ani-close', '×')
  dismiss.setAttribute('aria-label', '收起面板')
  sidebar.prepend(dismiss)
  main.insertBefore(toggle, sidebar)
  sidebar.id = 'media-details'
  sidebar.tabIndex = 0
  const names = new Map([
    ['info', ['影片信息', '#meta', 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v5m0-9v.2']],
    ['comments', ['弹幕', '.dmkp', 'M5 4.5h14a2.5 2.5 0 0 1 2.5 2.5v10a2.5 2.5 0 0 1-2.5 2.5H5A2.5 2.5 0 0 1 2.5 17V7A2.5 2.5 0 0 1 5 4.5M6 9h7m3 0h2M10 14h8']],
    ['room', ['一起看', '.tgp', 'M11 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0M1.5 19c0-6.2 12-6.2 12 0M14.5 5a3.5 3.5 0 0 1 0 6.5M16 14c3.5 0 6 2 6 5']],
    ['diagnostics', ['日志', '#logCard', 'M8 6h12M8 12h12M8 18h12M3 6h.5M3 12h.5M3 18h.5']],
  ])
  let current = ''
  const buttons = new Map()
  const card = key => sidebar.querySelector(names.get(key)[1])?.closest('.card')
  const inset = () => !!document.fullscreenElement || stage.classList.contains('pseudo-fs')
  function choose(key, focus = false) {
    if (!key && narrow.matches) key = 'info'
    if (key && !card(key)) return
    const prev = current
    current = key
    main.classList.toggle('with-details', !!key)
    sidebar.hidden = !key
    sidebar.setAttribute('aria-label', names.get(key)?.[0] || '播放面板')
    for (const [name, button] of buttons) {
      const node = card(name)
      const open = name === key
      button.setAttribute('aria-expanded', String(open))
      if (node) node.hidden = !open
    }
    if (key === 'diagnostics') {
      log.open = true
      buttons.get(key).classList.remove('issue')
    }
    const cover = sheet.matches && !!key
    main.firstElementChild.inert = toggle.inert = cover
    if (cover) {
      sidebar.setAttribute('role','dialog')
      sidebar.setAttribute('aria-modal','true')
    } else {
      sidebar.removeAttribute('role')
      sidebar.removeAttribute('aria-modal')
    }
    if (cover) dismiss.focus({preventScroll:true})
    else if (focus) buttons.get(key || prev)?.focus({preventScroll:true})
    sidebar.scrollTop = 0
  }
  for (const [key, [name, , path]] of names) {
    const button = make('button')
    button.type = 'button'
    button.dataset.panel = key
    button.setAttribute('aria-controls', sidebar.id)
    button.innerHTML = '<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" fill="none" aria-hidden="true"><path d="' + path + '"/></svg>'
    button.append(name)
    button.onclick = () => {
      closeMenu()
      choose(key === current && !narrow.matches ? '' : key)
    }
    buttons.set(key,button)
    toggle.append(button)
  }
  const source = card('info')
  source.querySelector('h2').textContent = '影片信息'
  logHeading.setAttribute('tabindex', '-1')
  logHeading.setAttribute('aria-hidden', 'true')
  log.open = true
  logHeading.textContent = '播放日志'
  logHeading.addEventListener('click', event => event.preventDefault())
  const logLines = document.getElementById('log')
  new MutationObserver(() => {
    if (current !== 'diagnostics' && logLines.querySelector('.error')) buttons.get('diagnostics').classList.add('issue')
  }).observe(logLines, {childList:true})
  const room = card('room')
  const purpose = make('p', 'ani-note', '通过中转服务同步片名、文件标识和播放进度。邀请含服务地址和房间号，密码需单独发送。')
  room.querySelector('h2').after(purpose)
  tg.hint.remove()
  tg.setup.querySelector('p').textContent = '请向房主索取兼容 LinWeb 的中转地址。自建服务可运行 LinWeb 的 npm run together。HTTPS 页面请使用 wss:// 或 https:// 地址。'
  tg.setup.querySelector('summary').textContent = '如何获取中转地址'
  tg.passIn.type = 'password'
  tg.passIn.autocomplete = 'new-password'
  tg.relay.placeholder = '中转地址'
  tg.codeIn.placeholder = '房间号，留空创建'
  tg.relay.addEventListener('input', () => {
    tg.edit = 'relay'
    tg.goBtn.disabled = !tg.relay.value.trim()
  })
  const roomProblem = make('p','ani-room-problem')
  roomProblem.setAttribute('role','status')
  tg.meta.before(roomProblem)
  const systemLine = tg._sys.bind(tg)
  tg._sys = text => {
    systemLine(text)
    roomProblem.textContent = tg.lobby.hidden ? '' : text
  }
  tgButton.title = '一起看'
  tgButton.addEventListener('click', async event => {
    event.stopImmediatePropagation()
    closeMenu()
    if (inset()) await fs.exit()
    choose('room')
    if (event.detail === 0) (narrow.matches ? buttons.get('room') : dismiss).focus()
  }, true)
  function inputs(host) {
    for (const input of host.querySelectorAll('input:not([type=file]),textarea')) {
      if (input.labels?.length || input.hasAttribute('aria-label')) continue
      const label = input.closest('.dmkp-f')?.firstElementChild?.textContent || input.placeholder
      if (label) input.setAttribute('aria-label', label)
    }
  }
  function commentsReady() {
    const node = card('comments')
    if (!node) return false
    node.hidden = current !== 'comments'
    inputs(node)
    node.querySelector('.dmkp-more')?.before(make('p','ani-note','搜索会将关键词发送至填写的弹幕服务。也可以直接载入本地文件。'))
    buttons.get('comments').disabled = false
    return true
  }
  inputs(room)
  inputs(stage)
  if (!commentsReady()) {
    buttons.get('comments').disabled = true
    const observer = new MutationObserver(() => { if (commentsReady()) observer.disconnect() })
    observer.observe(sidebar,{childList:true})
  }
  choose(showInvite || tg.room?.connected ? 'room' : '')
  narrow.addEventListener('change', () => choose(current))
  sheet.addEventListener('change', () => choose(current))
  dismiss.onclick = () => choose('',true)
  const size = new ResizeObserver(([entry]) => {
    const w = entry.contentRect.width
    controls.dataset.size = w < 308 ? 'xs' : w < 360 ? 's' : w < 424 ? 'm' : 'l'
  })
  size.observe(controls)
  const labels = new Map([[tg.nameBtn,'编辑昵称'],[tg.relayBtn,'编辑中转地址']])
  for (const [button,label] of labels) {
    const update = () => button.setAttribute('aria-label',button.textContent === '收起' ? label.replace('编辑','收起') : label)
    update()
    new MutationObserver(update).observe(button,{childList:true})
  }

  // 原播放器用 innerHTML 重建二级设置。保留当前控件和返回位置，
  // 避免倍速切换、响度轮询或后退时把焦点落到页面顶部。
  gear.setAttribute('aria-controls',picks.id)
  gear.setAttribute('aria-haspopup','dialog')
  picks.setAttribute('role','dialog')
  picks.setAttribute('aria-label','播放设置')
  let group = '', lastRow = '', remember = false
  const stops = root => [...root.querySelectorAll('button,select,input,textarea,summary,a[href],[tabindex]')]
    .filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert],[hidden],[aria-hidden=true]') &&
      el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden')
  const first = () => stops(picks)[0]
  gear.addEventListener('click', () => {
    if (!picks.hidden) {
      lastRow = group = ''
      first()?.focus({preventScroll:true})
    }
  })
  picks.addEventListener('focusin', e => {
    if (e.target.dataset.group) group = e.target.dataset.group
    lastRow = e.target.dataset.row || ''
    remember = true
  })
  picks.addEventListener('click', e => {
    const target = e.target.closest('[data-group]')
    if (target) group = target.dataset.group
    if (target || e.target.closest('[data-back]')) { lastRow = ''; remember = true }
  },true)
  document.addEventListener('focusin', e => {
    if (!picks.contains(e.target)) remember = false
  })
  let child = false
  const menuObserver = new MutationObserver(() => {
    const next = !!picks.querySelector('[data-back]')
    if (picks.hidden) { child = false; return }
    if (child !== next && !reduce.matches) {
      picks.animate([{opacity:.45,transform:'translateX('+(next ? '5' : '-5')+'px)'},{opacity:1,transform:'none'}],
        {duration:165,easing:'cubic-bezier(.22,.7,.13,1)'})
    }
    child = next
    if (!remember || picks.contains(document.activeElement)) return
    const back = group && picks.querySelector('[data-group="'+CSS.escape(group)+'"]')
    const row = lastRow && picks.querySelector('[data-row="'+CSS.escape(lastRow)+'"]')
    ;(row || back || first())?.focus({preventScroll:true})
  })
  menuObserver.observe(picks,{childList:true,attributes:true,attributeFilter:['hidden']})
  reduce.addEventListener('change', () => picks.getAnimations().forEach(a=>a.cancel()))
  document.addEventListener('keydown',event => {
    // WebKit 可能跳过相邻按钮，焦点直接离开播放器。逐个移动到可见控件。
    const activeSheet = !picks.hidden ? picks : sheet.matches && current ? sidebar : null
    if (activeSheet && event.key === 'Tab' && !event.isComposing && !event.defaultPrevented &&
        !event.ctrlKey && !event.altKey && !event.metaKey) {
      const items = stops(activeSheet)
      const index = items.indexOf(document.activeElement)
      if (items.length) {
        event.preventDefault()
        const next = event.shiftKey ? items[index - 1] || items.at(-1) : items[index + 1] || items[0]
        next.focus()
      }
    }
    if (event.key === 'Escape' && !picks.hidden) {
      const fromChild = !!picks.querySelector('[data-back]')
      remember = true
      if (!fromChild) queueMicrotask(() => gear.focus({preventScroll:true}))
    } else if (event.key === 'Escape' && current && !inset() && !narrow.matches) {
      choose('',true)
    }
  },true)
  // 有意暂停视频时，键盘焦点可唤醒全屏控制条。
  stage.addEventListener('focusin', () => stage.classList.remove('idle'))
  const change = () => document.querySelector('#fsBtn').setAttribute('aria-label',inset() ? '退出全屏' : '全屏')
  document.addEventListener('fullscreenchange',change)
  new MutationObserver(change).observe(stage,{attributes:true,attributeFilter:['class']})
  video.setAttribute('aria-label',document.querySelector('#title').textContent || '视频')
}
