import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { formatCombo } from '../../src/dcs/combos.ts'
import { createAircraft } from '../../src/server/aircraft.ts'
import { png } from '../support/images.ts'
import { createApp } from '../../src/server/app.ts'
import { getBindings } from '../../src/server/bindings.ts'
import { getContent, saveAction } from '../../src/server/content.ts'
import { acceptImport, previewImport } from '../../src/server/dcs-import.ts'
import { openLibrary, type Library } from '../../src/server/storage/library.ts'
import {
  ids, keyboardReport, report, stick, stickProfile, stickReport, throttle, throttleProfile, throttleReport, upload,
} from '../support/dcs-samples.ts'
import { createGeneratedLibrary } from '../support/library.ts'

let folder: Awaited<ReturnType<typeof createGeneratedLibrary>>
let library: Library
let aircraft: string

beforeEach(async () => {
  folder = await createGeneratedLibrary()
  library = await openLibrary(folder.dir)
  aircraft = (await createAircraft(library, 'Example Trainer')).id
})
afterEach(() => folder.remove())

const all = () => ({
  'z.diff.lua': stickProfile, 'keyboard.html': keyboardReport(), 'a.diff.lua': throttleProfile,
  'throttle.html': throttleReport(), 'stick.html': stickReport(),
})
/** Previews and accepts files, using the suggested pairings unless given. */
async function importFiles(files: Record<string, string>, pairs: Record<string, string> = {}, newCategories?: string[], target = aircraft) {
  const uploads = upload(files)
  const preview = await previewImport(library, target, uploads)
  const pairings = preview.files.flatMap((file, index) =>
    file.kind === 'profile' ? [{ file: index, device: pairs[file.name] ?? file.suggested ?? '' }] : [])
  await acceptImport(library, target, { files: uploads, basis: preview.basis, pairings, newCategories: newCategories ?? preview.newCategories })
  return preview
}
async function find(id: string, target = aircraft) {
  const data = await getBindings(library, target)
  const names = new Map(data.devices.map((device) => [device.id, device.dcsName]))
  const action = data.actions.find((item) => item.id === id)!
  return { ...action, on: action.bindings.map((item) => `${names.get(item.device)}: ${formatCombo(item)}`).sort() }
}

test('combines reports and profiles into one configuration, in any order', async () => {
  const preview = await importFiles(all())
  expect(preview.files.map((file) => file.suggested).filter(Boolean)).toEqual([stick, throttle])
  const data = await getBindings(library, aircraft)
  expect(data.devices).toHaveLength(3)
  expect(data.actions).toHaveLength(6)
  expect((await find(ids.lights)).on).toEqual([`${throttle}: JOY_BTN1`, 'Keyboard: LShift + 1', 'Keyboard: V'].sort())
  expect((await find(ids.flaps)).on).toEqual([`${stick}: JOY_BTN1`, `${stick}: JOY_BTN2`, 'Keyboard: LCtrl + 7'].sort())
  // Inherited: in the report, absent from the profile.
  expect((await find(ids.beacon)).on).toContain(`${stick}: JOY_BTN4`)

  const other = (await createAircraft(library, 'Other')).id
  await importFiles(Object.fromEntries(Object.entries(all()).reverse()), {}, undefined, other)
  const comparable = async (id: string) => Promise.all(Object.values(ids).map(async (action) => (await find(action, id)).on))
  expect(await comparable(other)).toEqual(await comparable(aircraft))
})

test('keeps tuning, removals and the original files', async () => {
  await importFiles(all())
  expect((await find(ids.pitch)).bindings[0]?.filter).toMatchObject({ curvature: [0.25], deadzone: 0, exampleFutureField: 3 })
  expect((await find(ids.zoom)).bindings[0]).not.toHaveProperty('filter')
  expect((await find(ids.flaps)).removed.map(formatCombo)).toEqual(['JOY_BTN3'])
  const dir = path.join(folder.dir, 'aircraft', aircraft, 'devices')
  const originals = (await readdir(dir)).filter((name) => !name.endsWith('.json'))
  const stored = await Promise.all(originals.map((name) => readFile(path.join(dir, name), 'utf8')))
  expect(stored.sort()).toEqual(Object.values(all()).sort())
})

test('a preview changes nothing', async () => {
  await importFiles(all())
  const before = await folder.snapshot()
  await previewImport(library, aircraft, upload({ 'stick.html': report(stick, {}) }))
  expect(await folder.snapshot()).toEqual(before)
})

test('repeating an import creates no duplicates and keeps personal details', async () => {
  await importFiles(all())
  const { version } = await find(ids.flaps)
  const marks = { target: { image: aircraft }, annotations: [{ type: 'arrow' as const, x1: 0, y1: 0, x2: 0.5, y2: 0.5, color: '#ffd84d' }] }
  const description = [
    { paragraph: [{ text: 'See ' }, { reference: { kind: 'cockpit' as const, id: aircraft, label: 'Example switch', state: 'ON', image: aircraft, marks } }] },
    { paragraph: [] },
    { paragraph: [{ text: '  Last line' }] },
  ]
  await saveAction(library, aircraft, { action: ids.flaps, details: { version, alias: 'Flaps', description } })
  expect((await find(ids.flaps)).description).toEqual(description)
  const before = await getBindings(library, aircraft)
  const preview = await importFiles(all())
  expect(preview.devices.map((device) => device.status)).toEqual(['unchanged', 'unchanged', 'unchanged'])
  expect(preview.catalogue.added).toBe(0)
  const after = await getBindings(library, aircraft)
  expect(after.actions).toEqual(before.actions)
  expect(after.categories).toEqual(before.categories)
  expect((await find(ids.flaps)).alias).toBe('Flaps')
})

test('reimporting one device leaves the others alone', async () => {
  await importFiles(all())
  const preview = await importFiles({ 'stick.html': report(stick, { [ids.flaps]: 'JOY_BTN9' }) })
  expect(preview.retained.map((item) => item.device)).toEqual([throttle, 'Keyboard'])
  expect(preview.devices[0]).toMatchObject({ status: 'updated', outdatedProfile: true })
  expect(preview.devices[0]!.changes.map((change) => change.name)).toEqual(expect.arrayContaining(['Flaps Toggle', 'Beacon', 'Example Pitch']))
  expect((await find(ids.flaps)).on).toEqual([`${stick}: JOY_BTN9`, 'Keyboard: LCtrl + 7'].sort())
  expect((await find(ids.lights)).on).toHaveLength(3)
  const device = (await getBindings(library, aircraft)).devices.find((item) => item.dcsName === stick)!
  expect(device.mismatches.length).toBeGreaterThan(0)
})

test('a profile can be added later to a report imported earlier', async () => {
  await importFiles({ 'stick.html': stickReport(), 'keyboard.html': keyboardReport() })
  const preview = await importFiles({ 'stick.diff.lua': stickProfile })
  expect(preview.files[0]).toMatchObject({ suggested: stick })
  expect((await find(ids.pitch)).bindings[0]?.filter).toBeDefined()
  expect((await find(ids.beacon)).on).toContain(`${stick}: JOY_BTN4`)
})

test('refuses a mismatched, missing or repeated pairing', async () => {
  const before = await folder.snapshot()
  await expect(importFiles(all(), { 'z.diff.lua': throttle, 'a.diff.lua': stick })).rejects.toThrow('does not match')
  await expect(importFiles(all(), { 'z.diff.lua': stick, 'a.diff.lua': stick })).rejects.toThrow('Two profiles')
  const uploads = upload(all())
  const { basis } = await previewImport(library, aircraft, uploads)
  await expect(acceptImport(library, aircraft, { files: uploads, basis, pairings: [], newCategories: [] })).rejects.toThrow('Choose a device')
  expect(await folder.snapshot()).toEqual(before)
})

test('does not guess between identical devices', async () => {
  const twin = stickReport().replace(stick, 'Example Twin')
  const preview = await previewImport(library, aircraft, upload({ 'a.html': stickReport(), 'b.html': twin, 'c.diff.lua': stickProfile }))
  expect(preview.files[2]!.suggested).toBeUndefined()
  expect(preview.devices).toHaveLength(2)
})

test('a profile without a report is marked incomplete until its report arrives', async () => {
  await importFiles({ 'stick.diff.lua': stickProfile }, { 'stick.diff.lua': stick })
  let device = (await getBindings(library, aircraft)).devices[0]!
  expect(device.reportImportedAt).toBeUndefined()
  expect((await find(ids.flaps)).on).toEqual([`${stick}: JOY_BTN1`, `${stick}: JOY_BTN2`])
  expect((await getBindings(library, aircraft)).actions).toHaveLength(2)

  await importFiles({ 'stick.html': stickReport() })
  device = (await getBindings(library, aircraft)).devices[0]!
  expect(device).toMatchObject({ mismatches: [], reportImportedAt: expect.any(String) })
  expect((await find(ids.beacon)).on).toEqual([`${stick}: JOY_BTN4`])
  expect((await find(ids.flaps)).categories).toHaveLength(1)
})

test('creates editable categories once, and only offers new ones later', async () => {
  await importFiles({ 'keyboard.html': keyboardReport() })
  let data = await getBindings(library, aircraft)
  expect(data.categories.map((category) => category.name)).toEqual(['Axes', 'Example Radio', 'Example Radio 1', 'Example Systems'])
  expect((await find(ids.radio)).categories).toHaveLength(2)

  const extended = report('Keyboard', {}, [
    { id: ids.flaps, name: 'Flaps Toggle', category: 'Example Systems' },
    { id: 'd1', name: 'New One', category: 'Brand New' },
    { id: 'd2', name: 'New Two', category: 'Example Systems' },
  ])
  const preview = await importFiles({ 'keyboard.html': extended }, {}, [])
  expect(preview.newCategories).toEqual(['Brand New'])
  data = await getBindings(library, aircraft)
  expect(data.categories).toHaveLength(4)
  expect((await find('d1')).categories).toEqual([])
  expect((await find('d2')).categories).toHaveLength(1)
  // Declined once, so it is not offered again.
  expect((await importFiles({ 'keyboard.html': extended })).newCategories).toEqual([])
})

test('commands DCS no longer lists are kept and marked', async () => {
  await importFiles({ 'keyboard.html': keyboardReport() })
  const shorter = report('Keyboard', {}, [{ id: ids.flaps, name: 'Flaps Renamed', category: 'Example Systems' }])
  const preview = await importFiles({ 'keyboard.html': shorter })
  expect(preview.catalogue.missing).toContain('Beacon')
  expect(preview.catalogue.renamed).toEqual([{ before: 'Flaps Toggle', after: 'Flaps Renamed' }])
  expect(await find(ids.beacon)).toMatchObject({ missing: true, name: 'Beacon' })
  await importFiles({ 'keyboard.html': keyboardReport() })
  expect((await find(ids.beacon)).missing).toBe(false)
})

test('explains unusable files and refuses to import them', async () => {
  const files = { 'one.html': stickReport(), 'two.html': stickReport(), 'page.html': '<p>Other</p>', 'bad.diff.lua': 'os.exit()' }
  const preview = await previewImport(library, aircraft, upload(files))
  expect(preview.files.map((file) => file.kind)).toEqual(['report', 'unknown', 'unknown', 'unknown'])
  expect(preview.files[1]!.problem).toContain('Keep only one')
  expect(preview.files[3]!.problem).toContain('Line 1')
  await expect(importFiles(files)).rejects.toThrow('two.html')
})

test('warns when reports disagree', async () => {
  const files = { 'a.html': stickReport(), 'b.html': keyboardReport().replace('Flaps Toggle', 'Klappen') }
  const preview = await previewImport(library, aircraft, upload(files))
  expect(preview.warnings.join()).toContain('disagree on the name or category of: Flaps Toggle')
})

test('refuses an import reviewed against older content, and stale personal details', async () => {
  const uploads = upload({ 'stick.html': stickReport() })
  const { basis } = await previewImport(library, aircraft, uploads)
  await importFiles({ 'keyboard.html': keyboardReport() })
  await expect(acceptImport(library, aircraft, { files: uploads, basis, pairings: [], newCategories: [] })).rejects.toMatchObject({ status: 409 })

  const { version } = await find(ids.flaps)
  const save = (alias: string) => saveAction(library, aircraft, { action: ids.flaps, details: { version, alias, description: [] } })
  await save('First')
  await expect(save('Second')).rejects.toMatchObject({ code: 'stale' })
  // A change of the description alone is noticed too.
  const current = (await find(ids.flaps)).version
  const describe = (text: string) => saveAction(library, aircraft, { action: ids.flaps, details: { version: current, alias: 'First', description: [{ paragraph: [{ text }] }] } })
  await describe('Newer')
  await expect(describe('Older')).rejects.toMatchObject({ code: 'stale' })
  expect((await find(ids.flaps)).description).toEqual([{ paragraph: [{ text: 'Newer' }] }])
  expect(await find(ids.flaps)).toMatchObject({ alias: 'First', name: 'Flaps Toggle' })
})

test('an action’s details, categories and pictures are saved together or not at all', async () => {
  await importFiles(all())
  const { version, categories: previous } = await find(ids.flaps)
  const { categories } = await getBindings(library, aircraft)
  const chosen = categories.map(({ id }) => id)
  const id = 'new-1'
  const image = { id, width: 30, height: 20, caption: '', annotations: [] }
  const parts = {
    action: ids.flaps,
    details: { version, alias: 'Mine', description: [] },
    categories: { categories: chosen, previous },
    pictures: { images: [image], previous: [], uploads: [{ id, content: png(30, 20).toString('base64') }] },
  }
  const before = await folder.snapshot()
  await expect(saveAction(library, aircraft, { ...parts, details: { ...parts.details, version: 'old' } })).rejects.toMatchObject({ code: 'stale' })
  await expect(saveAction(library, aircraft, { ...parts, categories: { categories: chosen, previous: [] } })).rejects.toMatchObject({ code: 'stale' })
  await expect(saveAction(library, aircraft, { ...parts, pictures: { ...parts.pictures, uploads: [] } })).rejects.toMatchObject({ code: 'missing-image' })
  expect(await folder.snapshot()).toEqual(before)

  await saveAction(library, aircraft, parts)
  expect(await find(ids.flaps)).toMatchObject({ alias: 'Mine', categories: chosen })
  expect((await getContent(library, aircraft)).actionImages).toMatchObject([{ action: ids.flaps, images: [{ width: 30 }] }])
})

test('import requests need the interface, and the library survives a reopening', async () => {
  const host = '192.168.1.50:8765'
  const app = createApp({
    status: { version: '1', storage: { ok: true, path: folder.dir } }, library, allowedHosts: new Set([host]), webDir: folder.dir,
  })
  const send = (headers: Record<string, string>, content = keyboardReport()) => app.inject({
    method: 'POST', url: `/api/aircraft/${aircraft}/import-preview`, headers: { host, ...headers }, payload: { files: upload({ 'k.html': content }) },
  })
  const own = { origin: `http://${host}`, 'x-flightbinder-request': '1' }
  expect((await send({ ...own, origin: 'http://evil.example' })).statusCode).toBe(403)
  expect((await send(own)).json()).toMatchObject({ catalogue: { total: 6 } })
  expect((await send(own, keyboardReport() + ' '.repeat(23 * 1024 * 1024))).statusCode).toBe(413)
  await app.close()

  await importFiles(all())
  const before = await getBindings(library, aircraft)
  library = await openLibrary(folder.dir)
  expect(await getBindings(library, aircraft)).toEqual(before)
})
