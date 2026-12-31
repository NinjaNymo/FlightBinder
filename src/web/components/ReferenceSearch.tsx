import { useId, useMemo, useState, type KeyboardEvent } from 'react'
import { cockpitKinds } from '../../procedures/document.ts'
import type { Action } from '../../shared/dcs.ts'
import type { CockpitEntry, Content, Reference } from '../../shared/procedures.ts'
import { cn } from '../lib/utils.ts'

type Item = { kind: Reference['kind']; id: string; name: string; detail?: string; type: string; words: string }
type Props = {
  actions: Action[]
  cockpit?: Content['cockpit']
  onPick: (item: Pick<Item, 'kind' | 'id' | 'name'>) => void
  onCancel: () => void
  /** Offers to create a missing cockpit item. */
  onCreate?: (kind: CockpitEntry['kind'], name: string) => void
}

const creatable = { control: 'a switch or control', instrument: 'an instrument', indicator: 'a light or indicator', display: 'a display' } as const

/** One searchable list of everything a step can mention. The arrow keys, Enter and Escape work. */
export function ReferenceSearch({ actions, cockpit = [], onPick, onCancel, onCreate }: Props) {
  const [text, setText] = useState('')
  const [active, setActive] = useState(0)
  const listId = useId()
  const items = useMemo<Item[]>(() => [
    ...cockpit.map((entry) => ({ kind: 'cockpit' as const, id: entry.id, name: entry.name, detail: entry.location, type: cockpitKinds[entry.kind], words: `${entry.name} ${entry.location}`.toLowerCase() })),
    ...actions.map((action) => ({
      kind: 'action' as const, id: action.id, name: action.alias || action.name.trim(), type: 'DCS action',
      detail: [action.alias && action.name.trim(), !action.bindings.length && 'unassigned'].filter(Boolean).join(' · '), words: `${action.alias} ${action.name}`.toLowerCase(),
    })),
  ], [actions, cockpit])

  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const query = text.trim()
  const score = (item: Item) => (item.name.toLowerCase().startsWith(query.toLowerCase()) ? 0 : 1)
  const found = items.filter((item) => words.every((word) => item.words.includes(word))).sort((a, b) => score(a) - score(b)).slice(0, 40)
  const options = [
    ...found.map((item) => ({ key: `${item.kind}-${item.id}`, item, choose: () => onPick(item) })),
    ...(onCreate && query ? Object.entries(creatable).map(([kind, label]) => ({ key: kind, label, item: undefined, choose: () => onCreate(kind as CockpitEntry['kind'], query) })) : []),
  ]
  const current = Math.min(active, options.length - 1)

  function keyDown(event: KeyboardEvent) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const next = (current + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % Math.max(1, options.length)
      setActive(next)
      document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: 'nearest' })
    } else if (event.key === 'Enter') {
      event.preventDefault()
      options[current]?.choose()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onCancel()
    }
  }

  return (
    <div>
      <input
        autoFocus
        role="combobox"
        aria-label="Search actions and cockpit items"
        aria-expanded="true"
        aria-controls={listId}
        aria-activedescendant={options.length ? `${listId}-${current}` : undefined}
        placeholder="Search by name or alias"
        value={text}
        onChange={(event) => { setText(event.target.value); setActive(0) }}
        onKeyDown={keyDown}
        className="h-9 w-full rounded border border-line bg-canvas px-3 text-sm"
      />
      <ul id={listId} role="listbox" aria-label="Results" className="mt-1 max-h-64 overflow-y-auto text-sm">
        {options.map(({ key, item, choose, ...rest }, index) => (
          <li
            key={key}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={index === current}
            onMouseDown={(event) => event.preventDefault()}
            onClick={choose}
            onMouseMove={() => setActive(index)}
            className={cn('flex cursor-pointer items-baseline justify-between gap-3 rounded px-2 py-1.5', index === current && 'bg-raised')}
          >
            {item ? (
              <>
                <span className="min-w-0 break-words">{item.name}{item.detail && <span className="text-muted"> · {item.detail}</span>}</span>
                <span className="shrink-0 text-xs text-muted">{item.type}</span>
              </>
            ) : <span className="text-accent">Create “{query}” as {'label' in rest ? rest.label : ''}</span>}
          </li>
        ))}
        {!options.length && <li className="px-2 py-1.5 text-muted">{items.length ? 'Nothing matches.' : 'Nothing to refer to yet. Type a name to create it.'}</li>}
      </ul>
    </div>
  )
}
