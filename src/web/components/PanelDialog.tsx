import { Pencil } from 'lucide-react'
import { useState } from 'react'
import { detailOf, trailFrom, trailTo } from '../../cockpit/panels.ts'
import { viewsOf } from '../../cockpit/regions.ts'
import type { Bindings } from '../../shared/dcs.ts'
import type { Content, SavedCockpitEntry } from '../../shared/procedures.ts'
import { CockpitDetails } from './CockpitDetails.tsx'
import { CockpitView } from './CockpitView.tsx'
import { PanelTrail, trailText } from './PanelTrail.tsx'
import { Button } from './ui/button.tsx'
import { Dialog } from './ui/dialog.tsx'
import { ViewEditorDialog } from './ViewEditorDialog.tsx'

type Props = {
  aircraftId: string
  /** The entry that is located or explored. */
  entry: SavedCockpitEntry
  content: Content
  bindings?: Bindings
  start: string
  onClose: () => void
}

/** Takes the place of the details while nothing is selected, so the picture keeps its size between two clicks. */
export const NoDetails = () => (
  <aside aria-label="Nothing selected" className="w-96 shrink-0 space-y-2 rounded border border-dashed border-line p-5 text-sm text-muted">
    <p>Select an item to see its details.</p>
    <p>Items with a layers symbol have a detailed view. Double-click one to explore it.</p>
  </aside>
)

/** Explores the cockpit in a window above the current page, so a procedure or an action keeps its position. */
export function PanelDialog({ aircraftId, entry, content, bindings, start, onClose }: Props) {
  const [at, setAt] = useState<{ view: string; via?: string[] }>({ view: start })
  const [selected, setSelected] = useState(entry.id)
  /** Details open only after a choice, because those of the first entry are already behind the window. */
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const views = content.cockpitViews?.views ?? []
  const places = viewsOf(entry.id, views)
  const view = views.find(({ id }) => id === at.view) ?? places[0]
  const trail = view ? trailTo(view, views, at.via) : []
  const above = trail.slice(0, -1).map(({ id }) => id)
  const item = open ? content.cockpit.find(({ id }) => id === selected) : undefined
  const go = (next: string, via?: string[]) => setAt({ view: next, via })
  const wayTo = (place: (typeof views)[number]) => trailFrom(trail, place, views)
  const explore = (id: string) => {
    const detail = detailOf(id, views)
    if (detail) go(detail.id, trail.map((step) => step.id))
  }
  const highlight = (id?: string) => {
    if (id) setSelected(id)
    setOpen(false)
  }
  return (
    <Dialog title={`${entry.name} in the cockpit`} size="full" onClose={onClose}>
      <div className="flex h-[calc(96dvh-8rem)] flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {places.length > 1 && (
            <div role="group" aria-label="Views" className="flex flex-wrap gap-1 text-sm">
              {places.map((place) => (
                <button key={place.id} type="button" aria-pressed={place.id === view?.id} onClick={() => { go(place.id, wayTo(place).slice(0, -1).map(({ id }) => id)); highlight(entry.id) }} className="cursor-pointer rounded px-3 py-1 text-muted aria-pressed:bg-raised aria-pressed:text-ink">
                  {trailText(wayTo(place))}
                </button>
              ))}
            </div>
          )}
          {view && (
            <PanelTrail
              trail={trail} views={views}
              onUp={(index) => { go(trail[index]!.id, above.slice(0, index)); highlight(trail[index + 1]!.entry) }}
              onParent={(parent) => go(view.id, wayTo(parent).map(({ id }) => id))}
            />
          )}
          {view && <Button variant="outline" className="ml-auto h-8" onClick={() => setEditing(true)}><Pencil aria-hidden="true" />Edit panel</Button>}
        </div>
        <div className="flex min-h-0 flex-1 gap-4">
          <div className="min-w-0 flex-1">
            {view ? (
              <CockpitView
                key={view.id} view={view} image={`/api/aircraft/${aircraftId}/images/${view.image}`} entries={content.cockpit} selected={selected}
                onSelect={(id) => { setSelected(id); setOpen(true) }} explorable={views.flatMap((other) => other.entry ?? [])} onExplore={explore}
              />
            ) : <p className="text-muted">This view was removed.</p>}
          </div>
          {item ? (
            <CockpitDetails
              key={item.id} aircraftId={aircraftId} entry={item} content={content} bindings={bindings} shownTrail={trail}
              onShowInCockpit={go} onExplore={() => explore(item.id)} onClose={() => setOpen(false)}
            />
          ) : <NoDetails />}
        </div>
      </div>
      {editing && view && (
        <ViewEditorDialog
          aircraftId={aircraftId} content={content} bindings={bindings} view={view.id} via={above}
          onClose={(next, via) => { setEditing(false); if (next) go(next, via) }}
        />
      )}
    </Dialog>
  )
}
