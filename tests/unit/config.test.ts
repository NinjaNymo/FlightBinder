import path from 'node:path'
import { expect, test } from 'vitest'
import { normalizeHost, readConfig } from '../../src/server/config.ts'

test('uses safe defaults', () => {
  const config = readConfig({})
  expect(config.port).toBe(8765)
  expect(config.dataDir).toBe(path.resolve('data'))
  expect([...config.allowedHosts]).toEqual(['localhost:8765', '127.0.0.1:8765'])
})

test('reads several addresses', () => {
  const { allowedHosts } = readConfig({ FLIGHTBINDER_ALLOWED_HOSTS: ' 192.168.1.50:8765, Tower.local:80 ,' })
  expect(allowedHosts).toContain('192.168.1.50:8765')
  expect(allowedHosts).toContain('tower.local')
})

test.each(['0', '65536', 'abc', '80.5'])('rejects port %s', (port) => {
  expect(() => readConfig({ FLIGHTBINDER_PORT: port })).toThrow('FLIGHTBINDER_PORT')
})

test.each(['http://tower.local', 'tower.local/path', 'user@tower', '*:8765 x'])('rejects address %s', (host) => {
  expect(normalizeHost(host)).toBeUndefined()
  expect(() => readConfig({ FLIGHTBINDER_ALLOWED_HOSTS: host })).toThrow('FLIGHTBINDER_ALLOWED_HOSTS')
})
