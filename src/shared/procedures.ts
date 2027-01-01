import { SCHEMA_VERSION } from './aircraft.ts'
import { cockpitViewsSchema } from './cockpit-views.ts'
import { membershipSaveSchema, personalDetailsSchema } from './dcs.ts'
import { annotationSchema, blockSchema, IMAGE_FILE, lineSchema, longText, shortText } from './text.ts'
import { z } from './zod.ts'

const schemaVersion = z.literal(SCHEMA_VERSION)
const nameSchema = z.string().trim().min(1, 'Enter a name.').max(120, 'Use 120 characters or fewer.')

function contentSchemas<Id extends z.ZodType<string>, File extends z.ZodType>(id: Id, file: File) {
  const image = z.strictObject({
    id,
    file,
    width: z.int().min(1).max(50_000),
    height: z.int().min(1).max(50_000),
    caption: shortText,
    /** What the picture shows, such as "ON". */
    state: shortText.optional(),
    annotations: z.array(annotationSchema).max(100),
  })
  const images = z.array(image).max(50)
  /** The picture to show first: a stored one, or a close-up drawn from a region of a cockpit view. A region may have been removed since. */
  const picture = z.union([z.strictObject({ image: id }), z.strictObject({ region: z.uuid() })])
  /** What a cockpit item can show, such as "ON". */
  const state = z.strictObject({ id, name: nameSchema, description: longText, images, picture: picture.optional() })

  const step = z.strictObject({
    id,
    type: z.enum(['instruction', 'verification', 'information', 'warning', 'conditional']),
    learningOnly: z.boolean(),
    /** Short text for learning mode and the in-flight checklist. */
    instruction: lineSchema,
    details: z.array(blockSchema).max(200),
    images,
  })
  const section = z.strictObject({ id, name: z.string().trim().max(120, 'Use 120 characters or fewer.'), steps: z.array(step).max(500) })

  return {
    images,
    procedure: { name: nameSchema, sections: z.array(section).max(100) },
    cockpit: {
      name: nameSchema,
      /** Chosen in versions before 0.5.0-m4.5. It is kept but no longer shown or used. */
      kind: z.enum(['control', 'instrument', 'indicator', 'display', 'other']).optional(),
      location: shortText,
      description: longText,
      images,
      /** DCS actions that operate it. */
      actions: z.array(z.string().max(300)).max(50),
      states: z.array(state).max(50).default([]),
      picture: picture.optional(),
    },
  }
}

const stored = contentSchemas(z.uuid(), z.string().regex(IMAGE_FILE))
/** New parts carry a temporary identifier, and new pictures have no file yet. The server completes both. */
const draft = contentSchemas(z.string().regex(/^(new-\d+|[0-9a-f-]{36})$/), z.string().regex(IMAGE_FILE).optional())

/** `aircraft/<id>/procedures/<id>.json` */
export const procedureFileSchema = z.strictObject({ schemaVersion, id: z.uuid(), ...stored.procedure })
/** `aircraft/<id>/cockpit/<id>.json`: a switch, instrument or indicator. */
export const cockpitFileSchema = z.strictObject({ schemaVersion, id: z.uuid(), ...stored.cockpit })
/** `aircraft/<id>/action-images.json`: cockpit pictures of DCS actions. */
export const actionImagesFileSchema = z.strictObject({
  schemaVersion,
  actions: z.array(z.strictObject({ action: z.string(), images: stored.images })),
})

const version = z.string()
export const procedureSchema = procedureFileSchema.omit({ schemaVersion: true }).extend({ version })
export const cockpitEntrySchema = cockpitFileSchema.omit({ schemaVersion: true }).extend({ version })
/** Everything the pilot wrote for one aircraft. */
export const contentSchema = z.object({
  procedures: z.array(procedureSchema),
  cockpit: z.array(cockpitEntrySchema),
  /** Absent if the file could not be read. It must then not be replaced. */
  cockpitViews: cockpitViewsSchema.optional(),
  actionImages: z.array(z.object({ action: z.string(), images: stored.images })),
  problems: z.array(z.object({ file: z.string(), problem: z.string() })),
})

const uploads = z.array(z.strictObject({ id: z.string().regex(/^new-\d+$/), content: z.base64() })).max(50)
export const saveProcedureSchema = z.strictObject({ version: version.optional(), procedure: z.strictObject(draft.procedure), uploads })
const draftId = z.string().regex(/^(new-\d+|[0-9a-f-]{36})$/)
/** Where a new detailed view comes from: an existing view, a region that shows the entry, one of its pictures, or an upload. */
const detailSourceSchema = z.union([
  z.strictObject({ link: z.uuid() }),
  z.strictObject({ region: z.uuid() }),
  z.strictObject({ picture: draftId }),
  z.strictObject({ upload: z.string().regex(/^new-\d+$/), width: z.int().min(1).max(50_000), height: z.int().min(1).max(50_000) }),
])
/**
 * `version` is the version of the cockpit views the pilot saw when choosing, so later changes to any view are never lost.
 * `previous` is the detailed view at that time. It moves to the top level unless it is to be deleted.
 */
const detailSaveSchema = z.strictObject({ version, previous: z.uuid().optional(), old: z.enum(['keep', 'delete']).optional(), next: detailSourceSchema.optional() })
export const saveCockpitSchema = z.strictObject({
  version: version.optional(), entry: z.strictObject(draft.cockpit), uploads,
  /** Changes the detailed view together with the entry. Absent if it stays as it is. */
  detail: detailSaveSchema.optional(),
})
/** `previous` is what the pilot saw, to detect stale edits. */
const actionImagesSaveSchema = z.strictObject({ images: draft.images, previous: stored.images, uploads })
/** The pilot's own information about one DCS action. Only the parts that are present change. */
export const saveActionSchema = z.strictObject({
  action: z.string(),
  details: personalDetailsSchema.optional(),
  categories: membershipSaveSchema.optional(),
  pictures: actionImagesSaveSchema.optional(),
})
export const removeSchema = z.strictObject({ version })

export type Content = z.infer<typeof contentSchema>
export type SavedProcedure = z.infer<typeof procedureSchema>
export type SavedCockpitEntry = z.infer<typeof cockpitEntrySchema>
export type SaveAction = z.infer<typeof saveActionSchema>
export type Upload = z.infer<typeof uploads>[number]

export type Procedure = z.infer<typeof saveProcedureSchema>['procedure']
export type Section = Procedure['sections'][number]
export type Step = Section['steps'][number]
export type StepType = Step['type']
export type Line = Step['instruction']
export type Inline = Line[number]
export type Block = Step['details'][number]
export type Reference = Extract<Inline, { reference: unknown }>['reference']
export type SaveCockpit = z.infer<typeof saveCockpitSchema>
export type DetailSave = NonNullable<SaveCockpit['detail']>
export type CockpitEntry = SaveCockpit['entry']
export type Picture = CockpitEntry['images'][number]
export type { Annotation } from './text.ts'
