import { afterEach, beforeEach, expect, test } from 'vitest'
import { createApp } from '../../src/server/app.ts'
import { createGeneratedLibrary } from '../support/library.ts'

const host = '192.168.1.50:8765'
const good = { host, origin: `http://${host}`, 'x-flightbinder-request': '1' }

let library: Awaited<ReturnType<typeof createGeneratedLibrary>>
let app: ReturnType<typeof createApp>
let writes: number

function build(ok = true) {
  const storage = ok ? { ok, path: '/data' } as const : { ok, path: '/data', problem: 'Example problem' } as const
  const created = createApp({ status: { version: '1.2.3', storage }, allowedHosts: new Set([host]), webDir: library.dir })
  // Stands in for the write routes that arrive in later milestones.
  created.post('/test-write', async () => ({ writes: ++writes }))
  return created
}

beforeEach(async () => {
  library = await createGeneratedLibrary()
  writes = 0
  app = build()
})
afterEach(async () => {
  await app.close()
  await library.remove()
})

test('reports version and storage', async () => {
  const response = await app.inject({ url: '/api/status', headers: { host } })
  expect(response.json()).toEqual({ version: '1.2.3', storage: { ok: true, path: '/data' } })
  expect(response.headers['content-security-policy']).toContain("default-src 'self'")
})

test('health reflects the storage check', async () => {
  expect((await app.inject({ url: '/api/health', headers: { host } })).statusCode).toBe(200)
  await app.close()
  app = build(false)
  expect((await app.inject({ url: '/api/health', headers: { host } })).statusCode).toBe(503)
})

test('refuses an unapproved address and names the setting to change', async () => {
  const response = await app.inject({ url: '/api/status', headers: { host: 'evil.example' } })
  expect(response.statusCode).toBe(403)
  expect(response.body).toContain('add evil.example to FLIGHTBINDER_ALLOWED_HOSTS')
})

test('accepts a write from the interface', async () => {
  expect((await app.inject({ method: 'POST', url: '/test-write', headers: good })).statusCode).toBe(200)
  expect(writes).toBe(1)
})

test.each([
  ['another origin', { ...good, origin: 'http://evil.example' }],
  ['another port on the same host', { ...good, origin: 'http://192.168.1.50:9999' }],
  ['a null origin', { ...good, origin: 'null' }],
  ['no origin', { host, 'x-flightbinder-request': '1' }],
  ['no request header', { host, origin: good.origin }],
  ['an unapproved host', { ...good, host: 'evil.example', origin: 'http://evil.example' }],
])('refuses a write with %s', async (_name, headers) => {
  expect((await app.inject({ method: 'POST', url: '/test-write', headers })).statusCode).toBe(403)
  expect(writes).toBe(0)
})

test('grants no cross-origin access', async () => {
  const response = await app.inject({
    method: 'OPTIONS',
    url: '/test-write',
    headers: { host, origin: 'http://evil.example', 'access-control-request-method': 'POST' },
  })
  expect(response.statusCode).toBe(403)
  expect(response.headers).not.toHaveProperty('access-control-allow-origin')
})
