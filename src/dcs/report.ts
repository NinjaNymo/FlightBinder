import type { Combo } from '../shared/dcs.ts'
import { parseCombos } from './combos.ts'

export type ReportRow = { id: string; name: string; kind: 'command' | 'axis'; categories: string[]; combos: Combo[] }
export type Report = { device: string; rows: ReportRow[]; warnings: string[] }

/** A file that cannot be used, with an explanation for the pilot. */
export class FileProblem extends Error {}

const cell = '\\s*<td>([^\\n]*?)</td>'
const rowPattern = new RegExp(`<tr>${cell}${cell}${cell}${cell}\\s*</tr>`, 'g')
const headerPattern = /<tr>\s*<th>Combos<\/th>\s*<th>Command<\/th>\s*<th>Category<\/th>\s*<th>Hash<\/th>\s*<\/tr>/

export const looksLikeReport = (text: string) => headerPattern.test(text)

/**
 * Reads a DCS "Make HTML" report. DCS writes names without HTML escaping, so
 * the text between the cells is taken literally. Nothing is rendered or loaded.
 */
export function parseReport(text: string): Report {
  const device = /<h1>([^\n]*?)<\/h1>/.exec(text)?.[1]
  if (!device?.trim()) throw new FileProblem('The report does not name its device.')

  const found = [...text.matchAll(rowPattern)]
  const expected = (text.match(/<tr>/g)?.length ?? 0) - 1
  if (found.length !== expected) {
    throw new FileProblem(`${expected - found.length} of ${expected} rows could not be read. The file may be incomplete or use a newer format.`)
  }
  if (!found.length) throw new FileProblem('The report contains no commands.')

  const rows = new Map<string, ReportRow>()
  const warnings: string[] = []
  for (const [, combos, name, category, id] of found as unknown as [string, string, string, string, string][]) {
    if (!id || !name.trim()) throw new FileProblem('A command has no name or no Hash value.')
    const row: ReportRow = {
      id,
      name,
      // DCS starts axis identifiers with "a" and command identifiers with "d".
      kind: /^a\d/.test(id) ? 'axis' : 'command',
      categories: [...new Set(category.split(';').map((part) => part.trim()).filter(Boolean))],
      combos: parseCombos(combos),
    }
    const earlier = rows.get(id)
    if (earlier) {
      warnings.push(`“${name.trim()}” appears more than once. Its assignments were combined.`)
      earlier.combos.push(...row.combos)
    } else rows.set(id, row)
  }
  return { device, rows: [...rows.values()], warnings }
}
