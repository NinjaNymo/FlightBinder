import { SCHEMA_VERSION } from './aircraft.ts'
import { cropSchema } from './text.ts'
import { z } from './zod.ts'

const fraction = z.number().min(0).max(1)
const size = z.number().gt(0).max(1)

function viewSchema<Id extends z.ZodType<string>, Image extends z.ZodType<string>>(id: Id, image: Image) {
  /** An area on one view. Position and size are fractions of the picture. A circle is round on the picture itself. */
  const region = z.strictObject({
    id,
    /** The cockpit entry it shows. Absent until linked. The entry may have been deleted since. */
    entry: z.uuid().optional(),
    shape: z.enum(['rectangle', 'circle', 'ellipse']),
    x: fraction,
    y: fraction,
    width: size,
    height: size,
  }).refine(({ x, y, width, height }) => x + width <= 1.0001 && y + height <= 1.0001, 'A region lies outside its picture.')
  return z.strictObject({
    id,
    name: z.string().trim().min(1, 'Enter a name for every view.').max(80, 'Use 80 characters or fewer for the name of a view.'),
    /** The cockpit entry this is the detailed view of. Absent for a view at the top level. */
    entry: z.uuid().optional(),
    /** A file in the aircraft's images folder. Cockpit entries and other views can use the same file. */
    image,
    /** Only this part of the file is shown. Regions are fractions of the part. */
    crop: cropSchema.optional(),
    /** The size in pixels of what is shown. */
    width: z.int().min(1).max(50_000),
    height: z.int().min(1).max(50_000),
    regions: z.array(region).max(1000),
  })
}

const file = /^[0-9a-f-]{36}\.(png|jpg|webp)$/
const viewsSchema = z.array(viewSchema(z.uuid(), z.string().regex(file))).max(1000)

/** `aircraft/<id>/cockpit-views.json`: the pictures of the virtual cockpit, in order. */
export const cockpitViewsFileSchema = z.strictObject({ schemaVersion: z.literal(SCHEMA_VERSION), views: viewsSchema })
export const cockpitViewsSchema = z.object({ version: z.string(), views: viewsSchema })

/** New views and regions carry a temporary identifier. A new picture is named by the identifier of its upload. */
export const saveCockpitViewsSchema = z.strictObject({
  version: z.string(),
  views: z.array(viewSchema(
    z.string().regex(/^(new-\d+|[0-9a-f-]{36})$/),
    z.string().regex(/^(new-\d+|[0-9a-f-]{36}\.(png|jpg|webp))$/),
  )).max(1000),
  uploads: z.array(z.strictObject({ id: z.string().regex(/^new-\d+$/), content: z.base64() })).max(50),
})

export type CockpitViews = z.infer<typeof cockpitViewsSchema>
export type SaveCockpitViews = z.infer<typeof saveCockpitViewsSchema>
export type CockpitView = SaveCockpitViews['views'][number]
export type Region = CockpitView['regions'][number]
export type RegionShape = Region['shape']
