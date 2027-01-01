import { Layers, MapPin, Pencil } from 'lucide-react'
import { useState } from 'react'
import { contains, detailOf, rootsOf, trailFrom, trailTo } from '../../cockpit/panels.ts'
import { viewsOf } from '../../cockpit/regions.ts'
import type { Aircraft } from '../../shared/aircraft.ts'
import type { CockpitViews } from '../../shared/cockpit-views.ts'
import type { Content, SavedCockpitEntry } from '../../shared/procedures.ts'
import { api } from '../api.ts'
import { useContent, useLoaded, usePreference } from '../hooks.ts'
import type { Route } from '../navigation.ts'
import { CockpitDetails } from './CockpitDetails.tsx'
import { CockpitEditor, PictureButton } from './CockpitEditor.tsx'
import { CockpitView } from './CockpitView.tsx'
import { EntryDialog } from './EntryDialog.tsx'
import { Notice } from './Notice.tsx'
import { NoDetails } from './PanelDialog.tsx'
import { PanelTrail } from './PanelTrail.tsx'
import { Button } from './ui/button.tsx'

export function CockpitWorkspace({ aircraft, route, navigate }: { aircraft: Aircraft; route: Route; navigate: (route: Route) => void }) {
  const { data: content, problem, retry } = useContent(aircraft.id)
  const { data: bindings } = useLoaded(aircraft.id, () => api.bindings(aircraft.id))
  const [text, setText] = useState('')
  const [adding, setAdding] = useState(false)
  const [startFiles, setStartFiles] = useState<File[]>()
  const [showAll, setShowAll] = usePreference('cockpitRegions', false, (value): value is boolean => typeof value === 'boolean')
  if (problem) return <Notice title="The cockpit reference could not be loaded"><p>{problem}</p><Button variant="outline" className="mt-3" onClick={retry}>Try again</Button></Notice>
  if (!content) return <p className="text-muted">Loading…</p>

  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const found = content.cockpit.filter((entry) => words.every((word) => `${entry.name} ${entry.location} ${entry.description}`.toLowerCase().includes(word)))
  const selected = content.cockpit.find(({ id }) => id === route.entryId)
  const views = content.cockpitViews?.views ?? []
  // Until there is a picture, the list is the useful place to start.
  const mode = route.view === 'virtual' || route.view === 'list' ? route.view : views.length ? 'virtual' : 'list'
  // The path belongs to one view, so choosing a view without a path finds its own way.
  const open = (change: Partial<Route>) => navigate({
    section: 'cockpit', aircraftId: aircraft.id, view: mode, entryId: route.entryId, cockpitViewId: route.cockpitViewId, path: 'cockpitViewId' in change ? undefined : route.path, ...change,
  })
  const go = (entryId?: string) => open({ entryId })
  const view = views.find(({ id }) => id === route.cockpitViewId) ?? (selected && viewsOf(selected.id, views)[0]) ?? rootsOf(views)[0] ?? views[0]
  const trail = view ? trailTo(view, views, route.path?.split('.')) : []
  const above = trail.slice(0, -1).map(({ id }) => id)
  const pathOf = (ids?: string[]) => ids?.join('.') || undefined
  const explore = (entryId: string) => {
    const detail = detailOf(entryId, views)
    // From the list, or from details that belong to another view, the detailed view finds its own way.
    if (detail) open({ view: 'virtual', entryId, cockpitViewId: detail.id, path: mode === 'virtual' ? pathOf(trail.map(({ id }) => id)) : undefined })
  }
  const editViews = (files?: File[]) => {
    setStartFiles(files)
    open({ view: 'virtual', editId: 'views', cockpitViewId: view?.id, path: pathOf(above) })
  }

  if (route.editId === 'views' && content.cockpitViews) {
    return (
      <CockpitEditor
        aircraftId={aircraft.id} saved={content.cockpitViews} content={content} bindings={bindings} startView={route.cockpitViewId} startVia={route.path?.split('.')} startFiles={startFiles}
        onClose={(cockpitViewId, via) => { setStartFiles(undefined); open({ view: 'virtual', cockpitViewId, path: pathOf(via) }) }}
      />
    )
  }
  const details = selected && (
    <CockpitDetails
      key={selected.id} aircraftId={aircraft.id} entry={selected} content={content} bindings={bindings}
      onShowInCockpit={(cockpitViewId, via) => open({ view: 'virtual', cockpitViewId, path: pathOf(via) })}
      onExplore={() => explore(selected.id)} shownTrail={mode === 'virtual' ? trail : undefined}
      onClose={() => go()}
    />
  )
  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <ContentProblems content={content} />
      <div role="group" aria-label="Show cockpit as" className="flex self-start rounded border border-line p-0.5 text-sm">
        {([['virtual', 'Virtual cockpit'], ['list', 'Reference list']] as const).map(([id, title]) => (
          <button key={id} type="button" aria-pressed={mode === id} onClick={() => open({ view: id })} className="cursor-pointer rounded px-3 py-1.5 text-muted aria-pressed:bg-raised aria-pressed:text-ink">{title}</button>
        ))}
      </div>
      {mode === 'virtual' ? (
        !content.cockpitViews ? <p className="text-muted">The virtual cockpit cannot be shown until its file is corrected.</p> : view ? (
          <div className="flex min-h-0 flex-1 gap-4">
            <VirtualCockpit
              aircraftId={aircraft.id} views={views} trail={trail} entries={content.cockpit} selected={selected} showAll={showAll}
              onShowAll={setShowAll} onView={(cockpitViewId, via, entryId = route.entryId) => open({ cockpitViewId, path: pathOf(via), entryId })}
              onSelect={(entryId) => open({ entryId, cockpitViewId: view.id, path: pathOf(above) })} onExplore={explore} onEdit={() => editViews()}
            />
            {details ?? <NoDetails />}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 gap-4">
            <section className="max-w-2xl flex-1 self-start rounded border border-dashed border-line p-8">
              <h2 className="font-semibold">Build your virtual cockpit</h2>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted">
                <li>Add one or more screenshots of the cockpit, such as one for each panel.</li>
                <li>Drag around a switch, instrument or light to mark it.</li>
                <li>Say what it is. Choose an entry from your list or create a new one.</li>
              </ol>
              <div className="mt-5"><PictureButton label="Add cockpit pictures" primary multiple onFiles={(files) => files.length && editViews(files)} /></div>
            </section>
            {details}
          </div>
        )
      ) : content.cockpit.length ? (
        <>
          <div className="flex gap-3">
            <input type="search" aria-label="Search cockpit reference" placeholder="Search name, location or description" value={text} onChange={(event) => setText(event.target.value)} className="h-9 w-80 rounded border border-line bg-panel px-3 text-sm" />
            <Button className="ml-auto" onClick={() => setAdding(true)}>Add entry</Button>
          </div>
          <div className="flex min-h-0 flex-1 gap-4">
            <div className="min-w-0 flex-1 overflow-y-auto">
              {!found.length && <p className="text-muted">No entry matches.</p>}
              {found.length > 0 && (
                <ul aria-label="Cockpit entries" className="divide-y divide-line rounded border border-line">
                  {found.map((entry) => {
                    const [first] = viewsOf(entry.id, views)
                    return (
                      <li key={entry.id} className="flex items-center">
                        <button type="button" aria-pressed={entry.id === selected?.id} onClick={() => go(entry.id)} className="flex min-w-0 flex-1 cursor-pointer justify-between gap-4 px-4 py-2.5 text-left hover:bg-raised aria-pressed:bg-raised">
                          <span className="min-w-0 break-words">{entry.name}</span>
                          <span className="min-w-0 text-sm break-words text-muted">{entry.location}</span>
                        </button>
                        {detailOf(entry.id, views) && (
                          <Button variant="ghost" size="icon" title="Explore panel" aria-label={`Explore ${entry.name}`} onClick={() => explore(entry.id)}><Layers aria-hidden="true" /></Button>
                        )}
                        {first && (
                          <Button variant="ghost" size="icon" title="Show in cockpit" aria-label={`Show ${entry.name} in cockpit`} onClick={() => open({ view: 'virtual', entryId: entry.id, cockpitViewId: first.id })}><MapPin aria-hidden="true" /></Button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
            {details}
          </div>
        </>
      ) : (
        <section className="max-w-2xl rounded border border-dashed border-line p-8">
          <h2 className="font-semibold">No cockpit entries yet</h2>
          <p className="mt-2 text-muted">Describe the switches, instruments and lights you want to find again. Procedures can mention them, with or without a key binding.</p>
          <Button className="mt-5" onClick={() => setAdding(true)}>Add entry</Button>
        </section>
      )}
      {adding && (
        <EntryDialog
          aircraftId={aircraft.id} content={content} bindings={bindings}
          onClose={() => setAdding(false)}
          onSaved={(entry) => { setAdding(false); go(entry.id) }}
        />
      )}
    </div>
  )
}

/** The pictures with their controls. The selected entry is marked, and its other views are one click away. */
function VirtualCockpit({ aircraftId, views, trail, entries, selected, showAll, onShowAll, onView, onSelect, onExplore, onEdit }: {
  aircraftId: string; views: CockpitViews['views']; trail: CockpitViews['views']; entries: SavedCockpitEntry[]; selected?: SavedCockpitEntry; showAll: boolean
  onShowAll: (value: boolean) => void; onView: (id: string, via?: string[], entry?: string) => void; onSelect: (entry: string) => void; onExplore: (entry: string) => void; onEdit: () => void
}) {
  const view = trail.at(-1)!
  const roots = rootsOf(views)
  // A view at the top level also counts if the entry is marked somewhere below it.
  const places = selected ? roots.filter((root) => contains(root, selected.id, views)) : []
  const marked = !!selected && viewsOf(selected.id, views).length > 0
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <div role="group" aria-label="Views" className="flex flex-wrap rounded border border-line p-0.5">
          {roots.map((item) => (
            <button key={item.id} type="button" aria-pressed={item.id === trail[0]?.id} onClick={() => onView(item.id)} className="flex cursor-pointer items-center gap-2 rounded px-3 py-1 text-muted aria-pressed:bg-raised aria-pressed:text-ink">
              {item.name}
              {places.includes(item) && <span title={`Shows ${selected!.name}`} className="size-2 rounded-full bg-highlight"><span className="sr-only">Shows {selected!.name}</span></span>}
            </button>
          ))}
        </div>
        {selected && !marked && <span className="text-muted">{selected.name} is not marked in any view.</span>}
        <div className="ml-auto flex gap-2">
          <Button variant="outline" aria-pressed={showAll} className={showAll ? 'border-accent text-accent' : undefined} onClick={() => onShowAll(!showAll)}>Show all regions</Button>
          <Button variant="outline" onClick={onEdit}><Pencil aria-hidden="true" />Edit cockpit</Button>
        </div>
      </div>
      <PanelTrail
        trail={trail} views={views}
        onUp={(index) => onView(trail[index]!.id, trail.slice(0, index).map(({ id }) => id), trail[index + 1]!.entry)}
        onParent={(parent) => onView(view.id, trailFrom(trail, parent, views).map(({ id }) => id))}
      />
      <div className="min-h-0 flex-1">
        <CockpitView
          key={view.id} view={view} image={`/api/aircraft/${aircraftId}/images/${view.image}`} entries={entries} selected={selected?.id} showAll={showAll}
          onSelect={onSelect} explorable={views.flatMap(({ entry }) => entry ?? [])} onExplore={onExplore}
        />
      </div>
    </div>
  )
}

export function ContentProblems({ content }: { content: Content }) {
  if (!content.problems.length) return null
  return <Notice title="Some content could not be read"><ul>{content.problems.map(({ file, problem }) => <li key={file}><span className="font-mono break-all">{file}</span>: {problem}</li>)}</ul></Notice>
}
