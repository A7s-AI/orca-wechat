import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Bots, correlated } from '../src/bots.ts'
import { randomUUID } from 'node:crypto'
const bot = { name: 'sample', id: randomUUID() },
  chat = { title: 'task', id: randomUUID() }
const receipt = { session: chat.id, request: randomUUID(), prompt: 'fixture' }
const signal = new AbortController().signal
const user = { kind: 'message', role: 'user', text: receipt.prompt },
  answer = { kind: 'message', role: 'assistant', text: 'synthetic answer' }
const history = { kind: 'chat', orcaSessionId: chat.id, entries: [user, answer] }
test('only project open chats, discard previews, arguments never form shell commands', async () => {
  const commands: string[][] = []
  const local = new Bots(async (args) => {
    commands.push(args)
    if (args[1] === 'list') return { bots: [bot, { ...bot, paused: true }] }
    if (args[1] === 'chats')
      return {
        bot: bot.name,
        chats: [
          { ...chat, closed: false, lastSaid: 'discard' },
          { ...chat, closed: true },
          { ...chat, closed: false, home: true }
        ]
      }
    if (args[1] === 'send')
      return {
        status: 'accepted',
        receipt: { kind: 'chat', orcaSessionId: chat.id, requestId: receipt.request }
      }
    if (args[1] === 'wait')
      return {
        status: 'done',
        turn: 'own',
        outcome: 'success',
        orcaSessionId: chat.id,
        requestId: receipt.request
      }
    return history
  })
  assert.deepEqual(await local.list(signal), [bot])
  assert.deepEqual(await local.chats(bot, signal), [chat])
  const text = 'fixture\n--now $(ignored)'
  const r = await local.send({ bot, chat }, text, signal)
  assert.equal(r.request, receipt.request)
  assert.deepEqual(commands[2], [
    'agent',
    'send',
    '--id',
    'orca_session_id:' + chat.id,
    '--text',
    text
  ])
  assert.deepEqual(await local.wait(receipt, signal), { reply: answer.text })
  assert.deepEqual(commands[4], ['agent', 'read', 'orca_session_id:' + chat.id, '--limit', '100'])
  await assert.rejects(local.send({ bot, chat: { ...chat, id: 'outside' } }, 'x', signal))
})
test('fenced, shared, failed, unproven or blocked turns never read a transcript', async () => {
  for (const [status, turn, outcome, expected] of [
    ['done', 'shared', 'success', 'uncertain'],
    ['done', 'own', 'failure', 'failed'],
    ['timed_out', '', '', 'blocked'],
    ['unproven', '', '', 'uncertain'],
    ['fenced', '', '', 'uncertain']
  ]) {
    const host = new Bots(async (args) => {
      assert.equal(args[1], 'wait')
      return {
        status,
        turn,
        outcome,
        requestId: receipt.request,
        orcaSessionId: chat.id,
        blockedOn: 'permission'
      }
    })
    assert.equal(await host.wait(receipt, signal), expected)
  }
})
test('no latest-reply fallback on missing, truncated, mixed or mismatched history', () => {
  for (const entries of [
    [answer],
    [user, user, answer],
    [user, answer, answer],
    [user, { ...answer, shortened: true }],
    [{ ...user, text: 'different' }, answer]
  ]) {
    assert.equal(correlated({ ...history, entries }, receipt), 'uncertain')
  }
  assert.equal(correlated({ ...history, orcaSessionId: randomUUID() }, receipt), 'uncertain')
})
