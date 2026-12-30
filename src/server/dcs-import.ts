import { createHash, randomUUID } from 'node:crypto'
import { sameCombos, shortDeviceName } from '../dcs/combos.ts'
import { findMismatches, hasEvidence, type Reported } from '../dcs/match.ts'
import { parseProfile, type Profile } from '../dcs/profile.ts'
import { FileProblem, looksLikeReport, parseReport, type Report } from '../dcs/report.ts'
import {
  catalogueFileSchema, categoriesFileSchema, deviceFileSchema,
  type Catalogue, type CatalogueAction, type Categories, type DeviceFile, type ImportPreview, type ImportRequest,
} from '../shared/dcs.ts'
import { reportedBy } from './bindings.ts'
import { byText, newDevice, readDcsData, type DcsData } from './dcs-store.ts'
import { RequestProblem } from './problem.ts'
import { formatJson, type FileChange } from './storage/files.ts'
import type { Library } from './storage/library.ts'

type Upload = ImportRequest['files'][number]
type Parsed = { name: string; bytes: Buffer } & (
  | { kind: 'report'; report: Report }
  | { kind: 'profile'; profile: Profile }
  | { kind: 'unknown'; problem: string }
)
type ParsedReport = Extract<Parsed, { kind: 'report' }>

/** Default colours for new categories. Names are always shown with them. */
const palette = [
  '#6fb1e0', '#e0a458', '#7fc98f', '#d98cb3', '#b39ddb', '#d6c65a', '#5fc4b8', '#e58a73',
  '#9fb8c9', '#a8c66c', '#c79a6b', '#8f9fe8', '#dd7f9a', '#74c7e3', '#c9a0dc', '#b7b37a',
]
const AXES = 'Axes'

function parseFile({ name, content }: Upload): Parsed {
  const bytes = Buffer.from(content, 'base64')
  try {
    let text: string
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replaceAll('\r\n', '\n')
    } catch {
      throw new FileProblem('This is not a text file.')
    }
    if (looksLikeReport(text)) return { name, bytes, kind: 'report', report: parseReport(text) }
    if (/\.lua$/i.test(name)) return { name, bytes, kind: 'profile', profile: parseProfile(text) }
    throw new FileProblem('This is neither a DCS “Make HTML” report nor a .diff.lua profile.')
  } catch (error) {
    if (error instanceof FileProblem) return { name, bytes, kind: 'unknown', problem: error.message }
    throw error
  }
}

function parseFiles(uploads: Upload[]): Parsed[] {
  const seen = new Set<string>()
  return uploads.map(parseFile).map((file) => {
    if (file.kind !== 'report') return file
    const { device } = file.report
    if (!seen.has(device)) return seen.add(device) && file
    return { name: file.name, bytes: file.bytes, kind: 'unknown', problem: `Another chosen file is also a report for ${shortDeviceName(device)}. Keep only one.` }
  })
}

const reportsIn = (files: Parsed[]) => files.filter((file): file is ParsedReport => file.kind === 'report')
const basisOf = (data: DcsData) => createHash('sha256').update(JSON.stringify([data.catalogue, data.categories, data.devices])).digest('hex')
const rowsOf = (report: Report): Reported => new Map(report.rows.map((row) => [row.id, row]))
const categoriesOf = (action: { kind: string; dcsCategories: string[] }) =>
  action.dcsCategories.length ? action.dcsCategories : action.kind === 'axis' ? [AXES] : []

/** Combines the new reports with the stored catalogue. Known actions are never deleted. */
function mergeCatalogue(old: Catalogue, files: Parsed[]) {
  const warnings: string[] = []
  const reports = reportsIn(files).map((file) => file.report)
  const reported = new Map<string, CatalogueAction>()
  const conflicting = new Set<string>()
  // A fixed order gives the same result whichever way the files were chosen.
  for (const report of [...reports].sort((a, b) => byText(a.device, b.device))) {
    warnings.push(...report.warnings.map((text) => `${shortDeviceName(report.device)}: ${text}`))
    for (const { id, name, kind, categories } of report.rows) {
      const earlier = reported.get(id)
      if (!earlier) reported.set(id, { id, name, kind, dcsCategories: categories })
      else if (earlier.name !== name || JSON.stringify(earlier.dcsCategories) !== JSON.stringify(categories)) conflicting.add(earlier.name.trim())
    }
  }
  if (conflicting.size) {
    warnings.push(`The reports disagree on the name or category of: ${[...conflicting].join(', ')}. They may come from different DCS versions or languages.`)
  }
  if (reports.some((report) => report.rows.length !== reported.size)) {
    warnings.push('The reports do not all list the same commands. They may come from different exports or aircraft.')
  }

  const actions = new Map(old.actions.map((action) => [action.id, action]))
  if (reports.length) {
    for (const [id, action] of actions) if (!reported.has(id) && !action.profileOnly) actions.set(id, { ...action, missing: true })
    for (const [id, action] of reported) actions.set(id, action)
  }
  for (const file of files) {
    if (file.kind !== 'profile') continue
    for (const { action: id, name, kind } of file.profile.entries) {
      if (!actions.has(id)) actions.set(id, { id, name, kind, dcsCategories: [], profileOnly: true })
    }
  }
  const catalogue: Catalogue = { schemaVersion: old.schemaVersion, actions: [...actions.values()].sort((a, b) => byText(a.id, b.id)) }

  const known = new Map(old.actions.filter((action) => !action.profileOnly).map((action) => [action.id, action]))
  const knownCategories = new Set([...known.values()].flatMap(categoriesOf))
  return {
    catalogue,
    warnings,
    known,
    renamed: [...reported.values()].flatMap(({ id, name }) => {
      const before = known.get(id)?.name
      return before !== undefined && before !== name ? [{ before, after: name }] : []
    }),
    missing: catalogue.actions.filter((action) => action.missing && !known.get(action.id)?.missing).map((action) => action.name),
    newCategories: [...new Set([...reported.values()].flatMap(categoriesOf))].filter((name) => !knownCategories.has(name)).sort(byText),
    firstImport: known.size === 0,
  }
}

/** Adds accepted DCS groups and files new actions. Existing personal grouping stays as it is. */
function mergeCategories(old: Categories, merged: ReturnType<typeof mergeCatalogue>, accepted: Set<string>): Categories {
  const categories = [...old.categories]
  for (const dcsName of merged.newCategories) {
    if (accepted.has(dcsName)) categories.push({ id: randomUUID(), name: dcsName, color: palette[categories.length % palette.length]!, dcsName })
  }
  const memberships = new Map(old.memberships.map((item) => [item.action, item.categories]))
  for (const action of merged.catalogue.actions) {
    if (action.profileOnly) continue
    const isNew = !merged.known.has(action.id)
    const groups = categoriesOf(action)
    const added = categories.filter(({ dcsName }) => dcsName && groups.includes(dcsName) && (isNew || (accepted.has(dcsName) && merged.newCategories.includes(dcsName))))
    if (!added.length) continue
    memberships.set(action.id, [...new Set([...(memberships.get(action.id) ?? []), ...added.map(({ id }) => id)])])
  }
  return {
    schemaVersion: old.schemaVersion,
    categories,
    memberships: [...memberships].map(([action, ids]) => ({ action, categories: ids })).sort((a, b) => byText(a.action, b.action)),
  }
}

export function previewImport(library: Library, aircraft: string, uploads: Upload[]): Promise<ImportPreview> {
  return library.change(async () => {
    const data = await readDcsData(library, aircraft)
    const files = parseFiles(uploads)
    const merged = mergeCatalogue(data.catalogue, files)
    const reports = reportsIn(files).map((file) => file.report)
    const names = new Map(merged.catalogue.actions.map(({ id, name }) => [id, name]))
    const inBatch = new Set(reports.map((report) => report.device))
    const storedDevices = data.devices.filter((device) => device.report && !inBatch.has(device.dcsName))

    return {
      basis: basisOf(data),
      files: files.map((file) => {
        const base = { name: file.name, kind: file.kind, entries: 0, unsupported: [], candidates: [] }
        if (file.kind === 'unknown') return { ...base, problem: file.problem }
        if (file.kind === 'report') return { ...base, device: file.report.device, entries: file.report.rows.length }
        const { entries, unsupported } = file.profile
        const candidates = [
          ...reports.map((report) => ({ device: report.device, stored: false, mismatches: findMismatches(entries, rowsOf(report)) })),
          ...storedDevices.map((device) => ({ device: device.dcsName, stored: true, mismatches: findMismatches(entries, reportedBy(device, data.catalogue)) })),
        ]
        const agreeing = candidates.filter((candidate) => !candidate.mismatches.length)
        const suggested = agreeing.length === 1 && hasEvidence(entries) ? agreeing[0]!.device : undefined
        return { ...base, entries: entries.length, unsupported, candidates, suggested }
      }),
      devices: reports.map((report) => {
        const stored = data.devices.find((device) => device.dcsName === report.device)
        const before = new Map(stored?.report?.assignments.map((row) => [row.action, row.combos]))
        const after = new Map(report.rows.map((row) => [row.id, row.combos]))
        const changes = [...new Set([...before.keys(), ...after.keys()])]
          .map((id) => ({ name: names.get(id) ?? id, before: before.get(id) ?? [], after: after.get(id) ?? [] }))
          .filter((change) => !sameCombos(change.before, change.after))
        const bound = report.rows.filter((row) => row.combos.length)
        return {
          device: report.device,
          status: !stored?.report ? 'new' as const : changes.length ? 'updated' as const : 'unchanged' as const,
          boundActions: bound.length,
          combos: bound.reduce((sum, row) => sum + row.combos.length, 0),
          changes: stored?.report ? changes : [],
          outdatedProfile: !!stored?.profile && findMismatches(stored.profile.entries, rowsOf(report)).length > 0,
        }
      }),
      retained: data.devices
        .filter((device) => !inBatch.has(device.dcsName))
        .map((device) => ({ device: device.dcsName, importedAt: (device.report ?? device.profile)!.importedAt }))
        .sort((a, b) => byText(a.device, b.device)),
      catalogue: {
        total: merged.catalogue.actions.length,
        added: merged.catalogue.actions.length - data.catalogue.actions.length,
        renamed: merged.renamed,
        missing: merged.missing,
      },
      warnings: merged.warnings,
      newCategories: merged.newCategories,
      firstImport: merged.firstImport,
    }
  })
}

export function acceptImport(library: Library, aircraft: string, request: ImportRequest): Promise<void> {
  return library.change(async () => {
    const data = await readDcsData(library, aircraft)
    if (basisOf(data) !== request.basis) {
      throw new RequestProblem(409, 'stale', 'This aircraft’s bindings were changed somewhere else after the review. Review the files again.')
    }
    const refuse = (message: string) => new RequestProblem(422, 'invalid-import', message)
    const files = parseFiles(request.files)
    const unreadable = files.find((file) => file.kind === 'unknown')
    if (unreadable) throw refuse(`${unreadable.name}: ${unreadable.problem}`)

    const merged = mergeCatalogue(data.catalogue, files)
    const importedAt = new Date().toISOString()
    const devices = new Map(data.devices.map((device) => [device.dcsName, device]))
    const originals: { device: string; extension: string; bytes: Buffer }[] = []

    for (const { report, bytes } of reportsIn(files)) {
      const assignments = report.rows
        .filter((row) => row.combos.length)
        .map((row) => ({ action: row.id, combos: row.combos }))
        .sort((a, b) => byText(a.action, b.action))
      devices.set(report.device, { ...(devices.get(report.device) ?? newDevice(report.device)), report: { importedAt, assignments } })
      originals.push({ device: report.device, extension: 'report.html', bytes })
    }

    const paired = new Set<string>()
    for (const [index, file] of files.entries()) {
      if (file.kind !== 'profile') continue
      const pairings = request.pairings.filter((item) => item.file === index)
      if (pairings.length !== 1) throw refuse(`Choose a device for ${file.name}.`)
      const dcsName = pairings[0]!.device
      if (paired.has(dcsName)) throw refuse(`Two profiles are paired with ${shortDeviceName(dcsName)}.`)
      paired.add(dcsName)

      const device = devices.get(dcsName) ?? newDevice(dcsName)
      const entries = [...file.profile.entries].sort((a, b) => byText(a.action, b.action))
      const mismatches = device.report ? findMismatches(entries, reportedBy(device, merged.catalogue)) : []
      if (mismatches.length) throw refuse(`${file.name} does not match ${shortDeviceName(dcsName)}: ${mismatches[0]}`)
      devices.set(dcsName, { ...device, profile: { importedAt, entries, unsupported: file.profile.unsupported } })
      originals.push({ device: dcsName, extension: 'diff.lua', bytes: file.bytes })
    }

    const accepted = new Set(merged.firstImport ? merged.newCategories : request.newCategories)
    const changes: FileChange[] = [
      { path: 'catalogue.json', content: formatJson(catalogueFileSchema.parse(merged.catalogue)) },
      { path: 'categories.json', content: formatJson(categoriesFileSchema.parse(mergeCategories(data.categories, merged, accepted))) },
    ]
    const touched = new Set(originals.map((original) => original.device))
    for (const name of touched) {
      const device: DeviceFile = devices.get(name)!
      changes.push({ path: `devices/${device.id}.json`, content: formatJson(deviceFileSchema.parse(device)) })
    }
    // The supplied files are kept byte for byte.
    for (const { device, extension, bytes } of originals) changes.push({ path: `devices/${devices.get(device)!.id}.${extension}`, content: bytes })
    await library.commit(changes.map((change) => ({ ...change, path: `aircraft/${aircraft}/${change.path}` })))
  })
}
