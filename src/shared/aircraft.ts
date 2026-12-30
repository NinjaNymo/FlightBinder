import { z } from './zod.ts'

export const SCHEMA_VERSION = 1

export const aircraftNameSchema = z
  .string('Enter a name.')
  .trim()
  .min(1, 'Enter a name.')
  .max(80, 'Use 80 characters or fewer.')

/** `library.json`, which marks the content folder and its format. */
export const libraryFileSchema = z.strictObject({ schemaVersion: z.literal(SCHEMA_VERSION) })

/** `aircraft/<id>/aircraft.json` */
export const aircraftFileSchema = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: z.uuid(),
  name: aircraftNameSchema,
})

/** An aircraft as the API returns it. `version` identifies the exact saved content. */
export const aircraftSchema = z.object({ id: z.uuid(), name: z.string(), version: z.string() })
export const aircraftListSchema = z.object({
  aircraft: z.array(aircraftSchema),
  problems: z.array(z.object({ file: z.string(), problem: z.string() })),
})

export const createAircraftSchema = z.strictObject({ name: aircraftNameSchema })
export const updateAircraftSchema = z.strictObject({ name: aircraftNameSchema, version: z.string() })

export const removeAircraftSchema = z.strictObject({ version: z.string() })

export const apiErrorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string(), current: aircraftSchema.optional() }),
})

export type Aircraft = z.infer<typeof aircraftSchema>
export type AircraftList = z.infer<typeof aircraftListSchema>
