import { expect, test } from 'vitest'
import {
  arrangeLabels, clearLabelPositions, LABEL_GAP, labelledMarkers, labelSides, moveLabel, stackHeight, stackLabels, type LabelBox,
} from '../../src/hardware/label-layout.ts'
import type { Control, Marker, View } from '../../src/shared/hardware.ts'

const control = (id: string, inputs = 1): Control => ({ id, name: id, inputs: Array.from({ length: inputs }, (_, index) => ({ id: `${id}${index}`, name: '' })) })
const marker = (id: string, x: number, y = 0.5, label?: Marker['label']): Marker => ({ id, control: id, x: x - 0.02, y, width: 0.04, height: 0.04, ...(label && { label }) })
const view = (...markers: Marker[]): View => ({ id: 'view', name: 'Front', width: 100, height: 100, markers })
const sideList = (item: View, controls: Control[]) => Object.fromEntries(labelSides(item, controls))

/** A repeatable random sequence. */
function random(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed / 2147483648
  }
}

test('splits at the middle of the controls, not of the picture', () => {
  // A grip in the right half of its picture.
  const item = view(marker('red', 0.55), marker('stick', 0.56), marker('hat', 0.9), marker('trigger', 0.88))
  expect(sideList(item, item.markers.map(({ id }) => control(id)))).toEqual({ red: 'left', stick: 'left', hat: 'right', trigger: 'right' })
})

test('balances the sides with controls near the middle only', () => {
  const item = view(marker('far', 0.1), marker('a', 0.52), marker('b', 0.8), marker('c', 0.9))
  const controls = [control('far'), control('a', 5), control('b', 5), control('c', 5)]
  expect(sideList(item, controls)).toEqual({ far: 'left', a: 'left', b: 'right', c: 'right' })
  expect(sideList(view(marker('one', 0.3)), [control('one')])).toEqual({ one: 'left' })
})

test('a chosen side wins', () => {
  const item = view(marker('a', 0.1, 0.5, { side: 'right' }), marker('b', 0.9))
  expect(sideList(item, [control('a'), control('b')]).a).toBe('right')
})

test('labels never overlap, stay inside the area and keep close to their controls', () => {
  const boxes = [0, 5, 8, 95, 100].map((center, index) => ({ id: String(index), center, x: 0, height: 20 }))
  const tops = [...stackLabels(boxes, 200).values()]
  expect(tops[0]).toBeGreaterThanOrEqual(0)
  expect(tops.at(-1)! + 20).toBeLessThanOrEqual(200)
  tops.slice(1).forEach((top, index) => expect(top - tops[index]!).toBeGreaterThanOrEqual(20 + LABEL_GAP - 0.001))
  expect(stackLabels([{ id: 'one', center: 70, x: 0, height: 20 }], 200).get('one')).toBe(60)
})

test('automatic order never crosses lines, for many layouts', () => {
  const next = random(7)
  for (let layout = 0; layout < 500; layout++) {
    const boxes: LabelBox[] = Array.from({ length: 2 + Math.floor(next() * 14) }, (_, index) => ({
      id: String(index), height: 46 + 20 * Math.floor(next() * 5), x: 40 + next() * 400, center: next() * 500,
    }))
    const { count, tops } = arrangeLabels(boxes, 0, Math.max(500, stackHeight(boxes)))
    expect(count, `layout ${layout}`).toBe(0)
    expect(tops.size).toBe(boxes.length)
  }
})

test('a chosen order is kept, and a new label fits in between', () => {
  const box = (id: string, center: number, order?: number): LabelBox => ({ id, center, x: 100, height: 20, ...(order !== undefined && { order }) })
  const { boxes } = arrangeLabels([box('a', 10, 1), box('b', 90, 0), box('new', 200)], 0, 300)
  expect(boxes.map(({ id }) => id)).toEqual(['b', 'a', 'new'])
})

test('moving a label leaves the others in place, and can be undone', () => {
  const item = view(marker('a', 0.1, 0.1), marker('b', 0.1, 0.3), marker('c', 0.9), marker('back', 0.8))
  const controls = ['a', 'b', 'c', 'back'].map((id) => control(id))
  const shown = { left: ['a', 'b'], right: ['c', 'back'] }
  const down = moveLabel(item, shown, 'a', 1)
  expect(down.markers.map(({ label }) => label)).toEqual([{ side: 'left', order: 1 }, { side: 'left', order: 0 }, { side: 'right' }, { side: 'right' }])
  const across = moveLabel(down, { left: ['b', 'a'], right: ['c', 'back'] }, 'a', 'side')
  expect(sideList(across, controls)).toEqual({ a: 'right', b: 'left', c: 'right', back: 'right' })
  expect(clearLabelPositions(across)).toEqual(item)
})

test('a control marked twice in a view has one label', () => {
  const first = marker('a', 0.1)
  expect(labelledMarkers(view(first, { ...first, id: 'again' }, { ...first, id: 'up', input: 'a0' })).map(({ id }) => id)).toEqual(['a', 'up'])
})
