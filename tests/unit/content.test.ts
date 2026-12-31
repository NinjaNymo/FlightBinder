import { existsSync } from 'node:fs'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { createAircraft, removeAircraft } from '../../src/server/aircraft.ts'
import { getContent, removeItem, saveAction, saveCockpit, saveCockpitViews, saveProcedure } from '../../src/server/content.ts'
import { openLibrary, type Library } from '../../src/server/storage/library.ts'
import { emptyStep } from '../../src/procedures/document.ts'
import { saveCockpitViewsSchema, type CockpitView, type Region, type SaveCockpitViews } from '../../src/shared/cockpit-views.ts'
import type { CockpitEntry, Picture, Procedure } from '../../src/shared/procedures.ts'
import { png } from '../support/images.ts'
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

const at = (...parts: string[]) => path.join(folder.dir, 'aircraft', aircraft, ...parts)
const picture = (id: string, extra: Partial<Picture> = {}): Picture => ({ id, width: 300, height: 200, caption: '', annotations: [], ...extra })
const upload = (id: string, size = 20) => ({ id, content: png(size, size).toString('base64') })
const procedure = (name: string, ...texts: string[]): Procedure => ({
  name, sections: [{ id: 'new-1', name: '', steps: texts.map((text, index) => ({ ...emptyStep(`new-${index + 2}`), instruction: [{ text }] })) }],
})
const entry = (name: string, extra: Partial<CockpitEntry> = {}): CockpitEntry => ({ name, kind: 'control', location: '', description: '', images: [], actions: [], states: [], ...extra })

test('saves a procedure with permanent identifiers and leaves text and mentions alone', async () => {
  const draft = procedure('Cold Start', 'new-1 is text')
  const reference = { kind: 'cockpit' as const, id: aircraft, label: 'Example switch', state: 'ON' }
  draft.sections[0]!.steps[0]!.instruction.push({ reference })
  draft.sections[0]!.steps[0]!.images = [picture('new-9', { annotations: [{ type: 'arrow', x1: 0, y1: 0, x2: 0.5, y2: 0.5, color: '#ffd84d' }] })]
  const saved = await saveProcedure(library, aircraft, undefined, { procedure: draft, uploads: [upload('new-9')] })
  const [step] = saved.sections[0]!.steps
  expect(step!.id).toMatch(/^[0-9a-f-]{36}$/)
  expect(step!.instruction).toEqual([{ text: 'new-1 is text' }, { reference }])
  expect((await readFile(at('images', step!.images[0]!.file))).equals(png(20, 20))).toBe(true)
  expect((await getContent(await openLibrary(folder.dir), aircraft)).procedures).toEqual([saved])
})

test('marks of a mention are stored with the step and never touch the picture', async () => {
  const shared = { type: 'circle' as const, x1: 0.1, y1: 0.1, x2: 0.2, y2: 0.2, color: '#ff5a4f' }
  const item = await saveCockpit(library, aircraft, undefined, { entry: entry('Display', { images: [picture('new-1', { annotations: [shared] })] }), uploads: [upload('new-1')] })
  const before = await readFile(at('cockpit', `${item.id}.json`), 'utf8')
  const image = item.images[0]!.id
  const mention = (x2: number) => ({ reference: { kind: 'cockpit' as const, id: item.id, label: 'Display', image, marks: { target: { image }, annotations: [{ ...shared, type: 'arrow' as const, x2 }] } } })
  const draft = procedure('Example', 'Look')
  draft.sections[0]!.steps[0]!.instruction = [mention(0.5), mention(0.9)]
  const saved = await saveProcedure(library, aircraft, undefined, { procedure: draft, uploads: [] })
  expect(saved.sections[0]!.steps[0]!.instruction).toEqual([mention(0.5), mention(0.9)])
  expect(await readFile(at('cockpit', `${item.id}.json`), 'utf8')).toBe(before)
  expect(await readdir(at('images'))).toHaveLength(1)
})

test('editing one step changes only that step and that file', async () => {
  const first = await saveProcedure(library, aircraft, undefined, { procedure: procedure('One', 'A', 'B', 'C'), uploads: [] })
  const other = await saveProcedure(library, aircraft, undefined, { procedure: procedure('Two', 'D'), uploads: [] })
  const before = await readFile(at('procedures', `${first.id}.json`), 'utf8')
  const otherBefore = await readFile(at('procedures', `${other.id}.json`), 'utf8')
  const { id, version, ...draft } = structuredClone(first)
  draft.sections[0]!.steps[1]!.instruction = [{ text: 'Changed' }]
  await saveProcedure(library, aircraft, id, { version, procedure: draft, uploads: [] })
  const after = await readFile(at('procedures', `${id}.json`), 'utf8')
  expect(after).toBe(before.replace('"B"', '"Changed"'))
  expect(await readFile(at('procedures', `${other.id}.json`), 'utf8')).toBe(otherBefore)
})

test('refuses stale edits, repeated names and missing pictures without changes', async () => {
  const { id, version, ...draft } = await saveProcedure(library, aircraft, undefined, { procedure: procedure('One', 'A'), uploads: [] })
  const before = await folder.snapshot()
  await expect(saveProcedure(library, aircraft, id, { version: 'old', procedure: draft, uploads: [] })).rejects.toMatchObject({ status: 409, code: 'stale' })
  await expect(saveProcedure(library, aircraft, undefined, { procedure: procedure('one'), uploads: [] })).rejects.toMatchObject({ code: 'name-taken' })
  await expect(saveProcedure(library, aircraft, '../aircraft', { version, procedure: draft, uploads: [] })).rejects.toMatchObject({ status: 404 })
  const with_ = (images: Picture[]) => ({ ...draft, sections: [{ ...draft.sections[0]!, steps: [{ ...draft.sections[0]!.steps[0]!, images }] }] })
  await expect(saveProcedure(library, aircraft, id, { version, procedure: with_([picture('new-1')]), uploads: [] })).rejects.toMatchObject({ code: 'missing-image' })
  await expect(saveProcedure(library, aircraft, id, { version, procedure: with_([picture('new-1', { file: `${id}.png` })]), uploads: [] })).rejects.toMatchObject({ code: 'missing-image' })
  const svg = { id: 'new-1', content: Buffer.from('<svg/>').toString('base64') }
  await expect(saveProcedure(library, aircraft, id, { version, procedure: with_([picture('new-1')]), uploads: [svg] })).rejects.toMatchObject({ code: 'invalid-image' })
  expect(await folder.snapshot()).toEqual(before)
})

test('removing pictures and items deletes only their own files', async () => {
  const saved = await saveCockpit(library, aircraft, undefined, { entry: entry('Switch', { images: [picture('new-1'), picture('new-2')] }), uploads: [upload('new-1'), upload('new-2')] })
  await saveAction(library, aircraft, { action: 'example', pictures: { images: [picture('new-1')], previous: [], uploads: [upload('new-1')] } })
  expect(await readdir(at('images'))).toHaveLength(3)
  const { id, version, ...rest } = saved
  const next = await saveCockpit(library, aircraft, id, { version, entry: { ...rest, images: [rest.images[1]!] }, uploads: [] })
  expect((await readdir(at('images'))).includes(rest.images[0]!.file)).toBe(false)
  await expect(removeItem(library, aircraft, 'cockpit', id, version)).rejects.toMatchObject({ code: 'stale' })
  await removeItem(library, aircraft, 'cockpit', id, next.version)
  const { cockpit, actionImages } = await getContent(library, aircraft)
  expect(cockpit).toEqual([])
  expect(await readdir(at('images'))).toEqual([actionImages[0]!.images[0]!.file])

  await expect(saveAction(library, aircraft, { action: 'example', pictures: { images: [], previous: [], uploads: [] } })).rejects.toMatchObject({ code: 'stale' })
  await saveAction(library, aircraft, { action: 'example', pictures: { images: [], previous: actionImages[0]!.images, uploads: [] } })
  expect(await readdir(at('images'))).toEqual([])
})

test('stores states with their own pictures and default pictures', async () => {
  const on = { id: 'new-3', name: 'ON', description: 'Lit', images: [picture('new-4')], picture: { image: 'new-4' } }
  const draft = entry('Switch', { images: [picture('new-1')], states: [on, { id: 'new-5', name: 'OFF', description: '', images: [], picture: { region: aircraft } }], picture: { image: 'new-1' } })
  const saved = await saveCockpit(library, aircraft, undefined, { entry: draft, uploads: [upload('new-1'), upload('new-4')] })
  const [first, second] = saved.states
  expect(first).toMatchObject({ name: 'ON', picture: { image: first!.images[0]!.id } })
  expect(second!.picture).toEqual({ region: aircraft })
  expect(saved.picture).toEqual({ image: saved.images[0]!.id })
  expect(await readdir(at('images'))).toHaveLength(2)

  const { id, version, ...rest } = saved
  await expect(saveCockpit(library, aircraft, id, { version, entry: { ...rest, images: [] }, uploads: [] })).rejects.toMatchObject({ code: 'invalid' })
  const next = await saveCockpit(library, aircraft, id, { version, entry: { ...rest, states: [second!] }, uploads: [] })
  expect(await readdir(at('images'))).toEqual([saved.images[0]!.file])
  expect(next.states).toEqual([second])
})

const region = (id: string, extra: Partial<Region> = {}): Region => ({ id, shape: 'rectangle', x: 0.1, y: 0.2, width: 0.3, height: 0.1, ...extra })
const view = (number: number, name: string, regions: Region[] = []): CockpitView => ({ id: `new-${number}`, name, image: `new-${number + 1}`, width: 300, height: 200, regions })

test('saves ordered cockpit views, stores a repeated picture once and removes unused ones', async () => {
  const { id: linked, version: entryVersion } = await saveCockpit(library, aircraft, undefined, { entry: entry('Switch'), uploads: [] })
  const { version: none } = (await getContent(library, aircraft)).cockpitViews!
  const views = [view(1, 'Front', [region('new-3', { entry: linked }), region('new-4')]), view(5, 'Left', [region('new-7', { entry: linked, shape: 'circle' })])]
  const saved = await saveCockpitViews(library, aircraft, { version: none, views, uploads: [upload('new-2'), upload('new-6')] })
  expect(saved.views.map(({ name }) => name)).toEqual(['Front', 'Left'])
  expect(saved.views[0]!.image).toBe(saved.views[1]!.image)
  expect(await readdir(at('images'))).toEqual([saved.views[0]!.image])
  expect(saved.views[0]!.regions[0]).toEqual({ ...region('new-3', { entry: linked }), id: expect.stringMatching(/^[0-9a-f-]{36}$/) })

  // Reordering and replacing one picture keeps the other view's picture.
  const [front, left] = saved.views
  const next = await saveCockpitViews(library, aircraft, { version: saved.version, views: [{ ...left!, image: 'new-1' }, front!], uploads: [upload('new-1', 30)] })
  expect(next.views.map(({ id }) => id)).toEqual([left!.id, front!.id])
  expect(await readdir(at('images'))).toHaveLength(2)

  // Deleting the entry leaves the region, so it can be linked again.
  await removeItem(library, aircraft, 'cockpit', linked, entryVersion)
  expect((await getContent(await openLibrary(folder.dir), aircraft)).cockpitViews).toEqual(next)
  await saveCockpitViews(library, aircraft, { version: next.version, views: [], uploads: [] })
  expect(await readdir(at('images'))).toEqual([])
})

test('refuses stale, repeated, missing and damaged cockpit views without changes', async () => {
  const { version: none } = (await getContent(library, aircraft)).cockpitViews!
  const { version, views } = await saveCockpitViews(library, aircraft, { version: none, views: [view(1, 'Front')], uploads: [upload('new-2')] })
  const before = await folder.snapshot()
  const save = (input: Partial<SaveCockpitViews>) => saveCockpitViews(library, aircraft, { version, views, uploads: [], ...input })
  await expect(save({ version: none, views: [] })).rejects.toMatchObject({ status: 409, code: 'stale' })
  await expect(save({ views: [views[0]!, { ...views[0]!, id: 'new-1', name: 'front' }] })).rejects.toMatchObject({ code: 'name-taken' })
  await expect(save({ views: [view(1, 'New')] })).rejects.toMatchObject({ code: 'missing-image' })
  await expect(save({ views: [{ ...views[0]!, image: `${aircraft}.png` }] })).rejects.toMatchObject({ code: 'missing-image' })
  expect(saveCockpitViewsSchema.safeParse({ version, views: [{ ...views[0]!, regions: [region('new-1', { x: 0.9 })] }], uploads: [] }).success).toBe(false)
  expect(await folder.snapshot()).toEqual(before)

  await writeFile(at('cockpit-views.json'), '{ damaged')
  const content = await getContent(library, aircraft)
  expect(content.cockpitViews).toBeUndefined()
  expect(content.problems).toMatchObject([{ file: `aircraft/${aircraft}/cockpit-views.json` }])
  await expect(save({ views: [] })).rejects.toMatchObject({ code: 'damaged' })
  expect(await readFile(at('cockpit-views.json'), 'utf8')).toBe('{ damaged')
})

test('reports a damaged file and keeps the rest available', async () => {
  const saved = await saveProcedure(library, aircraft, undefined, { procedure: procedure('One', 'A'), uploads: [] })
  await saveCockpit(library, aircraft, undefined, { entry: entry('Switch'), uploads: [] })
  await writeFile(at('procedures', `${saved.id}.json`), '{ damaged')
  const content = await getContent(library, aircraft)
  expect(content.problems).toMatchObject([{ file: `aircraft/${aircraft}/procedures/${saved.id}.json` }])
  expect(content.cockpit).toHaveLength(1)
})

test('removing an aircraft removes its content', async () => {
  await saveProcedure(library, aircraft, undefined, { procedure: procedure('One', 'A'), uploads: [] })
  const { version } = JSON.parse(JSON.stringify(await import('../../src/server/aircraft.ts').then(({ listAircraft }) => listAircraft(library)))).aircraft[0]
  await removeAircraft(library, aircraft, version)
  expect(existsSync(at())).toBe(false)
  await expect(getContent(library, aircraft)).rejects.toMatchObject({ status: 404 })
})
