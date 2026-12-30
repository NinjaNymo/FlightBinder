import { useEffect, useState } from 'react'

export const sections = ['procedures', 'actions', 'hardware', 'cockpit', 'settings'] as const
export type Section = (typeof sections)[number]
export type Route = { section: Section; aircraftId?: string; view?: 'axes'; actionId?: string; controlId?: string; editId?: string }

/** The address holds each tab's view, so a reloaded or discarded tab returns to it. */
export function parseRoute(hash: string): Route | undefined {
  const [section, query] = hash.replace(/^#\/?/, '').split('?')
  if (!sections.includes(section as Section)) return undefined
  const values = new URLSearchParams(query)
  return {
    section: section as Section,
    aircraftId: values.get('aircraft') ?? undefined,
    view: values.get('view') === 'axes' ? 'axes' : undefined,
    actionId: values.get('action') ?? undefined,
    controlId: values.get('control') ?? undefined,
    editId: values.get('edit') ?? undefined,
  }
}

export function formatRoute({ section, aircraftId, view, actionId, controlId, editId }: Route) {
  const values = { aircraft: aircraftId, view, action: actionId, control: controlId, edit: editId }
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
    navigate: (next: Route) => void (location.hash = formatRoute(next)),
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

/** Preferences for this browser only. The app still works if storage is blocked. */
export const preference = {
  get(key: string): string | undefined {
    try {
      return localStorage.getItem(`flightbinder.${key}`) ?? undefined
    } catch {
      return undefined
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem(`flightbinder.${key}`, value)
    } catch {
      // Nothing else depends on the preference being remembered.
    }
  },
}
