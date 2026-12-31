import { MapPin, Pencil } from 'lucide-react'
import { useState } from 'react'
import { viewsOf } from '../../cockpit/regions.ts'
import { cockpitKinds } from '../../procedures/document.ts'
import type { Aircraft } from '../../shared/aircraft.ts'
import type { CockpitViews } from '../../shared/cockpit-views.ts'
import type { CockpitEntry, Content, SavedCockpitEntry } from '../../shared/procedures.ts'
import { api } from '../api.ts'
import { useContent, useLoaded, usePreference } from '../hooks.ts'
import type { Route } from '../navigation.ts'
import { CockpitDetails } from './CockpitDetails.tsx'
import { CockpitEditor, PictureButton } from './CockpitEditor.tsx'
import { CockpitView } from './CockpitView.tsx'
import { EntryDialog } from './EntryDialog.tsx'
import { Notice } from './Notice.tsx'
import { Button } from './ui/button.tsx'

const kinds = Object.keys(cockpitKinds) as CockpitEntry['kind'][]
const groupTitles: Record<CockpitEntry['kind'], string> = {
  control: 'Switches and controls', instrument: 'Instruments and gauges', indicator: 'Warning lights and indicators', display: 'Displays', other: 'Other references',
}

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
  const open = (change: Partial<Route>) => navigate({ section: 'cockpit', aircraftId: aircraft.id, view: mode, entryId: route.entryId, cockpitViewId: route.cockpitViewId, ...change })
  const go = (entryId?: string) => open({ entryId })
  const view = views.find(({ id }) => id === route.cockpitViewId) ?? (selected && viewsOf(selected.id, views)[0]) ?? views[0]
  const editViews = (files?: File[]) => {
    setStartFiles(files)
    open({ view: 'virtual', editId: 'views', cockpitViewId: view?.id })
  }

  if (route.editId === 'views' && content.cockpitViews) {
    return (
      <CockpitEditor
        aircraftId={aircraft.id} saved={content.cockpitViews} content={content} bindings={bindings} startView={route.cockpitViewId} startFiles={startFiles}
        onClose={(cockpitViewId) => { setStartFiles(undefined); open({ view: 'virtual', cockpitViewId }) }}
      />
    )
  }
  const details = selected && (
    <CockpitDetails
      key={selected.id} aircraftId={aircraft.id} entry={selected} content={content} bindings={bindings}
      onShowInCockpit={(cockpitViewId) => open({ view: 'virtual', cockpitViewId })}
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
              aircraftId={aircraft.id} views={views} view={view} entries={content.cockpit} selected={selected} showAll={showAll}
              onShowAll={setShowAll} onView={(cockpitViewId) => open({ cockpitViewId })} onSelect={(entryId) => open({ entryId, cockpitViewId: view.id })} onEdit={() => editViews()}
            />
            {details}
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
            <div className="min-w-0 flex-1 space-y-6 overflow-y-auto">
              {!found.length && <p className="text-muted">No entry matches.</p>}
              {kinds.map((kind) => {
                const entries = found.filter((entry) => entry.kind === kind)
                return entries.length > 0 && (
                  <section key={kind}>
                    <h2 className="mb-1 text-sm font-semibold text-muted">{groupTitles[kind]}</h2>
                    <ul className="divide-y divide-line rounded border border-line">
                      {entries.map((entry) => {
                        const [first] = viewsOf(entry.id, views)
                        return (
                          <li key={entry.id} className="flex items-center">
                            <button type="button" aria-pressed={entry.id === selected?.id} onClick={() => go(entry.id)} className="flex min-w-0 flex-1 cursor-pointer justify-between gap-4 px-4 py-2.5 text-left hover:bg-raised aria-pressed:bg-raised">
                              <span className="min-w-0 break-words">{entry.name}</span>
                              <span className="min-w-0 text-sm break-words text-muted">{entry.location}</span>
                            </button>
                            {first && (
                              <Button variant="ghost" size="icon" title="Show in cockpit" aria-label={`Show ${entry.name} in cockpit`} onClick={() => open({ view: 'virtual', entryId: entry.id, cockpitViewId: first.id })}><MapPin aria-hidden="true" /></Button>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                )
              })}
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
function VirtualCockpit({ aircraftId, views, view, entries, selected, showAll, onShowAll, onView, onSelect, onEdit }: {
  aircraftId: string; views: CockpitViews['views']; view: CockpitViews['views'][number]; entries: SavedCockpitEntry[]; selected?: SavedCockpitEntry; showAll: boolean
  onShowAll: (value: boolean) => void; onView: (id: string) => void; onSelect: (entry: string) => void; onEdit: () => void
}) {
  const places = selected ? viewsOf(selected.id, views) : []
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <div role="group" aria-label="Views" className="flex flex-wrap rounded border border-line p-0.5">
          {views.map((item) => (
            <button key={item.id} type="button" aria-pressed={item.id === view.id} onClick={() => onView(item.id)} className="flex cursor-pointer items-center gap-2 rounded px-3 py-1 text-muted aria-pressed:bg-raised aria-pressed:text-ink">
              {item.name}
              {places.includes(item) && <span title={`Shows ${selected!.name}`} className="size-2 rounded-full bg-highlight"><span className="sr-only">Shows {selected!.name}</span></span>}
            </button>
          ))}
        </div>
        {selected && !places.length && <span className="text-muted">{selected.name} is not marked in any view.</span>}
        <div className="ml-auto flex gap-2">
          <Button variant="outline" aria-pressed={showAll} className={showAll ? 'border-accent text-accent' : undefined} onClick={() => onShowAll(!showAll)}>Show all regions</Button>
          <Button variant="outline" onClick={onEdit}><Pencil aria-hidden="true" />Edit cockpit</Button>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <CockpitView key={view.id} view={view} image={`/api/aircraft/${aircraftId}/images/${view.image}`} entries={entries} selected={selected?.id} showAll={showAll} onSelect={onSelect} />
      </div>
    </div>
  )
}

export function ContentProblems({ content }: { content: Content }) {
  if (!content.problems.length) return null
  return <Notice title="Some content could not be read"><ul>{content.problems.map(({ file, problem }) => <li key={file}><span className="font-mono break-all">{file}</span>: {problem}</li>)}</ul></Notice>
}
