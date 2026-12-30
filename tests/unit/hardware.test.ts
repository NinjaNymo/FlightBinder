import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { createApp } from '../../src/server/app.ts'
import { createHardware, listHardware, removeHardware, saveHardware } from '../../src/server/hardware.ts'
import { openLibrary, type Library } from '../../src/server/storage/library.ts'
import type { Layout } from '../../src/shared/hardware.ts'
import { stick } from '../support/dcs-samples.ts'
import { png } from '../support/images.ts'
import { createGeneratedLibrary } from '../support/library.ts'

let folder: Awaited<ReturnType<typeof createGeneratedLibrary>>
let library: Library
beforeEach(async () => {
  folder = await createGeneratedLibrary()
  library = await openLibrary(folder.dir)
})
afterEach(() => folder.remove())

const area = { x: 0.1, y: 0.2, width: 0.1, height: 0.1 }
const picture = png()
/** A hat marked on the front and the back, with its Up direction marked separately. */
const layout = (): Layout => ({
  name: 'Example Stick',
  dcsDevice: stick,
  controls: [{ id: 'new-1', name: 'Hat', inputs: [{ id: 'new-2', name: 'Up', combo: { key: 'JOY_BTN1' } }, { id: 'new-3', name: 'Centre' }] }],
  views: [
    { id: 'new-4', name: 'Front', width: 300, height: 200, image: 'new-10', markers: [{ id: 'new-5', control: 'new-1', ...area }, { id: 'new-6', control: 'new-1', input: 'new-2', ...area }] },
    { id: 'new-7', name: 'Back', width: 1200, height: 800, markers: [{ id: 'new-8', control: 'new-1', ...area }] },
  ],
})
const images = () => [{ id: 'new-10', content: picture.toString('base64') }]
const stored = (id: string, ...parts: string[]) => path.join(folder.dir, 'hardware', id, ...parts)
async function example() {
  const created = await createHardware(library, { name: 'Example Stick', dcsDevice: stick })
  return saveHardware(library, created.id, { version: created.version, device: layout(), images: images() })
}
const strip = ({ name, dcsDevice, controls, views }: Awaited<ReturnType<typeof example>>): Layout => ({ name, dcsDevice, controls, views })

test('saves several views with permanent identifiers and the exact picture', async () => {
  const saved = await example()
  const [control] = saved.controls
  expect(JSON.stringify(saved)).not.toContain('new-')
  expect(saved.views.map(({ name }) => name)).toEqual(['Front', 'Back'])
  expect(saved.views.flatMap(({ markers }) => markers.map((marker) => marker.control))).toEqual([control!.id, control!.id, control!.id])
  expect(saved.views[0]!.markers[1]!.input).toBe(control!.inputs[0]!.id)
  expect(control!.inputs[1]).not.toHaveProperty('combo')
  expect((await readFile(stored(saved.id, 'images', saved.views[0]!.image!))).equals(picture)).toBe(true)
  expect((await listHardware(await openLibrary(folder.dir))).devices).toEqual([saved])
})

test('moving and renaming keeps identities and inputs', async () => {
  const saved = await example()
  const edited = structuredClone(strip(saved))
  edited.controls[0]!.name = 'Trim hat'
  edited.views[0]!.markers[0]!.x = 0.7
  const next = await saveHardware(library, saved.id, { version: saved.version, device: edited, images: [] })
  expect(next.controls[0]).toEqual({ ...saved.controls[0], name: 'Trim hat' })
  expect(next.views[0]!.markers[0]).toEqual({ ...saved.views[0]!.markers[0], x: 0.7 })
})

test('refuses stale, inconsistent and unsafe layouts without changing anything', async () => {
  const saved = await example()
  const before = await folder.snapshot()
  const save = (change: (layout: Layout) => void, extra: { version?: string; content?: string } = {}) => {
    const device = structuredClone(strip(saved))
    change(device)
    return saveHardware(library, saved.id, {
      version: extra.version ?? saved.version, device, images: extra.content ? [{ id: 'new-1', content: Buffer.from(extra.content).toString('base64') }] : [],
    })
  }
  await expect(save(() => {}, { version: 'old' })).rejects.toMatchObject({ status: 409, code: 'stale' })
  await expect(save((item) => (item.controls = []))).rejects.toMatchObject({ code: 'invalid-layout' })
  await expect(save((item) => (item.controls[0]!.inputs = []))).rejects.toMatchObject({ code: 'invalid-layout' })
  await expect(save((item) => (item.views[1]!.id = item.views[0]!.id))).rejects.toMatchObject({ code: 'invalid-layout' })
  for (const image of ['../device.json', '../../../library.json', `${saved.id}.png`]) {
    await expect(save((item) => (item.views[1]!.image = image))).rejects.toMatchObject({ code: 'invalid-layout' })
  }
  await expect(save((item) => (item.views[1]!.image = 'new-1'), { content: '<svg onload="alert(1)"/>' })).rejects.toMatchObject({ code: 'invalid-image' })
  expect(await folder.snapshot()).toEqual(before)
})

test('keeps a chosen label position', async () => {
  const saved = await example()
  const device = structuredClone(strip(saved))
  device.views[0]!.markers[0]!.label = { side: 'left', order: 2 }
  const next = await saveHardware(library, saved.id, { version: saved.version, device, images: [] })
  expect(next.views[0]!.markers.map(({ label }) => label)).toEqual([{ side: 'left', order: 2 }, undefined])
})

test('replacing a picture removes the old file only after saving', async () => {
  const saved = await example()
  const old = saved.views[0]!.image!
  const device = structuredClone(strip(saved))
  device.views[0]!.image = 'new-1'
  const next = await saveHardware(library, saved.id, { version: saved.version, device, images: [{ id: 'new-1', content: png(10, 10).toString('base64') }] })
  expect(next.views[0]!.image).not.toBe(old)
  expect(await readdir(stored(saved.id, 'images'))).toEqual([next.views[0]!.image])
})

test('removes one device and reports a damaged one', async () => {
  const saved = await example()
  await expect(createHardware(library, { name: 'example stick' })).rejects.toMatchObject({ code: 'name-taken' })
  const other = await createHardware(library, { name: 'Example Pad', dcsDevice: 'Keyboard' })
  await expect(removeHardware(library, saved.id, 'old')).rejects.toMatchObject({ code: 'stale' })
  await removeHardware(library, saved.id, saved.version)
  expect(existsSync(stored(saved.id))).toBe(false)
  await writeFile(stored(other.id, 'device.json'), '{ damaged')
  const list = await listHardware(library)
  expect(list.devices).toEqual([])
  expect(list.problems).toMatchObject([{ file: `hardware/${other.id}/device.json` }])
})

test('refuses to start a new library over existing hardware', async () => {
  const other = await createGeneratedLibrary()
  await mkdir(path.join(other.dir, 'hardware'))
  await expect(openLibrary(other.dir)).rejects.toThrow('library.json is missing')
  await other.remove()
})

test('serves only stored pictures, with their real type', async () => {
  const saved = await example()
  const app = createApp({ status: { version: 'test', storage: { ok: true, path: folder.dir } }, library, allowedHosts: new Set(['localhost']), webDir: folder.dir })
  const get = (url: string) => app.inject({ url, headers: { host: 'localhost' } })
  const found = await get(`/api/hardware/${saved.id}/images/${saved.views[0]!.image}`)
  expect(found.statusCode).toBe(200)
  expect(found.headers['content-type']).toBe('image/png')
  expect(found.headers['x-content-type-options']).toBe('nosniff')
  expect(found.headers['cache-control']).toContain('immutable')
  expect(found.rawPayload.equals(picture)).toBe(true)
  for (const file of ['device.json', '..%2Fdevice.json', '..%2F..%2F..%2Flibrary.json', `${saved.id}.png`]) {
    expect((await get(`/api/hardware/${saved.id}/images/${file}`)).statusCode).toBe(404)
  }
  await app.close()
})
