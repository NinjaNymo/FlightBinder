import { existsSync } from 'node:fs'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { createAircraft, removeAircraft } from '../../src/server/aircraft.ts'
import { getContent, removeItem, removeSource, saveActionImages, saveCockpit, saveProcedure, saveSource } from '../../src/server/content.ts'
import { openLibrary, type Library } from '../../src/server/storage/library.ts'
import { emptyStep } from '../../src/procedures/document.ts'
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
const entry = (name: string, extra: Partial<CockpitEntry> = {}): CockpitEntry => ({ name, kind: 'control', location: '', description: '', images: [], citations: [], actions: [], ...extra })
const manual = { title: 'Example manual', author: '', link: '', note: '' }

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
  await saveActionImages(library, aircraft, { action: 'example', images: [picture('new-1')], previous: [], uploads: [upload('new-1')] })
  expect(await readdir(at('images'))).toHaveLength(3)
  const { id, version, ...rest } = saved
  const next = await saveCockpit(library, aircraft, id, { version, entry: { ...rest, images: [rest.images[1]!] }, uploads: [] })
  expect((await readdir(at('images'))).includes(rest.images[0]!.file)).toBe(false)
  await expect(removeItem(library, aircraft, 'cockpit', id, version)).rejects.toMatchObject({ code: 'stale' })
  await removeItem(library, aircraft, 'cockpit', id, next.version)
  const { cockpit, actionImages } = await getContent(library, aircraft)
  expect(cockpit).toEqual([])
  expect(await readdir(at('images'))).toEqual([actionImages[0]!.images[0]!.file])

  await expect(saveActionImages(library, aircraft, { action: 'example', images: [], previous: [], uploads: [] })).rejects.toMatchObject({ code: 'stale' })
  await saveActionImages(library, aircraft, { action: 'example', images: [], previous: actionImages[0]!.images, uploads: [] })
  expect(await readdir(at('images'))).toEqual([])
})

test('a source is shared by procedures of all aircraft, and each use keeps its page', async () => {
  const source = await saveSource(library, undefined, { source: manual })
  const other = (await createAircraft(library, 'Other')).id
  const cite = (name: string, place: string) => {
    const draft = procedure(name, 'A')
    draft.sections[0]!.steps[0]!.citations = [{ source: source.id, place }]
    return draft
  }
  await saveProcedure(library, aircraft, undefined, { procedure: cite('One', 'p. 4'), uploads: [] })
  await saveProcedure(library, other, undefined, { procedure: cite('Two', 'p. 9'), uploads: [] })
  await saveSource(library, source.id, { version: source.version, source: { ...manual, title: 'Second edition' } })
  await expect(saveSource(library, source.id, { version: source.version, source: manual })).rejects.toMatchObject({ code: 'stale' })
  await expect(saveSource(library, undefined, { source: { ...manual, link: 'javascript:alert(1)' } })).rejects.toMatchObject({ code: 'invalid' })
  const contents = [await getContent(library, aircraft), await getContent(library, other)]
  expect(contents.map(({ sources }) => sources[0]!.title)).toEqual(['Second edition', 'Second edition'])
  expect(contents.map(({ procedures }) => procedures[0]!.sections[0]!.steps[0]!.citations)).toEqual([[{ source: source.id, place: 'p. 4' }], [{ source: source.id, place: 'p. 9' }]])

  const { version } = contents[0]!.sources[0]!
  await expect(removeSource(library, source.id, version)).rejects.toMatchObject({ code: 'in-use' })
  for (const [index, id] of [aircraft, other].entries()) {
    const [item] = contents[index]!.procedures
    await removeItem(library, id, 'procedures', item!.id, item!.version)
  }
  await removeSource(library, source.id, version)
  expect((await getContent(library, aircraft)).sources).toEqual([])
})

test('reports a damaged file and keeps the rest available', async () => {
  const saved = await saveProcedure(library, aircraft, undefined, { procedure: procedure('One', 'A'), uploads: [] })
  await saveCockpit(library, aircraft, undefined, { entry: entry('Switch'), uploads: [] })
  await writeFile(at('procedures', `${saved.id}.json`), '{ damaged')
  const content = await getContent(library, aircraft)
  expect(content.problems).toMatchObject([{ file: `aircraft/${aircraft}/procedures/${saved.id}.json` }])
  expect(content.cockpit).toHaveLength(1)
})

test('removing an aircraft removes its content but keeps shared sources', async () => {
  await saveSource(library, undefined, { source: manual })
  await saveProcedure(library, aircraft, undefined, { procedure: procedure('One', 'A'), uploads: [] })
  const { version } = JSON.parse(JSON.stringify(await import('../../src/server/aircraft.ts').then(({ listAircraft }) => listAircraft(library)))).aircraft[0]
  await removeAircraft(library, aircraft, version)
  expect(existsSync(at())).toBe(false)
  expect(existsSync(path.join(folder.dir, 'sources.json'))).toBe(true)
  await expect(getContent(library, aircraft)).rejects.toMatchObject({ status: 404 })
})
