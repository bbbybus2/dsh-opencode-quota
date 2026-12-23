import test from 'node:test'
import assert from 'node:assert/strict'
import { renderText, snapshot } from '../index.js'

test('formats the three usage windows and reuses a fresh snapshot', async (t) => {
  // Isolate this test from any local profile and use a fake credential service.
  const oldHome = process.env.DSH_HOME
  process.env.DSH_HOME = '/dev/null'
  t.after(() => {
    if (oldHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = oldHome
  })
  const mockKey = 'fixture-only'
  const ctx = { get: name => name === 'credentials' ? { resolve: () => ({ value: mockKey }) } : undefined }
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({
    usage: { rolling: { percent: 15 }, weekly: { percent: 42 }, monthly: { percent: 28 } },
  }))
  const first = await snapshot(ctx)
  assert.equal(first.quota.remaining, 72)
  assert.match(renderText(first), /5 小时窗口 已用 15%/)
  assert.match(renderText(first), /本周 已用 42%/)
  assert.ok(!JSON.stringify(first).includes(mockKey))
  await snapshot(ctx)
  assert.equal(request.mock.callCount(), 1)
  await snapshot(ctx, { refresh: true })
  assert.equal(request.mock.callCount(), 2)
})

test('reports an unconfigured profile without contacting the API', () => {
  assert.match(renderText({ quota: { configured: false, ref: 'MOCK' } }), /未配置/)
})
