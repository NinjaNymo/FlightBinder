import { z } from './zod.ts'

export const IMAGE_FILE = /^[0-9a-f-]{36}\.(png|jpg|webp)$/
export const shortText = z.string().trim().max(300, 'Use 300 characters or fewer.')
export const longText = z.string().max(20_000, 'This text is too long.')
const fraction = z.number().min(0).max(1)

/** A drawing over a picture. Positions are fractions, so the picture itself stays unchanged. */
export const annotationSchema = z.strictObject({
  type: z.enum(['arrow', 'rectangle', 'circle', 'text']),
  x1: fraction,
  y1: fraction,
  x2: fraction,
  y2: fraction,
  color: z.string().regex(/^#[0-9a-f]{6}$/),
  text: shortText.optional(),
})

/** Drawings that belong to one mention only. They are tied to the picture they were drawn on and never shown on another. */
const marksSchema = z.strictObject({
  target: z.union([
    z.strictObject({ image: z.uuid() }),
    /** A close-up. Positions are fractions of the whole view picture `file`, so they stay in place if the region moves. */
    z.strictObject({ region: z.uuid(), file: z.string().regex(IMAGE_FILE) }),
  ]),
  annotations: z.array(annotationSchema).min(1).max(100),
})

const reference = z.strictObject({
  kind: z.enum(['action', 'cockpit']),
  id: z.string().min(1).max(300),
  /** Last known name, shown if the item is no longer available. */
  label: z.string().max(500),
  /** The state or value the pilot should see or set here, as free text. */
  state: shortText.optional(),
  /** The named state of the cockpit entry this refers to. `state` stays as its last known text. */
  stateId: z.uuid().optional(),
  /** The picture of the referenced item that shows it. */
  image: z.uuid().optional(),
  /** A region of a cockpit view to show as a close-up instead. */
  region: z.uuid().optional(),
  marks: marksSchema.optional(),
})
const inline = z.union([
  z.strictObject({ text: longText, bold: z.literal(true).optional(), italic: z.literal(true).optional() }),
  z.strictObject({ reference }),
])

/** One line of text with mentions. */
export const lineSchema = z.array(inline).max(500)
/** A paragraph or a list. */
export const blockSchema = z.union([
  z.strictObject({ paragraph: lineSchema }),
  z.strictObject({ list: z.enum(['bullet', 'numbered']), items: z.array(lineSchema).max(200) }),
])

export type Annotation = z.infer<typeof annotationSchema>
export type Block = z.infer<typeof blockSchema>
