import { createHash, randomUUID } from 'node:crypto'
import { categoriesFileSchema, type Categories, type categoriesSaveSchema, type membershipSaveSchema } from '../shared/dcs.ts'
import type { z } from '../shared/zod.ts'
import { byText, readDcsData, type DcsData } from './dcs-store.ts'
import { RequestProblem } from './problem.ts'
import { formatJson, writeFileSafely, type FileChange } from './storage/files.ts'
import type { Library } from './storage/library.ts'

export const categoriesVersion = ({ categories }: Categories) => createHash('sha256').update(JSON.stringify(categories)).digest('hex')

const save = (library: Library, aircraft: string, content: Categories) =>
  writeFileSafely(library.file('aircraft', aircraft, 'categories.json'), formatJson(categoriesFileSchema.parse(content)))

/** Replaces the list of groups. Actions in a deleted group stay in their other groups. */
export function saveCategories(library: Library, aircraft: string, input: z.infer<typeof categoriesSaveSchema>): Promise<void> {
  return library.change(async () => {
    const { categories: stored } = await readDcsData(library, aircraft)
    if (categoriesVersion(stored) !== input.version) throw new RequestProblem(409, 'stale', 'The categories were changed somewhere else.')
    const names = input.categories.map(({ name }) => name.toLowerCase())
    const repeated = input.categories.find(({ name }, index) => names.indexOf(name.toLowerCase()) !== index)
    if (repeated) throw new RequestProblem(422, 'name-taken', `Two categories are named “${repeated.name}”.`)

    const known = new Map(stored.categories.map((category) => [category.id, category]))
    const categories = input.categories.map(({ id, name, color }) => {
      if (id && !known.has(id)) throw new RequestProblem(422, 'not-found', `“${name}” no longer exists.`)
      const dcsName = id && known.get(id)!.dcsName
      return { id: id ?? randomUUID(), name, color, ...(dcsName && { dcsName }) }
    })
    const kept = new Set(categories.map(({ id }) => id))
    // An empty membership stays, so the action still counts as grouped by the pilot.
    const memberships = stored.memberships.map((item) => ({ ...item, categories: item.categories.filter((id) => kept.has(id)) }))
    await save(library, aircraft, { ...stored, categories, memberships })
  })
}

/** The file that changes when an action's groups change. */
export function membershipChange(aircraft: string, { categories: stored }: DcsData, action: string, input: z.infer<typeof membershipSaveSchema>): FileChange {
  const current = stored.memberships.find((item) => item.action === action)?.categories ?? []
  const known = new Set(stored.categories.map(({ id }) => id))
  const same = current.length === input.previous.length && current.every((id) => input.previous.includes(id))
  if (!same || !input.categories.every((id) => known.has(id))) throw new RequestProblem(409, 'stale', 'The categories were changed somewhere else.')
  const memberships = stored.memberships.filter((item) => item.action !== action)
  memberships.push({ action, categories: [...new Set(input.categories)] })
  memberships.sort((a, b) => byText(a.action, b.action))
  return { path: `aircraft/${aircraft}/categories.json`, content: formatJson(categoriesFileSchema.parse({ ...stored, memberships })) }
}
