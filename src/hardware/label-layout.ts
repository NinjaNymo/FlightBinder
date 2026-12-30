import type { Control, Marker, View } from '../shared/hardware.ts'

export type Side = 'left' | 'right'
/** A label box and the point its line leads to, in the same units. */
export type LabelBox = { id: string; height: number; x: number; center: number; order?: number }

export const LABEL_GAP = 6
export const stackHeight = (boxes: Pick<LabelBox, 'height'>[]) => boxes.reduce((sum, box) => sum + box.height + LABEL_GAP, -LABEL_GAP)

/** The markers that get a label: the first one of each control, or of a direction marked separately. */
export function labelledMarkers(view: Pick<View, 'markers'>): Marker[] {
  const places = new Map<string, Marker>()
  for (const marker of view.markers) {
    const place = `${marker.control} ${marker.input ?? ''}`
    if (!places.has(place)) places.set(place, marker)
  }
  return [...places.values()]
}

/**
 * Chooses the side of every label. It uses all marked controls, not only the
 * visible labels, so a label never changes side when others are hidden.
 */
export function labelSides(view: Pick<View, 'markers'>, controls: Control[]): Map<string, Side> {
  const sides = new Map<string, Side>()
  const load = { left: 0, right: 0 }
  const items = labelledMarkers(view).map((marker) => {
    const inputs = marker.input ? 1 : (controls.find(({ id }) => id === marker.control)?.inputs.length ?? 0)
    return { id: marker.id, x: marker.x + marker.width / 2, weight: 1 + Math.max(1, inputs), side: marker.label?.side }
  })
  for (const { id, side, weight } of items) {
    if (!side) continue
    sides.set(id, side)
    load[side] += weight
  }
  const free = items.filter(({ side }) => !side).sort((a, b) => a.x - b.x)
  if (!free.length) return sides

  // Split at the middle of the controls. Near it, prefer the split that fills both sides evenly.
  const xs = items.map(({ x }) => x)
  const spread = Math.max(...xs) - Math.min(...xs)
  const middle = spread < 0.05 ? 0.5 : (Math.max(...xs) + Math.min(...xs)) / 2
  const plain = free.filter(({ x }) => x < middle).length
  const differenceAt = (split: number) =>
    Math.abs(free.reduce((sum, { weight }, index) => sum + (index < split ? weight : -weight), load.left - load.right))
  let best = plain
  for (let split = 0; split <= free.length; split++) {
    const moved = free.slice(Math.min(split, plain), Math.max(split, plain))
    if (moved.every(({ x }) => Math.abs(x - middle) <= spread * 0.15) && differenceAt(split) < differenceAt(best)) best = split
  }
  free.forEach(({ id }, index) => sides.set(id, index < best ? 'left' : 'right'))
  return sides
}

/** Places boxes in the given order, each as close to its control as the others allow. */
export function stackLabels(boxes: LabelBox[], available: number): Map<string, number> {
  const groups: { sum: number; count: number }[] = []
  let above = 0
  const offsets = boxes.map((box) => {
    const offset = above
    above += box.height + LABEL_GAP
    // Boxes that would overlap move as one group, to their average position.
    groups.push({ sum: box.center - box.height / 2 - offset, count: 1 })
    while (groups.length > 1) {
      const [upper, lower] = groups.slice(-2) as [{ sum: number; count: number }, { sum: number; count: number }]
      if (upper.sum / upper.count <= lower.sum / lower.count) break
      groups.splice(-2, 2, { sum: upper.sum + lower.sum, count: upper.count + lower.count })
    }
    return offset
  })
  const slack = Math.max(0, available - stackHeight(boxes))
  const shifts = groups.flatMap(({ sum, count }) => Array<number>(count).fill(Math.min(slack, Math.max(0, sum / count))))
  return new Map(boxes.map((box, index) => [box.id, offsets[index]! + shifts[index]!]))
}

const turn = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax))

function crossings(boxes: LabelBox[], tops: Map<string, number>, edge: number) {
  const found: [number, number][] = []
  const start = boxes.map((box) => tops.get(box.id)! + box.height / 2)
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!
      const b = boxes[j]!
      if (
        turn(edge, start[i]!, a.x, a.center, edge, start[j]!) * turn(edge, start[i]!, a.x, a.center, b.x, b.center) < 0 &&
        turn(edge, start[j]!, b.x, b.center, edge, start[i]!) * turn(edge, start[j]!, b.x, b.center, a.x, a.center) < 0
      ) found.push([i, j])
    }
  }
  return found
}

/**
 * Orders the labels of one side so that their lines do not cross. `edge` is where
 * the lines leave the boxes. Labels with an `order` keep it among themselves.
 */
export function arrangeLabels(boxes: LabelBox[], edge: number, available: number) {
  const chosen = boxes.filter((box) => box.order !== undefined).sort((a, b) => a.order! - b.order!)
  let current = [...chosen]
  for (const box of boxes.filter(({ order }) => order === undefined).sort((a, b) => a.center - b.center)) {
    const next = current.findIndex((other) => other.center > box.center)
    current.splice(next < 0 ? current.length : next, 0, box)
  }
  const keepsChoice = (list: LabelBox[]) => list.filter((box) => box.order !== undefined).every((box, index) => box === chosen[index])

  let best = { boxes: current, tops: stackLabels(current, available), count: Infinity }
  for (let round = 0; round < 200; round++) {
    const tops = stackLabels(current, available)
    const found = crossings(current, tops, edge)
    if (found.length < best.count) best = { boxes: current, tops, count: found.length }
    // Exchanging two crossing lines shortens them, so this settles.
    const swapped = found.map(([i, j]) => {
      const list = [...current]
      ;[list[i], list[j]] = [list[j]!, list[i]!]
      return list
    }).find(keepsChoice)
    if (!swapped) break
    current = swapped
  }
  return best
}

/** Moves a label up or down on its side, or to the other side, and keeps every other label where it is. */
export function moveLabel(view: View, shown: Record<Side, string[]>, id: string, move: -1 | 1 | 'side'): View {
  const side: Side = shown.left.includes(id) ? 'left' : 'right'
  const other: Side = side === 'left' ? 'right' : 'left'
  const order = [...shown[side]]
  if (move !== 'side') {
    const index = order.indexOf(id)
    order.splice(index, 1)
    order.splice(Math.max(0, index + move), 0, id)
  }
  return {
    ...view,
    markers: view.markers.map((marker) => {
      if (marker.id === id && move === 'side') return { ...marker, label: { side: other } }
      if (order.includes(marker.id) && move !== 'side') return { ...marker, label: { side, order: order.indexOf(marker.id) } }
      const current = shown.left.includes(marker.id) ? 'left' : shown.right.includes(marker.id) ? 'right' : undefined
      return current ? { ...marker, label: { ...marker.label, side: current } } : marker
    }),
  }
}

export const clearLabelPositions = (view: View): View => ({ ...view, markers: view.markers.map(({ label: _, ...marker }) => marker) })
