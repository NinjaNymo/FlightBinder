import { useEffect, useState } from 'react'

export const sections = ['procedures', 'actions', 'hardware', 'cockpit', 'settings'] as const
export type Section = (typeof sections)[number]
export type Route = { section: Section; aircraftId?: string }

/** The address holds each tab's view, so a reloaded or discarded tab returns to it. */
export function parseRoute(hash: string): Route | undefined {
  const [section, query] = hash.replace(/^#\/?/, '').split('?')
  if (!sections.includes(section as Section)) return undefined
  return { section: section as Section, aircraftId: new URLSearchParams(query).get('aircraft') ?? undefined }
}

export function formatRoute({ section, aircraftId }: Route) {
  return `#/${section}${aircraftId ? `?${new URLSearchParams({ aircraft: aircraftId })}` : ''}`
}

export function useRoute(): [Route | undefined, (route: Route) => void] {
  const [route, setRoute] = useState(() => parseRoute(location.hash))
  useEffect(() => {
    const update = () => setRoute(parseRoute(location.hash))
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [])
  return [route, (next) => void (location.hash = formatRoute(next))]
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
