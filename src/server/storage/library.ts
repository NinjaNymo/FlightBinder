import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { aircraftFileSchema, libraryFileSchema, SCHEMA_VERSION } from '../../shared/aircraft.ts'
import { cockpitViewsFileSchema } from '../../shared/cockpit-views.ts'
import { catalogueFileSchema, categoriesFileSchema, deviceFileSchema, personalActionsFileSchema } from '../../shared/dcs.ts'
import { hardwareFileSchema } from '../../shared/hardware.ts'
import { actionImagesFileSchema, cockpitFileSchema, procedureFileSchema } from '../../shared/procedures.ts'
import { z } from '../../shared/zod.ts'
import {
  formatJson, hasUnfinishedChanges, recoverChanges, removeTemporaryFiles, writeFileSafely, writeFilesTogether, type FileChange,
} from './files.ts'

const kinds = ['aircraft', 'hardware'] as const

/** Relative paths with forward slashes, mapped to parsed JSON. */
export type LibraryFiles = Map<string, Record<string, unknown>>

/** Upgrades all files from version `from` to `from + 1`. It works on copies in memory. */
export type Migration = { from: number; migrate: (files: LibraryFiles) => void }

export type LibraryFormat = {
  version: number
  migrations: Migration[]
  /** Throws if a file does not match the current format. */
  validate: (file: string, content: unknown) => void
}

/** Every JSON file inside an aircraft folder and its schema. */
const aircraftFormats: [RegExp, z.ZodType][] = [
  [/^aircraft\.json$/, aircraftFileSchema],
  [/^catalogue\.json$/, catalogueFileSchema],
  [/^categories\.json$/, categoriesFileSchema],
  [/^actions\.json$/, personalActionsFileSchema],
  [/^devices\/[^/]+\.json$/, deviceFileSchema],
  [/^procedures\/[^/]+\.json$/, procedureFileSchema],
  [/^cockpit\/[^/]+\.json$/, cockpitFileSchema],
  [/^cockpit-views\.json$/, cockpitViewsFileSchema],
  [/^action-images\.json$/, actionImagesFileSchema],
]

export const currentFormat: LibraryFormat = {
  version: SCHEMA_VERSION,
  migrations: [
    // Format 2 allows a label position on hardware markers. Existing content has none, so nothing else changes.
    { from: 1, migrate: () => {} },
    // Format 3 has no sources or personal notes, and calls a step's explanation its details.
    {
      from: 2,
      migrate: (files) => {
        const convert = (value: unknown): unknown => {
          if (Array.isArray(value)) return value.map(convert)
          if (typeof value !== 'object' || value === null) return value
          return Object.fromEntries(Object.entries(value).flatMap(([key, child]) =>
            ['citations', 'credit', 'personal', 'notes'].includes(key) ? [] : [[key === 'explanation' ? 'details' : key, convert(child)]]))
        }
        for (const [file, content] of files) {
          if (/^aircraft\/[^/]+\/(procedures\/|cockpit\/|action-images\.json$)/.test(file)) files.set(file, convert(content) as typeof content)
        }
      },
    },
    // Format 4 adds cockpit views, and named states to cockpit entries. Everything written before stays as it is.
    {
      from: 3,
      migrate: (files) => {
        for (const [file, content] of files) if (/^aircraft\/[^/]+\/cockpit\//.test(file)) content.states = []
      },
    },
    // Format 5 stores action descriptions as text with mentions, one paragraph for each line. Mentions can hold marks, which older ones do not have.
    {
      from: 4,
      migrate: (files) => {
        for (const [file, content] of files) {
          if (!/^aircraft\/[^/]+\/actions\.json$/.test(file)) continue
          for (const action of content.actions as { description?: unknown }[]) {
            if (typeof action.description !== 'string') continue
            if (action.description) action.description = action.description.split(/\r\n|\r|\n/).map((text) => ({ paragraph: text ? [{ text }] : [] }))
            else delete action.description
          }
        }
      },
    },
    // Format 6 allows a view to belong to an entry and to show a part of its file. Existing views have neither, so they stay at the top level.
    { from: 5, migrate: () => {} },
    // Format 7 lets a mention show its picture with the text. Existing mentions do not, so nothing else changes.
    { from: 6, migrate: () => {} },
  ],
  validate: (file, content) => {
    if (file === 'library.json') return void libraryFileSchema.parse(content)
    if (/^hardware\/[^/]+\/device\.json$/.test(file)) return void hardwareFileSchema.parse(content)
    const relative = file.replace(/^aircraft\/[^/]+\//, '')
    aircraftFormats.find(([pattern]) => pattern.test(relative))?.[1].parse(content)
  },
}

/** A problem the operator must resolve before the library can be used. */
export class LibraryProblem extends Error {}

/** One process owns the library. Changes run one at a time through `change`. */
export class Library {
  readonly root: string
  #queue: Promise<unknown> = Promise.resolve()

  constructor(root: string) {
    this.root = root
  }

  file(...parts: string[]) {
    return path.join(this.root, ...parts)
  }

  /** True if an import stopped halfway. Content stays unavailable until a restart finishes it. */
  get needsRestart() {
    return hasUnfinishedChanges(this.root)
  }

  /** Replaces several files as one change. Call it inside `change`. */
  commit(changes: FileChange[]) {
    return writeFilesTogether(this.root, changes)
  }

  change<T>(work: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(work)
    this.#queue = result.catch(() => {})
    return result
  }
}

export async function openLibrary(root: string, format = currentFormat): Promise<Library> {
  await recoverChanges(root)

  const marker = path.join(root, 'library.json')
  if (!existsSync(marker)) {
    if (kinds.some((kind) => existsSync(path.join(root, kind)))) {
      throw new LibraryProblem('library.json is missing, but the folder contains aircraft or hardware. Restore library.json. Nothing was changed.')
    }
    await writeFileSafely(marker, formatJson({ schemaVersion: format.version }))
  }

  const found = z.object({ schemaVersion: z.int().min(1) }).safeParse(await readJson(root, 'library.json'))
  if (!found.success) throw new LibraryProblem('library.json has no valid schemaVersion. Nothing was changed.')
  const { schemaVersion } = found.data
  if (schemaVersion > format.version) {
    throw new LibraryProblem(
      `This content uses format ${schemaVersion}, but this FlightBinder version supports up to ${format.version}. ` +
        'Install a newer FlightBinder version. Nothing was changed.',
    )
  }
  if (schemaVersion < format.version) await upgrade(root, schemaVersion, format)

  await removeTemporaryFiles(root)
  for (const kind of kinds) {
    for (const id of await recordFolders(root, kind)) await removeTemporaryFiles(path.join(root, kind, id), { recursive: true })
  }
  return new Library(root)
}

async function upgrade(root: string, from: number, format: LibraryFormat) {
  let changes
  try {
    const files = await readAllJson(root)
    const before = new Map([...files].map(([file, content]) => [file, formatJson(content)]))
    for (let version = from; version < format.version; version++) {
      const step = format.migrations.find((migration) => migration.from === version)
      if (!step) throw new Error(`there is no upgrade from format ${version}`)
      step.migrate(files)
      for (const content of files.values()) content.schemaVersion = version + 1
    }
    for (const [file, content] of files) {
      try {
        format.validate(file, content)
      } catch (error) {
        throw new Error(`${file} is not valid after the upgrade: ${explain(error)}`)
      }
    }
    changes = [...files]
      .map(([file, content]) => ({ path: file, content: formatJson(content) }))
      .filter((change) => change.content !== before.get(change.path))
  } catch (error) {
    throw new LibraryProblem(
      `The content could not be upgraded from format ${from} to ${format.version}: ${explain(error)}. ` +
        'Nothing was changed, so the previous FlightBinder version still works.',
    )
  }
  await writeFilesTogether(root, changes)
}

async function readAllJson(root: string): Promise<LibraryFiles> {
  const files: LibraryFiles = new Map([['library.json', await readJson(root, 'library.json')]])
  for (const kind of kinds) {
    for (const id of await recordFolders(root, kind)) {
      const entries = await readdir(path.join(root, kind, id), { recursive: true, withFileTypes: true })
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith('.json')) continue
        const file = path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/')
        files.set(file, await readJson(root, file))
      }
    }
  }
  return files
}

async function readJson(root: string, file: string): Promise<Record<string, unknown>> {
  let content: unknown
  try {
    content = JSON.parse(await readFile(path.join(root, file), 'utf8'))
  } catch (error) {
    throw new LibraryProblem(`${file} could not be read: ${explain(error)}`)
  }
  if (typeof content !== 'object' || content === null || Array.isArray(content)) {
    throw new LibraryProblem(`${file} does not contain a JSON object`)
  }
  return content as Record<string, unknown>
}

/** Only folders named with an identifier are content. Anything else is ignored. */
export async function recordFolders(root: string, kind: (typeof kinds)[number]): Promise<string[]> {
  const dir = path.join(root, kind)
  if (!existsSync(dir)) return []
  const entries = await readdir(dir, { withFileTypes: true })
  return entries.filter((entry) => entry.isDirectory() && z.uuid().safeParse(entry.name).success).map((entry) => entry.name)
}

export const aircraftFolders = (root: string) => recordFolders(root, 'aircraft')

export function explain(error: unknown): string {
  if (error instanceof z.ZodError) {
    return error.issues.map((issue) => `${issue.path.join('.') || 'content'}: ${issue.message}`).join('; ')
  }
  return error instanceof Error ? error.message : String(error)
}
