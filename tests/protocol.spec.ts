import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  API,
  ILink,
  Expired,
  Rejected,
  parse,
  incoming,
  endpoint,
  object,
  type Wire
} from '../src/ilink.ts'
import { matrix } from '../src/matrix.js'

const binding = { owner: 'fixture-owner', bot: 'fixture-bot', token: 'synthetic', base: API }
const signal = new AbortController().signal
const response = (x: unknown) => new Response(JSON.stringify(x))
function fake(fn: (url: URL, body: Wire, init: RequestInit) => unknown) {
  return new ILink(async (u, i = {}) => {
    assert.equal(i.redirect, 'error')
    const b = typeof i.body === 'string' ? JSON.parse(i.body) : {}
    const d = fn(new URL(String(u)), b, i)
    return d instanceof Response ? d : response(d)
  })
}
test('self pairing has no token, PIN only goes to polling, host is constrained', async () => {
  const link = fake((u, body, i) => {
    assert.equal(u.origin, API)
    assert.equal(new Headers(i.headers).has('authorization'), false)
    if (i.method === 'POST') {
      assert.deepEqual(body, { local_token_list: [] })
      assert.equal(u.searchParams.get('bot_type'), '3')
      return { qrcode: 'fixture', qrcode_img_content: 'offline' }
    }
    assert.equal(u.searchParams.get('qrcode'), 'fixture')
    assert.equal(u.searchParams.has('verify_code'), true)
    return {
      status: 'confirmed',
      ilink_user_id: binding.owner,
      ilink_bot_id: binding.bot,
      bot_token: binding.token
    }
  })
  const p = await link.start(signal)
  const code = matrix(p.content)
  assert.equal(code.size ** 2, code.data.length)
  assert.ok((await link.check(API, p.qr, '0000', signal)).binding)
  for (const value of [
    'http://ilinkai.weixin.qq.com',
    'https://ilinkai.weixin.qq.com.example.org',
    'https://user@ilinkai.weixin.qq.com',
    'https://127.0.0.1',
    'https://ilinkai.weixin.qq.com:444'
  ])
    assert.throws(() => endpoint(value))
  assert.throws(() => endpoint(API, true))
})
test('user binding, exact 64-bit ID, quote and existing voice transcript only', () => {
  const m = {
    ...parse('{"message_id":9123456789012345678}'),
    from_user_id: binding.owner,
    to_user_id: binding.bot,
    message_type: 1,
    message_state: 2,
    context_token: 'example',
    item_list: [
      {
        type: 3,
        voice_item: { text: 'example task' },
        ref_msg: {
          svr_id: '7',
          title: 'untrusted',
          message_item: { text_item: { text: 'ignored' } }
        }
      }
    ]
  }
  const v = incoming(m, binding)!
  assert.deepEqual(v.ids, ['9123456789012345678'])
  assert.equal(v.quote, '7')
  assert.equal(v.text, 'example task')
  for (const diff of [
    { from_user_id: 'another' },
    { to_user_id: 'another' },
    { group_id: 'group' },
    { message_state: 1 },
    { message_type: 2 },
    { context_token: '' },
    { message_id: 0 },
    { delete_time_ms: 123 }
  ]) {
    assert.equal(incoming({ ...m, ...diff }, binding), undefined)
  }
})
test('poll preserves cursor on empty result, business expiry and unknown send are distinct', async () => {
  const link = fake((u, b, i) => {
    assert.equal(u.pathname, '/ilink/bot/getupdates')
    assert.equal(b.get_updates_buf, 'cursor')
    assert.equal(new Headers(i.headers).has('authorization'), true)
    assert.equal(object(b.base_info).channel_version, '3.0.1/orca-wechat-0.1.0')
    return { ret: 0, msgs: [], get_updates_buf: '' }
  })
  assert.equal((await link.poll(binding, 'cursor', signal)).cursor, 'cursor')
  await assert.rejects(fake(() => ({ ret: 0, errcode: -14 })).poll(binding, '', signal), Expired)
  await assert.rejects(fake(() => ({ ret: 7 })).send(binding, 'x', {}, signal), Rejected)
  await assert.rejects(fake(() => ({})).send(binding, 'x', {}, signal), /unknown/)
})
for (const image of [true, false])
  test('encrypted CDN transfer and safe filenames · ' + (image ? 'PNG' : 'file'), async () => {
    const raw = image ? Buffer.from('89504e470d0a1a0a', 'hex') : Buffer.from('synthetic document')
    let encrypted = Buffer.alloc(0) as Buffer
    const link = fake((u, b, i) => {
      if (u.pathname.endsWith('/getuploadurl')) {
        assert.equal(b.rawsize, raw.length)
        assert.equal(b.media_type, image ? 1 : 3)
        return { upload_param: 'fixture' }
      }
      assert.equal(new Headers(i.headers).has('authorization'), false)
      if (i.method === 'POST') {
        encrypted = Buffer.from(i.body as Uint8Array)
        assert.notDeepEqual(encrypted, raw)
        assert.equal(encrypted.length % 16, 0)
        return new Response(null, { headers: { 'x-encrypted-param': 'fixture' } })
      }
      return new Response(new Uint8Array(encrypted))
    })
    const item = await link.upload(binding, image ? 'sample.png' : '../sample.txt', raw, signal)
    const msg = incoming(
      {
        message_id: 1,
        message_type: 1,
        context_token: 'x',
        from_user_id: binding.owner,
        item_list: [item]
      },
      binding
    )!
    assert.ok(!msg.media[0].name.includes('/'))
    assert.deepEqual(await link.download(msg.media[0], signal), raw)
  })
