import type { Bot, Chat, Route, Receipt } from './bots.ts'
import type { Binding, Media } from './ilink.ts'
export type Phase =
  | 'review'
  | 'dispatching'
  | 'accepted'
  | 'blocked'
  | 'answered'
  | 'uncertain'
  | 'failed'
  | 'shared'
  | 'dismissed'
  | 'completed'
export type Delivery = 'none' | 'queued' | 'sending' | 'accepted' | 'rejected' | 'unknown'
export type Task = {
  n: number
  route: Route
  title: string
  updated: number
  phase: Phase
  delivery: Delivery
  input: string
  media: Media[]
  receipt?: Receipt
  answer?: string
  published?: string
  auto?: boolean
  turn: string
}
export type Out = { n?: number; token: string; text: string; inFlight?: boolean }
export type State = {
  binding?: Binding
  cursor: string
  context: string
  paused: boolean
  expired: boolean
  verified: boolean
  tested: boolean
  zh: boolean
  routes: Route[]
  tasks: Task[]
  next: number
  seen: string[]
  refs: [string, number][]
  inbox: { turn: string; media: Media[] }[]
  out: Out[]
  epoch: string
  delivery: Delivery
  file: Delivery
}
export type View = {
  locked: boolean
  zh: boolean
  bound: boolean
  paused: boolean
  expired: boolean
  verified: boolean
  tested: boolean
  online: boolean
  routes: Route[]
  epoch: string
  delivery: Delivery
  file: Delivery
  tasks: (Omit<Task, 'receipt' | 'media' | 'published'> & { files: string[]; canCheck?: boolean })[]
}
export type Action = {
  op:
    | 'verify'
    | 'retryWait'
    | 'zh'
    | 'pause'
    | 'resume'
    | 'unlink'
    | 'default'
    | 'revoke'
    | 'dismiss'
    | 'review'
    | 'open'
    | 'publish'
    | 'grant'
    | 'share'
    | 'finish'
    | 'forget'
  epoch: string
  id?: string
  bot?: string
  n?: number
  turn?: string
  value?: string
  auto?: boolean
}
export type PairView = {
  stage: string
  content?: string
  bound: boolean
  epoch: string
  ready: boolean
  files: { name: string; n: number; i: number; turn: string }[]
  file: Delivery
}
export type { Bot, Chat, Route }
