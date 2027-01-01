import { ChevronRight } from 'lucide-react'
import { parentsOf } from '../../cockpit/panels.ts'
import type { CockpitView } from '../../shared/cockpit-views.ts'

/** The names of the views that lead to a view, for a short text. */
export const trailText = (trail: CockpitView[]) => trail.map(({ name }) => name).join(' › ')

type Props = {
  trail: CockpitView[]
  views: CockpitView[]
  /** Opens a view above this one. */
  onUp: (index: number) => void
  /** Shows the same view as part of another one that also contains it. */
  onParent: (parent: CockpitView) => void
}

/** The way from the top level to a detailed view. Nothing at the top level itself. */
export function PanelTrail({ trail, views, onUp, onParent }: Props) {
  const view = trail.at(-1)!
  const others = parentsOf(view, views).filter((parent) => parent !== trail.at(-2))
  if (!view.entry) return null
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      <nav aria-label="Panel path">
        <ol className="flex flex-wrap items-center gap-1">
          {trail.map((item, index) => (
            <li key={item.id} className="flex items-center gap-1">
              {index > 0 && <ChevronRight aria-hidden="true" className="size-4 text-muted" />}
              {item === view
                ? <span aria-current="page" className="px-1 font-semibold break-words">{item.name}</span>
                : <button type="button" onClick={() => onUp(index)} className="cursor-pointer rounded px-1 break-words text-accent underline hover:bg-raised">{item.name}</button>}
            </li>
          ))}
        </ol>
      </nav>
      {others.length > 0 && (
        <span className="flex flex-wrap items-center gap-2 text-muted">Also in
          {others.map((parent) => <button key={parent.id} type="button" onClick={() => onParent(parent)} className="cursor-pointer text-accent underline">{parent.name}</button>)}
        </span>
      )}
    </div>
  )
}
