import type {} from './bridge.ts'
import { matrix } from './matrix.js'
import type { PairView } from './model.ts'

const tr = (cn: string, en: string) => (orca.locale.startsWith('zh') ? cn : en)
const root = document.body
const style = document.createElement('style')
style.textContent = `
:root{color-scheme:light dark}
body{font:13px/1.55 var(--font-sans,system-ui);margin:0;padding:16px;color:var(--foreground,CanvasText);background:var(--background,Canvas);overflow-wrap:anywhere}
h2{font-size:15px;margin:0 0 10px}p{margin:10px 0;color:var(--muted-foreground,GrayText)}
button,input{font:inherit;color:inherit;border:1px solid var(--border,GrayText);background:transparent;padding:6px 10px;border-radius:6px;margin:4px 6px 4px 0;max-width:100%;box-sizing:border-box}
button{cursor:pointer}button:hover{background:var(--muted,ButtonFace)}button.main{background:var(--foreground,CanvasText);color:var(--background,Canvas)}
:focus-visible{outline:2px solid var(--ring,Highlight);outline-offset:2px}
canvas{display:block;width:min(100%,264px);margin:12px auto;image-rendering:pixelated}
hr{border:0;border-top:1px solid var(--border,GrayText);margin:16px 0}
`
document.head.append(style)
let state: PairView
let busy = false,
  dirty = false
let last = ''
function add<K extends keyof HTMLElementTagNameMap>(tag: K, text = '') {
  const el = document.createElement(tag)
  el.textContent = text
  root.append(el)
  return el
}
const notice = document.createElement('p')
notice.setAttribute('role', 'status')
function button(label: string, fn: () => Promise<void>, primary = false) {
  const el = add('button', label)
  if (primary) el.className = 'main'
  el.onclick = async () => {
    if (busy) return
    busy = true
    el.disabled = true
    notice.textContent = tr('处理中…', 'Working…')
    try {
      await fn()
      notice.textContent = ''
    } catch {
      notice.textContent = tr(
        '操作未确认，请检查连接或重新选择。',
        'Unconfirmed. Check the connection or reselect.'
      )
    } finally {
      busy = false
      el.disabled = false
      if (dirty) {
        dirty = false
        await refresh()
      }
    }
  }
  return el
}
async function refresh(op = 'view', pin?: string) {
  if (busy && op === 'view') {
    dirty = true
    return
  }
  try {
    const next = await orca.plugin.request('pair', {
      op,
      ...(pin ? { pin } : {}),
      ...(state ? { epoch: state.epoch } : {})
    })
    const key = JSON.stringify(next)
    if (key === last) return
    last = key
    state = next
    render()
  } catch {
    if (busy) throw Error('request')
    notice.textContent = tr(
      '无法访问插件，请重新打开面板。',
      'Cannot reach plugin. Reopen the panel.'
    )
    root.append(notice)
  }
}
function draw(content: string) {
  const qr = matrix(content)
  const el = add('canvas')
  el.setAttribute('aria-label', tr('仅供本人微信扫描', 'Scan with your own WeChat'))
  const scale = 6
  el.width = el.height = (qr.size + 8) * scale
  const g = el.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, el.width, el.height)
  g.fillStyle = '#111'
  qr.data.forEach((v, i) => {
    if (v)
      g.fillRect(((i % qr.size) + 4) * scale, (Math.floor(i / qr.size) + 4) * scale, scale, scale)
  })
}
function files() {
  const epoch = state.epoch
  add('h2', tr('发送到本人微信', 'Send to my WeChat'))
  add(
    'p',
    tr('图片或附件，最大 8 MiB。仅发送亲自选择的文件。', 'Choose one image or file up to 8 MiB.')
  )
  const input = add('input')
  input.type = 'file'
  input.setAttribute('aria-label', tr('选择文件', 'Choose file'))
  const send = button(
    tr('确认发送', 'Confirm send'),
    async () => {
      const file = input.files?.[0]
      if (!file || file.size > 8388608 || !file.size) throw Error()
      input.value = ''
      await orca.plugin.request('binary', { epoch, op: 'begin', name: file.name })
      for (let offset = 0; offset < file.size; offset += 96000) {
        const data = new Uint8Array(await file.slice(offset, offset + 96000).arrayBuffer())
        let raw = ''
        for (const c of data) raw += String.fromCharCode(c)
        await orca.plugin.request('binary', { epoch, op: 'append', offset, bytes: btoa(raw) })
      }
      await orca.plugin.request(
        'binary',
        { epoch, op: 'send', offset: file.size },
        { timeoutMs: 120000 }
      )
      dirty = true
    },
    true
  )
  send.disabled = true
  input.onchange = () => {
    send.disabled = !input.files?.length
  }
  const status = {
    none: '',
    queued: tr('待发送', 'Queued'),
    sending: tr('发送中', 'Sending'),
    accepted: tr('微信接口已接收', 'Accepted by WeChat'),
    rejected: tr('发送失败', 'Send failed'),
    unknown: tr('结果未知，请在手机核对', 'Unknown. Check your phone.')
  }
  add('p', status[state.file])
  add('hr')
  add('h2', tr('从微信接收', 'From WeChat'))
  if (!state.files.length) add('p', tr('暂无文件', 'No files'))
  for (const f of state.files) {
    button((f.n ? '#' + f.n + ' · ' : '') + f.name, async () => {
      const { size } = await orca.plugin.request(
        'binary',
        { op: 'download', epoch, ...f },
        { timeoutMs: 60000 }
      )
      if (!size || size > 8388608) throw Error()
      const data = new Uint8Array(size)
      for (let offset = 0; offset < size; offset += 96000) {
        const { bytes } = await orca.plugin.request('binary', { epoch, op: 'read', offset })
        data.set(
          Uint8Array.from(atob(bytes!), (c) => c.charCodeAt(0)),
          offset
        )
      }
      await orca.plugin.request('binary', { epoch, op: 'clear' })
      const save = button(
        tr('另存为', 'Save as') + ' · ' + f.name,
        async () => {
          if (!orca.files || state.epoch !== epoch) throw Error()
          const r = await orca.files.saveAs({
            data: data.buffer,
            suggestedName: f.name,
            mimeType: 'application/octet-stream'
          })
          if (r.status === 'saved') {
            data.fill(0)
            save.remove()
          }
        },
        true
      )
      save.focus()
    })
  }
}
function render() {
  root.replaceChildren()
  if (state.stage === 'locked') add('p', tr('需要可用的系统钥匙串。', 'System keyring required.'))
  else if (state.bound) {
    if (state.ready) files()
    else
      add(
        'p',
        tr(
          '请在微信面板恢复连接，并先用手机发「测试」。',
          'Resume in WeChat and send ping from your phone first.'
        )
      )
  } else {
    add('h2', tr('配对本人微信', 'Pair your WeChat'))
    add(
      'p',
      tr(
        '先在微信面板授权 Bot 聊天。二维码仅在本机生成，请勿分享。',
        'Grant a Bot chat in WeChat first. Keep this locally generated code private.'
      )
    )
    const stage = state.stage
    if (stage === 'confirm') {
      add(
        'p',
        tr(
          '仅在刚才由你本人扫码时确认。确认后开始接收。',
          'Confirm only if you just scanned this code yourself. This starts reception.'
        )
      )
      button(tr('确认是我', 'I scanned it'), () => refresh('confirm'), true)
    } else if (stage === 'pin') {
      const input = add('input')
      input.type = 'password'
      input.inputMode = 'numeric'
      input.placeholder = tr('手机显示的数字', 'Digits shown on phone')
      input.autocomplete = 'off'
      input.maxLength = 10
      const submit = button(
        tr('验证', 'Verify'),
        async () => {
          const pin = input.value
          input.value = ''
          await refresh('pin', pin)
        },
        true
      )
      input.onkeydown = (e) => {
        if (e.key === 'Enter') submit.click()
      }
      input.focus()
    } else {
      if (state.content) draw(state.content)
      if (stage === 'scanned') add('p', tr('请在手机确认', 'Confirm on your phone'))
      if (stage === 'retry') add('p', tr('正在重连', 'Reconnecting'))
      if (stage === 'expired' || stage === 'error')
        add('p', tr('配对未完成，请重新获取。', 'Pairing incomplete. Get a new code.'))
      button(
        stage === 'idle' ? tr('获取二维码', 'Get code') : tr('刷新二维码', 'Refresh code'),
        () => refresh('start'),
        true
      )
    }
    if (stage !== 'idle') button(tr('取消', 'Cancel'), () => refresh('cancel'))
  }
  root.append(notice)
}
orca.plugin.on('refresh', () => void refresh())
void refresh()
