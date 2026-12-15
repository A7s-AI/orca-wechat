import { words } from './words.ts'
import { randomUUID } from 'node:crypto'
import type { State, Task, Route, Phase } from './model.ts'
import type { Incoming } from './ilink.ts'

export function empty(): State {
  return {
    cursor: '',
    context: '',
    paused: false,
    expired: false,
    verified: false,
    tested: false,
    zh: true,
    routes: [],
    tasks: [],
    next: 1,
    seen: [],
    refs: [],
    inbox: [],
    out: [],
    epoch: randomUUID(),
    delivery: 'none',
    file: 'none'
  }
}
export const active = (s: State) => !!s.binding && !s.paused && !s.expired
export const allowed = (s: State, t: Task) =>
  s.routes.some((r) => r.chat.id === t.route.chat.id && r.bot.id === t.route.bot.id)
export const busy = (t: Task) =>
  ['review', 'dispatching', 'accepted', 'blocked', 'uncertain'].includes(t.phase)
export const label = (t: Task) => t.route.bot.name + ' · #' + t.n + ' ' + t.title
export function queue(s: State, text: string, t?: Task, token = s.context) {
  if (!token || s.out.length >= 64) throw Error('queue')
  const content = t ? label(t) + '\n' + text : text
  s.out.push({ text: content.slice(0, 1800), n: t?.n, token })
  if (t) t.delivery = 'queued'
  s.delivery = 'queued'
}
export function create(s: State, route: Route, title: string, phase: Phase): Task {
  if (s.tasks.length >= 32 || s.tasks.some((t) => t.route.chat.id === route.chat.id))
    throw Error('choose a fresh chat')
  const t: Task = {
    n: s.next++,
    route,
    title: title.replace(/\s+/g, ' ').slice(0, 48),
    updated: Date.now(),
    phase,
    delivery: 'none',
    input: '',
    media: [],
    turn: randomUUID()
  }
  s.tasks.unshift(t)
  return t
}
export function remember(s: State, id: string, n: number) {
  if (!id || id === '?' || id.startsWith('client/')) return
  const previous = s.refs.find((x) => x[0] === id)
  if (previous) {
    if (previous[1] !== n) previous[1] = 0
    return
  }
  s.refs.push([id, n])
  s.refs = s.refs.slice(-2048)
}
export function receive(s: State, m: Incoming) {
  if (!active(s) || m.ids.some((id) => s.seen.includes(id))) return
  s.seen = [...s.seen, ...m.ids].slice(-4096)
  s.context = m.context
  const l = (zh: string, en: string) => (s.zh ? zh : en)
  const say = (text: string, t?: Task) => queue(s, text, t, m.context)
  const tasks = s.tasks.filter((t) => allowed(s, t)).sort((a, b) => b.updated - a.updated)
  const list = (rows: Task[]) =>
    rows
      .slice(0, 3)
      .map(
        (t) =>
          label(t) +
          ' · ' +
          words[t.phase][s.zh ? 0 : 1] +
          ' · ' +
          new Date(t.updated).toISOString().slice(0, 16).replace('T', ' ') +
          ' UTC'
      )
      .join('\n')
  const storeAttachments = () => {
    if (m.media.length) {
      s.inbox.unshift({ turn: randomUUID(), media: m.media })
      s.inbox = s.inbox.slice(0, 8)
    }
  }
  if (!m.text && m.media.length) {
    storeAttachments()
    return say(
      l('已收文件，请在电脑「配对与文件」下载。', 'File received. Download in Pair & Files.')
    )
  }
  const choose = () => {
    storeAttachments()
    return say(
      l(
        '请明确选择，用 #任务号 加问题，或在电脑授权新聊天。',
        'Choose with #number and a question, or grant a fresh chat on desktop.'
      ) +
        '\n' +
        list(tasks)
    )
  }
  if (m.text.match(/(?:^|\s)#\d+[^\d\s]/)) return choose()
  const ids = [...m.text.matchAll(/(?:^|\s)#(\d+)(?=\s|$)/g)].map((a) => Number(a[1]))
  const ref = m.quote ? s.refs.find((row) => row[0] === m.quote)?.[1] : undefined
  if ((m.quote && !ref) || new Set([...ids, ...(ref ? [ref] : [])]).size > 1) return choose()
  const n = ref ?? ids[0]
  const task = tasks.find((t) => t.n === n)
  if (n !== undefined && !task) return choose()
  let text = m.text.replace(/(?:^|\s)#\d+(?=\s|$)/g, ' ').trim()
  if (!m.media.length) {
    if (/^(ping|测试|帮助|help)$/i.test(text))
      return say(
        l(
          '已收到。发「进度」、引用任务回复，或用 #任务号 追问。交办需电脑确认。',
          'Received. Send status, quote a task or use #number. Requests need desktop review.'
        )
      )
    if (/^(进度|状态|status|tasks)$/i.test(text) || (!text && task))
      return say(list(task ? [task] : tasks) || l('暂无任务', 'No tasks'))
    const search = text.match(/^(?:搜索|search)\s+(.+)$/i)
    if (search)
      return say(
        list(tasks.filter((t) => label(t).toLowerCase().includes(search[1].toLowerCase()))) ||
          l('没有匹配任务', 'No matches')
      )
    const take = text.match(/^(?:展开|取结果|result|more)(?:\s+(\d{1,2}))?$/i)
    if (take) {
      if (!task) return choose()
      if (!task.published)
        return say(
          l('暂无已授权的结果，请在电脑核对。', 'No shared result. Check on desktop.'),
          task
        )
      const page = Number(take[1] || 1),
        chunks = Array.from(task.published)
      const total = Math.ceil(chunks.length / 750)
      if (!page || page > total) return choose()
      return say(
        chunks.slice((page - 1) * 750, page * 750).join('') +
          '\n' +
          page +
          '/' +
          total +
          (page < total ? ' · more #' + task.n + ' ' + (page + 1) : ''),
        task
      )
    }
    if (!text)
      return say(
        l(
          '未收到文字或语音转写，请发文字、图片或文件。',
          'No transcript. Send text, an image or a file.'
        )
      )
  }
  if (text.length > 3000 || text.includes('\0'))
    return say(l('请分段发送纯文本。', 'Send shorter plain text.'))
  const target = text.match(/^@([^\s]+)\s+([\s\S]+)$/)
  const routes = target ? s.routes.filter((r) => r.bot.name === target[1]) : s.routes
  if (target) {
    if (routes.length !== 1 || (task && task.route.chat.id !== routes[0].chat.id)) return choose()
    text = target[2]
  }
  if (/^[#@]/.test(text) || !routes.length) return choose()
  if (task && busy(task)) {
    storeAttachments()
    return say(
      l('上一轮尚待确认，请稍后再发。', 'Previous turn unresolved. Please resend later.'),
      task
    )
  }
  if (!task && (s.tasks.length >= 32 || tasks.some((t) => t.route.chat.id === routes[0].chat.id)))
    return choose()
  const t = task ?? create(s, routes[0], text || m.media[0].name, 'review')
  if (t.media.length) {
    s.inbox.unshift({ turn: t.turn, media: t.media })
    s.inbox = s.inbox.slice(0, 8)
  }
  t.phase = 'review'
  t.input = text
  t.media = m.media
  t.updated = Date.now()
  t.turn = randomUUID()
  delete t.answer
  delete t.receipt
  delete t.published
  delete t.auto
  for (const id of m.ids) remember(s, id, t.n)
  say(l('待电脑确认，尚未交给 Bot。', 'Waiting for desktop review.'), t)
}
export function recover(s: State) {
  if (s.file === 'sending') s.file = 'unknown'
  for (const t of s.tasks) if (t.phase === 'dispatching') t.phase = 'uncertain'
  for (const msg of s.out.filter((x) => x.inFlight)) {
    s.delivery = 'unknown'
    const t = s.tasks.find((t) => t.n === msg.n)
    if (t) t.delivery = 'unknown'
  }
  s.out = s.out.filter((x) => !x.inFlight)
}
