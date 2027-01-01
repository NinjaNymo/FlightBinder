import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, readFile, rm } from 'node:fs/promises'
import { cropFrom, detailOf, findCycle, uniqueName } from '../cockpit/panels.ts'
import { closeUpsOf } from '../cockpit/pictures.ts'
import { SCHEMA_VERSION } from '../shared/aircraft.ts'
import { cockpitViewsFileSchema, type CockpitViews, type SaveCockpitViews } from '../shared/cockpit-views.ts'
import {
  actionImagesFileSchema, cockpitFileSchema, procedureFileSchema,
  type CockpitEntry, type Content, type Picture, type Procedure, type SaveAction, type SaveCockpit, type saveProcedureSchema, type Upload,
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

async function readCockpitViews(library: Library, aircraft: string): Promise<CockpitViews> {
  const file = library.file('aircraft', aircraft, 'cockpit-views.json')
  if (!existsSync(file)) return { version: versionOf(''), views: [] }
  const text = await readFile(file, 'utf8')
  const entries = await itemIds(library, aircraft, 'cockpit')
  // The detailed view of a deleted entry is at the top level again, so it can always be found.
  const views = cockpitViewsFileSchema.parse(JSON.parse(text)).views.map((view) => (view.entry && !entries.includes(view.entry) ? withoutEntry(view) : view))
  return { version: versionOf(text), views }
}

type StoredView = CockpitViews['views'][number]
function withoutEntry({ entry: _, ...view }: StoredView): StoredView {
  return view
}

/** Reads the views before changing them. A file that cannot be read is never replaced. */
const readViewsToChange = (library: Library, aircraft: string) => readCockpitViews(library, aircraft).catch((error) => {
  throw new RequestProblem(500, 'damaged', `cockpit-views.json could not be read: ${explain(error)}. The file is unchanged.`)
})

function viewsFile(aircraft: string, views: StoredView[]): FileChange {
  const owners = views.flatMap(({ entry }) => entry ?? [])
  if (new Set(owners).size !== owners.length) throw new RequestProblem(422, 'invalid', 'A cockpit entry can have only one detailed view.')
  const cycle = findCycle(views)
  if (cycle) throw new RequestProblem(422, 'cycle', `“${cycle.name}” would contain itself. Remove the region that leads back to it.`)
  return { path: `aircraft/${aircraft}/cockpit-views.json`, content: formatJson(cockpitViewsFileSchema.parse({ schemaVersion: SCHEMA_VERSION, views })) }
}

/**
 * Deletes pictures that nothing uses any more. An entry and several views can share one file. If any content cannot be
 * read, it may still use them, so they all stay.
 */
async function removeUnused(library: Library, aircraft: string, candidates: string[]) {
  if (!candidates.length) return
  const used = new Set<string>()
  const collect = (item: unknown): void => {
    if (Array.isArray(item)) return item.forEach(collect)
    // A mention names the file its marks were drawn on, but does not need it.
    if (typeof item !== 'object' || item === null || 'reference' in item) return
    for (const [key, child] of Object.entries(item)) {
      if ((key === 'file' || key === 'image') && typeof child === 'string') used.add(child)
      else collect(child)
    }
  }
  try {
    const files = ['cockpit-views.json', 'action-images.json'].map((name) => library.file('aircraft', aircraft, name)).filter(existsSync)
    for (const collection of ['procedures', 'cockpit'] as const) {
      for (const id of await itemIds(library, aircraft, collection)) files.push(library.file('aircraft', aircraft, collection, `${id}.json`))
    }
    for (const file of files) collect(JSON.parse(await readFile(file, 'utf8')))
  } catch {
    return
  }
  await removeImages(library, ['aircraft', aircraft], candidates.filter((file) => !used.has(file)))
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
  await attempt(`aircraft/${aircraft}/cockpit-views.json`, async () => void (content.cockpitViews = await readCockpitViews(library, aircraft)))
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
    // Besides an `id`, the `image` of a default picture can name a part that is new in the same save.
    const isId = (key: string, child: unknown): child is string => (key === 'id' || key === 'image') && typeof child === 'string'
    const result = Object.fromEntries(Object.entries(item).map(([key, child]) => [key, isId(key, child) ? idFor(child) : walk(child)]))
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

/** A default picture must be one of the item's own. A region is only looked up when shown, because views change separately. */
function requireOwnPictures({ images, states, picture }: Pick<CockpitEntry, 'images' | 'states' | 'picture'>) {
  const check = (choice: CockpitEntry['picture'], available: Picture[]) => {
    if (choice && 'image' in choice && !available.some(({ id }) => id === choice.image)) {
      throw new RequestProblem(422, 'invalid', 'The picture chosen as the default is not part of this entry.')
    }
  }
  check(picture, [...images, ...states.flatMap((state) => state.images)])
  for (const state of states) check(state.picture, [...state.images, ...images])
}

const picturesOf = (item: Pick<CockpitEntry, 'images'> & Partial<Pick<CockpitEntry, 'states'>> | Pick<Procedure, 'sections'>) =>
  'images' in item ? [...item.images, ...(item.states ?? []).flatMap(({ images }) => images)] : item.sections.flatMap(({ steps }) => steps.flatMap(({ images }) => images))
const filesOf = (pictures: Picture[]) => new Set(pictures.flatMap(({ file }) => file ?? []))

type Uploads = ReturnType<typeof readUploads>
/** Another file that is saved together with an item, the uploads it uses and the pictures it used before. */
type Also = (own: string, content: unknown, uploads: Uploads) => Promise<{ change: FileChange; uses: string[]; before: string[] }>

async function saveItem<C extends Collection>(
  library: Library, aircraft: string, collection: C, id: string | undefined, version: string | undefined,
  draft: Omit<FileOf<C>, 'schemaVersion' | 'id'> | object, uploads: Upload[], also?: Also,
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
  else {
    requireUniqueIds(content.states)
    requireOwnPictures(content)
  }
  requireUniqueIds(picturesOf(content) as { id: string }[])

  const other = await also?.(own, content, images)
  const changes: FileChange[] = [...images.values()].filter(({ file }) => files.has(file) || other?.uses.includes(file)).map(({ file, bytes }) => ({ path: `aircraft/${aircraft}/images/${file}`, content: bytes }))
  changes.push({ path: `aircraft/${aircraft}/${collection}/${own}.json`, content: formatJson(content) })
  if (other) changes.push(other.change)
  await library.commit(changes)
  await removeUnused(library, aircraft, [...before, ...(other?.before ?? [])].filter((file) => !files.has(file)))
  return readItem(library, aircraft, collection, own)
}

/** Creates, links, unlinks or deletes the detailed view of an entry while the entry is saved. Other views stay as they are. */
async function changeDetail(library: Library, aircraft: string, { entry: draft, detail }: SaveCockpit, own: string, entry: CockpitEntry, uploads: Uploads) {
  const { version, previous, old, next } = detail!
  const { version: latest, views: stored } = await readViewsToChange(library, aircraft)
  const current = detailOf(own, stored)
  // The same view may have new regions, and a chosen region may show something else by now.
  if (version !== latest || current?.id !== previous) throw new RequestProblem(409, 'stale', 'The virtual cockpit was changed somewhere else after you chose the detailed view.')
  let views = stored.flatMap((view) => (view !== current ? [view] : old === 'delete' ? [] : [withoutEntry(view)]))
  const add = (picture: Pick<StoredView, 'image' | 'width' | 'height' | 'crop'>) => {
    views = [...views, { id: randomUUID(), name: uniqueName(entry.name, views), ...picture, entry: own, regions: [] }]
  }
  if (next && 'link' in next) {
    const linked = views.find(({ id }) => id === next.link)
    if (!linked || linked.entry) throw new RequestProblem(422, 'invalid', 'The view you chose was removed or now belongs to another entry. Choose another.')
    views = views.map((view) => (view === linked ? { ...view, entry: own } : view))
  } else if (next && 'region' in next) {
    const place = closeUpsOf(own, views).find(({ region }) => region.id === next.region)
    if (!place) throw new RequestProblem(422, 'invalid', 'The region you chose was removed or now shows another entry. Choose another picture.')
    add(cropFrom(place.view, place.region))
  } else if (next && 'picture' in next) {
    // A new picture has its permanent name by now, but is still at the same place in the list.
    const picture = picturesOf(entry)[picturesOf(draft).findIndex(({ id }) => id === next.picture)]
    if (!picture?.file) throw new RequestProblem(422, 'missing-image', 'The picture for the detailed view is missing. Choose it again.')
    add({ image: picture.file, width: picture.width, height: picture.height })
  } else if (next) {
    const image = uploads.get(next.upload)?.file
    if (!image) throw new RequestProblem(422, 'missing-image', 'The picture for the detailed view is missing. Choose it again.')
    add({ image, width: next.width, height: next.height })
  }
  const filesIn = (list: StoredView[]) => list.map(({ image }) => image)
  return { change: viewsFile(aircraft, views), uses: filesIn(views), before: filesIn(stored).filter((file) => !filesIn(views).includes(file)) }
}

export const saveProcedure = (library: Library, aircraft: string, id: string | undefined, input: z.infer<typeof saveProcedureSchema>) =>
  library.change(() => saveItem(library, aircraft, 'procedures', id, input.version, input.procedure, input.uploads))
export const saveCockpit = (library: Library, aircraft: string, id: string | undefined, input: SaveCockpit) =>
  library.change(() => saveItem(
    library, aircraft, 'cockpit', id, input.version, input.entry, input.uploads,
    input.detail && ((own, entry, uploads) => changeDetail(library, aircraft, input, own, entry as CockpitEntry, uploads)),
  ))

/** Saves all views of the virtual cockpit as one change. Regions keep their link even if the entry was deleted meanwhile. */
export function saveCockpitViews(library: Library, aircraft: string, input: SaveCockpitViews): Promise<CockpitViews> {
  return library.change(async () => {
    await requireAircraft(library, aircraft)
    const current = await readViewsToChange(library, aircraft)
    if (current.version !== input.version) throw new RequestProblem(409, 'stale', 'The virtual cockpit was changed somewhere else.')
    const names = input.views.map(({ name }) => name.toLowerCase())
    const repeated = input.views.find(({ name }, index) => names.indexOf(name.toLowerCase()) !== index)
    if (repeated) throw new RequestProblem(422, 'name-taken', `Two views are named “${repeated.name}”.`)

    const before = new Set(current.views.map(({ image }) => image))
    const uploads = readUploads(input.uploads)
    const fileOf = (view: SaveCockpitViews['views'][number]) => {
      const file = uploads.get(view.image)?.file ?? view.image
      if (!uploads.has(view.image) && !before.has(file)) throw new RequestProblem(422, 'missing-image', `The picture of “${view.name}” is missing. Choose it again.`)
      return file
    }
    const placed = input.views.map((view) => ({ ...view, image: fileOf(view) }))

    // The same picture in several views is stored once.
    const known = new Map<string, string>()
    if (uploads.size) {
      for (const file of before) {
        const bytes = await readFile(library.file('aircraft', aircraft, 'images', file)).catch(() => undefined)
        if (bytes) known.set(createHash('sha256').update(bytes).digest('hex'), file)
      }
    }
    const added = new Map<string, Buffer>()
    const same = new Map<string, string>()
    for (const { file, bytes } of uploads.values()) {
      const hash = createHash('sha256').update(bytes).digest('hex')
      const existing = known.get(hash)
      if (existing) same.set(file, existing)
      else {
        known.set(hash, file)
        added.set(file, bytes)
      }
    }
    const views = complete(placed.map((view) => ({ ...view, image: same.get(view.image) ?? view.image })), uploads, before, new Set(), [])
    requireUniqueIds(views.flatMap((view) => [view, ...view.regions]))

    const used = new Set(views.map(({ image }) => image))
    const changes: FileChange[] = [...added].filter(([file]) => used.has(file)).map(([file, bytes]) => ({ path: `aircraft/${aircraft}/images/${file}`, content: bytes }))
    changes.push(viewsFile(aircraft, views))
    await library.commit(changes)
    await removeUnused(library, aircraft, [...before].filter((file) => !used.has(file)))
    return readCockpitViews(library, aircraft)
  })
}

/** Removes an item and its pictures. Mentions of it stay, and show their last known name. */
export function removeItem(library: Library, aircraft: string, collection: Collection, id: string, version: string): Promise<void> {
  return library.change(async () => {
    await requireAircraft(library, aircraft)
    const { noun } = collections[collection]
    if (!(await itemIds(library, aircraft, collection)).includes(id)) throw new RequestProblem(404, 'not-found', `This ${noun} is no longer in the library.`)
    const current = await readItem(library, aircraft, collection, id)
    if (current.version !== version) throw new RequestProblem(409, 'stale', `This ${noun} was changed somewhere else.`)
    await rm(library.file('aircraft', aircraft, collection, `${id}.json`))
    await removeUnused(library, aircraft, [...filesOf(picturesOf(current as never))])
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
    if (images) await removeUnused(library, aircraft, images.unused)
  })
}
