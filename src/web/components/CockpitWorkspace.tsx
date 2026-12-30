import { Trash2, X } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { cockpitKinds, usesOf } from '../../procedures/document.ts'
import type { Aircraft } from '../../shared/aircraft.ts'
import type { Bindings } from '../../shared/dcs.ts'
import type { CockpitEntry, Content, Picture, Reference, SavedCockpitEntry } from '../../shared/procedures.ts'
import { api, ApiError, messageOf } from '../api.ts'
import { useContent, useLoaded } from '../hooks.ts'
import { formatRoute, type Route } from '../navigation.ts'
import { savedPictureUrl, usePictureDrafts } from '../pictures.ts'
import { Alternatives } from './Combo.tsx'
import { Notice } from './Notice.tsx'
import { PictureList, PictureListEditor } from './Pictures.tsx'
import { ReferenceSearch } from './ReferenceSearch.tsx'
import { CitationsEditor, SourceList } from './Sources.tsx'
import { Button } from './ui/button.tsx'
import { Dialog } from './ui/dialog.tsx'

const field = 'mt-1 h-10 w-full rounded border border-line bg-canvas px-3 font-normal'
const kinds = Object.keys(cockpitKinds) as CockpitEntry['kind'][]
const groupTitles: Record<CockpitEntry['kind'], string> = {
  control: 'Switches and controls', instrument: 'Instruments and gauges', indicator: 'Warning lights and indicators', display: 'Displays', other: 'Other references',
}

export function CockpitWorkspace({ aircraft, route, navigate }: { aircraft: Aircraft; route: Route; navigate: (route: Route) => void }) {
  const { data: content, problem, retry } = useContent(aircraft.id)
  const { data: bindings } = useLoaded(aircraft.id, () => api.bindings(aircraft.id))
  const [text, setText] = useState('')
  const [editing, setEditing] = useState<SavedCockpitEntry | 'new'>()
  if (problem) return <Notice title="The cockpit reference could not be loaded"><p>{problem}</p><Button variant="outline" className="mt-3" onClick={retry}>Try again</Button></Notice>
  if (!content) return <p className="text-muted">Loading…</p>

  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const found = content.cockpit.filter((entry) => words.every((word) => `${entry.name} ${entry.location} ${entry.description}`.toLowerCase().includes(word)))
  const selected = content.cockpit.find(({ id }) => id === route.entryId)
  const go = (entryId?: string) => navigate({ section: 'cockpit', aircraftId: aircraft.id, entryId })
  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <ContentProblems content={content} />
      {content.cockpit.length ? (
        <>
          <div className="flex gap-3">
            <input type="search" aria-label="Search cockpit reference" placeholder="Search name, location or notes" value={text} onChange={(event) => setText(event.target.value)} className="h-9 w-80 rounded border border-line bg-panel px-3 text-sm" />
            <Button className="ml-auto" onClick={() => setEditing('new')}>Add entry</Button>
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
                      {entries.map((entry) => (
                        <li key={entry.id}>
                          <button type="button" aria-pressed={entry.id === selected?.id} onClick={() => go(entry.id)} className="flex w-full cursor-pointer justify-between gap-4 px-4 py-2.5 text-left hover:bg-raised aria-pressed:bg-raised">
                            <span className="min-w-0 break-words">{entry.name}</span>
                            <span className="min-w-0 text-sm break-words text-muted">{entry.location}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )
              })}
            </div>
            {selected && <CockpitDetails key={selected.id} aircraftId={aircraft.id} entry={selected} content={content} bindings={bindings} onClose={() => go()} />}
          </div>
        </>
      ) : (
        <section className="max-w-2xl rounded border border-dashed border-line p-8">
          <h2 className="font-semibold">No cockpit entries yet</h2>
          <p className="mt-2 text-muted">Describe the switches, instruments and lights you want to find again. Procedures can mention them, with or without a key binding.</p>
          <Button className="mt-5" onClick={() => setEditing('new')}>Add entry</Button>
        </section>
      )}
      {editing && (
        <EntryDialog
          aircraftId={aircraft.id} content={content} bindings={bindings}
          entry={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(undefined)}
          onSaved={(entry) => { setEditing(undefined); go(entry.id) }}
        />
      )}
    </div>
  )
}

export function ContentProblems({ content }: { content: Content }) {
  if (!content.problems.length) return null
  return <Notice title="Some content could not be read"><ul>{content.problems.map(({ file, problem }) => <li key={file}><span className="font-mono break-all">{file}</span>: {problem}</li>)}</ul></Notice>
}

export const DetailPart = ({ title, children }: { title: string; children: ReactNode }) => <section><h3 className="mb-2 text-sm font-semibold">{title}</h3>{children}</section>

export function UsedIn({ aircraftId, kind, id, content }: { aircraftId: string; kind: Reference['kind']; id: string; content: Content }) {
  const uses = usesOf(kind, id, content.procedures)
  if (!uses.length) return <p className="text-sm text-muted">Not used in a procedure</p>
  return (
    <ul className="space-y-1 text-sm">
      {uses.map(({ procedure, steps }) => (
        <li key={procedure.id}>
          <a href={formatRoute({ section: 'procedures', aircraftId, procedureId: procedure.id, stepId: steps[0]!.id })} className="text-accent underline">{procedure.name}</a>
          <span className="text-muted"> · {steps.length} {steps.length === 1 ? 'step' : 'steps'}</span>
        </li>
      ))}
    </ul>
  )
}

/** What a step asks for when it mentions this item. */
export function ExpectedState({ mention, pictures }: { mention?: Reference; pictures: Picture[] }) {
  if (!mention?.state && !mention?.image) return null
  return (
    <div className="rounded border border-highlight px-3 py-2 text-sm">
      {mention.state && <p>At this step: <strong className="text-highlight">{mention.state}</strong></p>}
      {mention.image && !pictures.some(({ id }) => id === mention.image) && <p className="text-warning">The picture chosen for this step was removed.</p>}
    </div>
  )
}

export function CockpitDetails({ aircraftId, entry, content, bindings, mention, onClose }: { aircraftId: string; entry: SavedCockpitEntry; content: Content; bindings?: Bindings; mention?: Reference; onClose: () => void }) {
  const [dialog, setDialog] = useState<'edit' | 'remove'>()
  const [problem, setProblem] = useState<string>()
  const uses = usesOf('cockpit', entry.id, content.procedures)
  return (
    <aside aria-label="Cockpit details" className="flex w-96 shrink-0 flex-col gap-5 overflow-y-auto rounded border border-line bg-panel p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold break-words">{entry.name}</h2>
          <p className="text-sm text-muted">{cockpitKinds[entry.kind]}</p>
        </div>
        <Button variant="ghost" size="icon" aria-label="Close details" onClick={onClose}><X aria-hidden="true" /></Button>
      </div>
      <ExpectedState mention={mention} pictures={entry.images} />
      {entry.location && <DetailPart title="Location"><p className="text-sm break-words">{entry.location}</p></DetailPart>}
      {entry.description && <p className="text-sm break-words whitespace-pre-wrap">{entry.description}</p>}
      {entry.images.length > 0 && <PictureList pictures={entry.images} urlOf={savedPictureUrl(aircraftId)} sources={content.sources} first={mention?.image} />}
      {entry.citations.length > 0 && <DetailPart title="Sources"><SourceList citations={entry.citations} sources={content.sources} /></DetailPart>}
      {entry.actions.length > 0 && (
        <DetailPart title="Related actions">
          <ul className="space-y-2 text-sm">
            {entry.actions.map((id) => {
              const action = bindings?.actions.find((item) => item.id === id)
              return (
                <li key={id}>
                  {action ? <a href={formatRoute({ section: 'actions', aircraftId, actionId: id })} className="text-accent underline">{action.name}</a> : <span className="text-warning">Action no longer available</span>}
                  {action?.alias && <span className="text-muted"> · {action.alias}</span>}
                  {action && <span className="mt-1 block"><Alternatives combos={action.bindings} none="Unassigned" /></span>}
                </li>
              )
            })}
          </ul>
        </DetailPart>
      )}
      <DetailPart title="Used in procedures"><UsedIn aircraftId={aircraftId} kind="cockpit" id={entry.id} content={content} /></DetailPart>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => setDialog('edit')}>Edit entry</Button>
        <Button variant="outline" onClick={() => setDialog('remove')}>Delete</Button>
      </div>
      {dialog === 'edit' && <EntryDialog aircraftId={aircraftId} content={content} bindings={bindings} entry={entry} onClose={() => setDialog(undefined)} onSaved={() => setDialog(undefined)} />}
      {dialog === 'remove' && (
        <Dialog title="Delete entry?" onClose={() => setDialog(undefined)}>
          <Notice title="This cannot be undone">
            <p><strong className="break-words">{entry.name}</strong>, its notes and its pictures will be permanently deleted.</p>
            {uses.length > 0 && <p className="mt-2">It is used in {uses.map(({ procedure }) => procedure.name).join(', ')}. Those steps keep the name but mark it as no longer available.</p>}
          </Notice>
          {problem && <p role="alert" className="mt-3 text-sm text-warning">{problem}</p>}
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="outline" autoFocus onClick={() => setDialog(undefined)}>Cancel</Button>
            <Button variant="danger" onClick={() => void api.removeItem(aircraftId, 'cockpit', entry).then(onClose, (error) => setProblem(messageOf(error)))}>Delete permanently</Button>
          </div>
        </Dialog>
      )}
    </aside>
  )
}

const empty: CockpitEntry = { name: '', kind: 'control', location: '', description: '', images: [], citations: [], actions: [] }

export function EntryDialog({ aircraftId, content, bindings, entry, start, onClose, onSaved }: {
  aircraftId: string; content: Content; bindings?: Bindings; entry?: SavedCockpitEntry; start?: Pick<CockpitEntry, 'name' | 'kind'>; onClose: () => void; onSaved: (entry: SavedCockpitEntry) => void
}) {
  const toDraft = (saved: SavedCockpitEntry): CockpitEntry => { const { id: _, version: __, ...rest } = saved; return rest }
  const [version, setVersion] = useState(entry?.version)
  const [base] = useState<CockpitEntry>(() => (entry ? toDraft(entry) : { ...empty, ...start }))
  const [draft, setDraft] = useState(base)
  const [picking, setPicking] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<{ message: string; stale: boolean }>()
  const next = useRef(1)
  const pictures = usePictureDrafts(aircraftId, () => `new-${next.current++}`)
  const changed = JSON.stringify(draft) !== JSON.stringify(base)
  const set = (part: Partial<CockpitEntry>) => setDraft((current) => ({ ...current, ...part }))
  const close = () => (changed && !leaving ? setLeaving(true) : onClose())

  async function save(over = version) {
    setSaving(true)
    setProblem(undefined)
    try {
      onSaved(await api.saveCockpit(aircraftId, entry?.id, { version: over, entry: draft, uploads: pictures.uploadsFor(draft.images) }))
    } catch (error) {
      setProblem({ message: messageOf(error), stale: error instanceof ApiError && error.code === 'stale' })
      setSaving(false)
    }
  }
  return (
    <Dialog title={entry ? 'Edit cockpit entry' : 'New cockpit entry'} size="wide" onClose={close}>
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save() }}>
        <div className="grid grid-cols-2 gap-4 text-sm font-medium">
          <label>Name<input autoFocus value={draft.name} maxLength={120} autoComplete="off" onChange={(event) => set({ name: event.target.value })} className={field} /></label>
          <label>Type
            <select value={draft.kind} onChange={(event) => set({ kind: event.target.value as CockpitEntry['kind'] })} className={field}>
              {kinds.map((kind) => <option key={kind} value={kind}>{cockpitKinds[kind]}</option>)}
            </select>
          </label>
        </div>
        <label className="block text-sm font-medium">Location<input value={draft.location} maxLength={300} placeholder="Left console, front" onChange={(event) => set({ location: event.target.value })} className={field} /></label>
        <label className="block text-sm font-medium">Description
          <textarea value={draft.description} rows={3} placeholder="What it does, how to use it, or what to look for" onChange={(event) => set({ description: event.target.value })} className="mt-1 w-full rounded border border-line bg-canvas px-3 py-2 font-normal" />
        </label>
        <section>
          <h3 className="mb-2 text-sm font-medium">Pictures</h3>
          <PictureListEditor pictures={draft.images} onChange={(images) => set({ images })} drafts={pictures} sources={content.sources} />
        </section>
        <section>
          <h3 className="mb-2 text-sm font-medium">Related DCS actions</h3>
          <ul className="space-y-1 text-sm">
            {draft.actions.map((id) => (
              <li key={id} className="flex items-center justify-between gap-2 rounded border border-line px-3 py-1">
                {bindings?.actions.find((action) => action.id === id)?.name ?? 'Action no longer available'}
                <Button variant="ghost" size="icon" className="size-7" aria-label="Remove related action" onClick={() => set({ actions: draft.actions.filter((item) => item !== id) })}><Trash2 aria-hidden="true" /></Button>
              </li>
            ))}
          </ul>
          {picking ? (
            <div className="mt-2 rounded border border-line p-2">
              <ReferenceSearch actions={(bindings?.actions ?? []).filter(({ id }) => !draft.actions.includes(id))} onCancel={() => setPicking(false)} onPick={({ id }) => { set({ actions: [...draft.actions, id] }); setPicking(false) }} />
            </div>
          ) : <Button variant="outline" className="mt-2 h-8" onClick={() => setPicking(true)}>Add related action</Button>}
        </section>
        <section>
          <h3 className="mb-2 text-sm font-medium">Sources</h3>
          <CitationsEditor citations={draft.citations} sources={content.sources} onChange={(citations) => set({ citations })} />
        </section>
        {problem && (
          <div role="alert" className="text-sm text-warning">
            <p>{problem.message}{problem.stale && ' Nothing has been overwritten.'}</p>
            {problem.stale && <Button variant="outline" className="mt-2" onClick={() => void api.content(aircraftId).then((latest) => {
              const saved = latest.cockpit.find((item) => item.id === entry?.id)
              setVersion(saved?.version)
              return save(saved?.version)
            }, (error) => setProblem({ message: messageOf(error), stale: false }))}>Save mine instead</Button>}
          </div>
        )}
        {leaving ? (
          <Notice title="Discard your changes?">
            <div className="mt-3 flex gap-2">
              <Button variant="outline" autoFocus onClick={() => setLeaving(false)}>Keep editing</Button>
              <Button variant="danger" onClick={onClose}>Discard</Button>
            </div>
          </Notice>
        ) : (
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={close}>Cancel</Button>
            <Button type="submit" disabled={saving || !draft.name.trim()}>{saving ? 'Saving…' : 'Save entry'}</Button>
          </div>
        )}
      </form>
    </Dialog>
  )
}

/** Pictures that show where an action is in the cockpit, or what it changes. */
export function ActionPicturesDialog({ aircraftId, actionId, name, content, onClose }: { aircraftId: string; actionId: string; name: string; content: Content; onClose: () => void }) {
  const [previous] = useState(() => content.actionImages.find((item) => item.action === actionId)?.images ?? [])
  const [images, setImages] = useState<Picture[]>(previous)
  const [leaving, setLeaving] = useState(false)
  const [problem, setProblem] = useState<string>()
  const next = useRef(1)
  const drafts = usePictureDrafts(aircraftId, () => `new-${next.current++}`)
  const changed = JSON.stringify(images) !== JSON.stringify(previous)
  const close = () => (changed && !leaving ? setLeaving(true) : onClose())
  return (
    <Dialog title="Cockpit pictures" description={name} size="wide" onClose={close}>
      <PictureListEditor pictures={images} onChange={setImages} drafts={drafts} sources={content.sources} />
      {problem && <p role="alert" className="mt-3 text-sm text-warning">{problem}</p>}
      {leaving ? (
        <div className="mt-6"><Notice title="Discard your changes?">
          <div className="mt-3 flex gap-2">
            <Button variant="outline" autoFocus onClick={() => setLeaving(false)}>Keep editing</Button>
            <Button variant="danger" onClick={onClose}>Discard</Button>
          </div>
        </Notice></div>
      ) : (
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="outline" onClick={close}>Cancel</Button>
          <Button disabled={!changed} onClick={() => void api.saveActionImages(aircraftId, { action: actionId, images, previous, uploads: drafts.uploadsFor(images) }).then(onClose, (error) => setProblem(messageOf(error)))}>Save pictures</Button>
        </div>
      )}
    </Dialog>
  )
}
