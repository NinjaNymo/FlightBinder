import type { Combo, ProfileEntry } from '../shared/dcs.ts'
import { comboId, formatCombo } from './combos.ts'

/** What a report says about its device, in the form needed for comparison. */
export type Reported = Map<string, { name: string; combos: Combo[] }>

/**
 * Lists every contradiction between a profile and a device's report. A binding
 * that only the report mentions is normal: it is an unchanged DCS default.
 */
export function findMismatches(entries: ProfileEntry[], reported: Reported): string[] {
  const problems: string[] = []
  for (const entry of entries) {
    const label = `“${entry.name.trim()}”`
    const row = reported.get(entry.action)
    if (!row) {
      problems.push(`${label} is not in the report.`)
      continue
    }
    if (row.name !== entry.name) problems.push(`${label} is named “${row.name.trim()}” in the report.`)
    const present = new Set(row.combos.map(comboId))
    const added = new Set([...entry.added, ...entry.changed].map(comboId))
    for (const combo of [...entry.added, ...entry.changed]) {
      if (!present.has(comboId(combo))) problems.push(`${label} uses ${formatCombo(combo)} in the profile but not in the report.`)
    }
    for (const combo of entry.removed) {
      if (present.has(comboId(combo)) && !added.has(comboId(combo))) {
        problems.push(`${label} no longer uses ${formatCombo(combo)} in the profile but still does in the report.`)
      }
    }
  }
  return problems
}

/** True if the profile contains something a matching report can actually confirm. */
export const hasEvidence = (entries: ProfileEntry[]) => entries.some((entry) => entry.added.length + entry.changed.length > 0)
