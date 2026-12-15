import { execFile } from 'node:child_process'
import { object, required, type Wire } from './ilink.ts'

export type Bot = { id: string; name: string }
export type Chat = { id: string; title: string }
export type Route = { bot: Bot; chat: Chat }
export type Receipt = { session: string; request: string; prompt: string }
export type Verdict = 'waiting' | 'blocked' | 'uncertain' | 'failed' | { reply: string }
type Run = (args: string[], s: AbortSignal) => Promise<Wire>
function local(args: string[], signal: AbortSignal): Promise<Wire> {
  // Never search a project PATH, run through a terminal, or supply a sender identity.
  const executable = '/Applications/Orca.app/Contents/Resources/bin/orca'
  if (process.env.ORCA_CLI_COMMAND && process.env.ORCA_CLI_COMMAND !== executable)
    throw Error('other Orca installation')
  if (process.platform !== 'darwin') throw Error('platform')
  return new Promise((resolve, reject) => {
    execFile(
      executable,
      [...args, '--environment', 'local', '--json'],
      {
        signal,
        env: { ...process.env, PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
        shell: false,
        timeout: 20000,
        maxBuffer: 4 * 1024 * 1024,
        encoding: 'utf8'
      },
      (_, stdout) => {
        try {
          const data = JSON.parse(stdout)
          if (data.ok !== true) throw Error()
          resolve(object(data.result))
        } catch {
          reject(Error('Orca command unavailable'))
        }
      }
    )
  })
}
function uuid(value: unknown) {
  const v = required(value, 80).replace(/^(chat:)?orca_session_id:/, '')
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v)) throw Error('id')
  return v
}
export function correlated(d: Wire, r: Receipt): Verdict {
  if (d.kind !== 'chat' || uuid(d.orcaSessionId) !== r.session || !Array.isArray(d.entries))
    return 'uncertain'
  const rows = d.entries.map(object).filter((e) => e.kind === 'message')
  const matches = rows.filter((e) => e.role === 'user' && e.text === r.prompt && !e.shortened)
  if (matches.length !== 1) return 'uncertain'
  const tail = rows.slice(rows.indexOf(matches[0]) + 1)
  // The CLI exposes no public operation id per entry. Refuse shared, truncated or interleaved histories.
  if (tail.length !== 1 || tail[0].role !== 'assistant' || tail[0].shortened) return 'uncertain'
  return { reply: required(tail[0].text, 24000) }
}
export class Bots {
  private run: Run
  constructor(run: Run = local) {
    this.run = run
  }
  async list(s: AbortSignal): Promise<Bot[]> {
    const d = await this.run(['bot', 'list'], s)
    if (!Array.isArray(d.bots)) throw Error('list')
    return d.bots
      .map(object)
      .filter((b) => !b.paused && !b.on && !b.onClient && !b.remote && !b.server)
      .map((b) => ({ id: uuid(b.id), name: required(b.name, 128) }))
  }
  async chats(bot: Bot, s: AbortSignal): Promise<Chat[]> {
    const d = await this.run(['bot', 'chats', '--bot', uuid(bot.id)], s)
    if (d.bot !== bot.name || !Array.isArray(d.chats)) throw Error('bot')
    // The CLI includes previews. Only project open, non-home chat ids and titles into the picker.
    return d.chats
      .map(object)
      .filter((c) => c.closed === false && !c.home && !c.self)
      .map((c) => ({
        id: uuid(c.id),
        title: typeof c.title === 'string' ? c.title.slice(0, 80) : ''
      }))
  }
  async send(route: Route, prompt: string, s: AbortSignal): Promise<Receipt> {
    const session = uuid(route.chat.id)
    s.throwIfAborted()
    const d = await this.run(
      ['agent', 'send', '--id', 'orca_session_id:' + session, '--text', prompt],
      s
    )
    const r = object(d.receipt)
    if (d.status !== 'accepted' || r.kind !== 'chat' || uuid(r.orcaSessionId) !== session)
      throw Error('unproven')
    return { session, request: uuid(r.requestId), prompt }
  }
  async wait(r: Receipt, s: AbortSignal): Promise<Verdict> {
    const d = await this.run(['agent', 'wait', uuid(r.request), '--timeout', '5'], s)
    if (d.requestId !== r.request || (d.orcaSessionId && uuid(d.orcaSessionId) !== r.session))
      return 'uncertain'
    if (d.status === 'timed_out') return d.blockedOn ? 'blocked' : 'waiting'
    if (d.status === 'refused') return 'failed'
    if (d.status !== 'done' || !d.orcaSessionId || d.turn !== 'own') return 'uncertain'
    if (d.outcome !== 'success') return 'failed'
    return correlated(
      await this.run(['agent', 'read', 'orca_session_id:' + uuid(r.session), '--limit', '100'], s),
      r
    )
  }
  async open(route: Route, s: AbortSignal) {
    await this.run(
      [
        'bot',
        'chats',
        'open',
        'chat:orca_session_id:' + uuid(route.chat.id),
        '--bot',
        uuid(route.bot.id),
        '--focus'
      ],
      s
    )
  }
}
