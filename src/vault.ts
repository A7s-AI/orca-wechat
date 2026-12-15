import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { createHash } from 'node:crypto'
type Secrets = {
  get(k: string): Promise<string | null>
  set(k: string, v: string): Promise<void>
  delete(k: string): Promise<void>
}
const N = 12,
  width = 48000
const hash = (v: string) => createHash('sha256').update(v).digest('hex')
const root = 'wechat-v1'
const key = (bank: number, i: number) => root + '-' + bank + '-' + i
// Two banks, one commit point. A torn write cannot advance the iLink cursor.
export class Vault<T> {
  private secrets: Secrets
  private bank = 0
  constructor(secrets: Secrets) {
    this.secrets = secrets
  }
  async load(): Promise<T | null> {
    const raw = await this.secrets.get(root)
    if (raw === null) return null
    const { bank, count, digest } = JSON.parse(raw)
    if (![0, 1].includes(bank) || !Number.isInteger(count) || count < 1 || count > N)
      throw Error('vault')
    let payload = ''
    for (let i = 0; i < count; i++) payload += await this.secrets.get(key(bank, i))
    if (hash(payload) !== digest) throw Error('vault')
    this.bank = bank
    return JSON.parse(
      inflateRawSync(Buffer.from(payload, 'base64'), { maxOutputLength: 4 * 1024 * 1024 }).toString(
        'utf8'
      )
    )
  }
  async save(value: T) {
    const raw = JSON.stringify(value)
    if (Buffer.byteLength(raw) > 4 * 1024 * 1024) throw Error('capacity')
    const payload = deflateRawSync(raw).toString('base64'),
      bank = 1 - this.bank
    const count = Math.ceil(payload.length / width)
    if (count > N) throw Error('capacity')
    for (let i = 0; i < count; i++)
      await this.secrets.set(key(bank, i), payload.slice(i * width, (i + 1) * width))
    await this.secrets.set(root, JSON.stringify({ bank, count, digest: hash(payload) }))
    this.bank = bank
  }
  async clear() {
    await this.secrets.delete(root)
    for (let i = 0; i < N; i++) for (const b of [0, 1]) await this.secrets.delete(key(b, i))
  }
}
