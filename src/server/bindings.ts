import { createHash } from 'node:crypto'
import { comboId, shortDeviceName } from '../dcs/combos.ts'
import { findMismatches, type Reported } from '../dcs/match.ts'
import { SCHEMA_VERSION } from '../shared/aircraft.ts'
import { personalActionsFileSchema, type Action, type Bindings, type Catalogue, type DeviceFile, type personalDetailsSchema } from '../shared/dcs.ts'
import type { z } from '../shared/zod.ts'
import { categoriesVersion } from './categories.ts'
import { byText, readDcsData, type DcsData } from './dcs-store.ts'
import { RequestProblem } from './problem.ts'
import { formatJson, writeFileSafely } from './storage/files.ts'
import type { Library } from './storage/library.ts'

const personalVersion = (alias = '', description = '') =>
  createHash('sha256').update(JSON.stringify([alias, description])).digest('hex')

/** A stored report in the form used for comparison. It covers the whole catalogue. */
export function reportedBy(device: DeviceFile, catalogue: Catalogue): Reported {
  const combos = new Map(device.report?.assignments.map((row) => [row.action, row.combos]))
  return new Map(catalogue.actions.map(({ id, name }) => [id, { name, combos: combos.get(id) ?? [] }]))
}

function resolve(data: DcsData): Bindings {
  const devices = [...data.devices].sort((a, b) =>
    shortDeviceName(a.dcsName).localeCompare(shortDeviceName(b.dcsName), 'en') || byText(a.dcsName, b.dcsName))
  const memberships = new Map(data.categories.memberships.map((item) => [item.action, item.categories]))
  const personal = new Map(data.personal.actions.map((item) => [item.id, item]))

  const lookups = devices.map((device) => ({
    device,
    report: device.report && new Map(device.report.assignments.map((row) => [row.action, row.combos])),
    profile: new Map(device.profile?.entries.map((entry) => [entry.action, entry])),
  }))

  const actions = data.catalogue.actions.map((action): Action => {
    const bindings: Action['bindings'] = []
    const removed: Action['removed'] = []
    for (const { device, report, profile } of lookups) {
      const entry = profile.get(action.id)
      const recorded = [...(entry?.added ?? []), ...(entry?.changed ?? [])]
      // The report is the complete picture. The profile alone only adds what was changed.
      for (const combo of report ? (report.get(action.id) ?? []) : recorded) {
        const filter = recorded.find((item) => comboId(item) === comboId(combo))?.filter
        bindings.push({ ...combo, ...(filter && { filter }), device: device.id })
      }
      for (const combo of entry?.removed ?? []) removed.push({ ...combo, device: device.id })
    }
    const { alias = '', description = '' } = personal.get(action.id) ?? {}
    return {
      id: action.id,
      name: action.name,
      kind: action.kind,
      missing: action.missing ?? false,
      dcsCategories: action.dcsCategories,
      categories: memberships.get(action.id) ?? [],
      alias,
      description,
      version: personalVersion(alias, description),
      bindings,
      removed,
    }
  })
  actions.sort((a, b) => a.name.trim().localeCompare(b.name.trim(), 'en', { numeric: true }) || byText(a.id, b.id))

  return {
    devices: devices.map((device) => ({
      id: device.id,
      dcsName: device.dcsName,
      reportImportedAt: device.report?.importedAt,
      profileImportedAt: device.profile?.importedAt,
      mismatches: device.report && device.profile ? findMismatches(device.profile.entries, reportedBy(device, data.catalogue)) : [],
      unsupported: device.profile?.unsupported ?? [],
    })),
    categories: data.categories.categories,
    categoriesVersion: categoriesVersion(data.categories),
    actions,
  }
}

// Reads wait for running changes, so an import is never seen half finished.
export const getBindings = (library: Library, aircraft: string) =>
  library.change(async () => resolve(await readDcsData(library, aircraft)))

/** Saves the pilot's alias and description. DCS names and bindings are never touched. */
export function savePersonalDetails(library: Library, aircraft: string, input: z.infer<typeof personalDetailsSchema>) {
  return library.change(async () => {
    const data = await readDcsData(library, aircraft)
    const { action: id, alias, description, version } = input
    if (!data.catalogue.actions.some((action) => action.id === id)) {
      throw new RequestProblem(404, 'not-found', 'This action is no longer in the catalogue.')
    }
    const current = data.personal.actions.find((item) => item.id === id)
    if (personalVersion(current?.alias, current?.description) !== version) {
      throw new RequestProblem(409, 'stale', 'These details were changed somewhere else.')
    }
    const actions = data.personal.actions.filter((item) => item.id !== id)
    if (alias || description) actions.push({ id, ...(alias && { alias }), ...(description && { description }) })
    actions.sort((a, b) => byText(a.id, b.id))
    const content = personalActionsFileSchema.parse({ schemaVersion: SCHEMA_VERSION, actions })
    await writeFileSafely(library.file('aircraft', aircraft, 'actions.json'), formatJson(content))
    return resolve({ ...data, personal: content }).actions.find((action) => action.id === id)!
  })
}
