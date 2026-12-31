import { expect, test } from 'vitest'
import { chosenPicture, clearLostDefaults, closeUpArea, closeUpsOf, firstPicture, stateOf, type State } from '../../src/cockpit/pictures.ts'
import { emptyStep, expectedState, lostParts, resolveReference, usesOfState } from '../../src/procedures/document.ts'
import type { CockpitView } from '../../src/shared/cockpit-views.ts'
import type { CockpitEntry, Content, Picture, Reference, SavedProcedure } from '../../src/shared/procedures.ts'
import { lineFromDoc, lineToDoc, mentionAttributes } from '../../src/web/lib/rich-text.ts'

const picture = (id: string, extra: Partial<Picture> = {}): Picture => ({ id, width: 300, height: 200, caption: '', annotations: [], ...extra })
const state = (id: string, name: string, extra: Partial<State> = {}): State => ({ id, name, description: '', images: [], ...extra })
const entry = (extra: Partial<CockpitEntry> = {}): CockpitEntry => ({ name: 'Switch', kind: 'control', location: '', description: '', images: [], actions: [], states: [], ...extra })
const area = { shape: 'rectangle' as const, x: 0.4, y: 0.4, width: 0.1, height: 0.1 }
const views: CockpitView[] = [
  { id: 'v1', name: 'Front', image: 'a.png', width: 1000, height: 500, regions: [{ id: 'r1', entry: 'e1', ...area }, { id: 'r2', entry: 'e2', ...area }] },
  { id: 'v2', name: 'Side', image: 'b.png', width: 1000, height: 500, regions: [{ id: 'r3', entry: 'e1', ...area }, { id: 'r4', ...area }] },
]
const closeUps = closeUpsOf('e1', views)
const idOf = (...args: Parameters<typeof firstPicture>) => {
  const shown = firstPicture(...args)
  return shown && ('image' in shown ? shown.image.id : shown.closeUp.region.id)
}

test('finds the close-ups of an entry in the order of the views', () => {
  expect(closeUps.map(({ view, region }) => [view.name, region.id])).toEqual([['Front', 'r1'], ['Side', 'r3']])
  expect(closeUpsOf('other', views)).toEqual([])
})

test('shows the most specific picture first, and needs none', () => {
  const on = state('on', 'ON', { images: [picture('on1'), picture('on2')] })
  const off = state('off', 'OFF')
  const full = entry({ images: [picture('a'), picture('b')], states: [on, off] })
  expect(idOf(full, closeUps)).toBe('a')
  expect(idOf({ ...full, picture: { image: 'b' } }, closeUps)).toBe('b')
  expect(idOf({ ...full, picture: { region: 'r3' } }, closeUps)).toBe('r3')
  expect(idOf(full, closeUps, on)).toBe('on1')
  expect(idOf(full, closeUps, { ...on, picture: { image: 'on2' } })).toBe('on2')
  expect(idOf(full, closeUps, on, { image: 'b' })).toBe('b')
  // A state without a picture of its own shows what the entry shows.
  expect(idOf(full, closeUps, off)).toBe('a')
  expect(idOf({ ...full, images: [picture('a'), picture('b', { state: 'off' })] }, closeUps, off)).toBe('b')
  // Removed choices fall back instead of leaving a gap.
  expect(idOf({ ...full, picture: { region: 'gone' } }, closeUps, undefined, { image: 'gone' })).toBe('a')
  expect(idOf(entry(), closeUps)).toBe('r1')
  expect(idOf(entry(), [])).toBeUndefined()
})

test('a named state never shows a picture of another state unless it was chosen', () => {
  const on = state('on', 'ON', { images: [picture('on1')] })
  const off = state('off', 'OFF')
  const tagged = picture('tagged', { state: 'ON' })
  const neutral = picture('neutral')
  const legacy = entry({ images: [tagged, neutral], states: [on, off] })
  expect(idOf(legacy, closeUps, off)).toBe('neutral')
  expect(idOf({ ...legacy, images: [tagged] }, closeUps, off)).toBe('r1')
  expect(idOf({ ...legacy, images: [tagged] }, [], off)).toBeUndefined()

  // A default that shows another state is skipped, and any other default is kept.
  for (const image of ['on1', 'tagged']) {
    expect(idOf({ ...legacy, picture: { image } }, closeUps, off)).toBe('neutral')
    expect(idOf({ ...legacy, images: [tagged], picture: { image } }, [], off)).toBeUndefined()
    expect(idOf({ ...legacy, picture: { image } }, closeUps)).toBe(image)
  }
  expect(idOf({ ...legacy, images: [picture('first'), neutral], picture: { image: 'neutral' } }, closeUps, off)).toBe('neutral')
  expect(idOf({ ...legacy, picture: { region: 'r3' } }, closeUps, off)).toBe('r3')

  // Explicit choices win, and a picture tagged with the state itself still matches.
  expect(idOf(legacy, closeUps, { ...off, picture: { image: 'tagged' } })).toBe('tagged')
  expect(idOf(legacy, closeUps, off, { image: 'on1' })).toBe('on1')
  expect(idOf(legacy, closeUps, { ...on, images: [] })).toBe('tagged')
  // General, which free text without a matching state also uses, is unchanged.
  expect(idOf(legacy, closeUps)).toBe('tagged')
})

test('a close-up shows some surroundings and stays inside the picture', () => {
  const inside = closeUpArea(area, { width: 1000, height: 500 })
  expect(inside.x).toBeCloseTo(0.365)
  expect(inside.y).toBeCloseTo(0.33)
  expect(inside.width).toBeCloseTo(0.17)
  expect(inside.height).toBeCloseTo(0.24)
  const corner = closeUpArea({ x: 0.9, y: 0, width: 0.1, height: 1 }, { width: 1000, height: 500 })
  expect(corner.y).toBe(0)
  expect(corner.height).toBe(1)
  expect(corner.x + corner.width).toBeCloseTo(1)
})

test('removing a picture clears it as a default, but a region is kept to be reported', () => {
  const draft = entry({ picture: { image: 'on1' }, states: [state('on', 'ON', { picture: { image: 'a' } }), state('off', 'OFF', { picture: { region: 'gone' } })] })
  const cleared = clearLostDefaults(draft)
  expect(cleared.picture).toBeUndefined()
  expect(cleared.states.map((item) => item.picture)).toEqual([undefined, { region: 'gone' }])
  const valid = entry({ images: [picture('a')], picture: { image: 'a' } })
  expect(clearLostDefaults(valid)).toEqual(valid)
})

test('a mention follows a renamed state and reports removed states, pictures and regions', () => {
  const on = state('on', 'Fully on', { images: [picture('on1')] })
  const content = { cockpit: [{ id: 'e1', version: '', ...entry({ images: [picture('a')], states: [on] }) }], actionImages: [], cockpitViews: { version: '', views } } as unknown as Content
  const mention = (extra: Partial<Reference>): Reference => ({ kind: 'cockpit', id: 'e1', label: 'Switch', ...extra })
  const target = resolveReference(mention({}), [], content)
  const lost = (extra: Partial<Reference>, from = target) => { const parts = lostParts(mention(extra), from); return [parts.state, parts.picture] }

  expect(expectedState({ state: 'ON', stateId: 'on' }, target)).toBe('Fully on')
  expect(expectedState({ state: 'ON', stateId: 'gone' }, target)).toBe('ON')
  expect(expectedState({ state: '3000 RPM' }, target)).toBe('3000 RPM')
  expect(stateOf([on], { state: 'fully ON' })).toBe(on)
  expect(stateOf([on], { state: 'Fully on', stateId: 'gone' })).toBeUndefined()

  expect(lost({ state: 'anything' })).toEqual([false, false])
  expect(lost({ stateId: 'on', image: 'on1' })).toEqual([false, false])
  expect(lost({ stateId: 'gone', image: 'gone' })).toEqual([true, true])
  expect(lost({ region: 'r3' })).toEqual([false, false])
  // A region that now shows another entry no longer fits.
  expect(lost({ region: 'r2' })).toEqual([false, true])
  // Views that cannot be read are not treated as removed.
  expect(lost({ region: 'r3' }, resolveReference(mention({}), [], { ...content, cockpitViews: undefined }))).toEqual([false, false])

  const reference = mention({ state: 'ON', stateId: 'on', region: 'r3' })
  const resolve = (item: Reference) => ({ label: 'Switch', missing: false, lost: false, state: expectedState(item, target) })
  expect(chosenPicture(reference)).toEqual({ region: 'r3' })
  expect(mentionAttributes(reference, resolve)).toEqual({ reference: { ...reference, state: 'Fully on' }, label: 'Switch', missing: false, lost: false })
  expect(lineFromDoc(lineToDoc([{ reference }], resolve))).toEqual([{ reference: { ...reference, state: 'Fully on' } }])

  const procedure = { id: 'p', version: '', name: 'P', sections: [{ id: 's', name: '', steps: [{ ...emptyStep('a'), instruction: [{ reference }] }] }] } as unknown as SavedProcedure
  expect(usesOfState('on', [procedure])).toEqual([procedure])
  expect(usesOfState('off', [procedure])).toEqual([])
})
