import { assert, test, mountWorker, mockHost } from 'orca/testing'
import * as worker from './worker'
test('first start is private and disconnected', async () => {
  const w = await mountWorker(worker, {
    host: mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  })
  try {
    const v = await w.request('view', undefined, { panel: 'panel' })
    assert.equal(v.bound, false)
    assert.equal(v.locked, false)
    assert.equal(w.logs.length, 0)
  } finally {
    await w.deactivate()
  }
})

test('no plaintext fallback or cross-surface requests', async () => {
  const w = await mountWorker(worker, {
    host: mockHost({ results: { 'secrets.protection': { status: 'unavailable' } } })
  })
  try {
    assert.equal((await w.request('view', undefined, { panel: 'panel' })).locked, true)
    await assert.rejects(w.request('view', undefined, { panel: 'transfer' }))
    await assert.rejects(w.request('pair', { op: 'start' }, { panel: 'panel' }))
    await assert.rejects(w.request('pair', { op: 'start' }, { panel: 'transfer' }))
    assert.equal(w.host.callsOf('secrets.set').length, 0)
    assert.equal(w.host.callsOf('storage.set').length, 0)
  } finally {
    await w.deactivate()
  }
})
test('panel cannot inject arbitrary chat or file destination', async () => {
  const w = await mountWorker(worker)
  try {
    const v = await w.request('view', undefined, { panel: 'panel' })
    await assert.rejects(
      w.request(
        'change',
        { op: 'grant', epoch: v.epoch, bot: 'outside', id: 'outside' },
        { panel: 'panel' }
      )
    )
    await assert.rejects(
      w.request('binary', { op: 'send', epoch: v.epoch, name: 'outside' }, { panel: 'transfer' })
    )
    const transfer = await w.request('pair', { op: 'view' }, { panel: 'transfer' })
    assert.equal(transfer.ready, false)
  } finally {
    await w.deactivate()
  }
})
test('encrypted settings survive worker recreation and unlink clears both banks', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const w = await mountWorker(worker, { host })
  const v = await w.request('view', undefined, { panel: 'panel' })
  await w.request('change', { op: 'zh', value: 'en', epoch: v.epoch }, { panel: 'panel' })
  await w.deactivate()
  const next = await mountWorker(worker, { host })
  try {
    const view = await next.request('view', undefined, { panel: 'panel' })
    assert.equal(view.zh, false)
    assert.equal(view.epoch, v.epoch)
    await next.request('change', { op: 'unlink', epoch: v.epoch }, { panel: 'panel' })
    assert.equal(Object.keys(host.data().secrets).length, 0)
    assert.equal(next.logs.length, 0)
  } finally {
    await next.deactivate()
  }
})
