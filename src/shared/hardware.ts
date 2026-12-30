import { SCHEMA_VERSION } from './aircraft.ts'
import { z } from './zod.ts'

const nameSchema = z.string().trim().min(1, 'Enter a name.').max(80, 'Use 80 characters or fewer.')
const fraction = z.number().min(0).max(1)

function layoutSchemas<Id extends z.ZodType<string>>(id: Id) {
  const input = z.strictObject({
    id,
    /** The direction, stage or position, such as "Up". Empty for a simple button. */
    name: z.string().trim().max(80, 'Use 80 characters or fewer.'),
    /** What DCS receives. Absent for a position that sends nothing or is not known yet. */
    combo: z.strictObject({ key: z.string().min(1).max(80), modifiers: z.array(z.string().min(1).max(80)).max(8).optional() }).optional(),
  })
  const control = z.strictObject({ id, name: nameSchema, inputs: z.array(input).max(50) })
  /** An area on one view. Position and size are fractions of the view. */
  const marker = z.strictObject({
    id,
    control: id,
    input: id.optional(),
    x: fraction,
    y: fraction,
    width: fraction,
    height: fraction,
    /** The pilot's choice for the label. Absent: the app chooses. `order` counts from the top of that side. */
    label: z.strictObject({ side: z.enum(['left', 'right']), order: z.int().min(0).optional() }).optional(),
  })
  const view = z.strictObject({
    id,
    name: nameSchema,
    width: z.int().min(1).max(50_000),
    height: z.int().min(1).max(50_000),
    /** File name in the device's images folder. Absent for a blank canvas. */
    image: z.string().max(100).optional(),
    markers: z.array(marker).max(500),
  })
  return {
    name: nameSchema,
    /** The exact DCS device heading. A macropad uses the keyboard's. */
    dcsDevice: z.string().min(1).max(300).optional(),
    controls: z.array(control).max(500),
    views: z.array(view).max(30),
  }
}

/** `hardware/<id>/device.json`: one physical device, shared by all aircraft. */
export const hardwareFileSchema = z.strictObject({ schemaVersion: z.literal(SCHEMA_VERSION), id: z.uuid(), ...layoutSchemas(z.uuid()) })
export const hardwareDeviceSchema = hardwareFileSchema.omit({ schemaVersion: true }).extend({ version: z.string() })
export const hardwareListSchema = z.object({
  devices: z.array(hardwareDeviceSchema),
  problems: z.array(z.object({ file: z.string(), problem: z.string() })),
})

export const createHardwareSchema = z.strictObject({ name: nameSchema, dcsDevice: z.string().min(1).max(300).optional() })

/** New parts carry a temporary identifier. The server replaces it with a permanent one. */
const draftId = z.string().regex(/^(new-\d+|[0-9a-f-]{36})$/)
export const saveHardwareSchema = z.strictObject({
  version: z.string(),
  device: z.strictObject(layoutSchemas(draftId)),
  images: z.array(z.strictObject({ id: z.string().regex(/^new-\d+$/), content: z.base64() })).max(30),
})
export const removeHardwareSchema = z.strictObject({ version: z.string() })

export type HardwareDevice = z.infer<typeof hardwareDeviceSchema>
export type HardwareList = z.infer<typeof hardwareListSchema>
export type SaveHardware = z.infer<typeof saveHardwareSchema>
export type Layout = SaveHardware['device']
export type Control = Layout['controls'][number]
export type ControlInput = Control['inputs'][number]
export type View = Layout['views'][number]
export type Marker = View['markers'][number]
