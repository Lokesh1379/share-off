import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildApp } from './app.js'

test('readiness follows MongoDB connectivity', async t => {
  let connected = false
  const app = buildApp(() => connected)
  t.after(() => app.close())
  assert.equal((await app.inject('/api/v1/health')).statusCode, 200)
  assert.equal((await app.inject('/api/v1/ready')).statusCode, 503)
  connected = true
  assert.equal((await app.inject('/api/v1/ready')).statusCode, 200)
})
