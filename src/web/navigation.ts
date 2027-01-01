import { useEffect, useState } from 'react'

export const sections = ['procedures', 'actions', 'hardware', 'cockpit', 'settings'] as const
export type Section = (typeof sections)[number]
export type Route = { section: Section; aircraftId?: string; view?: (typeof views)[number]; actionId?: string; controlId?: string; editId?: string; procedureId?: string; stepId?: string; entryId?: string; cockpitViewId?: string; path?: string }
const views = ['axes', 'virtual', 'list'] as const

/** The address holds each tab's view, so a reloaded or discarded tab returns to it. */
export function parseRoute(hash: string): Route | undefined {
  const [section, query] = hash.replace(/^#\/?/, '').split('?')
  if (!sections.includes(section as Section)) return undefined
  const values = new URLSearchParams(query)
  return {
    section: section as Section,
    aircraftId: values.get('aircraft') ?? undefined,
    view: views.find((view) => view === values.get('view')),
    actionId: values.get('action') ?? undefined,
    controlId: values.get('control') ?? undefined,
    editId: values.get('edit') ?? undefined,
    procedureId: values.get('procedure') ?? undefined,
    stepId: values.get('step') ?? undefined,
    entryId: values.get('entry') ?? undefined,
    cockpitViewId: values.get('picture') ?? undefined,
    // The cockpit views the pilot came through, separated by dots.
    path: values.get('path') ?? undefined,
  }
}

export function formatRoute({ section, aircraftId, view, actionId, controlId, editId, procedureId, stepId, entryId, cockpitViewId, path }: Route) {
  const values = { aircraft: aircraftId, view, action: actionId, control: controlId, edit: editId, procedure: procedureId, step: stepId, entry: entryId, picture: cockpitViewId, path }
  const query = new URLSearchParams(Object.entries(values).filter((entry): entry is [string, string] => !!entry[1]))
  return `#/${section}${query.size ? `?${query}` : ''}`
}

/** Set while an editor has changes that leaving would lose. */
export const unsaved = { active: false }

/** The current view. While changes are unsaved, leaving waits in `pending` for the pilot's decision. */
export function useRoute() {
  const [hash, setHash] = useState(location.hash)
  const [pending, setPending] = useState<string>()
  useEffect(() => {
    const update = () => {
      if (location.hash === hash) return
      if (unsaved.active) {
        setPending(location.hash)
        history.replaceState(null, '', location.pathname + hash)
      } else setHash(location.hash)
    }
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [hash])
  return {
    route: parseRoute(hash),
    /** `replace` updates the current history entry, for changes that Back should not repeat. */
    navigate: (next: Route, options?: { replace: boolean }) => {
      const address = formatRoute(next)
      if (!options?.replace) location.hash = address
      else {
        history.replaceState(null, '', location.pathname + address)
        setHash(address)
      }
    },
    pending,
    stay: () => setPending(undefined),
    leave: () => {
      unsaved.active = false
      setPending(undefined)
      // Shown at once, because the editor would protect its changes again if it rendered once more.
      history.pushState(null, '', location.pathname + (pending ?? ''))
      setHash(pending ?? '')
    },
  }
}

/** Values the app can do without. It still works if storage is blocked. */
const storedIn = (storage: () => Storage) => ({
  get(key: string): string | undefined {
    try {
      return storage().getItem(`flightbinder.${key}`) ?? undefined
    } catch {
      return undefined
    }
  },
  set(key: string, value: string) {
    try {
      storage().setItem(`flightbinder.${key}`, value)
    } catch {
      // Nothing else depends on the preference being remembered.
    }
  },
})

/** Preferences for this browser. */
export const preference = storedIn(() => localStorage)
/** Kept through a reload, for this tab only. */
export const sessionPreference = storedIn(() => sessionStorage)
