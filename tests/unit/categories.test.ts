import { afterEach, beforeEach, expect, test } from 'vitest'
import { createAircraft } from '../../src/server/aircraft.ts'
import { getBindings } from '../../src/server/bindings.ts'
import { saveCategories } from '../../src/server/categories.ts'
import { saveAction } from '../../src/server/content.ts'
import { acceptImport, previewImport } from '../../src/server/dcs-import.ts'
import { openLibrary, type Library } from '../../src/server/storage/library.ts'
import { ids, keyboardReport, upload } from '../support/dcs-samples.ts'
import { createGeneratedLibrary } from '../support/library.ts'

let folder: Awaited<ReturnType<typeof createGeneratedLibrary>>
let library: Library
let aircraft: string
async function importKeyboard() {
  const files = upload({ 'keyboard.html': keyboardReport() })
  const { basis, newCategories } = await previewImport(library, aircraft, files)
  await acceptImport(library, aircraft, { files, basis, pairings: [], newCategories })
}
const load = () => getBindings(library, aircraft)
beforeEach(async () => {
  folder = await createGeneratedLibrary()
  library = await openLibrary(folder.dir)
  aircraft = (await createAircraft(library, 'Example Trainer')).id
  await importKeyboard()
})
afterEach(() => folder.remove())

test('renames, recolours, reorders, adds and deletes groups, and a reimport keeps it all', async () => {
  const before = await load()
  const systems = before.categories.find(({ name }) => name === 'Example Systems')!
  const radio = before.categories.find(({ name }) => name === 'Example Radio')!
  await saveCategories(library, aircraft, {
    version: before.categoriesVersion,
    categories: [{ name: 'My group', color: '#112233' }, { id: systems.id, name: 'Systems', color: '#445566' }],
  })
  const edited = await load()
  expect(edited.categories.map(({ name, color }) => [name, color])).toEqual([['My group', '#112233'], ['Systems', '#445566']])
  await saveAction(library, aircraft, { action: ids.flaps, categories: { categories: [edited.categories[0]!.id], previous: [systems.id] } })
  const final = await load()
  const groups = (id: string) => final.actions.find((action) => action.id === id)!.categories
  expect(groups(ids.flaps)).toEqual([edited.categories[0]!.id])
  expect(groups(ids.lights)).toEqual([systems.id])
  expect(groups(ids.beacon)).toEqual([])
  expect(final.actions.map(({ bindings }) => bindings)).toEqual(before.actions.map(({ bindings }) => bindings))

  await importKeyboard()
  const again = await load()
  expect(again.categories).toEqual(final.categories)
  expect(again.categories.some(({ id }) => id === radio.id)).toBe(false)
  expect(again.actions.map(({ categories }) => categories)).toEqual(final.actions.map(({ categories }) => categories))
})

test('refuses stale edits, repeated names and unknown groups', async () => {
  const { categories, categoriesVersion: version } = await load()
  const before = await folder.snapshot()
  const [first] = categories
  await expect(saveCategories(library, aircraft, { version: 'old', categories: [] })).rejects.toMatchObject({ code: 'stale' })
  await expect(saveCategories(library, aircraft, { version, categories: [{ name: 'One', color: '#111111' }, { name: 'one', color: '#111111' }] })).rejects.toMatchObject({ code: 'name-taken' })
  await expect(saveCategories(library, aircraft, { version, categories: [{ id: aircraft, name: 'One', color: '#111111' }] })).rejects.toMatchObject({ code: 'not-found' })
  await expect(saveAction(library, aircraft, { action: ids.flaps, categories: { categories: [first!.id], previous: [] } })).rejects.toMatchObject({ code: 'stale' })
  await expect(saveAction(library, aircraft, { action: 'unknown', categories: { categories: [], previous: [] } })).rejects.toMatchObject({ code: 'not-found' })
  expect(await folder.snapshot()).toEqual(before)
})
