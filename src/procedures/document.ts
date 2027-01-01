import { allPictures, chosenPicture, closeUpsOf, findPicture, firstPicture, stateOf, type CloseUp, type PictureChoice, type Shown, type State } from '../cockpit/pictures.ts'
import type { Action } from '../shared/dcs.ts'
import type { Block, Content, Line, Picture, Procedure, Reference, Section, Step, StepType } from '../shared/procedures.ts'

/** Symbols and words distinguish the types without relying on colour. */
export const stepTypes: Record<StepType, { label: string; symbol: string }> = {
  instruction: { label: 'Instruction', symbol: '▸' },
  verification: { label: 'Check', symbol: '✓' },
  information: { label: 'Information', symbol: 'i' },
  warning: { label: 'Warning', symbol: '!' },
  conditional: { label: 'If', symbol: '?' },
}

export const emptyStep = (id: string): Step =>
  ({ id, type: 'instruction', learningOnly: false, instruction: [], details: [], images: [] })

export const stepsOf = (procedure: Pick<Procedure, 'sections'>) => procedure.sections.flatMap(({ steps }) => steps)

export const updateStep = (procedure: Procedure, id: string, change: (step: Step) => Step): Procedure => ({
  ...procedure,
  sections: procedure.sections.map((section) =>
    section.steps.some((step) => step.id === id) ? { ...section, steps: section.steps.map((step) => (step.id === id ? change(step) : step)) } : section),
})

export const updateSection = (procedure: Procedure, id: string, change: (section: Section) => Section): Procedure =>
  ({ ...procedure, sections: procedure.sections.map((section) => (section.id === id ? change(section) : section)) })

/** Inserts a step after another one, or at the end of a section. */
export function insertStep(procedure: Procedure, sectionId: string, step: Step, after?: string): Procedure {
  return updateSection(procedure, sectionId, (section) => {
    const steps = [...section.steps]
    const index = steps.findIndex(({ id }) => id === after)
    steps.splice(index < 0 ? steps.length : index + 1, 0, step)
    return { ...section, steps }
  })
}

export const removeStep = (procedure: Procedure, id: string): Procedure =>
  ({ ...procedure, sections: procedure.sections.map((section) => ({ ...section, steps: section.steps.filter((step) => step.id !== id) })) })

/** Moves a step before another one, or to the end of a section. */
export function moveStep(procedure: Procedure, id: string, sectionId: string, before?: string): Procedure {
  const step = stepsOf(procedure).find((item) => item.id === id)
  if (!step || before === id) return procedure
  return updateSection(removeStep(procedure, id), sectionId, (section) => {
    const steps = [...section.steps]
    const index = steps.findIndex((item) => item.id === before)
    steps.splice(index < 0 ? steps.length : index, 0, step)
    return { ...section, steps }
  })
}

/** Moves a step one place, crossing into the neighbouring section at an edge. */
export function shiftStep(procedure: Procedure, id: string, by: -1 | 1): Procedure {
  const at = procedure.sections.findIndex(({ steps }) => steps.some((step) => step.id === id))
  if (at < 0) return procedure
  const section = procedure.sections[at]!
  const index = section.steps.findIndex((step) => step.id === id)
  const target = index + by
  if (target >= 0 && target < section.steps.length) {
    return moveStep(procedure, id, section.id, section.steps[by < 0 ? target : target + 1]?.id)
  }
  const neighbour = procedure.sections[at + by]
  return neighbour ? moveStep(procedure, id, neighbour.id, by > 0 ? neighbour.steps[0]?.id : undefined) : procedure
}

export function shiftSection(procedure: Procedure, id: string, by: -1 | 1): Procedure {
  const index = procedure.sections.findIndex((section) => section.id === id)
  const sections = [...procedure.sections]
  if (index < 0 || !sections[index + by]) return procedure
  sections.splice(index + by, 0, ...sections.splice(index, 1))
  return { ...procedure, sections }
}

/** Removes a section heading. Its steps join the section above, or the one below. */
export function removeSection(procedure: Procedure, id: string): Procedure {
  const index = procedure.sections.findIndex((section) => section.id === id)
  const removed = procedure.sections[index]
  if (!removed || procedure.sections.length < 2) return procedure
  const sections = procedure.sections.filter((section) => section.id !== id)
  const target = Math.max(0, index - 1)
  const { steps } = sections[target]!
  sections[target] = { ...sections[target]!, steps: index > 0 ? [...steps, ...removed.steps] : [...removed.steps, ...steps] }
  return { ...procedure, sections }
}

export const linesOf = (blocks: Block[]): Line[] => blocks.flatMap((block) => ('paragraph' in block ? [block.paragraph] : block.items))
const referencesInLine = (line: Line) => line.flatMap((item) => ('reference' in item ? [item.reference] : []))
/** Every mention in a step, first in the instruction and then in the details. */
export const referencesIn = (step: Step): Reference[] => [step.instruction, ...linesOf(step.details)].flatMap(referencesInLine)

export const lineText = (line: Line) => line.map((item) => ('reference' in item ? item.reference.label : item.text)).join('')
export const blocksText = (blocks: Block[]) => linesOf(blocks).map(lineText).join('\n')

/** The actions whose description holds a matching mention. */
export const actionsMentioning = (actions: Action[], matches: (reference: Reference) => boolean) =>
  actions.filter(({ description }) => linesOf(description).flatMap(referencesInLine).some(matches))

export type Target = {
  name: string
  fullName?: string
  /** Says what it is, where that is not clear. Absent for cockpit entries. */
  type?: string
  images: Picture[]
  states: State[]
  /** The default picture of a cockpit entry. */
  picture?: PictureChoice
  /** Absent if the virtual cockpit could not be read. */
  closeUps?: CloseUp[]
}

/** The item a mention points to, or undefined if it is no longer available. */
export function resolveReference(reference: Pick<Reference, 'kind' | 'id'>, actions: Action[], content: Pick<Content, 'cockpit' | 'actionImages' | 'cockpitViews'>): Target | undefined {
  if (reference.kind === 'cockpit') {
    const entry = content.cockpit.find(({ id }) => id === reference.id)
    return entry && {
      name: entry.name,
      images: entry.images,
      states: entry.states,
      picture: entry.picture,
      closeUps: content.cockpitViews && closeUpsOf(entry.id, content.cockpitViews.views),
    }
  }
  const action = actions.find(({ id }) => id === reference.id)
  return action && {
    name: action.name.trim(),
    ...(action.alias && { fullName: action.name.trim(), name: action.alias }),
    type: 'DCS action',
    images: content.actionImages.find((item) => item.action === action.id)?.images ?? [],
    states: [],
  }
}

/** The state a mention asks for, under its current name. */
export const expectedState = ({ state, stateId }: Pick<Reference, 'state' | 'stateId'>, target?: Target) =>
  (stateId && target?.states.find(({ id }) => id === stateId)?.name) || state

/** Whether a mention shows its picture with the text. */
export const showsPicture = ({ kind, showPicture }: Reference) => kind === 'cockpit' && !!showPicture

export type PictureSource = Pick<Target, 'images' | 'states' | 'picture' | 'closeUps'>

/** The chosen or automatic picture of a mentioned cockpit entry. Nothing if the chosen one is not available. */
export function mentionPicture(reference: Reference, target?: PictureSource): Shown | undefined {
  if (!target || reference.kind !== 'cockpit') return undefined
  const choice = chosenPicture(reference)
  const closeUps = target.closeUps ?? []
  return choice ? findPicture(choice, allPictures(target), closeUps) : firstPicture(target, closeUps, stateOf(target.states, reference))
}

/** Which choices of a mention were removed from the item it points to. */
export function lostParts(reference: Reference, target?: Target): { state: boolean; picture: boolean } {
  if (!target) return { state: false, picture: false }
  const choice = chosenPicture(reference)
  // If the views could not be read, the region may still exist.
  const known = choice && ('image' in choice || !!target.closeUps)
  return {
    state: !!reference.stateId && !target.states.some(({ id }) => id === reference.stateId),
    picture: !!known && !findPicture(choice, allPictures(target), target.closeUps ?? []),
  }
}

/** The procedures that ask for a named state. */
export const usesOfState = (id: string, procedures: Content['procedures']) =>
  procedures.filter((procedure) => stepsOf(procedure).some((step) => referencesIn(step).some(({ stateId }) => stateId === id)))

/** The steps that mention an item, by procedure. */
export function usesOf(kind: Reference['kind'], id: string, procedures: Content['procedures']) {
  return procedures.flatMap((procedure) => {
    const steps = stepsOf(procedure).filter((step) => referencesIn(step).some((item) => item.kind === kind && item.id === id))
    return steps.length ? [{ procedure, steps }] : []
  })
}
