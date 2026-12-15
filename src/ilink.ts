import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto'

export const API = 'https://ilinkai.weixin.qq.com'
const CDN = 'https://novac2c.cdn.weixin.qq.com/c2c'
export const MAX_FILE = 8 * 1024 * 1024
const version = '3.0.1'
const app = { 'iLink-App-Id': 'bot', 'iLink-App-ClientVersion': String(0x030001) }
export type Binding = { owner: string; bot: string; base: string; token: string; since?: number }
export type Media = { name: string; url: string; key?: string; image: boolean }
export type Incoming = {
  ids: string[]
  context: string
  text: string
  quote?: string
  media: Media[]
}
export type Wire = Record<string, unknown>
export class Expired extends Error {}
export class Rejected extends Error {}
export function required(s: unknown, max = 4096): string {
  if (typeof s !== 'string' || !s.trim() || s.length > max) throw Error('invalid field')
  return s
}
export function object(x: unknown): Wire {
  return x && typeof x === 'object' && !Array.isArray(x) ? (x as Wire) : {}
}
function id(x: unknown) {
  if (typeof x === 'number' && Number.isSafeInteger(x) && x !== 0) return String(x)
  return typeof x === 'string' && x.length <= 128 && x !== '0' ? x : ''
}
// Never round two 64-bit server IDs into the same routing key.
export function parse(text: string) {
  return object(
    JSON.parse(text, (key: string, value: unknown, context?: { source?: string }) => {
      if (
        ['message_id', 'msg_id', 'svr_id', 'seq'].includes(key) &&
        typeof value === 'number' &&
        !Number.isSafeInteger(value)
      )
        return context?.source && /^-?\d+$/.test(context.source) ? context.source : undefined
      return value
    })
  )
}
export function endpoint(value: unknown, cdn = false) {
  const u = new URL(required(value, 8192))
  const allowed = cdn
    ? /^(?:[a-z0-9-]+\.)*cdn\.weixin\.qq\.com$/
    : /^ilink[a-z0-9-]*\.weixin\.qq\.com$/
  if (u.protocol !== 'https:' || u.port || u.username || u.password || !allowed.test(u.hostname))
    throw Error('endpoint')
  return cdn ? u.href : u.origin
}
async function bytes(res: Response, limit: number) {
  if (!res.ok || !res.body) throw Error('transport')
  let size = 0
  const chunks: Uint8Array[] = []
  const reader = res.body.getReader()
  try {
    while (true) {
      const part = await reader.read()
      if (part.done) break
      if ((size += part.value.length) > limit) throw Error('too large')
      chunks.push(part.value)
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  return Buffer.concat(chunks)
}
function attachment(item: Wire): Media {
  const image = item.type === 2
  const a = object(image ? item.image_item : item.file_item),
    media = object(a.media)
  const url = endpoint(
    media.full_url ||
      CDN +
        '/download?encrypted_query_param=' +
        encodeURIComponent(required(media.encrypt_query_param)),
    true
  )
  let key: string | undefined
  if (image && a.aeskey) key = required(a.aeskey, 32)
  else if (media.aes_key) {
    const k = Buffer.from(required(media.aes_key, 128), 'base64')
    key = k.length === 16 ? k.toString('hex') : k.toString('utf8')
  }
  if (key ? !/^[\da-f]{32}$/i.test(key) : !image) throw Error('media key')
  const name = image
    ? 'image.jpg'
    : String(a.file_name || 'attachment')
        .replace(/[^\p{Letter}\p{Number}._ -]/gu, '_')
        .replace(/^\.+/, '')
        .slice(0, 100) || 'file'
  return { image, name, key, url }
}
export function incoming(x: unknown, b: Binding): Incoming | undefined {
  const m = object(x)
  if (
    m.from_user_id !== b.owner ||
    (m.to_user_id && m.to_user_id !== b.bot) ||
    m.group_id ||
    m.message_type !== 1 ||
    m.delete_time_ms ||
    m.message_state === 1 ||
    !Array.isArray(m.item_list)
  )
    return
  if (b.since && typeof m.create_time_ms === 'number' && m.create_time_ms < b.since) return
  const items = m.item_list.map(object)
  const ids = [id(m.message_id), ...items.map((i) => id(i.msg_id))].filter(Boolean)
  if (!ids.length && id(m.client_id)) ids.push('client/' + id(m.client_id))
  if (!ids.length || !m.context_token) return
  const refs = items.filter((i) => i.ref_msg).map((i) => id(object(i.ref_msg).svr_id) || '?')
  const quote = refs.length ? (new Set(refs).size === 1 ? refs[0] : '?') : undefined
  const text = items
    .map((i) =>
      i.type === 1 ? object(i.text_item).text : i.type === 3 ? object(i.voice_item).text : undefined
    )
    .filter((t) => typeof t === 'string')
    .join('\n')
    .trim()
  const media = items
    .filter((i) => i.type === 2 || i.type === 4)
    .slice(0, 4)
    .map(attachment)
  return { ids, context: required(m.context_token, 8192), text, quote, media }
}
export class ILink {
  private http: typeof fetch
  constructor(http = fetch) {
    this.http = http
  }
  private async call(base: string, path: string, signal: AbortSignal, body?: Wire, b?: Binding) {
    const headers: Record<string, string> = { ...app }
    if (body)
      Object.assign(headers, {
        'Content-Type': 'application/json',
        AuthorizationType: 'ilink_bot_token',
        'X-WECHAT-UIN': Buffer.from(String(randomBytes(4).readUInt32BE())).toString('base64')
      })
    if (b) {
      headers.Authorization = 'Bearer ' + b.token
      body = {
        ...body,
        base_info: {
          channel_version: version + '/orca-wechat-0.1.0',
          bot_agent: 'OrcaWeChat/0.1.0'
        }
      }
    }
    const res = await this.http(endpoint(base) + '/ilink/bot/' + path, {
      method: body ? 'POST' : 'GET',
      headers,
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(40000)])
    })
    if (res.status === 401 && b) throw new Expired()
    if (res.status >= 400 && res.status < 500 && res.status !== 408) throw new Rejected()
    const data = parse((await bytes(res, 2 * 1024 * 1024)).toString())
    if (data.ret === -14 || data.errcode === -14) throw new Expired()
    if ([data.ret, data.errcode].some((v) => v !== undefined && v !== 0)) throw new Rejected()
    return data
  }
  async start(s: AbortSignal) {
    const d = await this.call(API, 'get_bot_qrcode?bot_type=3', s, { local_token_list: [] })
    return { qr: required(d.qrcode), content: required(d.qrcode_img_content, 1800) }
  }
  async check(base: string, qr: string, pin: string, s: AbortSignal) {
    const params = new URLSearchParams({ qrcode: qr })
    if (pin) params.set('verify_code', pin)
    const d = await this.call(base, 'get_qrcode_status?' + params, s)
    const state = required(d.status, 80)
    if (state === 'confirmed')
      return {
        state,
        binding: {
          owner: required(d.ilink_user_id, 256),
          bot: required(d.ilink_bot_id, 256),
          token: required(d.bot_token),
          base: endpoint(d.baseurl || base)
        }
      }
    if (state === 'scaned_but_redirect')
      return { state, base: endpoint('https://' + required(d.redirect_host)) }
    return { state }
  }
  async poll(b: Binding, cursor: string, s: AbortSignal) {
    const d = await this.call(b.base, 'getupdates', s, { get_updates_buf: cursor }, b)
    if (d.ret !== 0 || (d.msgs !== undefined && !Array.isArray(d.msgs))) throw Error('poll')
    const messages: Incoming[] = []
    for (const m of (d.msgs ?? []) as unknown[]) {
      try {
        const v = incoming(m, b)
        if (v) messages.push(v)
      } catch {
        /* malformed item from the wire */
      }
    }
    return { messages, cursor: d.get_updates_buf ? required(d.get_updates_buf, 32768) : cursor }
  }
  async send(b: Binding, context: string, item: Wire, s: AbortSignal) {
    const d = await this.call(
      b.base,
      'sendmessage',
      s,
      {
        msg: {
          from_user_id: '',
          to_user_id: b.owner,
          client_id: randomUUID(),
          message_type: 2,
          message_state: 2,
          context_token: required(context, 8192),
          item_list: [item]
        }
      },
      b
    )
    if (d.ret !== 0) throw Error('unknown')
    return id(d.message_id) || id(d.svr_id) || id(object(d.msg).message_id)
  }
  async download(m: Media, s: AbortSignal) {
    const raw = await bytes(
      await this.http(endpoint(m.url, true), {
        redirect: 'error',
        signal: AbortSignal.any([s, AbortSignal.timeout(30000)])
      }),
      MAX_FILE + 16
    )
    if (!m.key && m.image && raw.length <= MAX_FILE) return raw
    const cipher = createDecipheriv('aes-128-ecb', Buffer.from(required(m.key), 'hex'), null)
    const data = Buffer.concat([cipher.update(raw), cipher.final()])
    if (data.length > MAX_FILE) throw Error('size')
    return data
  }
  async upload(b: Binding, name: string, data: Buffer, s: AbortSignal) {
    if (!data.length || data.length > MAX_FILE) throw Error('size')
    const image =
      /\.(png|jpe?g)$/i.test(name) &&
      (data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ||
        data.subarray(0, 3).toString('hex') === 'ffd8ff')
    const key = randomBytes(16),
      filekey = randomBytes(16).toString('hex')
    const cipher = createCipheriv('aes-128-ecb', key, null)
    const encrypted = Buffer.concat([cipher.update(data), cipher.final()])
    const md5 = createHash('md5').update(data).digest('hex')
    const d = await this.call(
      b.base,
      'getuploadurl',
      s,
      {
        filekey,
        media_type: image ? 1 : 3,
        to_user_id: b.owner,
        rawsize: data.length,
        rawfilemd5: md5,
        filesize: encrypted.length,
        no_need_thumb: true,
        aeskey: key.toString('hex')
      },
      b
    )
    const url = endpoint(
      d.upload_full_url ||
        CDN +
          '/upload?encrypted_query_param=' +
          encodeURIComponent(required(d.upload_param)) +
          '&filekey=' +
          filekey,
      true
    )
    const res = await this.http(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array(encrypted),
      redirect: 'error',
      signal: AbortSignal.any([s, AbortSignal.timeout(30000)])
    })
    if (res.status !== 200) throw Error('upload')
    const media = {
      encrypt_query_param: required(res.headers.get('x-encrypted-param')),
      aes_key: Buffer.from(key.toString('hex')).toString('base64'),
      encrypt_type: 1
    }
    return image
      ? { type: 2, image_item: { media, mid_size: encrypted.length } }
      : {
          type: 4,
          file_item: { media, file_name: required(name, 200), len: String(data.length), md5 }
        }
  }
}
