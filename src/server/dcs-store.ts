import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { SCHEMA_VERSION } from '../shared/aircraft.ts'
import {
  catalogueFileSchema, categoriesFileSchema, deviceFileSchema, personalActionsFileSchema,
  type Catalogue, type Categories, type DeviceFile, type PersonalActions,
} from '../shared/dcs.ts'
import type { z } from '../shared/zod.ts'
import { RequestProblem } from './problem.ts'
import { aircraftFolders, explain, type Library } from './storage/library.ts'

/** Everything FlightBinder stores about one aircraft's DCS setup. */
export type DcsData = { catalogue: Catalogue; categories: Categories; personal: PersonalActions; devices: DeviceFile[] }

/** Stable file order keeps Git differences small. */
export const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

export async function readDcsData(library: Library, aircraft: string): Promise<DcsData> {
  if (!(await aircraftFolders(library.root)).includes(aircraft)) {
    throw new RequestProblem(404, 'not-found', 'This aircraft is no longer in the library.')
  }
  async function read<T>(file: string, schema: z.ZodType<T>, empty?: T): Promise<T> {
    const path = library.file('aircraft', aircraft, file)
    if (empty !== undefined && !existsSync(path)) return empty
    try {
      return schema.parse(JSON.parse(await readFile(path, 'utf8')))
    } catch (error) {
      throw new RequestProblem(500, 'damaged', `aircraft/${aircraft}/${file} could not be read: ${explain(error)}. The file is unchanged.`)
    }
  }
  const schemaVersion = SCHEMA_VERSION
  const deviceDir = library.file('aircraft', aircraft, 'devices')
  const deviceFiles = existsSync(deviceDir) ? (await readdir(deviceDir)).filter((name) => /^[0-9a-f-]{36}\.json$/.test(name)) : []
  return {
    catalogue: await read('catalogue.json', catalogueFileSchema, { schemaVersion, actions: [] }),
    categories: await read('categories.json', categoriesFileSchema, { schemaVersion, categories: [], memberships: [] }),
    personal: await read('actions.json', personalActionsFileSchema, { schemaVersion, actions: [] }),
    devices: await Promise.all(deviceFiles.sort(byText).map((name) => read(`devices/${name}`, deviceFileSchema))),
  }
}

export const newDevice = (dcsName: string): DeviceFile => ({ schemaVersion: SCHEMA_VERSION, id: randomUUID(), dcsName })
