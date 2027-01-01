import { expect, test } from 'vitest'
import { annotationAt, moveAnnotation } from '../../src/cockpit/annotations.ts'
import { mentionPicture, type Target } from '../../src/procedures/document.ts'
import type { Region } from '../../src/shared/cockpit-views.ts'
import { annotationSchema, lineSchema } from '../../src/shared/text.ts'
import type { Annotation, Picture, Reference } from '../../src/shared/procedures.ts'
import { lineFromDoc, lineToDoc } from '../../src/web/lib/rich-text.ts'

const drawing = (type: Annotation['type'], x1: number, y1: number, x2: number, y2: number): Annotation => ({ type, x1, y1, x2, y2, color: '#ff5a4f', ...(type === 'text' && { text: 'Here' }) })
const numbers = ({ x1, y1, x2, y2 }: Annotation) => [x1, y1, x2, y2].map((value) => Number(value.toFixed(6)))

test('moving keeps the shape, size and direction, and stops at the edge', () => {
  for (const type of ['arrow', 'rectangle', 'circle'] as const) {
    const item = drawing(type, 0.6, 0.2, 0.4, 0.5)
    expect(numbers(moveAnnotation(item, 0.1, -0.1))).toEqual([0.7, 0.1, 0.5, 0.4])
    expect(numbers(moveAnnotation(item, 5, 5))).toEqual([1, 0.7, 0.8, 1])
    expect(numbers(moveAnnotation(item, -5, -5))).toEqual([0.2, 0, 0, 0.3])
    expect(moveAnnotation(item, 0.1, 0)).toMatchObject({ type, color: item.color })
    // Rounding never makes a position that cannot be saved.
    expect(annotationSchema.safeParse(moveAnnotation(drawing(type, 0.1, 0.1, 0.3, 0.7), 0.7, 0.3)).success).toBe(true)
  }
})

test('a text stays inside with its whole width, and one that is too wide never jumps', () => {
  const item = drawing('text', 0.5, 0.5, 0.5, 0.5)
  const box = { x: 0.5, y: 0.5, width: 0.2, height: 0.1 }
  expect(numbers(moveAnnotation(item, 1, 1, box))).toEqual([0.8, 0.9, 0.8, 0.9])
  expect(numbers(moveAnnotation(item, 0.1, 0, { ...box, width: 0.9 }))).toEqual([0.5, 0.5, 0.5, 0.5])
  expect(numbers(moveAnnotation(item, -0.1, 0, { ...box, width: 0.9 }))).toEqual([0.4, 0.5, 0.4, 0.5])
})

test('a drawing that begins outside a close-up can only move inwards', () => {
  const item = drawing('arrow', -0.2, 0.5, 0.3, 0.5)
  expect(numbers(moveAnnotation(item, -0.1, 0))).toEqual([-0.2, 0.5, 0.3, 0.5])
  expect(numbers(moveAnnotation(item, 0.3, 0))).toEqual([0.1, 0.5, 0.6, 0.5])
})

test('finds the drawing at a point: lines and text first, then the smallest shape around it', () => {
  const size = { width: 1000, height: 500 }
  const items = [drawing('rectangle', 0.1, 0.1, 0.9, 0.9), drawing('circle', 0.3, 0.3, 0.6, 0.7), drawing('arrow', 0.2, 0.2, 0.25, 0.8), drawing('text', 0.7, 0.4, 0.7, 0.4)]
  const at = (x: number, y: number) => annotationAt(items, { x, y }, size, 8, (index) => (index === 3 ? { x: 0.7, y: 0.4, width: 0.1, height: 0.1 } : undefined))
  expect(at(0.1, 0.5)).toBe(0)
  expect(at(0.15, 0.5)).toBe(0)
  expect(at(0.45, 0.5)).toBe(1)
  expect(at(0.3, 0.5)).toBe(1)
  expect(at(0.225, 0.5)).toBe(2)
  expect(at(0.75, 0.45)).toBe(3)
  expect(at(0.02, 0.02)).toBeUndefined()
  expect(annotationAt([], { x: 0.5, y: 0.5 }, size, 8, () => undefined)).toBeUndefined()
})

const picture = (id: string): Picture => ({ id, width: 300, height: 200, caption: '', annotations: [] })
const mention = (extra: Partial<Reference> = {}): Reference => ({ kind: 'cockpit', id: 'e', label: 'Display', showPicture: true, ...extra })

test('a mention keeps its choice to show the picture, and older mentions have none', () => {
  const line = [{ text: 'Set ' }, { reference: mention({ state: 'ON' }) }]
  expect(lineSchema.parse(line)).toEqual(line)
  expect(lineFromDoc(lineToDoc(line, ({ label }) => ({ label, missing: false })))).toEqual(line)
  expect(lineSchema.parse([{ reference: { kind: 'cockpit', id: 'e', label: 'Display' } }])[0]).not.toHaveProperty('reference.showPicture')
})

test('the picture of a mention follows its choice and state, and is never a wrong one', () => {
  const region: Region = { id: 'r', entry: 'e', shape: 'rectangle', x: 0.1, y: 0.1, width: 0.1, height: 0.1 }
  const closeUp = { view: { id: 'v', name: 'Inside', entry: 'panel', image: 'a.png', crop: { x: 0.2, y: 0.2, width: 0.4, height: 0.4 }, width: 400, height: 200, regions: [region] }, region }
  const target: Target = { name: 'Display', images: [picture('p')], states: [{ id: 's', name: 'ON', description: '', images: [picture('on')] }], closeUps: [closeUp] }
  expect(mentionPicture(mention(), target)).toEqual({ image: picture('p') })
  expect(mentionPicture(mention({ stateId: 's' }), target)).toEqual({ image: picture('on') })
  expect(mentionPicture(mention({ region: 'r' }), target)).toEqual({ closeUp })
  expect(mentionPicture(mention({ image: 'gone' }), target)).toBeUndefined()
  expect(mentionPicture(mention(), { ...target, images: [], states: [], closeUps: undefined })).toBeUndefined()
  expect(mentionPicture(mention(), undefined)).toBeUndefined()
  expect(mentionPicture(mention({ kind: 'action' }), target)).toBeUndefined()
})
