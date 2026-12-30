import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, readFile, rm } from 'node:fs/promises'
import { SCHEMA_VERSION } from '../shared/aircraft.ts'
import { hardwareFileSchema, type HardwareDevice, type HardwareList, type SaveHardware } from '../shared/hardware.ts'
import { RequestProblem } from './problem.ts'
import { formatJson, removeFolderSafely, type FileChange } from './storage/files.ts'
import { explain, recordFolders, type Library } from './storage/library.ts'

const versionOf = (text: string) => createHash('sha256').update(text).digest('hex')
const imageTypes: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }
const IMAGE_NAME = /^[0-9a-f-]{36}\.(png|jpg|webp)$/

async function read(library: Library, id: string): Promise<HardwareDevice> {
  const text = await readFile(library.file('hardware', id, 'device.json'), 'utf8')
  const { schemaVersion: _, ...device } = hardwareFileSchema.parse(JSON.parse(text))
  if (device.id !== id) throw new Error('the id does not match the folder name')
  return { ...device, version: versionOf(text) }
}

const serialize = (device: Omit<HardwareDevice, 'version'>) => {
  const { id, name, dcsDevice, controls, views } = device
  return formatJson(hardwareFileSchema.parse({ schemaVersion: SCHEMA_VERSION, id, name, dcsDevice, controls, views }))
}

export function listHardware(library: Library): Promise<HardwareList> {
  return library.change(async () => {
    const list: HardwareList = { devices: [], problems: [] }
    for (const id of await recordFolders(library.root, 'hardware')) {
      try {
        list.devices.push(await read(library, id))
      } catch (error) {
        list.problems.push({ file: `hardware/${id}/device.json`, problem: explain(error) })
      }
    }
    list.devices.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }) || (a.id < b.id ? -1 : 1))
    return list
  })
}

async function requireFreeName(library: Library, name: string, ownId?: string) {
  for (const id of await recordFolders(library.root, 'hardware')) {
    const other = id === ownId ? undefined : await read(library, id).catch(() => undefined)
    if (other?.name.toLowerCase() === name.toLowerCase()) throw new RequestProblem(422, 'name-taken', `There is already a device named “${name}”.`)
  }
}

export function createHardware(library: Library, input: { name: string; dcsDevice?: string }): Promise<HardwareDevice> {
  return library.change(async () => {
    await requireFreeName(library, input.name)
    const id = randomUUID()
    await library.commit([{ path: `hardware/${id}/device.json`, content: serialize({ id, ...input, controls: [], views: [] }) }])
    return read(library, id)
  })
}

async function requireCurrent(library: Library, id: string, version: string) {
  if (!(await recordFolders(library.root, 'hardware')).includes(id)) {
    throw new RequestProblem(404, 'not-found', 'This device is no longer in the library.')
  }
  if ((await read(library, id)).version !== version) throw new RequestProblem(409, 'stale', 'This device was changed somewhere else.')
}

/** The content decides the type, never the file name. SVG is refused because it can contain scripts. */
function imageExtension(bytes: Buffer): string {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png'
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'jpg'
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'webp'
  throw new RequestProblem(422, 'invalid-image', 'Use a PNG, JPEG or WebP picture.')
}

/** Saves a whole layout with its new pictures as one change. */
export function saveHardware(library: Library, id: string, { version, device, images }: SaveHardware): Promise<HardwareDevice> {
  return library.change(async () => {
    await requireCurrent(library, id, version)
    await requireFreeName(library, device.name, id)

    const permanent = new Map<string, string>()
    const idFor = (draft: string) => {
      if (!draft.startsWith('new-')) return draft
      if (!permanent.has(draft)) permanent.set(draft, randomUUID())
      return permanent.get(draft)!
    }
    const uploads = new Map(images.map(({ id: draft, content }) => {
      const bytes = Buffer.from(content, 'base64')
      return [draft, { file: `${randomUUID()}.${imageExtension(bytes)}`, bytes }]
    }))

    const controls = device.controls.map((control) => ({
      ...control, id: idFor(control.id), inputs: control.inputs.map((input) => ({ ...input, id: idFor(input.id) })),
    }))
    const inputsOf = new Map(controls.map((control) => [control.id, new Set(control.inputs.map((input) => input.id))]))
    const views = device.views.map((view) => {
      const image = view.image && (uploads.get(view.image)?.file ?? view.image)
      if (image && !uploads.has(view.image!) && !(IMAGE_NAME.test(image) && existsSync(library.file('hardware', id, 'images', image)))) {
        throw new RequestProblem(422, 'invalid-layout', `The picture for “${view.name}” is missing. Choose it again.`)
      }
      const markers = view.markers.map((marker) => {
        const result = { ...marker, id: idFor(marker.id), control: idFor(marker.control), ...(marker.input && { input: idFor(marker.input) }) }
        const inputs = inputsOf.get(result.control)
        if (!inputs || (result.input && !inputs.has(result.input))) {
          throw new RequestProblem(422, 'invalid-layout', `An area in “${view.name}” belongs to a control that does not exist.`)
        }
        return result
      })
      return { ...view, id: idFor(view.id), ...(image && { image }), markers }
    })
    const ids = [...controls.flatMap((c) => [c.id, ...c.inputs.map((i) => i.id)]), ...views.flatMap((v) => [v.id, ...v.markers.map((m) => m.id)])]
    if (new Set(ids).size !== ids.length) throw new RequestProblem(422, 'invalid-layout', 'Two parts of the layout share an identifier.')

    const changes: FileChange[] = [...uploads.values()].map(({ file, bytes }) => ({ path: `hardware/${id}/images/${file}`, content: bytes }))
    changes.push({ path: `hardware/${id}/device.json`, content: serialize({ id, ...device, controls, views }) })
    await library.commit(changes)

    // The layout is saved, so a leftover picture is untidy but not a failure.
    const used = new Set(views.map((view) => view.image))
    const folder = library.file('hardware', id, 'images')
    for (const file of existsSync(folder) ? await readdir(folder) : []) {
      if (IMAGE_NAME.test(file) && !used.has(file)) await rm(library.file('hardware', id, 'images', file)).catch(() => {})
    }
    return read(library, id)
  })
}

export function removeHardware(library: Library, id: string, version: string): Promise<void> {
  return library.change(async () => {
    await requireCurrent(library, id, version)
    await removeFolderSafely(library.root, `hardware/${id}`)
  })
}

export async function readHardwareImage(library: Library, id: string, file: string) {
  const known = IMAGE_NAME.test(file) && (await recordFolders(library.root, 'hardware')).includes(id)
  const path = library.file('hardware', id, 'images', file)
  if (!known || !existsSync(path)) throw new RequestProblem(404, 'not-found', 'This picture does not exist.')
  return { type: imageTypes[file.split('.')[1]!]!, bytes: await readFile(path) }
}
