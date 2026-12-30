import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { Aircraft } from '../../src/shared/aircraft.ts'
import { createApp } from '../../src/server/app.ts'
import { openLibrary } from '../../src/server/storage/library.ts'
import { createGeneratedLibrary } from '../support/library.ts'

const host = '192.168.1.50:8765'
const headers = { host, origin: `http://${host}`, 'x-flightbinder-request': '1' }
let folder: Awaited<ReturnType<typeof createGeneratedLibrary>>
let app: ReturnType<typeof createApp>

beforeEach(async () => {
  folder = await createGeneratedLibrary()
  app = createApp({
    status: { version: '1.2.3', storage: { ok: true, path: folder.dir } },
    library: await openLibrary(folder.dir),
    allowedHosts: new Set([host]),
    webDir: folder.dir,
  })
})
afterEach(async () => {
  await app.close()
  await folder.remove()
})

const add = (name: unknown) => app.inject({ method: 'POST', url: '/api/aircraft', headers, payload: { name } })
const rename = (id: string, name: string, version: string) =>
  app.inject({ method: 'PUT', url: `/api/aircraft/${id}`, headers, payload: { name, version } })
const list = async () => (await app.inject({ url: '/api/aircraft', headers: { host } })).json()
const fileOf = (id: string) => path.join(folder.dir, 'aircraft', id, 'aircraft.json')

test('stores each aircraft in its own readable file', async () => {
  const response = await add('  Example Trainer ')
  expect(response.statusCode).toBe(201)
  const { id } = response.json<Aircraft>()
  expect(await readFile(fileOf(id), 'utf8')).toBe(`{\n  "schemaVersion": 1,\n  "id": "${id}",\n  "name": "Example Trainer"\n}\n`)
})

test('renaming keeps the identifier and leaves other files unchanged', async () => {
  const first = (await add('Example 10')).json<Aircraft>()
  const second = (await add('Example 2')).json<Aircraft>()
  const before = await readFile(fileOf(first.id), 'utf8')
  const renamed = (await rename(second.id, 'Example 3', second.version)).json<Aircraft>()
  expect(renamed).toMatchObject({ id: second.id, name: 'Example 3' })
  expect(await readFile(fileOf(first.id), 'utf8')).toBe(before)
  expect((await list()).aircraft.map((item: Aircraft) => item.name)).toEqual(['Example 3', 'Example 10'])
})

test('a stale save is refused and returns the newer content', async () => {
  const opened = (await add('Original')).json<Aircraft>()
  const newer = (await rename(opened.id, 'Newer', opened.version)).json<Aircraft>()
  const stale = await rename(opened.id, 'Stale', opened.version)
  expect(stale.statusCode).toBe(409)
  expect(stale.json().error).toMatchObject({ code: 'stale', current: newer })
  expect((await list()).aircraft).toEqual([newer])
})

test('only one of two simultaneous saves wins', async () => {
  const opened = (await add('Original')).json<Aircraft>()
  const results = await Promise.all(['One', 'Two', 'Three'].map((name) => rename(opened.id, name, opened.version)))
  expect(results.map((result) => result.statusCode).sort()).toEqual([200, 409, 409])
})

test('an edit made outside the app also counts as newer', async () => {
  const opened = (await add('Original')).json<Aircraft>()
  await writeFile(fileOf(opened.id), (await readFile(fileOf(opened.id), 'utf8')).replace('Original', 'Edited by hand'))
  expect((await rename(opened.id, 'Stale', opened.version)).statusCode).toBe(409)
})

test('refuses duplicate, empty and oversized names', async () => {
  await add('Example')
  expect((await add('example')).statusCode).toBe(422)
  expect((await add('   ')).json().error.message).toBe('Enter a name.')
  expect((await add('x'.repeat(81))).statusCode).toBe(400)
  expect((await add(undefined)).statusCode).toBe(400)
  expect((await list()).aircraft).toHaveLength(1)
})

test('removes only the chosen aircraft, and only if it has not changed', async () => {
  const kept = (await add('Kept')).json<Aircraft>()
  const opened = (await add('Unwanted')).json<Aircraft>()
  const newer = (await rename(opened.id, 'Changed', opened.version)).json<Aircraft>()
  const remove = (id: string, version: string, extra = {}) =>
    app.inject({ method: 'DELETE', url: `/api/aircraft/${id}`, headers: { ...headers, ...extra }, payload: { version } })

  expect((await remove(opened.id, opened.version)).json().error).toMatchObject({ code: 'stale', current: newer })
  expect((await remove(opened.id, newer.version, { origin: 'http://evil.example' })).statusCode).toBe(403)
  expect((await list()).aircraft).toEqual([newer, kept])

  expect((await remove(opened.id, newer.version)).statusCode).toBe(204)
  expect((await list()).aircraft).toEqual([kept])
  expect((await folder.snapshot()).filter(([file]) => file!.includes(opened.id) || file!.includes('removed-'))).toEqual([])
  expect((await remove(opened.id, newer.version)).statusCode).toBe(404)
  expect((await remove('..%2f..%2foutside', newer.version)).statusCode).toBe(404)
})

test('refuses unknown and unsafe identifiers', async () => {
  for (const id of ['6f1c2f0e-3c1b-4b57-9f0a-0d6c1f7f2a11', '..%2f..%2foutside']) {
    expect((await rename(id, 'Name', 'x')).statusCode).toBe(404)
  }
})

test('one damaged file is reported without hiding the rest', async () => {
  const good = (await add('Good')).json<Aircraft>()
  const damaged = '6f1c2f0e-3c1b-4b57-9f0a-0d6c1f7f2a11'
  await mkdir(path.dirname(fileOf(damaged)))
  await writeFile(fileOf(damaged), '{ "name":')
  const result = await list()
  expect(result.aircraft).toEqual([good])
  expect(result.problems).toEqual([{ file: `aircraft/${damaged}/aircraft.json`, problem: expect.any(String) }])
  expect(await readFile(fileOf(damaged), 'utf8')).toBe('{ "name":')
})

test('form submissions and other sites cannot create aircraft', async () => {
  const attempts = [
    { headers: { ...headers, origin: 'http://evil.example' } },
    { headers: { ...headers, host: 'evil.example', origin: 'http://evil.example' } },
    { headers: { host, origin: 'null', 'content-type': 'application/x-www-form-urlencoded' }, payload: 'name=Example' },
  ]
  for (const attempt of attempts) {
    const response = await app.inject({ method: 'POST', url: '/api/aircraft', payload: { name: 'Example' }, ...attempt })
    expect(response.statusCode).toBe(403)
  }
  expect((await list()).aircraft).toEqual([])
})

test('reading changes nothing', async () => {
  await add('Example')
  const before = await folder.snapshot()
  for (const url of ['/api/aircraft', '/api/status', '/api/health', '/api/aircraft?name=Other']) await app.inject({ url, headers: { host } })
  expect(await folder.snapshot()).toEqual(before)
})
