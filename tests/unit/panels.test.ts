import { expect, test } from 'vitest'
import { marksOn, marksProblem, targetOf } from '../../src/cockpit/marks.ts'
import { canPlace, contains, cropFrom, detailOf, findCycle, inFile, parentsOf, rootsOf, trailFrom, trailTo, uniqueName } from '../../src/cockpit/panels.ts'
import { closeUpsOf } from '../../src/cockpit/pictures.ts'
import type { CockpitView } from '../../src/shared/cockpit-views.ts'
import type { Annotation } from '../../src/shared/procedures.ts'

const area = { shape: 'rectangle' as const, x: 0.5, y: 0.25, width: 0.25, height: 0.5 }
/** A view that marks some entries. With an `entry`, it is the detailed view of that entry. */
const view = (id: string, marked: string[], entry?: string): CockpitView =>
  ({ id, name: id, ...(entry && { entry }), image: 'a.png', width: 1000, height: 500, regions: marked.map((item) => ({ id: `${id}-${item}`, entry: item, ...area })) })
const ids = (views: CockpitView[]) => views.map(({ id }) => id)

const front = view('front', ['receiver', 'lamp'])
const side = view('side', ['receiver'])
const receiver = view('receiver-view', ['volume'], 'receiver')
const volume = view('volume-view', [], 'volume')
const views = [front, side, receiver, volume]

test('detailed views are not at the top level, and lead back through every parent', () => {
  expect(rootsOf(views)).toEqual([front, side])
  expect(detailOf('receiver', views)).toBe(receiver)
  expect(detailOf('lamp', views)).toBeUndefined()
  expect(parentsOf(receiver, views)).toEqual([front, side])
  expect(contains(front, 'volume', views)).toBe(true)
  expect(contains(volume, 'volume', views)).toBe(false)

  expect(ids(trailTo(front, views))).toEqual(['front'])
  expect(ids(trailTo(volume, views))).toEqual(['front', 'receiver-view', 'volume-view'])
  expect(ids(trailTo(volume, views, ['side', 'receiver-view']))).toEqual(['side', 'receiver-view', 'volume-view'])
  // A part of the way is completed, and a way that no longer exists is replaced.
  expect(ids(trailTo(volume, views, ['receiver-view']))).toEqual(['front', 'receiver-view', 'volume-view'])
  expect(ids(trailTo(volume, views, ['side']))).toEqual(['front', 'receiver-view', 'volume-view'])
  expect(ids(trailTo(volume, views, ['gone', 'receiver-view']))).toEqual(['front', 'receiver-view', 'volume-view'])
  // An item that is not marked anywhere still has its detailed view.
  expect(ids(trailTo(receiver, [receiver, volume]))).toEqual(['receiver-view'])
})

test('a view on the open way keeps that way, and other views find their own', () => {
  const open = [side, receiver, volume]
  expect(ids(trailFrom(open, volume, views))).toEqual(['side', 'receiver-view', 'volume-view'])
  expect(ids(trailFrom(open, receiver, views))).toEqual(['side', 'receiver-view'])
  expect(ids(trailFrom(open, side, views))).toEqual(['side'])
  expect(ids(trailFrom(open, front, views))).toEqual(['front'])
  expect(ids(trailFrom([side], receiver, views))).toEqual(['front', 'receiver-view'])
  expect(ids(trailFrom([], volume, views))).toEqual(['front', 'receiver-view', 'volume-view'])
})

test('a panel can never contain itself, at any depth', () => {
  expect(findCycle(views)).toBeUndefined()
  expect(canPlace('lamp', volume, views)).toBe(true)
  expect(canPlace('volume', volume, views)).toBe(false)
  expect(canPlace('receiver', volume, views)).toBe(false)
  expect(canPlace('receiver', front, views)).toBe(true)
  expect(findCycle([view('self', ['a'], 'a')])).toBeDefined()
  expect(findCycle([front, receiver, view('volume-view', ['receiver'], 'volume')])).toBeDefined()

  const deep = Array.from({ length: 300 }, (_, index) => view(`v${index}`, [`e${index + 1}`], index ? `e${index}` : undefined))
  expect(findCycle(deep)).toBeUndefined()
  expect(trailTo(deep.at(-1)!, deep)).toHaveLength(300)
  expect(findCycle([...deep, view('last', ['e1'], 'e300')])).toBeDefined()
})

test('a crop is a fixed part of the file, also inside another crop', () => {
  const first = cropFrom(front, area)
  expect(first).toEqual({ image: 'a.png', width: 250, height: 250, crop: { x: 0.5, y: 0.25, width: 0.25, height: 0.5 } })
  const second = cropFrom({ ...front, ...first }, { x: 0.5, y: 0.5, width: 0.5, height: 0.5 })
  expect(second).toEqual({ image: 'a.png', width: 125, height: 125, crop: { x: 0.625, y: 0.5, width: 0.125, height: 0.25 } })
  // Rounding never reaches outside the file, which could not be saved.
  const edge = inFile({ x: 0.9, y: 0, width: 0.1000001, height: 1 }, { x: 0.3, y: 0, width: 0.7, height: 1 })
  expect(edge.x + edge.width).toBeLessThanOrEqual(1)
})

test('marks on a close-up need the same part of the same file', () => {
  const whole = { ...receiver, crop: undefined }
  const cropped = { ...receiver, crop: { x: 0.5, y: 0.25, width: 0.25, height: 0.5 } }
  const annotations: Annotation[] = [{ type: 'arrow', x1: 0.55, y1: 0.4, x2: 0.6, y2: 0.5, color: '#ffd84d' }]
  const closeUp = (from: CockpitView) => closeUpsOf('volume', [from])[0]!
  const marks = { target: targetOf({ closeUp: closeUp(cropped) }), annotations }
  const problem = (from: CockpitView) =>
    marksProblem({ kind: 'cockpit', id: 'volume', label: 'Volume', region: 'receiver-view-volume', marks }, { images: [], states: [], closeUps: [closeUp(from)] })
  expect(marksOn({ closeUp: closeUp(cropped) }, marks)).toEqual(annotations)
  expect(problem(cropped)).toBeUndefined()
  // The same file shown as a whole would put them somewhere else.
  expect(marksOn({ closeUp: closeUp(whole) }, marks)).toEqual([])
  expect(problem(whole)).toBe('replaced')
  // Marks from before crops existed still fit a whole picture.
  const older = { target: { region: 'receiver-view-volume', file: 'a.png' }, annotations }
  expect(marksOn({ closeUp: closeUp(whole) }, older)).toEqual(annotations)
})

test('new views get a free name', () => {
  expect(uniqueName(' Radio ', [])).toBe('Radio')
  expect(uniqueName('Radio', [{ name: 'radio' }, { name: 'Radio 2' }])).toBe('Radio 3')
  expect(uniqueName('x'.repeat(120), []).length).toBeLessThanOrEqual(80)
})
