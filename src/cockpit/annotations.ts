import type { Annotation } from '../shared/procedures.ts'

type Point = { x: number; y: number }
type Area = Point & { width: number; height: number }
type Size = { width: number; height: number }

const clamp = (value: number) => Math.min(1, Math.max(0, value))

/** The area a drawing covers, as fractions. A text covers more than its starting point, so its area is measured on screen. */
export const boundsOf = ({ x1, y1, x2, y2 }: Annotation): Area => ({ x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) })

/** Moves a drawing without changing its shape or size. It stops at the edge, and one that already crosses it can only move inwards. */
export function moveAnnotation(annotation: Annotation, dx: number, dy: number, bounds = boundsOf(annotation)): Annotation {
  const limit = (by: number, start: number, length: number) => Math.max(Math.min(0, -start), Math.min(Math.max(0, 1 - start - length), by))
  const [right, down] = [limit(dx, bounds.x, bounds.width), limit(dy, bounds.y, bounds.height)]
  // Rounding must not leave the picture. In a close-up, a drawing may already begin outside of it.
  const shift = (value: number, by: number) => (value >= 0 && value <= 1 ? clamp(value + by) : value + by)
  return { ...annotation, x1: shift(annotation.x1, right), y1: shift(annotation.y1, down), x2: shift(annotation.x2, right), y2: shift(annotation.y2, down) }
}

/** The distance in pixels from a point to what is drawn. */
function distance({ type, x1, y1, x2, y2 }: Annotation, at: Point, { width, height }: Size, box: Area) {
  const [x, y] = [at.x * width, at.y * height]
  if (type === 'arrow') {
    const [startX, startY, lineX, lineY] = [x1 * width, y1 * height, (x2 - x1) * width, (y2 - y1) * height]
    const along = clamp(((x - startX) * lineX + (y - startY) * lineY) / (lineX ** 2 + lineY ** 2 || 1))
    return Math.hypot(x - startX - along * lineX, y - startY - along * lineY)
  }
  const [left, top, right, bottom] = [box.x * width, box.y * height, (box.x + box.width) * width, (box.y + box.height) * height]
  if (type === 'circle') {
    const [radiusX, radiusY] = [Math.max((right - left) / 2, 1e-6), Math.max((bottom - top) / 2, 1e-6)]
    return Math.abs(Math.hypot((x - (left + right) / 2) / radiusX, (y - (top + bottom) / 2) / radiusY) - 1) * Math.min(radiusX, radiusY)
  }
  const outside = Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom))
  return outside || type === 'text' ? outside : Math.min(x - left, right - x, y - top, bottom - y)
}

/**
 * The drawing at a point, or undefined. Text and lines are found first, the newest on top. Otherwise it is the smallest
 * rectangle or circle around the point. `tolerance` is in pixels of the picture.
 */
export function annotationAt(annotations: Annotation[], at: Point, size: Size, tolerance: number, boxOf: (index: number) => Area | undefined): number | undefined {
  const boxes = annotations.map((item, index) => (item.type === 'text' ? boxOf(index) : undefined) ?? boundsOf(item))
  const near = annotations.findLastIndex((item, index) => distance(item, at, size, boxes[index]!) <= tolerance)
  if (near >= 0) return near
  const around = annotations.flatMap(({ type }, index) => {
    const { x, y, width, height } = boxes[index]!
    if (type !== 'rectangle' && type !== 'circle') return []
    const [across, down] = [(at.x - x) / (width || 1) - 0.5, (at.y - y) / (height || 1) - 0.5]
    const inside = type === 'circle' ? Math.hypot(across, down) <= 0.5 : Math.abs(across) <= 0.5 && Math.abs(down) <= 0.5
    return inside ? [{ index, area: width * height }] : []
  })
  return around.sort((a, b) => a.area - b.area)[0]?.index
}
