import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { api, messageOf, SAVED } from './api.ts'
import { preference } from './navigation.ts'

/** Loads content for a key and never returns content that belongs to another key. */
export function useLoaded<T>(key: string, load: () => Promise<T>) {
  const [state, setState] = useState<{ key: string; data?: T; problem?: string }>({ key })
  const latest = useRef(load)
  latest.current = load

  const refresh = useCallback(async () => {
    const data = await latest.current()
    setState((current) => (current.key === key ? { key, data } : current))
    return data
  }, [key])
  const retry = useCallback(() => {
    refresh().catch((error) => setState({ key, problem: messageOf(error) }))
  }, [key, refresh])

  useEffect(() => {
    let active = true
    latest.current().then(
      (data) => active && setState({ key, data }),
      (error) => active && setState({ key, problem: messageOf(error) }),
    )
    // Picks up changes from this page and from another computer. If that fails, the current view stays.
    const update = () => void latest.current().then((data) => active && setState({ key, data }), () => {})
    addEventListener('focus', update)
    addEventListener(SAVED, update)
    return () => {
      active = false
      removeEventListener('focus', update)
      removeEventListener(SAVED, update)
    }
  }, [key])

  const own = state.key === key
  return { data: own ? state.data : undefined, problem: own ? state.problem : undefined, refresh, retry }
}

/** Procedures, cockpit entries, action pictures and sources of one aircraft. */
export const useContent = (aircraftId: string) => useLoaded(`content ${aircraftId}`, () => api.content(aircraftId))

/** The inner size of an element, kept up to date. */
export function useSize(ref: RefObject<HTMLElement | null>, active = true) {
  const [size, setSize] = useState<{ width: number; height: number }>()
  useEffect(() => {
    const element = ref.current
    if (!active || !element) return
    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [active])
  return size
}

/** A JSON preference for this browser. Invalid stored content falls back to the default. */
export function usePreference<T>(key: string, fallback: T, isValid: (value: unknown) => value is T): [T, (value: T) => void] {
  const read = (): T => {
    try {
      const value: unknown = JSON.parse(preference.get(key) ?? 'null')
      return isValid(value) ? value : fallback
    } catch {
      return fallback
    }
  }
  const [state, setState] = useState(() => ({ key, value: read() }))
  let { value } = state
  if (state.key !== key) {
    value = read()
    setState({ key, value })
  }
  return [value, (next) => {
    setState({ key, value: next })
    preference.set(key, JSON.stringify(next))
  }]
}

export const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string')
export const isTextRecord = (value: unknown): value is Record<string, string> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && Object.values(value).every((item) => typeof item === 'string')
