import path from 'node:path'
import { existsSync } from 'node:fs'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { checkStorage } from '../../src/server/storage-check.ts'
import { createGeneratedLibrary } from '../support/library.ts'

let library: Awaited<ReturnType<typeof createGeneratedLibrary>>
beforeEach(async () => void (library = await createGeneratedLibrary()))
afterEach(() => library.remove())

test('accepts a writable folder and leaves its content unchanged', async () => {
  const before = await library.snapshot()
  expect(await checkStorage(library.dir)).toEqual({ ok: true, path: library.dir })
  expect(await library.snapshot()).toEqual(before)
})

test('reports a missing folder without creating it', async () => {
  const missing = path.join(library.dir, 'missing')
  expect(await checkStorage(missing)).toMatchObject({ ok: false, path: missing, problem: expect.stringContaining('does not exist') })
  expect(existsSync(missing)).toBe(false)
})

test('reports a file used as the folder', async () => {
  const file = path.join(library.dir, 'example', 'record.json')
  expect(await checkStorage(file)).toMatchObject({ ok: false, problem: expect.stringContaining('is a file') })
})
