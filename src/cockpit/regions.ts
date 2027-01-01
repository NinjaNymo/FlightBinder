import type { CockpitView, Region, RegionShape } from '../shared/cockpit-views.ts'

export type Point = { x: number; y: number }
export type Area = Pick<Region, 'shape' | 'x' | 'y' | 'width' | 'height'>
type Size = Pick<CockpitView, 'width' | 'height'>

/** The smallest side of a region, as a fraction of the picture. */
export const SMALLEST = 0.005
const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value))

/** The area between two corners, inside the picture. A circle grows from `from` and stays round. */
export function areaBetween(shape: RegionShape, from: Point, to: Point, picture: Size): Area {
  const dx = Math.abs(to.x - from.x)
  const dy = Math.abs(to.y - from.y)
  if (shape !== 'circle') return { shape, x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width: dx, height: dy }
  const left = to.x < from.x
  const up = to.y < from.y
  const room = Math.min((left ? from.x : 1 - from.x) * picture.width, (up ? from.y : 1 - from.y) * picture.height)
  const pixels = Math.min(room, Math.max(dx * picture.width, dy * picture.height))
  const width = pixels / picture.width
  const height = pixels / picture.height
  return { shape, x: left ? clamp(from.x - width) : from.x, y: up ? clamp(from.y - height) : from.y, width, height }
}

/** An area of a given size around a point, moved inside the picture. A circle uses the shorter side. */
export function areaAround(shape: RegionShape, centre: Point, size: Size, picture: Size): Area {
  let { width, height } = size
  if (shape === 'circle') {
    const pixels = Math.min(width * picture.width, height * picture.height)
    width = pixels / picture.width
    height = pixels / picture.height
  }
  return { shape, x: clamp(centre.x - width / 2, 0, 1 - width), y: clamp(centre.y - height / 2, 0, 1 - height), width, height }
}

/** The size for a click without dragging: about one switch, square on the picture. */
export function defaultSize(picture: Size): Size {
  const width = 0.04
  return { width, height: clamp((width * picture.width) / picture.height, 0.01) }
}

export const moveArea = <T extends Area>(area: T, dx: number, dy: number): T =>
  ({ ...area, x: clamp(area.x + dx, 0, 1 - area.width), y: clamp(area.y + dy, 0, 1 - area.height) })

/** Moves the lower right corner. */
export function resizeArea<T extends Area>(area: T, dx: number, dy: number, picture: Size): T {
  const corner = {
    x: clamp(area.x + area.width + dx, Math.min(1, area.x + SMALLEST)),
    y: clamp(area.y + area.height + dy, Math.min(1, area.y + SMALLEST)),
  }
  if (area.shape !== 'circle') return { ...area, ...areaBetween(area.shape, area, corner, picture) }
  // A circle follows whichever direction moved more, so it can also shrink with one arrow key.
  const grown = Math.abs(dx * picture.width) >= Math.abs(dy * picture.height) ? dx * picture.width : dy * picture.height
  const pixels = Math.max(SMALLEST * picture.width, area.width * picture.width + grown)
  return { ...area, ...areaBetween('circle', area, { x: area.x + pixels / picture.width, y: area.y }, picture) }
}

export const reshapeArea = <T extends Area>(area: T, shape: RegionShape, picture: Size): T =>
  ({ ...area, ...areaAround(shape, { x: area.x + area.width / 2, y: area.y + area.height / 2 }, area, picture) })

/** Regions keep their relative place on a replaced picture. Circles are made round again for its proportions. The whole new picture is shown. */
export function replacePicture(view: CockpitView, picture: Size & { image: string }): CockpitView {
  const { crop: _, ...rest } = view
  return { ...rest, ...picture, regions: view.regions.map((region) => (region.shape === 'circle' ? reshapeArea(region, 'circle', picture) : region)) }
}

/** The views that show an entry, in order. */
export const viewsOf = <T extends { regions: Pick<Region, 'entry'>[] }>(entry: string, views: T[]): T[] =>
  views.filter(({ regions }) => regions.some((region) => region.entry === entry))
