import { defineCheck } from 'orca/testing'
import type { View, Route } from './model.ts'
const routes: Route[] = ['Atlas', 'Mica', 'Ink'].map((name, i) => ({
  bot: { id: String(i), name },
  chat: { id: String(i), title: ['Mobile review', 'Release notes', 'Copy review'][i] }
}))
const base: View = {
  bound: false,
  verified: false,
  tested: false,
  paused: false,
  expired: false,
  locked: false,
  zh: false,
  online: false,
  epoch: 'fixture',
  routes: [],
  tasks: [],
  delivery: 'none',
  file: 'none'
}
export const sample: View = {
  ...base,
  online: true,
  bound: true,
  verified: true,
  tested: true,
  routes,
  tasks: routes.map((route, i) => ({
    n: [12, 8, 5][i],
    route,
    title: route.chat.title,
    input: ['Check the narrow navigation', 'Summarize the release notes', 'Check the revised copy'][
      i
    ],
    updated: Date.now() - (i + 1) * 3600000,
    turn: 'example-' + i,
    phase: i === 0 ? 'review' : i === 1 ? 'accepted' : 'answered',
    delivery: i === 2 ? 'unknown' : 'accepted',
    files: [],
    answer: i === 2 ? 'Draft is ready for review.' : ''
  }))
}
export default defineCheck({
  setup: { results: { 'secrets.protection': { status: 'os-keyring' } } },
  inbox: { requests: { view: sample } },
  offline: { requests: { view: { ...sample, paused: true, online: false } } },
  expired: { requests: { view: { ...sample, expired: true, online: false } } },
  keyring: { results: { 'secrets.protection': { status: 'unavailable' } } },
  pairing: { requests: { view: { ...base, routes } } }
})
