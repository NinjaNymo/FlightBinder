import type { CockpitView, Region } from '../shared/cockpit-views.ts'
import type { Crop } from '../shared/text.ts'
import { viewsOf } from './regions.ts'

/**
 * A view with an `entry` is the detailed view of that entry. All other views are at the top level.
 * An entry leads from every view that marks it to its own detailed view, so views form a graph without cycles.
 */
type Panel = Pick<CockpitView, 'id' | 'entry'> & { regions: Pick<Region, 'entry'>[] }

export const detailOf = <T extends Panel>(entry: string, views: T[]): T | undefined => views.find((view) => view.entry === entry)
export const rootsOf = <T extends Panel>(views: T[]): T[] => views.filter(({ entry }) => !entry)
/** The views that lead to a detailed view. */
export const parentsOf = <T extends Panel>(view: T, views: T[]): T[] => (view.entry ? viewsOf(view.entry, views) : [])

/** A view and every detailed view that can be reached from it. */
function below<T extends Panel>(view: T, views: T[]): Set<T> {
  const found = new Set([view])
  // A set also visits what is added while it is read.
  for (const item of found) {
    for (const { entry } of item.regions) {
      const detail = entry && detailOf(entry, views)
      if (detail) found.add(detail)
    }
  }
  return found
}

/** Whether an entry is marked in a view or in any detailed view below it. */
export const contains = <T extends Panel>(view: T, entry: string, views: T[]) => viewsOf(entry, [...below(view, views)]).length > 0

/** Whether an entry can be marked in a view without a panel containing itself. */
export function canPlace<T extends Panel>(entry: string, view: T, views: T[]) {
  const detail = detailOf(entry, views)
  return !detail || !below(detail, views).has(view)
}

/** A view that contains itself, directly or through other panels. */
export function findCycle<T extends Panel>(views: T[]): T | undefined {
  const details = new Map(views.flatMap((view) => (view.entry ? [[view.entry, view] as const] : [])))
  const open = new Set<T>()
  const done = new Set<T>()
  const visit = (view: T): T | undefined => {
    if (open.has(view)) return view
    if (done.has(view)) return undefined
    open.add(view)
    for (const entry of new Set(view.regions.map((region) => region.entry))) {
      const next = entry ? details.get(entry) : undefined
      const found = next && visit(next)
      if (found) return found
    }
    open.delete(view)
    done.add(view)
    return undefined
  }
  for (const view of views) {
    const found = visit(view)
    if (found) return found
  }
  return undefined
}

/**
 * The views from the top level down to a view, ending with it. `via` holds the identifiers of the views the pilot came
 * through. If they no longer lead here, the shortest way is used.
 */
export function trailTo<T extends Panel>(view: T, views: T[], via: string[] = []): T[] {
  const given = via.flatMap((id) => views.find((item) => item.id === id) ?? [])
  const chain = [...given, view]
  const leads = chain.every((item, index) => index === 0 || (!!item.entry && chain[index - 1]!.regions.some(({ entry }) => entry === item.entry)))
  if (given.length && given.length === via.length && leads) return [...trailTo(chain[0]!, views), ...chain.slice(1)]

  const towards = new Map<T, T | undefined>([[view, undefined]])
  let top: T | undefined
  for (const item of towards.keys()) {
    if (!item.entry) {
      top = item
      break
    }
    const parents = parentsOf(item, views)
    // Its entry may not be marked anywhere. Then the way starts here.
    if (!parents.length) top ??= item
    for (const parent of parents) if (!towards.has(parent)) towards.set(parent, item)
  }
  const trail: T[] = []
  for (let item = top ?? view; item; item = towards.get(item)!) trail.push(item)
  return trail
}

/** The way to a view while another is open. A view on the open way keeps that way. Any other view finds its own. */
export const trailFrom = <T extends Panel>(open: T[], view: T, views: T[]): T[] =>
  trailTo(view, views, open.slice(0, Math.max(0, open.findIndex(({ id }) => id === view.id))).map(({ id }) => id))

type Area = { x: number; y: number; width: number; height: number }
/** From fractions of a view to fractions of its file, which differ if the view shows only a part of the file. */
export function inFile({ x, y, width, height }: Area, crop?: Crop): Area {
  if (!crop) return { x, y, width, height }
  const left = Math.min(1, crop.x + x * crop.width)
  const top = Math.min(1, crop.y + y * crop.height)
  return { x: left, y: top, width: Math.min(1 - left, width * crop.width), height: Math.min(1 - top, height * crop.height) }
}

/** The picture of a new view that shows one region. It keeps using the same file, also if the first view gets another one. */
export const cropFrom = (view: Pick<CockpitView, 'image' | 'width' | 'height' | 'crop'>, region: Area) => ({
  image: view.image,
  width: Math.max(1, Math.round(region.width * view.width)),
  height: Math.max(1, Math.round(region.height * view.height)),
  crop: inFile(region, view.crop),
})

export const sameCrop = (a?: Crop, b?: Crop) => a?.x === b?.x && a?.y === b?.y && a?.width === b?.width && a?.height === b?.height

/** A free name for a new view. */
export function uniqueName(name: string, views: { name: string }[]) {
  const base = name.trim().slice(0, 75).trim() || 'View'
  const taken = (text: string) => views.some((view) => view.name.toLowerCase() === text.toLowerCase())
  let result = base
  for (let number = 2; taken(result); number++) result = `${base} ${number}`
  return result
}
