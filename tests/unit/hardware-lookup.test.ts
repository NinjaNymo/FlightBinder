import { expect, test } from 'vitest'
import { stackLabels } from '../../src/hardware/label-layout.ts'
import { assignmentsByControl, highlightsFor, inputsOfMarker, locate, parseInputText } from '../../src/hardware/resolve.ts'
import { clearAction, hideAll, isVisible, setAction, setCategory, showAll, UNCATEGORIZED } from '../../src/hardware/visibility.ts'
import type { Action, Bindings, Combo } from '../../src/shared/dcs.ts'
import type { HardwareDevice } from '../../src/shared/hardware.ts'

const action = (id: string, bindings: (Combo & { device: string })[], categories: string[] = []) =>
  ({ id, name: id, alias: '', description: '', categories, bindings, removed: [] }) as unknown as Action
const data = {
  devices: [{ id: 'kb', dcsName: 'Keyboard' }, { id: 'st', dcsName: 'Example Stick' }],
  categories: [],
  actions: [
    action('plain', [{ device: 'kb', key: '7' }]),
    action('ctrl', [{ device: 'kb', key: '7', modifiers: ['LCtrl'] }]),
    action('both', [{ device: 'st', key: 'JOY_BTN1' }, { device: 'st', key: 'JOY_BTN2' }, { device: 'kb', key: '7', modifiers: ['LCtrl'] }]),
    action('shifted', [{ device: 'st', key: 'JOY_BTN1', modifiers: ['Example Shift'] }]),
    action('lost', [{ device: 'st', key: 'JOY_BTN30' }]),
  ],
} as unknown as Bindings
const device = (id: string, dcsDevice: string, inputs: [string, Combo?][]): HardwareDevice => ({
  id, name: id, dcsDevice, version: '', views: [],
  controls: inputs.map(([name, combo]) => ({ id: `${name}-control`, name, inputs: [{ id: name, name: '', ...(combo && { combo }) }] })),
})
const pad = device('pad', 'Keyboard', [['macro', { key: '7', modifiers: ['LCtrl'] }], ['seven', { key: '7' }], ['ctrlKey', { key: 'LCtrl' }], ['empty']])
const stick = device('stick', 'Example Stick', [['trigger', { key: 'JOY_BTN1' }], ['side', { key: 'JOY_BTN2' }]])
const find = (id: string) => data.actions.find((item) => item.id === id)!
const names = (id: string) => find(id).bindings.flatMap((binding) => locate(binding, data, [pad, stick]).map(({ input }) => input.id))

test('a macropad key sends one combination, while a plain key needs its modifier held', () => {
  const found = assignmentsByControl(pad, data)
  expect(found.get('macro-control')!.map((item) => item.action.id)).toEqual(['ctrl', 'both'])
  expect(found.get('macro-control')!.every((item) => !item.heldModifiers.length)).toBe(true)
  expect(found.get('seven-control')!.map((item) => [item.action.id, item.heldModifiers])).toEqual([['plain', []], ['ctrl', ['LCtrl']], ['both', ['LCtrl']]])
  expect(found.get('empty-control')).toEqual([])
})

test('an action highlights every control on every device, and separately what to hold', () => {
  const { main, held } = highlightsFor(find('both'), data, [pad, stick])
  expect([...main].sort()).toEqual(['macro', 'seven', 'side', 'trigger'])
  expect([...held]).toEqual(['ctrlKey'])
  expect(names('lost')).toEqual([])
  expect(assignmentsByControl(stick, data).get('trigger-control')!.map((item) => item.heldModifiers)).toEqual([[], ['Example Shift']])
})

test('the same button number on another device is not confused', () => {
  const other = device('other', 'Example Throttle', [['wrong', { key: 'JOY_BTN1' }]])
  expect(locate({ device: 'st', key: 'JOY_BTN1' }, data, [other])).toEqual([])
  expect([...assignmentsByControl(other, data).values()].flat()).toEqual([])
})

test('an area stands for the directions that have no area of their own', () => {
  const area = { x: 0, y: 0, width: 0.1, height: 0.1 }
  const controls = [{ id: 'hat', name: 'Hat', inputs: [{ id: 'up', name: 'Up' }, { id: 'down', name: 'Down' }] }]
  const whole = { id: '1', control: 'hat', ...area }
  const up = { id: '2', control: 'hat', input: 'up', ...area }
  const view = { id: 'v', name: 'Front', width: 1, height: 1, markers: [whole, up] }
  expect(inputsOfMarker(whole, view, controls).map(({ id }) => id)).toEqual(['down'])
  expect(inputsOfMarker(up, view, controls).map(({ id }) => id)).toEqual(['up'])
  expect(inputsOfMarker(whole, { ...view, markers: [whole] }, controls)).toHaveLength(2)
})

test('label choices: any shown category shows an action, and its own choice wins', () => {
  const shared = { id: 'shared', categories: ['a', 'b'] }
  const loose = { id: 'loose', categories: [] }
  expect(isVisible(showAll, shared)).toBe(true)
  expect(isVisible(hideAll, loose)).toBe(false)
  expect(isVisible(setCategory(showAll, 'a', false), shared)).toBe(true)
  const onlyB = setCategory(hideAll, 'b', true)
  expect(isVisible(onlyB, shared)).toBe(true)
  const hidden = setAction(onlyB, 'shared', false)
  expect(isVisible(setCategory(hidden, 'a', true), shared)).toBe(false)
  expect(isVisible(clearAction(hidden, 'shared'), shared)).toBe(true)
  expect(isVisible(setCategory(hideAll, UNCATEGORIZED, true), loose)).toBe(true)
})

test('labels never overlap and stay inside the area', () => {
  const boxes = [0, 5, 8, 95, 100].map((center, index) => ({ id: String(index), center, height: 20 }))
  const { tops, height } = stackLabels(boxes, 200)
  const sorted = [...tops.values()].sort((a, b) => a - b)
  expect(sorted[0]).toBeGreaterThanOrEqual(0)
  expect(sorted.at(-1)! + 20).toBeLessThanOrEqual(height)
  sorted.slice(1).forEach((top, index) => expect(top - sorted[index]!).toBeGreaterThanOrEqual(26))
  expect(stackLabels(boxes, 10).height).toBe(124)
})

test('reads typed inputs', () => {
  expect(parseInputText('12', true)).toEqual({ key: 'JOY_BTN12' })
  expect(parseInputText('7', false)).toEqual({ key: '7' })
  expect(parseInputText('joy_btn3', true)).toEqual({ key: 'JOY_BTN3' })
  expect(parseInputText('LCtrl + LShift + 7', false)).toEqual({ key: '7', modifiers: ['LCtrl', 'LShift'] })
  expect(parseInputText('  ', true)).toBeUndefined()
})
