import type { Combo, ProfileEntry } from '../shared/dcs.ts'
import { parseLuaData, LuaProblem, type LuaTable, type LuaValue } from './lua.ts'
import { FileProblem } from './report.ts'

export type Profile = { entries: ProfileEntry[]; unsupported: string[] }
type Json = string | number | boolean | Json[] | { [key: string]: Json }

/** Reads the changes in a `.diff.lua` file. Anything not understood is listed, never dropped silently. */
export function parseProfile(text: string): Profile {
  let root: LuaTable
  try {
    root = parseLuaData(text)
  } catch (error) {
    if (error instanceof LuaProblem) throw new FileProblem(`This is not a readable DCS profile. ${error.message}.`)
    throw error
  }
  const unsupported: string[] = []
  const entries: ProfileEntry[] = []
  const table = (value: LuaValue | undefined, where: string): LuaTable => {
    if (value === undefined) return new Map()
    if (!(value instanceof Map)) throw new FileProblem(`${where} has an unexpected structure.`)
    return value
  }
  const note = (source: LuaTable, known: string[], where: string) => {
    for (const key of source.keys()) if (!known.includes(String(key))) unsupported.push(`${where}${key}`)
  }

  note(root, ['axisDiffs', 'keyDiffs'], '')
  for (const [section, kind] of [['axisDiffs', 'axis'], ['keyDiffs', 'command']] as const) {
    for (const [id, content] of table(root.get(section), section)) {
      const entry = table(content, `${section} ${id}`)
      const name = entry.get('name')
      if (typeof name !== 'string') throw new FileProblem(`${section} ${id} has no name.`)
      note(entry, ['name', 'added', 'changed', 'removed'], `${name.trim()} · `)
      const combos = (field: string) =>
        [...table(entry.get(field), `${name} ${field}`).values()].map((item) => readCombo(item, name.trim(), note))
      entries.push({ action: String(id), name, kind, added: combos('added'), changed: combos('changed'), removed: combos('removed') })
    }
  }
  return { entries, unsupported }
}

function readCombo(value: LuaValue, name: string, note: (source: LuaTable, known: string[], where: string) => void): Combo {
  const key = value instanceof Map ? value.get('key') : undefined
  if (!(value instanceof Map) || typeof key !== 'string' || !key) throw new FileProblem(`“${name}” has an assignment without a key.`)
  note(value, ['key', 'reformers', 'filter'], `${name} · ${key} · `)

  const combo: Combo = { key }
  const reformers = value.get('reformers')
  if (reformers !== undefined) {
    const modifiers = reformers instanceof Map ? [...reformers.values()] : []
    // Losing a modifier would turn a combination into a different command.
    if (!(reformers instanceof Map) || !modifiers.every((item): item is string => typeof item === 'string' && item !== '')) {
      throw new FileProblem(`“${name}” has a modifier that FlightBinder cannot read.`)
    }
    if (modifiers.length) combo.modifiers = modifiers
  }
  const filter = value.get('filter')
  if (filter !== undefined) {
    if (!(filter instanceof Map)) throw new FileProblem(`“${name}” has axis settings that FlightBinder cannot read.`)
    combo.filter = Object.fromEntries([...filter].map(([field, setting]) => [String(field), toJson(setting)]))
  }
  return combo
}

function toJson(value: LuaValue): Json {
  if (!(value instanceof Map)) return value
  const isList = [...value.keys()].every((key, index) => key === index + 1)
  if (isList) return [...value.values()].map(toJson)
  return Object.fromEntries([...value].map(([key, item]) => [String(key), toJson(item)]))
}
