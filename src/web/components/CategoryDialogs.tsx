import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { Action, Bindings } from '../../shared/dcs.ts'
import { api, ApiError, messageOf } from '../api.ts'
import { Notice } from './Notice.tsx'
import { Button } from './ui/button.tsx'
import { Dialog } from './ui/dialog.tsx'

type Refresh = () => Promise<Bindings>
type Row = { key: string; id?: string; name: string; color: string }

export function EditCategoriesDialog({ aircraftId, data, refresh, onClose }: { aircraftId: string; data: Bindings; refresh: Refresh; onClose: () => void }) {
  const toRows = (source: Bindings): Row[] => source.categories.map(({ id, name, color }) => ({ key: id, id, name, color }))
  const [base, setBase] = useState(data)
  const [rows, setRows] = useState(() => toRows(data))
  const [added, setAdded] = useState(0)
  const [problem, setProblem] = useState<string>()
  const [stale, setStale] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const changed = JSON.stringify(rows) !== JSON.stringify(toRows(base))
  const removed = base.categories.filter(({ id }) => !rows.some((row) => row.id === id))

  const update = (key: string, change: Partial<Row>) => setRows(rows.map((row) => (row.key === key ? { ...row, ...change } : row)))
  const move = (index: number, by: number) => {
    const next = [...rows]
    next.splice(index + by, 0, ...next.splice(index, 1))
    setRows(next)
  }

  async function save() {
    setProblem(undefined)
    try {
      await api.saveCategories(aircraftId, base.categoriesVersion, rows.map(({ id, name, color }) => ({ id, name, color })))
      await refresh().catch(() => {})
      onClose()
    } catch (error) {
      if (error instanceof ApiError && error.code === 'stale') setStale(true)
      setProblem(messageOf(error))
    }
  }

  return (
    <Dialog title="Edit categories" description="Groups for this aircraft’s actions. DCS itself is not changed." size="wide" onClose={() => (changed && !leaving ? setLeaving(true) : onClose())}>
      <ul className="space-y-2">
        {rows.map((row, index) => (
          <li key={row.key} className="flex items-center gap-2">
            <input type="color" aria-label={`Colour of ${row.name || 'new category'}`} value={row.color} onChange={(event) => update(row.key, { color: event.target.value })} className="h-9 w-12 cursor-pointer rounded border border-line bg-canvas p-1" />
            <input aria-label={`Name of category ${index + 1}`} value={row.name} maxLength={80} autoFocus={!row.id} onChange={(event) => update(row.key, { name: event.target.value })} className="h-9 min-w-0 flex-1 rounded border border-line bg-canvas px-3" />
            <Button variant="ghost" size="icon" aria-label={`Move ${row.name} up`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp aria-hidden="true" /></Button>
            <Button variant="ghost" size="icon" aria-label={`Move ${row.name} down`} disabled={index === rows.length - 1} onClick={() => move(index, 1)}><ArrowDown aria-hidden="true" /></Button>
            <Button variant="ghost" size="icon" aria-label={`Delete ${row.name}`} onClick={() => setRows(rows.filter(({ key }) => key !== row.key))}><Trash2 aria-hidden="true" /></Button>
          </li>
        ))}
      </ul>
      <Button variant="outline" className="mt-3" onClick={() => {
        setRows([...rows, { key: `new-${added}`, name: '', color: '#6fb1e0' }])
        setAdded(added + 1)
      }}><Plus aria-hidden="true" />Add category</Button>
      {removed.length > 0 && (
        <div className="mt-4">
          <Notice title={`Deleting ${removed.map(({ name }) => name).join(', ')}`}>
            <p>Only the group is deleted. Its actions, bindings, aliases and other groups stay.</p>
          </Notice>
        </div>
      )}
      {problem && (
        <div role="alert" className="mt-4 text-sm text-warning">
          <p>{problem}</p>
          {stale && (
            <Button variant="outline" className="mt-2" onClick={() => {
              refresh().then((next) => {
                setBase(next)
                setRows(toRows(next))
                setStale(false)
                setProblem(undefined)
              }, (error) => setProblem(messageOf(error)))
            }}>Discard my changes and load the newest</Button>
          )}
        </div>
      )}
      <Footer leaving={leaving} canSave={changed && !stale} onStay={() => setLeaving(false)} onDiscard={onClose} onCancel={() => (changed ? setLeaving(true) : onClose())} onSave={() => void save()} />
    </Dialog>
  )
}

export function ChooseCategoriesDialog({ aircraftId, data, action, refresh, onClose }: { aircraftId: string; data: Bindings; action: Action; refresh: Refresh; onClose: () => void }) {
  const [previous] = useState(action.categories)
  const [chosen, setChosen] = useState(action.categories)
  const [problem, setProblem] = useState<string>()
  async function save() {
    try {
      await api.saveMembership(aircraftId, action.id, chosen, previous)
      await refresh().catch(() => {})
      onClose()
    } catch (error) {
      setProblem(messageOf(error))
    }
  }
  return (
    <Dialog title="Choose categories" description={action.name} onClose={onClose}>
      <div className="max-h-[45dvh] overflow-y-auto">
        {data.categories.map((category) => (
          <label key={category.id} className="flex cursor-pointer items-center gap-3 rounded px-2 py-1.5 hover:bg-raised">
            <input type="checkbox" checked={chosen.includes(category.id)} onChange={(event) => setChosen(event.target.checked ? [...chosen, category.id] : chosen.filter((id) => id !== category.id))} />
            <span aria-hidden="true" className="size-2.5 rounded-full" style={{ background: category.color }} />
            {category.name}
          </label>
        ))}
      </div>
      {!data.categories.length && <p className="text-muted">There are no categories yet. Add one under Edit categories.</p>}
      {problem && <p role="alert" className="mt-3 text-sm text-warning">{problem} Close this window and open it again.</p>}
      <Footer canSave onCancel={onClose} onSave={() => void save()} />
    </Dialog>
  )
}

function Footer(props: { leaving?: boolean; canSave: boolean; onStay?: () => void; onDiscard?: () => void; onCancel: () => void; onSave: () => void }) {
  if (props.leaving) {
    return (
      <div className="mt-6">
        <Notice title="Discard your changes?">
          <div className="mt-3 flex gap-2">
            <Button variant="outline" autoFocus onClick={props.onStay}>Keep editing</Button>
            <Button variant="danger" onClick={props.onDiscard}>Discard</Button>
          </div>
        </Notice>
      </div>
    )
  }
  return (
    <div className="mt-6 flex justify-end gap-2">
      <Button variant="outline" onClick={props.onCancel}>Cancel</Button>
      <Button disabled={!props.canSave} onClick={props.onSave}>Save</Button>
    </div>
  )
}
