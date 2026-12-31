import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, readFile, rm } from 'node:fs/promises'
import { SCHEMA_VERSION } from '../shared/aircraft.ts'
import {
  actionImagesFileSchema, cockpitFileSchema, procedureFileSchema,
  type Content, type Picture, type Procedure, type SaveAction, type saveCockpitSchema, type saveProcedureSchema, type Upload,
} from '../shared/procedures.ts'
import { z } from '../shared/zod.ts'
import { personalDetailsChange } from './bindings.ts'
import { membershipChange } from './categories.ts'
import { byText, readDcsData } from './dcs-store.ts'
import { readUploads, removeImages } from './images.ts'
import { RequestProblem } from './problem.ts'
import { formatJson, type FileChange } from './storage/files.ts'
import { explain, recordFolders, type Library } from './storage/library.ts'

const versionOf = (text: string) => createHash('sha256').update(text).digest('hex')
const byName = (a: { name: string; id: string }, b: { name: string; id: string }) => a.name.localeCompare(b.name, 'en', { numeric: true }) || byText(a.id, b.id)

const collections = {
  procedures: { schema: procedureFileSchema, noun: 'procedure' },
  cockpit: { schema: cockpitFileSchema, noun: 'cockpit entry' },
} as const
type Collection = keyof typeof collections
type FileOf<C extends Collection> = z.infer<(typeof collections)[C]['schema']>
type Saved<C extends Collection> = Omit<FileOf<C>, 'schemaVersion'> & { version: string }

async function requireAircraft(library: Library, aircraft: string) {
  if (!(await recordFolders(library.root, 'aircraft')).includes(aircraft)) {
    throw new RequestProblem(404, 'not-found', 'This aircraft is no longer in the library.')
  }
}

async function readItem<C extends Collection>(library: Library, aircraft: string, collection: C, id: string): Promise<Saved<C>> {
  const text = await readFile(library.file('aircraft', aircraft, collection, `${id}.json`), 'utf8')
  const { schemaVersion: _, ...item } = collections[collection].schema.parse(JSON.parse(text)) as FileOf<C>
  if (item.id !== id) throw new Error('the id does not match the file name')
  return { ...item, version: versionOf(text) } as Saved<C>
}

async function itemIds(library: Library, aircraft: string, collection: Collection) {
  const folder = library.file('aircraft', aircraft, collection)
  const names = existsSync(folder) ? await readdir(folder) : []
  return names.filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5)).filter((id) => z.uuid().safeParse(id).success)
}

async function readActionImages(library: Library, aircraft: string) {
  const file = library.file('aircraft', aircraft, 'action-images.json')
  return existsSync(file) ? actionImagesFileSchema.parse(JSON.parse(await readFile(file, 'utf8'))).actions : []
}

async function load(library: Library, aircraft: string): Promise<Content> {
  const content: Content = { procedures: [], cockpit: [], actionImages: [], problems: [] }
  const attempt = async (file: string, work: () => Promise<void>) => {
    await work().catch((error) => content.problems.push({ file, problem: explain(error) }))
  }
  for (const id of await itemIds(library, aircraft, 'procedures')) {
    await attempt(`aircraft/${aircraft}/procedures/${id}.json`, async () => void content.procedures.push(await readItem(library, aircraft, 'procedures', id)))
  }
  for (const id of await itemIds(library, aircraft, 'cockpit')) {
    await attempt(`aircraft/${aircraft}/cockpit/${id}.json`, async () => void content.cockpit.push(await readItem(library, aircraft, 'cockpit', id)))
  }
  await attempt(`aircraft/${aircraft}/action-images.json`, async () => void (content.actionImages = await readActionImages(library, aircraft)))
  content.procedures.sort(byName)
  content.cockpit.sort(byName)
  return content
}

export function getContent(library: Library, aircraft: string): Promise<Content> {
  return library.change(async () => {
    await requireAircraft(library, aircraft)
    return load(library, aircraft)
  })
}

/** Gives new parts permanent identifiers and new pictures their file. Text is never touched. */
function complete<T>(value: T, uploads: ReturnType<typeof readUploads>, allowed: Set<string>, files: Set<string>, pictures: Picture[]): T {
  const ids = new Map<string, string>()
  const idFor = (id: string) => {
    if (!id.startsWith('new-')) return id
    if (!ids.has(id)) ids.set(id, randomUUID())
    return ids.get(id)!
  }
  const isPicture = new Set<unknown>(pictures)
  const walk = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(walk)
    if (typeof item !== 'object' || item === null) return item
    // A mention points to an existing item and is stored as it is.
    if ('reference' in item) return item
    const result = Object.fromEntries(Object.entries(item).map(([key, child]) => [key, key === 'id' ? idFor(String(child)) : walk(child)]))
    if (!isPicture.has(item)) return result
    const picture = item as Picture
    const file = uploads.get(picture.id)?.file ?? picture.file
    if (!file || (!uploads.has(picture.id) && !allowed.has(file))) {
      throw new RequestProblem(422, 'missing-image', `The picture “${picture.caption || 'without a caption'}” is missing. Choose it again.`)
    }
    if (files.has(file)) throw new RequestProblem(422, 'invalid', 'A picture is used twice.')
    files.add(file)
    const { id, ...rest } = result
    return { id, ...rest, file }
  }
  return walk(value) as T
}

function requireUniqueIds(items: { id: string }[]) {
  if (new Set(items.map(({ id }) => id)).size !== items.length) throw new RequestProblem(422, 'invalid', 'Two parts share an identifier.')
}

const picturesOf = (item: { images: Picture[] } | Pick<Procedure, 'sections'>) =>
  'images' in item ? item.images : item.sections.flatMap(({ steps }) => steps.flatMap(({ images }) => images))
const filesOf = (pictures: Picture[]) => new Set(pictures.flatMap(({ file }) => file ?? []))

async function saveItem<C extends Collection>(
  library: Library, aircraft: string, collection: C, id: string | undefined, version: string | undefined,
  draft: Omit<FileOf<C>, 'schemaVersion' | 'id'> | object, uploads: Upload[],
): Promise<Saved<C>> {
  await requireAircraft(library, aircraft)
  const { schema, noun } = collections[collection]
  const ids = await itemIds(library, aircraft, collection)
  if (id && !ids.includes(id)) throw new RequestProblem(404, 'not-found', `This ${noun} is no longer in the library.`)
  const current = id && (await readItem(library, aircraft, collection, id))
  if (current && current.version !== version) throw new RequestProblem(409, 'stale', `This ${noun} was changed somewhere else.`)

  const { name } = draft as { name: string }
  for (const other of ids) {
    const item = other === id ? undefined : await readItem(library, aircraft, collection, other).catch(() => undefined)
    if (item?.name.toLowerCase() === name.toLowerCase()) throw new RequestProblem(422, 'name-taken', `There is already a ${noun} named “${name}”.`)
  }

  const before = current ? filesOf(picturesOf(current as never)) : new Set<string>()
  const files = new Set<string>()
  const images = readUploads(uploads)
  const completed = complete(draft, images, before, files, picturesOf(draft as never))
  const own = id ?? randomUUID()
  const content = schema.parse({ schemaVersion: SCHEMA_VERSION, id: own, ...completed })
  if ('sections' in content) requireUniqueIds(content.sections.flatMap((section) => [section, ...section.steps]))
  requireUniqueIds(picturesOf(content) as { id: string }[])

  const changes: FileChange[] = [...images.values()].filter(({ file }) => files.has(file)).map(({ file, bytes }) => ({ path: `aircraft/${aircraft}/images/${file}`, content: bytes }))
  changes.push({ path: `aircraft/${aircraft}/${collection}/${own}.json`, content: formatJson(content) })
  await library.commit(changes)
  await removeImages(library, ['aircraft', aircraft], [...before].filter((file) => !files.has(file)))
  return readItem(library, aircraft, collection, own)
}

export const saveProcedure = (library: Library, aircraft: string, id: string | undefined, input: z.infer<typeof saveProcedureSchema>) =>
  library.change(() => saveItem(library, aircraft, 'procedures', id, input.version, input.procedure, input.uploads))
export const saveCockpit = (library: Library, aircraft: string, id: string | undefined, input: z.infer<typeof saveCockpitSchema>) =>
  library.change(() => saveItem(library, aircraft, 'cockpit', id, input.version, input.entry, input.uploads))

/** Removes an item and its pictures. Mentions of it stay, and show their last known name. */
export function removeItem(library: Library, aircraft: string, collection: Collection, id: string, version: string): Promise<void> {
  return library.change(async () => {
    await requireAircraft(library, aircraft)
    const { noun } = collections[collection]
    if (!(await itemIds(library, aircraft, collection)).includes(id)) throw new RequestProblem(404, 'not-found', `This ${noun} is no longer in the library.`)
    const current = await readItem(library, aircraft, collection, id)
    if (current.version !== version) throw new RequestProblem(409, 'stale', `This ${noun} was changed somewhere else.`)
    await rm(library.file('aircraft', aircraft, collection, `${id}.json`))
    await removeImages(library, ['aircraft', aircraft], filesOf(picturesOf(current as never)))
  })
}

/** The files that change with an action's pictures, and the pictures that are no longer needed afterwards. */
async function actionPictureChanges(library: Library, aircraft: string, action: string, input: NonNullable<SaveAction['pictures']>) {
  const stored = await readActionImages(library, aircraft)
  const current = stored.find((item) => item.action === action)?.images ?? []
  if (JSON.stringify(actionImagesFileSchema.shape.actions.element.shape.images.parse(input.previous)) !== JSON.stringify(current)) {
    throw new RequestProblem(409, 'stale', 'These pictures were changed somewhere else.')
  }
  const before = filesOf(current)
  const files = new Set<string>()
  const uploads = readUploads(input.uploads)
  const images = complete(input.images, uploads, before, files, input.images)
  requireUniqueIds(images)
  const actions = stored.filter((item) => item.action !== action)
  if (images.length) actions.push({ action, images: images as typeof current })
  actions.sort((a, b) => byText(a.action, b.action))
  const changes: FileChange[] = [...uploads.values()].filter(({ file }) => files.has(file)).map(({ file, bytes }) => ({ path: `aircraft/${aircraft}/images/${file}`, content: bytes }))
  changes.push({ path: `aircraft/${aircraft}/action-images.json`, content: formatJson(actionImagesFileSchema.parse({ schemaVersion: SCHEMA_VERSION, actions })) })
  return { changes, unused: [...before].filter((file) => !files.has(file)) }
}

/** Saves an action's alias, description, categories and pictures as one change. If any part is refused, nothing is saved. */
export function saveAction(library: Library, aircraft: string, { action, details, categories, pictures }: SaveAction): Promise<void> {
  return library.change(async () => {
    await requireAircraft(library, aircraft)
    const changes: FileChange[] = []
    if (details || categories) {
      const data = await readDcsData(library, aircraft)
      if (!data.catalogue.actions.some(({ id }) => id === action)) throw new RequestProblem(404, 'not-found', 'This action is no longer in the catalogue.')
      if (details) changes.push(personalDetailsChange(aircraft, data, action, details))
      if (categories) changes.push(membershipChange(aircraft, data, action, categories))
    }
    const images = pictures && (await actionPictureChanges(library, aircraft, action, pictures))
    if (images) changes.push(...images.changes)
    if (changes.length) await library.commit(changes)
    if (images) await removeImages(library, ['aircraft', aircraft], images.unused)
  })
}
