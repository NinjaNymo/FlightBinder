import type { Action } from '../shared/dcs.ts'

export const UNCATEGORIZED = 'none'

/** Which labels are shown. It never affects bindings, exports or the action list. */
export type Visibility = {
  /** Applies to categories without a choice of their own. */
  fallback: boolean
  categories: Record<string, boolean>
  /** Individual choices, which win over categories until cleared. */
  actions: Record<string, boolean>
}

export const showAll: Visibility = { fallback: true, categories: {}, actions: {} }
export const hideAll: Visibility = { fallback: false, categories: {}, actions: {} }

export const groupsOf = (action: Pick<Action, 'categories'>) => (action.categories.length ? action.categories : [UNCATEGORIZED])
export const categoryShown = (visibility: Visibility, category: string) => visibility.categories[category] ?? visibility.fallback

export const isVisible = (visibility: Visibility, action: Pick<Action, 'id' | 'categories'>) =>
  visibility.actions[action.id] ?? groupsOf(action).some((category) => categoryShown(visibility, category))

export const setCategory = (visibility: Visibility, category: string, shown: boolean): Visibility =>
  ({ ...visibility, categories: { ...visibility.categories, [category]: shown } })

export const setAction = (visibility: Visibility, action: string, shown: boolean): Visibility =>
  ({ ...visibility, actions: { ...visibility.actions, [action]: shown } })

export function clearAction(visibility: Visibility, action: string): Visibility {
  const { [action]: _, ...actions } = visibility.actions
  return { ...visibility, actions }
}
