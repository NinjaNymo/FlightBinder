import { createHash, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { aircraftFileSchema, SCHEMA_VERSION, type Aircraft, type AircraftList } from '../shared/aircraft.ts'
import { formatJson, removeFolderSafely, writeFileSafely } from './storage/files.ts'
import { aircraftFolders, explain, type Library } from './storage/library.ts'

/** An expected refusal, with a message for the pilot. */
export class RequestProblem extends Error {
  readonly status: number
  readonly code: string
  readonly current?: Aircraft

  constructor(status: number, code: string, message: string, current?: Aircraft) {
    super(message)
    this.status = status
    this.code = code
    this.current = current
  }
}

const fileOf = (library: Library, id: string) => library.file('aircraft', id, 'aircraft.json')
/** Based on content, so edits made outside the app also count as newer. */
const versionOf = (text: string) => createHash('sha256').update(text).digest('hex')

async function read(library: Library, id: string): Promise<Aircraft> {
  const text = await readFile(fileOf(library, id), 'utf8')
  const record = aircraftFileSchema.parse(JSON.parse(text))
  if (record.id !== id) throw new Error('the id does not match the folder name')
  return { id, name: record.name, version: versionOf(text) }
}

async function save(library: Library, id: string, name: string): Promise<Aircraft> {
  const text = formatJson(aircraftFileSchema.parse({ schemaVersion: SCHEMA_VERSION, id, name }))
  await writeFileSafely(fileOf(library, id), text)
  return { id, name, version: versionOf(text) }
}

/** Reads from disk every time. One damaged file is reported without hiding the others. */
export async function listAircraft(library: Library): Promise<AircraftList> {
  const list: AircraftList = { aircraft: [], problems: [] }
  for (const id of await aircraftFolders(library.root)) {
    try {
      list.aircraft.push(await read(library, id))
    } catch (error) {
      list.problems.push({ file: `aircraft/${id}/aircraft.json`, problem: explain(error) })
    }
  }
  list.aircraft.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }) || a.id.localeCompare(b.id))
  return list
}

async function requireFreeName(library: Library, name: string, ownId?: string) {
  const { aircraft } = await listAircraft(library)
  if (aircraft.some((item) => item.id !== ownId && item.name.toLowerCase() === name.toLowerCase())) {
    throw new RequestProblem(422, 'name-taken', `There is already an aircraft named “${name}”.`)
  }
}

export function createAircraft(library: Library, name: string): Promise<Aircraft> {
  return library.change(async () => {
    await requireFreeName(library, name)
    return save(library, randomUUID(), name)
  })
}

/** Reads the aircraft and refuses to continue if it changed after `version` was opened. */
async function requireCurrent(library: Library, id: string, version: string) {
  if (!(await aircraftFolders(library.root)).includes(id)) {
    throw new RequestProblem(404, 'not-found', 'This aircraft is no longer in the library.')
  }
  const current = await read(library, id)
  if (current.version !== version) {
    throw new RequestProblem(409, 'stale', 'This aircraft was changed somewhere else.', current)
  }
}

export function renameAircraft(library: Library, id: string, name: string, version: string): Promise<Aircraft> {
  return library.change(async () => {
    await requireCurrent(library, id, version)
    await requireFreeName(library, name, id)
    return save(library, id, name)
  })
}

/** Permanently removes the aircraft and everything stored with it. */
export function removeAircraft(library: Library, id: string, version: string): Promise<void> {
  return library.change(async () => {
    await requireCurrent(library, id, version)
    await removeFolderSafely(library.root, `aircraft/${id}`)
  })
}
