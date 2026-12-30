import { expect, test } from 'vitest'
import {
  emptyStep, insertStep, lineText, moveStep, referencesIn, removeSection, removeStep, resolveReference, shiftSection, shiftStep, stepsOf, usesOf,
} from '../../src/procedures/document.ts'
import type { Action } from '../../src/shared/dcs.ts'
import type { Block, Line, Procedure, SavedProcedure } from '../../src/shared/procedures.ts'
import { blocksFromDoc, blocksToDoc, lineFromDoc, lineToDoc } from '../../src/web/lib/rich-text.ts'

const example = (): Procedure => ({
  name: 'Example',
  sections: [
    { id: 's1', name: 'First', steps: ['a', 'b', 'c'].map(emptyStep) },
    { id: 's2', name: 'Second', steps: ['d', 'e'].map(emptyStep) },
  ],
})
const order = (procedure: Procedure) => procedure.sections.map(({ steps }) => steps.map(({ id }) => id).join('')).join('|')

test('inserts, moves and removes steps, also between sections', () => {
  expect(order(insertStep(example(), 's1', emptyStep('x'), 'a'))).toBe('axbc|de')
  expect(order(insertStep(example(), 's2', emptyStep('x')))).toBe('abc|dex')
  expect(order(moveStep(example(), 'a', 's2', 'e'))).toBe('bc|dae')
  expect(order(moveStep(example(), 'e', 's1'))).toBe('abce|d')
  expect(order(moveStep(example(), 'b', 's1', 'b'))).toBe('abc|de')
  expect(order(moveStep(example(), 'a', 's1', 'c'))).toBe('bac|de')
  expect(order(removeStep(example(), 'b'))).toBe('ac|de')
})

test('shifts steps by one place, across section edges', () => {
  expect(order(shiftStep(example(), 'b', -1))).toBe('bac|de')
  expect(order(shiftStep(example(), 'b', 1))).toBe('acb|de')
  expect(order(shiftStep(example(), 'c', 1))).toBe('ab|cde')
  expect(order(shiftStep(example(), 'd', -1))).toBe('abcd|e')
  expect(order(shiftStep(example(), 'a', -1))).toBe('abc|de')
  expect(order(shiftStep(example(), 'e', 1))).toBe('abc|de')
})

test('moving a section moves its steps, and removing its heading keeps them', () => {
  expect(order(shiftSection(example(), 's2', -1))).toBe('de|abc')
  expect(order(removeSection(example(), 's2'))).toBe('abcde')
  expect(order(removeSection(example(), 's1'))).toBe('abcde')
  expect(stepsOf(removeSection({ ...example(), sections: [example().sections[0]!] }, 's1'))).toHaveLength(3)
})

const reference = { kind: 'action' as const, id: 'd1', label: 'Old name', state: 'ON' }
const line: Line = [{ text: 'Set ' }, { reference }, { text: ' now', bold: true }, { text: ' or later', italic: true }]
const resolve = () => ({ label: 'New name', missing: false })

test('converts text for the editor and back without loss', () => {
  const blocks: Block[] = [{ paragraph: line }, { paragraph: [] }, { list: 'numbered', items: [line, [{ text: 'x' }]] }, { list: 'bullet', items: [[{ text: 'y' }]] }]
  const keep = ({ label }: { label: string }) => ({ label, missing: false })
  expect(lineFromDoc(lineToDoc(line, keep))).toEqual(line)
  expect(blocksFromDoc(blocksToDoc(blocks, keep))).toEqual(blocks)
  expect(blocksFromDoc(blocksToDoc([], keep))).toEqual([])
  expect(lineFromDoc(lineToDoc([], keep))).toEqual([])
  // The last known name follows the item, while the link stays the same.
  expect(lineFromDoc(lineToDoc(line, resolve))[1]).toEqual({ reference: { ...reference, label: 'New name' } })
})

test('finds mentions, their targets and where an item is used', () => {
  const step = { ...emptyStep('a'), instruction: line, explanation: [{ list: 'bullet' as const, items: [[{ reference: { ...reference, id: 'd2' } }]] }] }
  expect(referencesIn(step).map(({ id }) => id)).toEqual(['d1', 'd2'])
  expect(lineText(line)).toBe('Set Old name now or later')
  const actions = [{ id: 'd1', name: 'Full name ', alias: 'Short' }] as Action[]
  const content = { cockpit: [], actionImages: [] }
  expect(resolveReference(reference, actions, content)).toMatchObject({ name: 'Short', fullName: 'Full name', type: 'DCS action' })
  expect(resolveReference({ kind: 'action', id: 'd9' }, actions, content)).toBeUndefined()
  const procedure = { id: 'p', version: '', name: 'P', sections: [{ id: 's', name: '', steps: [step, emptyStep('b')] }] } as unknown as SavedProcedure
  expect(usesOf('action', 'd2', [procedure]).map(({ steps }) => steps.map(({ id }) => id))).toEqual([['a']])
  expect(usesOf('cockpit', 'd2', [procedure])).toEqual([])
})
