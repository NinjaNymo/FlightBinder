import { SCHEMA_VERSION } from './aircraft.ts'
import { blockSchema, type Block } from './text.ts'
import { z } from './zod.ts'

const schemaVersion = z.literal(SCHEMA_VERSION)

/** One way to trigger an action: a key, button or axis with every modifier that must be held. */
export const comboSchema = z.strictObject({
  key: z.string().min(1),
  modifiers: z.array(z.string().min(1)).optional(),
  /** Axis tuning exactly as DCS wrote it. Absent when DCS did not specify any. */
  filter: z.record(z.string(), z.json()).optional(),
})

/** `aircraft/<id>/catalogue.json`: the commands DCS reported. Never edited by the pilot. */
export const catalogueFileSchema = z.strictObject({
  schemaVersion,
  actions: z.array(
    z.strictObject({
      id: z.string().min(1),
      name: z.string(),
      kind: z.enum(['command', 'axis']),
      dcsCategories: z.array(z.string()),
      /** Absent from the newest reports. Kept because procedures may refer to it. */
      missing: z.literal(true).optional(),
      /** Known only from a Lua profile, so its categories are unknown. */
      profileOnly: z.literal(true).optional(),
    }),
  ),
})

/** `aircraft/<id>/categories.json`: the pilot's groups, first created from DCS. */
export const categoriesFileSchema = z.strictObject({
  schemaVersion,
  categories: z.array(
    z.strictObject({
      id: z.uuid(),
      name: z.string().min(1),
      color: z.string().regex(/^#[0-9a-f]{6}$/),
      /** The DCS category it was created from, which stays the same when renamed. */
      dcsName: z.string().optional(),
    }),
  ),
  memberships: z.array(z.strictObject({ action: z.string(), categories: z.array(z.uuid()) })),
})

/** `aircraft/<id>/actions.json`: the pilot's own names and descriptions. */
export const personalActionsFileSchema = z.strictObject({
  schemaVersion,
  actions: z.array(z.strictObject({ id: z.string(), alias: z.string().optional(), description: z.array(blockSchema).optional() })),
})

const importedAt = z.iso.datetime()

/** `aircraft/<id>/devices/<id>.json`: what the newest files say about one DCS device. */
export const deviceFileSchema = z.strictObject({
  schemaVersion,
  id: z.uuid(),
  /** The exact heading DCS uses. It identifies the device. */
  dcsName: z.string().min(1),
  report: z
    .strictObject({ importedAt, assignments: z.array(z.strictObject({ action: z.string(), combos: z.array(comboSchema) })) })
    .optional(),
  profile: z
    .strictObject({
      importedAt,
      entries: z.array(
        z.strictObject({
          action: z.string(),
          name: z.string(),
          kind: z.enum(['command', 'axis']),
          added: z.array(comboSchema),
          changed: z.array(comboSchema),
          removed: z.array(comboSchema),
        }),
      ),
      /** Parts of the original file that FlightBinder keeps but does not understand. */
      unsupported: z.array(z.string()),
    })
    .optional(),
})

export type Combo = z.infer<typeof comboSchema>
export type Catalogue = z.infer<typeof catalogueFileSchema>
export type CatalogueAction = Catalogue['actions'][number]
export type Categories = z.infer<typeof categoriesFileSchema>
export type PersonalActions = z.infer<typeof personalActionsFileSchema>
export type DeviceFile = z.infer<typeof deviceFileSchema>
export type ProfileEntry = NonNullable<DeviceFile['profile']>['entries'][number]

// --- What the API returns ---

const bindingSchema = comboSchema.extend({ device: z.uuid() })

export const bindingsSchema = z.object({
  devices: z.array(
    z.object({
      id: z.uuid(),
      dcsName: z.string(),
      reportImportedAt: z.string().optional(),
      profileImportedAt: z.string().optional(),
      /** Disagreements between the stored report and profile. */
      mismatches: z.array(z.string()),
      unsupported: z.array(z.string()),
    }),
  ),
  categories: categoriesFileSchema.shape.categories,
  /** Identifies the saved list of categories, to detect stale edits. */
  categoriesVersion: z.string(),
  actions: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      kind: z.enum(['command', 'axis']),
      missing: z.boolean(),
      dcsCategories: z.array(z.string()),
      categories: z.array(z.uuid()),
      alias: z.string(),
      /** Text that can mention cockpit entries. Empty if there is none. */
      description: z.array(blockSchema),
      /** Identifies the saved alias and description, to detect stale edits. */
      version: z.string(),
      bindings: z.array(bindingSchema),
      removed: z.array(bindingSchema),
    }),
  ),
})
export type Bindings = z.infer<typeof bindingsSchema>
export type Action = Bindings['actions'][number]
export type Binding = Action['bindings'][number]
export type Device = Bindings['devices'][number]

/** The typed characters. Mentions do not count. */
const lengthOf = (blocks: Block[]) => blocks
  .flatMap((block) => ('paragraph' in block ? [block.paragraph] : block.items)).flat()
  .reduce((total, item) => total + ('text' in item ? item.text.length : 0), 0)

export const personalDetailsSchema = z.strictObject({
  version: z.string(),
  alias: z.string().trim().max(80, 'Use 80 characters or fewer for the alias.'),
  // An older description could consist of line breaks only, so there may be as many lines as characters.
  description: z.array(blockSchema).max(5001, 'Use fewer lines for the description.')
    .refine((blocks) => lengthOf(blocks) <= 5000, 'Use 5,000 characters or fewer for the description.'),
})

export const categoriesSaveSchema = z.strictObject({
  version: z.string(),
  categories: z
    .array(
      z.strictObject({
        /** Absent for a new category. */
        id: z.uuid().optional(),
        name: z.string().trim().min(1, 'Enter a name for every category.').max(80, 'Use 80 characters or fewer.'),
        color: z.string().regex(/^#[0-9a-f]{6}$/),
      }),
    )
    .max(200),
})
export const membershipSaveSchema = z.strictObject({
  categories: z.array(z.uuid()),
  /** What the pilot saw, to detect stale edits. */
  previous: z.array(z.uuid()),
})

// --- Import ---

export const importFilesSchema = z
  .array(z.strictObject({ name: z.string().max(400), content: z.base64('A file could not be transferred.') }))
  .min(1, 'Choose at least one file.')
  .max(100, 'Choose 100 files or fewer.')

export const importRequestSchema = z.strictObject({
  files: importFilesSchema,
  /** From the preview. The import is refused if the stored content changed since. */
  basis: z.string(),
  pairings: z.array(z.strictObject({ file: z.int().min(0), device: z.string().trim().min(1, 'Choose a device for every profile.') })),
  newCategories: z.array(z.string()),
})

const candidateSchema = z.object({ device: z.string(), stored: z.boolean(), mismatches: z.array(z.string()) })

export const importPreviewSchema = z.object({
  basis: z.string(),
  files: z.array(
    z.object({
      name: z.string(),
      kind: z.enum(['report', 'profile', 'unknown']),
      device: z.string().optional(),
      problem: z.string().optional(),
      entries: z.number(),
      unsupported: z.array(z.string()),
      candidates: z.array(candidateSchema),
      /** Set only when exactly one device agrees with the profile. */
      suggested: z.string().optional(),
    }),
  ),
  devices: z.array(
    z.object({
      device: z.string(),
      status: z.enum(['new', 'updated', 'unchanged']),
      boundActions: z.number(),
      combos: z.number(),
      changes: z.array(z.object({ name: z.string(), before: z.array(comboSchema), after: z.array(comboSchema) })),
      /** A profile stored earlier that the new report contradicts. */
      outdatedProfile: z.boolean(),
    }),
  ),
  retained: z.array(z.object({ device: z.string(), importedAt: z.string() })),
  catalogue: z.object({
    total: z.number(),
    added: z.number(),
    renamed: z.array(z.object({ before: z.string(), after: z.string() })),
    missing: z.array(z.string()),
  }),
  warnings: z.array(z.string()),
  newCategories: z.array(z.string()),
  firstImport: z.boolean(),
})
export type ImportPreview = z.infer<typeof importPreviewSchema>
export type ImportRequest = z.infer<typeof importRequestSchema>
