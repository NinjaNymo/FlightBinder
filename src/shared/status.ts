import { z } from './zod.ts'

export const storageStatusSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), path: z.string() }),
  z.object({ ok: z.literal(false), path: z.string(), problem: z.string() }),
])

export const statusSchema = z.object({
  version: z.string(),
  storage: storageStatusSchema,
})

export type StorageStatus = z.infer<typeof storageStatusSchema>
export type Status = z.infer<typeof statusSchema>
