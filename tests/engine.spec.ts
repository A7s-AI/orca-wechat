import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { API, Expired, ILink, Rejected, object, type Incoming } from '../src/ilink.ts'
import { Bots, type Receipt, type Verdict } from '../src/bots.ts'
import { Engine } from '../src/engine.ts'
import type { Route, State } from '../src/model.ts'
import { empty, receive, recover, remember } from '../src/router.ts'
import { Vault } from '../src/vault.ts'

function route(name: string): Route {
  return { bot: { name, id: randomUUID() }, chat: { title: 'Sample', id: randomUUID() } }
}
const first = route('Alpha'),
  second = route('Beta')
const binding = { owner: 'fixture', bot: 'test', token: 'dummy', base: API }
function data(): State {
  return { ...empty(), binding, routes: [first, second], zh: false }
}
function msg(text: string, quote?: string): Incoming {
  return { text, ids: [randomUUID()], context: 'test', quote, media: [] }
}
function pending<T>() {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}
async function until(predicate: () => boolean) {
  for (let i = 0; i < 800; i++) {
    if (predicate()) return
    await delay(4)
  }
  assert.fail('state not reached')
}
function store(state: State) {
  return {
    state: structuredClone(state),
    async load() {
      return structuredClone(this.state)
    },
    async save(s: State) {
      this.state = structuredClone(s)
    },
    async clear() {
      this.state = empty()
    }
  }
}
function fixture(state = data()) {
  const db = store(state)
  const responses: string[] = []
  const jobs = new Map<string, ReturnType<typeof pending<Verdict>>>()
  const bridge = new ILink(async () => {
    throw Error('no network')
  })
  bridge.poll = async () => new Promise(() => {})
  bridge.send = async (_b, _token, i) => {
    responses.push(String(object(i.text_item).text))
    return String(responses.length)
  }
  const bot = new Bots(async () => {
    throw Error('no CLI')
  })
  bot.send = async (r, prompt) => {
    jobs.set(r.chat.id, pending())
    return { session: r.chat.id, prompt, request: randomUUID() }
  }
  bot.wait = async (r) => jobs.get(r.session)!.promise
  const engine = new Engine(db, bridge, bot)
  return { db, engine, bridge, bot, jobs, responses }
}
test('quote IDs and task numbers cannot override one another or authorize a different Bot', () => {
  const s = data(),
    a = msg('first'),
    b = msg('@Beta second')
  receive(s, a)
  receive(s, b)
  receive(s, a)
  assert.equal(s.tasks.length, 2)
  s.tasks.forEach((t) => (t.phase = 'answered'))
  remember(s, 'server', 1)
  for (const question of [
    msg('#2 more', 'server'),
    msg('#1 more', 'unknown'),
    msg('#1 #2 ambiguous'),
    msg('@Beta override', 'server'),
    msg('do more')
  ]) {
    receive(s, question)
    assert.match(s.out.at(-1)!.text, /Choose/)
    assert.ok(s.tasks.every((t) => t.phase === 'answered'))
  }
  receive(s, msg('follow up', 'server'))
  assert.equal(s.tasks.find((t) => t.n === 1)?.input, 'follow up')
  assert.equal(s.tasks.find((t) => t.n === 2)?.input, 'second')
  receive(s, msg('#2 next'))
  assert.equal(s.tasks.find((t) => t.n === 2)?.input, 'next')
  receive(s, msg('#2 another'))
  assert.equal(s.tasks.find((t) => t.n === 2)?.input, 'next')
})
test('only explicitly published text is retrievable, with deterministic pagination', () => {
  const s = data()
  receive(s, msg('review'))
  const t = s.tasks[0]
  t.answer = 'unshared'
  t.phase = 'answered'
  receive(s, msg('result #1'))
  assert.ok(!s.out.at(-1)!.text.includes(t.answer))
  t.published = 'A'.repeat(750) + 'end'
  receive(s, msg('more #1 2'))
  assert.match(s.out.at(-1)!.text, /end\n2\/2/)
  receive(s, msg('search review'))
  assert.match(s.out.at(-1)!.text, /#1/)
})
test('unsafe and torn vault writes never replace the last committed cursor', async () => {
  const m = new Map<string, string>()
  let fail = false
  const secrets = {
    async get(k: string) {
      return m.get(k) ?? null
    },
    async set(k: string, v: string) {
      assert.ok(v.length <= 65536)
      if (fail && k === 'wechat-v1') throw Error()
      m.set(k, v)
    },
    async delete(k: string) {
      m.delete(k)
    }
  }
  const vault = new Vault<State>(secrets),
    s = data()
  s.cursor = 'committed'
  s.seen = Array.from({ length: 3000 }, () => randomUUID())
  await vault.save(s)
  fail = true
  await assert.rejects(vault.save({ ...s, cursor: 'torn' }))
  assert.equal((await vault.load())?.cursor, 'committed')
  for (const k of m.keys()) if (k.endsWith('-1-0')) m.delete(k)
  await assert.rejects(vault.load())
  await vault.clear()
  assert.equal(m.size, 0)
})
test('an accepted phone scan alone does not bind, PIN and desktop confirmation are required', async (t) => {
  const s = data()
  delete s.binding
  const { engine, bridge, db } = fixture(s)
  t.after(() => engine.close())
  bridge.start = async () => ({ qr: 'fixture', content: 'sample' })
  bridge.check = async (_base, _qr, pin) =>
    pin ? { state: 'confirmed', binding } : { state: 'need_verifycode' }
  await engine.init()
  await engine.pair('start')
  await until(() => engine.transfer().stage === 'pin')
  await assert.rejects(engine.pair('pin', 'wrong'))
  await engine.pair('pin', '0000')
  await until(() => engine.transfer().stage === 'confirm')
  assert.equal(db.state.binding, undefined)
  assert.equal(engine.transfer().content, undefined)
  await engine.pair('confirm')
  assert.ok(engine.view().bound)
  assert.ok(!JSON.stringify(engine.view()).includes(binding.token))
  await engine.action({ op: 'unlink', epoch: engine.view().epoch })
  assert.equal(engine.view().routes.length, 0)
  assert.equal(engine.view().bound, false)
})
test('cursor, dedup and review commit before any acknowledgement, CLI waits for approval', async (t) => {
  const { engine, bridge, db, jobs } = fixture()
  t.after(() => engine.close())
  const item = msg('fixture request')
  bridge.poll = async (_b, cursor) =>
    cursor ? new Promise(() => {}) : { messages: [item, item], cursor: 'page2' }
  let committed = false
  bridge.send = async () => {
    committed =
      db.state.cursor === 'page2' &&
      db.state.tasks.length === 1 &&
      db.state.out[0].inFlight === true
    return '42'
  }
  await engine.init()
  await until(() => engine.state.tested)
  assert.ok(committed)
  assert.equal(jobs.size, 0)
  assert.equal(engine.state.refs.at(-1)?.[0], '42')
  assert.equal(engine.view().tasks[0].phase, 'review')
})
test('two conversations complete out of order, manual and automatic return stay separate', async (t) => {
  const state = data()
  receive(state, msg('first'))
  receive(state, msg('@Beta second'))
  const { engine, jobs, responses } = fixture(state)
  t.after(() => engine.close())
  await engine.init()
  for (const row of engine.state.tasks)
    await engine.action({
      epoch: state.epoch,
      op: 'review',
      n: row.n,
      turn: row.turn,
      auto: row.n === 2
    })
  await until(() => engine.state.tasks.every((t) => t.phase === 'accepted'))
  jobs.get(second.chat.id)!.resolve({ reply: 'second result' })
  await until(() => responses.some((x) => x.includes('second result')))
  jobs.get(first.chat.id)!.resolve({ reply: 'manual result' })
  await until(
    () => engine.state.tasks.every((t) => t.phase === 'answered') && !engine.state.out.length
  )
  assert.ok(!responses.some((x) => x.includes('manual result')))
  assert.match(responses.find((x) => x.includes('second result'))!, /Beta · #2/)
  assert.equal(engine.state.tasks.find((t) => t.n === 1)?.published, undefined)
  const row = engine.state.tasks.find((t) => t.n === 1)!
  await engine.action({ epoch: state.epoch, op: 'finish', n: 1, turn: row.turn, value: 'reviewed' })
  await until(() => responses.some((x) => x.includes('reviewed')))
  assert.equal(engine.state.tasks.find((t) => t.n === 1)?.phase, 'completed')
})
test('restarts fence indeterminate delivery and submission but resume known receipts', async (t) => {
  const s = data()
  receive(s, msg('first'))
  receive(s, msg('@Beta next'))
  const [b, a] = s.tasks
  b.phase = 'dispatching'
  s.out[0].inFlight = true
  a.phase = 'accepted'
  a.receipt = { session: first.chat.id, prompt: 'example', request: randomUUID() }
  recover(s)
  assert.equal(a.delivery, 'unknown')
  assert.equal(b.phase, 'uncertain')
  const { engine, bot, jobs, responses } = fixture(s)
  t.after(() => engine.close())
  bot.wait = async (r: Receipt) =>
    r.request === a.receipt!.request ? { reply: 'resumed' } : 'uncertain'
  await engine.init()
  await until(() => engine.state.tasks[1].phase === 'answered' && !engine.state.out.length)
  assert.equal(jobs.size, 0)
  assert.equal(responses.filter((x) => x.startsWith('Alpha')).length, 1)
})
test('pause and unlink fence late responses, old actions cannot mutate a new binding', async (t) => {
  const s = data()
  receive(s, msg('old task'))
  const { engine, jobs, responses } = fixture(s)
  t.after(() => engine.close())
  await engine.init()
  const epoch = s.epoch
  await engine.action({ epoch, op: 'review', turn: s.tasks[0].turn, n: 1, auto: true })
  await until(() => engine.state.tasks[0].phase === 'accepted')
  await engine.action({ epoch, op: 'pause' })
  await engine.action({ epoch, op: 'unlink' })
  jobs.get(first.chat.id)!.resolve({ reply: 'old answer' })
  await delay(10)
  assert.equal(engine.state.tasks.length, 0)
  assert.ok(!responses.some((x) => x.includes('old answer')))
  await assert.rejects(engine.action({ epoch, op: 'resume' }))
})
test('a disconnected poll resumes from the last saved cursor and expiry stops all jobs', async (t) => {
  const s = data()
  s.cursor = 'prior'
  const { engine, bridge } = fixture(s)
  t.after(() => engine.close())
  let calls = 0
  bridge.poll = async (_b, cursor) => {
    assert.equal(cursor, 'prior')
    if (++calls === 1) throw Error('offline')
    throw new Expired()
  }
  await engine.init()
  await until(() => engine.view().expired)
  assert.equal(calls, 2)
  assert.equal(engine.view().online, false)
})
for (const error of [new Error(), new Rejected()])
  test('no blind retries for ' + (error instanceof Rejected ? 'refusal' : 'timeout'), async (t) => {
    const s = data()
    receive(s, msg('first'))
    const { engine, bridge } = fixture(s)
    t.after(() => engine.close())
    let count = 0
    bridge.send = async () => {
      count++
      throw error
    }
    await engine.init()
    await until(() => !engine.state.out.length)
    assert.equal(count, 1)
    assert.equal(engine.state.tasks[0].delivery, error instanceof Rejected ? 'rejected' : 'unknown')
  })
test('desktop handoff only shares authored text and revocation drops task access', async (t) => {
  const s = data()
  s.context = 'fixture'
  const { engine, responses } = fixture(s)
  t.after(() => engine.close())
  await engine.init()
  const epoch = s.epoch,
    id = first.chat.id
  await engine.action({ op: 'share', epoch, id, value: 'approved summary' })
  await until(() => responses.length === 1)
  assert.match(responses[0], /approved summary/)
  await engine.action({ op: 'revoke', epoch, id })
  assert.equal(engine.view().tasks.length, 0)
  await assert.rejects(engine.action({ op: 'share', epoch, id, value: 'denied' }))
})
test('media arrives independently of busy tasks and is saved only on request', async (t) => {
  const s = data()
  receive(s, msg('active'))
  const media = {
    image: false,
    name: 'fixture.txt',
    url: 'https://novac2c.cdn.weixin.qq.com/c2c/download'
  }
  receive(s, { ...msg(''), media: [media] })
  const { engine, bridge } = fixture(s)
  t.after(() => engine.close())
  let reads = 0
  bridge.download = async () => {
    reads++
    return Buffer.from('example')
  }
  await engine.init()
  const f = engine.transfer().files[0]
  assert.equal(f.name, media.name)
  assert.equal(reads, 0)
  assert.equal((await engine.download(s.epoch, f.n, f.turn, f.i)).length, 7)
  await engine.action({ op: 'pause', epoch: s.epoch })
  await assert.rejects(engine.download(s.epoch, f.n, f.turn, f.i))
  assert.equal(reads, 1)
})
test('phone confirmation is a separate step and old grants cannot cross unlink', async (t) => {
  const s = data()
  receive(s, msg('ping'))
  const { engine, bridge } = fixture(s)
  t.after(() => engine.close())
  await engine.init()
  await until(() => engine.view().tested)
  assert.equal(engine.view().verified, false)
  await engine.action({ op: 'verify', epoch: s.epoch })
  assert.equal(engine.view().verified, true)
  await engine.action({ op: 'unlink', epoch: s.epoch })
  const next = engine.state.epoch
  await assert.rejects(engine.pair('start'))
  await engine.action({ op: 'grant', epoch: next }, second)
  bridge.start = async () => ({ qr: 'test', content: 'test' })
  bridge.check = async () => ({ state: 'confirmed', binding: { ...binding, owner: 'second' } })
  await engine.pair('start')
  await until(() => engine.transfer().stage === 'confirm')
  await engine.pair('confirm')
  assert.notEqual(engine.state.epoch, next)
  assert.deepEqual(engine.state.routes, [second])
  assert.equal(engine.state.context, '')
  assert.equal(engine.state.verified, false)
  await assert.rejects(engine.action({ op: 'unlink', epoch: s.epoch }))
})
test('no acceptance or cursor advance if encrypted storage fails', async (t) => {
  const s = data(),
    { engine, db, bridge, responses } = fixture(s)
  t.after(() => engine.close())
  bridge.poll = async () => ({ messages: [msg('uncommitted')], cursor: 'not-saved' })
  const save = db.save.bind(db)
  db.save = async (s) => {
    if (s.cursor) throw Error('not available')
    await save(s)
  }
  await engine.init()
  await until(() => engine.locked)
  assert.equal(db.state.cursor, '')
  assert.equal(responses.length, 0)
})
test('long backlogs drain in bounded batches before moving the cursor', async (t) => {
  const { engine, bridge, db, responses } = fixture()
  t.after(() => engine.close())
  const rows = Array.from({ length: 70 }, () => msg('status'))
  bridge.poll = async (_b, cursor) =>
    cursor ? new Promise(() => {}) : { messages: rows, cursor: 'next' }
  await engine.init()
  await until(() => db.state.cursor === 'next' && !db.state.out.length)
  assert.equal(db.state.seen.length, 70)
  assert.equal(responses.length, 70)
})
