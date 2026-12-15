import type { OrcaWorkerApi } from 'orca/worker'
import type {} from './bridge.ts'
import { Bots } from './bots.ts'
import { Engine } from './engine.ts'
import { ILink, MAX_FILE, required } from './ilink.ts'
import type { Bot, Chat, State } from './model.ts'
import { Vault } from './vault.ts'
let close: (() => Promise<void>) | undefined
export async function deactivate() {
  await close?.()
  close = undefined
}

export default async function activate(orca: OrcaWorkerApi) {
  const bots = new Bots()
  let bin: { owner: string; epoch: string; buf: Buffer; name?: string; turn?: string } | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let signalTimer: ReturnType<typeof setTimeout> | undefined
  const clear = () => {
    clearTimeout(timer)
    bin?.buf.fill(0)
    bin = undefined
  }
  const arm = () => {
    clearTimeout(timer)
    timer = setTimeout(clear, 90000)
    timer.unref?.()
  }
  let lastStatus = ''
  function paint() {
    const v = engine.view()
    const label = v.locked
      ? 'Locked'
      : !v.bound
        ? 'Pair'
        : v.expired
          ? 'Expired'
          : v.paused
            ? 'Paused'
            : !v.online
              ? 'Connecting'
              : v.verified
                ? 'Online'
                : v.tested
                  ? 'Check phone'
                  : 'Test'
    const count = v.tasks.filter((t) => t.phase === 'review' || t.phase === 'blocked').length
    const text = 'WeChat · ' + label + (count ? ' · ' + count : '')
    if (lastStatus === text) return
    lastStatus = text
    void orca.host
      .call('statusBar.update', {
        id: 'connection',
        text,
        tooltip: 'WeChat for Orca · ' + label,
        tone:
          v.locked || v.expired
            ? 'danger'
            : v.paused || count
              ? 'warning'
              : v.online
                ? 'success'
                : 'neutral'
      })
      .catch(() => {
        lastStatus = ''
      })
  }
  const engine = new Engine(new Vault<State>(orca.secrets), new ILink(), bots, () => {
    if (!engine.transfer().ready || (bin && bin.epoch !== engine.state.epoch)) clear()
    if (signalTimer) return
    signalTimer = setTimeout(() => {
      signalTimer = undefined
      paint()
      orca.panels.post('refresh', { epoch: engine.state.epoch })
    }, 150)
  })
  close = async () => {
    clear()
    clearTimeout(signalTimer)
    await engine.close()
    clearTimeout(signalTimer)
  }
  const protection = await orca.host.call('secrets.protection').catch(() => null)
  if (protection?.status === 'os-keyring') await engine.init()
  paint()
  const pickers = new Map<string, { bots: Bot[]; bot?: Bot; chats: Chat[]; epoch: string }>()
  const guard = (actual: string, expected = 'panel') => {
    if (actual !== expected) throw Error('panel')
  }
  orca.panels.handle('view', (_, ctx) => {
    guard(ctx.panel.contributionId)
    return engine.view()
  })
  orca.panels.handle('bots', async (_, ctx) => {
    guard(ctx.panel.contributionId)
    const list = await bots.list(ctx.signal)
    pickers.clear()
    pickers.set(ctx.panel.id, { bots: list, chats: [], epoch: engine.state.epoch })
    return list
  })
  orca.panels.handle('chats', async (id, ctx) => {
    guard(ctx.panel.contributionId)
    const p = pickers.get(ctx.panel.id),
      bot = p?.bots.find((b) => b.id === id)
    if (!p || !bot) throw Error('choose bot')
    p.chats = await bots.chats(bot, ctx.signal)
    p.bot = bot
    return p.chats
  })
  orca.panels.handle('change', async (a, ctx) => {
    guard(ctx.panel.contributionId)
    const p = pickers.get(ctx.panel.id),
      chat = p?.chats.find((c) => c.id === a.id)
    const route =
      p?.bot && p.bot.id === a.bot && p.epoch === a.epoch && chat ? { bot: p.bot, chat } : undefined
    await engine.action(a, route)
    if (a.op === 'unlink') pickers.clear()
    return engine.view()
  })
  orca.panels.handle('pair', async ({ op, pin, epoch }, ctx) => {
    guard(ctx.panel.contributionId, 'transfer')
    if (op !== 'view') {
      if (engine.state.epoch !== epoch) throw Error('stale')
      await engine.pair(op, pin)
    }
    return engine.transfer()
  })
  orca.panels.handle('binary', async (a, ctx) => {
    guard(ctx.panel.contributionId, 'transfer')
    const v = engine.transfer()
    if (!v.ready || v.epoch !== a.epoch) throw Error('inactive')
    const owner = ctx.panel.id,
      epoch = a.epoch
    if (a.op === 'begin') {
      clear()
      bin = {
        owner,
        epoch,
        buf: Buffer.alloc(0),
        name: required(a.name, 200).replace(/[\/\\\x00-\x1f]/g, '_')
      }
      arm()
      return {}
    }
    if (a.op === 'download') {
      clear()
      const buf = await engine.download(epoch, a.n!, a.turn!, a.i!)
      if (!engine.transfer().ready || engine.state.epoch !== epoch || ctx.signal.aborted)
        throw Error('inactive')
      bin = { owner, epoch, buf, turn: a.turn }
      arm()
      return { size: buf.length }
    }
    if (!bin || bin.owner !== owner || bin.epoch !== epoch) throw Error('transfer')
    arm()
    if (
      a.op === 'read' &&
      bin.turn &&
      v.files.some((f) => f.turn === bin?.turn) &&
      Number.isInteger(a.offset)
    ) {
      return { bytes: bin.buf.subarray(a.offset!, a.offset! + 96000).toString('base64') }
    }
    if (a.op === 'append' && bin.name && bin.buf.length === a.offset) {
      const chunk = Buffer.from(required(a.bytes, 128000), 'base64')
      if (bin.buf.length + chunk.length > MAX_FILE) throw Error('size')
      bin.buf = Buffer.concat([bin.buf, chunk])
      return {}
    }
    if (a.op === 'send' && bin.name && bin.buf.length === a.offset) {
      const data = bin
      bin = undefined
      try {
        await engine.upload(epoch, data.name!, data.buf)
      } finally {
        data.buf.fill(0)
      }
      return {}
    }
    if (a.op === 'clear') {
      clear()
      return {}
    }
    throw Error('transfer')
  })
}
