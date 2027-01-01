import { expect, test } from 'vitest'
import { choiceOf, fromArea, intoArea, marksLost, marksOn, marksProblem, targetOf, type Marks } from '../../src/cockpit/marks.ts'
import type { CloseUp } from '../../src/cockpit/pictures.ts'
import { actionsMentioning, blocksText } from '../../src/procedures/document.ts'
import type { Region } from '../../src/shared/cockpit-views.ts'
import { personalDetailsSchema, type Action } from '../../src/shared/dcs.ts'
import type { Annotation, Picture, Reference } from '../../src/shared/procedures.ts'
import { blocksFromDoc, blocksToDoc } from '../../src/web/lib/rich-text.ts'

const picture = (id: string): Picture => ({ id, width: 300, height: 200, caption: '', annotations: [] })
const arrow: Annotation = { type: 'arrow', x1: 0.42, y1: 0.42, x2: 0.48, y2: 0.45, color: '#ffd84d' }
const closeUp = (region: Partial<Region> = {}, image = 'a.png'): CloseUp => ({
  view: { id: 'v', name: 'Front', image, width: 1000, height: 500, regions: [] },
  region: { id: 'r', entry: 'e', shape: 'rectangle', x: 0.4, y: 0.4, width: 0.1, height: 0.1, ...region },
})
const mention = (extra: Partial<Reference>): Reference => ({ kind: 'cockpit', id: 'e', label: 'Display', ...extra })
const onImage: Marks = { target: { image: 'p' }, annotations: [arrow] }
const onRegion: Marks = { target: { region: 'r', file: 'a.png' }, annotations: [arrow] }

test('marks are drawn only on the picture they belong to', () => {
  expect(marksOn({ image: picture('p') }, onImage)).toEqual([arrow])
  expect(marksOn({ image: picture('other') }, onImage)).toEqual([])
  expect(marksOn({ closeUp: closeUp() }, onImage)).toEqual([])
  expect(marksOn({ closeUp: closeUp() }, onRegion)).toEqual([arrow])
  expect(marksOn({ closeUp: closeUp({ id: 'other' }) }, onRegion)).toEqual([])
  expect(marksOn({ closeUp: closeUp({}, 'replaced.png') }, onRegion)).toEqual([])
  expect(marksOn({ image: picture('p') })).toEqual([])
  for (const shown of [{ image: picture('p') }, { closeUp: closeUp() }]) expect(marksOn(shown, { target: targetOf(shown), annotations: [arrow] })).toEqual([arrow])
  expect(choiceOf(onRegion.target)).toEqual({ region: 'r' })
})

test('marks on a close-up keep their place on the screenshot', () => {
  const area = { x: 0.3, y: 0.2, width: 0.4, height: 0.5 }
  const back = fromArea(intoArea(arrow, area), area)
  for (const key of ['x1', 'y1', 'x2', 'y2'] as const) expect(back[key]).toBeCloseTo(arrow[key])
  expect(intoArea(arrow, area).x1).toBeCloseTo(0.3)
  // Rounding never leaves the picture, which could not be saved.
  expect(fromArea({ ...arrow, x1: 0, x2: 1.0001 }, { x: 0, y: 0, width: 1, height: 1 }).x2).toBe(1)
})

test('reports marks whose picture was removed, replaced, changed or moved away', () => {
  const item = { images: [picture('p'), picture('q')], states: [], closeUps: [closeUp()] }
  const problem = (extra: Partial<Reference>, from: Parameters<typeof marksProblem>[1] = item) => marksProblem(mention(extra), from)
  expect(problem({})).toBeUndefined()
  expect(problem({ image: 'p', marks: onImage })).toBeUndefined()
  expect(problem({ image: 'p', marks: onImage }, { ...item, images: [], states: [{ id: 's', name: 'ON', description: '', images: [picture('p')] }] })).toBeUndefined()
  expect(problem({ image: 'q', marks: onImage })).toBe('other')
  expect(problem({ image: 'p', marks: onImage }, { ...item, images: [picture('q')] })).toBe('removed')

  const region = { region: 'r', marks: onRegion }
  expect(problem(region)).toBeUndefined()
  expect(problem({ image: 'p', marks: onRegion })).toBe('other')
  expect(problem(region, { ...item, closeUps: [] })).toBe('removed')
  expect(problem(region, { ...item, closeUps: [closeUp({}, 'replaced.png')] })).toBe('replaced')
  expect(problem(region, { ...item, closeUps: [closeUp({ x: 0.41 })] })).toBeUndefined()
  expect(problem(region, { ...item, closeUps: [closeUp({ x: 0.8 })] })).toBe('outside')
  expect(problem(region, { ...item, closeUps: undefined })).toBe('unreadable')

  expect(marksLost(mention(region), { ...item, closeUps: [] })).toBe(true)
  expect(marksLost(mention({ marks: onImage }), item)).toBe(false)
  // The deleted item itself is reported instead.
  expect(marksProblem(mention(region), undefined)).toBeUndefined()
})

test('an automatic picture is compared with the one the marks were drawn on', () => {
  const state = (id: string, images: Picture[] = []) => ({ id, name: id, description: '', images })
  const problem = (extra: Partial<Reference>, item: Parameters<typeof marksProblem>[1]) => marksProblem(mention(extra), item)

  // Two states without pictures share the close-up.
  const shared = { images: [], states: [state('ON'), state('OFF')], closeUps: [closeUp()] }
  for (const extra of [{}, { stateId: 'ON' }, { stateId: 'OFF' }, { state: 'off' }]) expect(problem({ ...extra, marks: onRegion }, shared)).toBeUndefined()
  expect(problem({ marks: onRegion }, { ...shared, closeUps: [closeUp({ id: 'first' }), closeUp()] })).toBe('other')
  expect(problem({ marks: onRegion }, { ...shared, images: [picture('p')] })).toBe('other')
  expect(problem({ stateId: 'ON', marks: onRegion }, { ...shared, states: [state('ON', [picture('on')])] })).toBe('other')

  const images = { images: [picture('p'), picture('q')], states: [state('ON', [picture('on')]), state('OFF')], closeUps: [closeUp()] }
  expect(problem({ marks: onImage }, images)).toBeUndefined()
  expect(problem({ stateId: 'OFF', marks: onImage }, images)).toBeUndefined()
  expect(problem({ stateId: 'ON', marks: onImage }, images)).toBe('other')
  expect(problem({ marks: onImage }, { ...images, picture: { image: 'q' } })).toBe('other')

  // Every other protection also applies to an automatic picture.
  expect(problem({ marks: onImage }, { ...images, images: [picture('q')] })).toBe('removed')
  expect(problem({ marks: onRegion }, { ...shared, closeUps: [] })).toBe('removed')
  expect(problem({ marks: onRegion }, { ...shared, closeUps: [closeUp({}, 'replaced.png')] })).toBe('replaced')
  expect(problem({ marks: onRegion }, { ...shared, closeUps: [closeUp({ x: 0.8 })] })).toBe('outside')
  expect(problem({ marks: onRegion }, { ...shared, closeUps: undefined })).toBe('unreadable')
})

test('descriptions keep mentions with their marks, and their length is limited', () => {
  const blocks = [{ paragraph: [{ text: 'See ' }, { reference: mention({ region: 'r', marks: onRegion }) }] }, { paragraph: [] }, { paragraph: [{ text: 'Then wait' }] }]
  expect(blocksFromDoc(blocksToDoc(blocks, ({ label }) => ({ label, missing: false })))).toEqual(blocks)
  expect(blocksText(blocks)).toBe('See Display\n\nThen wait')
  const actions = [{ id: 'a', description: blocks }, { id: 'b', description: [] }] as unknown as Action[]
  expect(actionsMentioning(actions, ({ id }) => id === 'e').map(({ id }) => id)).toEqual(['a'])

  const accepts = (...lengths: number[]) => personalDetailsSchema.safeParse({ version: '', alias: '', description: lengths.map((length) => ({ paragraph: [{ text: 'x'.repeat(length) }] })) }).success
  expect(accepts(2500, 2500)).toBe(true)
  expect(accepts(2500, 2501)).toBe(false)
})
