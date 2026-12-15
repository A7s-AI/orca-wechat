import { assert, test, mockHost, mount } from 'orca/testing'
import * as panel from './panel'
import { sample } from './panel.check.ts'
import type { Action } from './model'
test('native filters, search, disclosure and review are explicit', async () => {
  let sent: Action | undefined
  const p = await mount(panel, {
    locale: 'en',
    theme: 'dark',
    host: mockHost({
      requests: {
        view: sample,
        change: (a: Action) => {
          sent = a
          return sample
        }
      }
    })
  })
  try {
    assert.ok(p.find({ type: 'Tabs', label: 'Filter' }))
    await p.select({ type: 'Tabs' }, 'active')
    assert.match(p.summary().join(' '), /1 item/)
    await p.select({ type: 'Tabs' }, 'all')
    await p.type({ type: 'Input' }, '#12', { submit: true })
    assert.match(p.summary().join(' '), /1 item/)
    await p.toggle({ type: 'Collapsible', text: /Mobile review/ })
    assert.equal(sent, undefined)
    await p.press({ type: 'Button', text: 'Send to Atlas' })
    assert.equal((sent as Action | undefined)?.op, 'review')
    assert.equal((sent as Action | undefined)?.auto, false)
    assert.deepEqual([...p.errors, ...p.warnings, ...p.refusals], [])
  } finally {
    p.unmount()
  }
})
test('Chinese setup and route selection do not need any real accounts', async () => {
  const p = await mount(panel, {
    locale: 'zh-CN',
    host: mockHost({
      requests: {
        view: { ...sample, routes: [], tasks: [], bound: false },
        bots: sample.routes.map((r) => r.bot),
        chats: [sample.routes[0].chat]
      }
    })
  })
  try {
    assert.ok(p.find({ type: 'Heading', text: '微信' }))
    await p.press({ text: '读取本机 Bot' })
    await p.select({ type: 'Select' }, '0')
    await p.press({ text: '列出所选 Bot 聊天' })
    await p.select({ label: '专用聊天' }, '0')
    assert.ok(p.find({ text: '授权此聊天' }))
    assert.deepEqual([...p.errors, ...p.warnings], [])
  } finally {
    p.unmount()
  }
})
