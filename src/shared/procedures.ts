import { SCHEMA_VERSION } from './aircraft.ts'
import { z } from './zod.ts'

const schemaVersion = z.literal(SCHEMA_VERSION)
const nameSchema = z.string().trim().min(1, 'Enter a name.').max(120, 'Use 120 characters or fewer.')
const shortText = z.string().trim().max(300, 'Use 300 characters or fewer.')
const longText = z.string().max(20_000, 'This text is too long.')
const fraction = z.number().min(0).max(1)

/** Where a source supports something, such as "p. 42" or "3:15". */
const citationSchema = z.strictObject({ source: z.uuid(), place: shortText.optional() })

/** A drawing over a picture. Positions are fractions, so the picture itself stays unchanged. */
const annotationSchema = z.strictObject({
  type: z.enum(['arrow', 'rectangle', 'circle', 'text']),
  x1: fraction,
  y1: fraction,
  x2: fraction,
  y2: fraction,
  color: z.string().regex(/^#[0-9a-f]{6}$/),
  text: shortText.optional(),
})

function contentSchemas<Id extends z.ZodType<string>, File extends z.ZodType>(id: Id, file: File) {
  const image = z.strictObject({
    id,
    file,
    width: z.int().min(1).max(50_000),
    height: z.int().min(1).max(50_000),
    caption: shortText,
    /** What the picture shows, such as "ON". */
    state: shortText.optional(),
    /** Made by the pilot, so it needs no source. */
    personal: z.boolean().optional(),
    credit: citationSchema.optional(),
    annotations: z.array(annotationSchema).max(100),
  })
  const images = z.array(image).max(50)

  const reference = z.strictObject({
    kind: z.enum(['action', 'cockpit']),
    id: z.string().min(1).max(300),
    /** Last known name, shown if the item is no longer available. */
    label: z.string().max(500),
    /** The state the pilot should see or set at this step. */
    state: shortText.optional(),
    /** The picture of the referenced item that shows it. */
    image: z.uuid().optional(),
  })
  const inline = z.union([
    z.strictObject({ text: longText, bold: z.literal(true).optional(), italic: z.literal(true).optional() }),
    z.strictObject({ reference }),
  ])
  const line = z.array(inline).max(500)
  const block = z.union([
    z.strictObject({ paragraph: line }),
    z.strictObject({ list: z.enum(['bullet', 'numbered']), items: z.array(line).max(200) }),
  ])
  const step = z.strictObject({
    id,
    type: z.enum(['instruction', 'verification', 'information', 'warning', 'conditional']),
    learningOnly: z.boolean(),
    /** Short text for learning mode and the in-flight checklist. */
    instruction: line,
    explanation: z.array(block).max(200),
    /** Personal notes. Sharing leaves them out unless the pilot includes them. */
    notes: longText,
    images,
    citations: z.array(citationSchema).max(50),
  })
  const section = z.strictObject({ id, name: z.string().trim().max(120, 'Use 120 characters or fewer.'), steps: z.array(step).max(500) })

  return {
    images,
    procedure: { name: nameSchema, sections: z.array(section).max(100) },
    cockpit: {
      name: nameSchema,
      kind: z.enum(['control', 'instrument', 'indicator', 'display', 'other']),
      location: shortText,
      description: longText,
      images,
      citations: z.array(citationSchema).max(50),
      /** DCS actions that operate it. */
      actions: z.array(z.string().max(300)).max(50),
    },
  }
}

const IMAGE_FILE = /^[0-9a-f-]{36}\.(png|jpg|webp)$/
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
/** `sources.json`: manuals, videos and other material, shared by all aircraft. */
const source = { title: nameSchema, author: shortText, link: shortText, note: shortText }
export const sourcesFileSchema = z.strictObject({ schemaVersion, sources: z.array(z.strictObject({ id: z.uuid(), ...source })) })

const version = z.string()
export const procedureSchema = procedureFileSchema.omit({ schemaVersion: true }).extend({ version })
export const cockpitEntrySchema = cockpitFileSchema.omit({ schemaVersion: true }).extend({ version })
export const sourceSchema = z.strictObject({ id: z.uuid(), ...source, version })
/** Everything the pilot wrote for one aircraft. */
export const contentSchema = z.object({
  procedures: z.array(procedureSchema),
  cockpit: z.array(cockpitEntrySchema),
  actionImages: z.array(z.object({ action: z.string(), images: stored.images })),
  sources: z.array(sourceSchema),
  problems: z.array(z.object({ file: z.string(), problem: z.string() })),
})

const uploads = z.array(z.strictObject({ id: z.string().regex(/^new-\d+$/), content: z.base64() })).max(50)
export const saveProcedureSchema = z.strictObject({ version: version.optional(), procedure: z.strictObject(draft.procedure), uploads })
export const saveCockpitSchema = z.strictObject({ version: version.optional(), entry: z.strictObject(draft.cockpit), uploads })
/** `previous` is what the pilot saw, to detect stale edits. */
export const saveActionImagesSchema = z.strictObject({ action: z.string(), images: draft.images, previous: stored.images, uploads })
export const saveSourceSchema = z.strictObject({ version: version.optional(), source: z.strictObject(source) })
export const removeSchema = z.strictObject({ version })

export type Content = z.infer<typeof contentSchema>
export type SavedProcedure = z.infer<typeof procedureSchema>
export type SavedCockpitEntry = z.infer<typeof cockpitEntrySchema>
export type Source = z.infer<typeof sourceSchema>
export type SourceDraft = z.infer<typeof saveSourceSchema>['source']
export type Upload = z.infer<typeof uploads>[number]

export type Procedure = z.infer<typeof saveProcedureSchema>['procedure']
export type Section = Procedure['sections'][number]
export type Step = Section['steps'][number]
export type StepType = Step['type']
export type Line = Step['instruction']
export type Inline = Line[number]
export type Block = Step['explanation'][number]
export type Reference = Extract<Inline, { reference: unknown }>['reference']
export type CockpitEntry = z.infer<typeof saveCockpitSchema>['entry']
export type Picture = CockpitEntry['images'][number]
export type Citation = z.infer<typeof citationSchema>
export type Annotation = z.infer<typeof annotationSchema>
