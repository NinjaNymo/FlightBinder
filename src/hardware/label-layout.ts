export type LabelBox = { id: string; center: number; height: number }

/** Stacks labels near their controls without overlap. Returns the top of each and the height needed. */
export function stackLabels(boxes: LabelBox[], available: number, gap = 6) {
  const sorted = [...boxes].sort((a, b) => a.center - b.center)
  const needed = sorted.reduce((sum, box) => sum + box.height + gap, -gap)
  const height = Math.max(available, needed)
  const tops = new Map<string, number>()
  let next = 0
  for (const box of sorted) {
    const top = Math.max(next, box.center - box.height / 2)
    tops.set(box.id, top)
    next = top + box.height + gap
  }
  let limit = height
  for (const box of sorted.reverse()) {
    const top = Math.max(0, Math.min(tops.get(box.id)!, limit - box.height))
    tops.set(box.id, top)
    limit = top - gap
  }
  return { tops, height }
}
