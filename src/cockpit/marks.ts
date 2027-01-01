import { mentionPicture, type PictureSource } from '../procedures/document.ts'
import type { Annotation, Reference } from '../shared/procedures.ts'
import { sameCrop } from './panels.ts'
import { allPictures, chosenPicture, closeUpArea, type CloseUp, type PictureChoice, type Shown } from './pictures.ts'

/** Drawings that belong to one mention, tied to the picture they were drawn on. */
export type Marks = NonNullable<Reference['marks']>
type Area = { x: number; y: number; width: number; height: number }

export function targetOf(shown: Shown): Marks['target'] {
  if ('image' in shown) return { image: shown.image.id }
  const { region, view } = shown.closeUp
  return { region: region.id, file: view.image, ...(view.crop && { crop: view.crop }) }
}

/** Whether a view still shows what it showed when the marks were drawn: the same file and the same part of it. */
const showsSame = (view: CloseUp['view'], target: Extract<Marks['target'], { region: string }>) => view.image === target.file && sameCrop(view.crop, target.crop)

export const choiceOf = (target: Marks['target']): PictureChoice => ('image' in target ? { image: target.image } : { region: target.region })

/** The marks to draw over a picture. Nothing, unless it is exactly the picture they were drawn on. */
export function marksOn(shown: Shown, marks?: Marks): Annotation[] {
  if (!marks) return []
  const { target, annotations } = marks
  const same = 'image' in target
    ? 'image' in shown && shown.image.id === target.image
    : 'closeUp' in shown && shown.closeUp.region.id === target.region && showsSame(shown.closeUp.view, target)
  return same ? annotations : []
}

const clamp = (value: number) => Math.min(1, Math.max(0, value))
const convert = (annotation: Annotation, x: (value: number) => number, y: (value: number) => number): Annotation =>
  ({ ...annotation, x1: x(annotation.x1), y1: y(annotation.y1), x2: x(annotation.x2), y2: y(annotation.y2) })

/** From fractions of a whole picture to fractions of a part of it. Marks beside the part get values outside 0 to 1. */
export const intoArea = (annotation: Annotation, area: Area) =>
  convert(annotation, (value) => (value - area.x) / area.width, (value) => (value - area.y) / area.height)
/** From fractions of a part of a picture to fractions of the whole. */
export const fromArea = (annotation: Annotation, area: Area) =>
  convert(annotation, (value) => clamp(area.x + value * area.width), (value) => clamp(area.y + value * area.height))

/**
 * Why marks need attention: their picture was `removed`, the screenshot behind a close-up was `replaced`, the mention
 * now shows an `other` picture, some lie `outside` a region that was moved, or the views are `unreadable`.
 */
export type MarksProblem = 'removed' | 'replaced' | 'other' | 'outside' | 'unreadable'

export function marksProblem(reference: Reference, item?: PictureSource): MarksProblem | undefined {
  const { marks } = reference
  if (!marks || !item) return undefined
  const { target } = marks
  // Without a chosen picture, it is the automatic one that the marks must belong to.
  const automatic = chosenPicture(reference) ? undefined : mentionPicture(reference, item)
  const choice = chosenPicture(reference) ?? (automatic && choiceOf(targetOf(automatic)))
  if ('image' in target) {
    if (!allPictures(item).some(({ id }) => id === target.image)) return 'removed'
    return choice && 'image' in choice && choice.image === target.image ? undefined : 'other'
  }
  if (!item.closeUps) return 'unreadable'
  const closeUp = item.closeUps.find(({ region }) => region.id === target.region)
  if (!closeUp) return 'removed'
  if (!showsSame(closeUp.view, target)) return 'replaced'
  if (!choice || !('region' in choice) || choice.region !== target.region) return 'other'
  const area = closeUpArea(closeUp.region, closeUp.view)
  const inside = (value: number) => value > -1e-6 && value < 1 + 1e-6
  return marks.annotations.map((mark) => intoArea(mark, area)).every(({ x1, y1, x2, y2 }) => [x1, y1, x2, y2].every(inside)) ? undefined : 'outside'
}

/** Marks that can no longer be shown at all. */
export const marksLost = (reference: Reference, item?: Parameters<typeof marksProblem>[1]) => ['removed', 'replaced'].includes(marksProblem(reference, item) ?? '')

export const marksMessages: Record<MarksProblem, string> = {
  removed: 'The picture with the annotations for this mention was removed, so they are not shown.',
  replaced: 'The cockpit picture was replaced after the annotations for this mention were drawn, so they are not shown.',
  other: 'The annotations for this mention are on another picture.',
  outside: 'The region was changed, so some annotations for this mention lie outside the close-up.',
  unreadable: 'The virtual cockpit could not be read, so the annotations for this mention are not shown.',
}
