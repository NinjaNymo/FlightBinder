import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { allPictures, clearLostDefaults, closeUpsOf, type CloseUp, type State } from '../../cockpit/pictures.ts'
import { detailOf } from '../../cockpit/panels.ts'
import { viewsOf } from '../../cockpit/regions.ts'
import { actionsMentioning, usesOf, usesOfState } from '../../procedures/document.ts'
import type { Bindings } from '../../shared/dcs.ts'
import type { CockpitEntry, Content, Picture, SavedCockpitEntry } from '../../shared/procedures.ts'
import { api, ApiError, messageOf, SAVED } from '../api.ts'
import { usePictureDrafts, type PictureDrafts } from '../pictures.ts'
import { Footer } from './CategoryDialogs.tsx'
import { CloseUpPicture } from './CloseUp.tsx'
import { DetailedViewTab, type DetailDraft } from './DetailedViewTab.tsx'
import { Notice } from './Notice.tsx'
import { PictureListEditor } from './Pictures.tsx'
import { PictureSelect } from './PictureSelect.tsx'
import { ReferenceSearch } from './ReferenceSearch.tsx'
import { Button } from './ui/button.tsx'
import { Dialog } from './ui/dialog.tsx'
import { Tabs } from './ui/tabs.tsx'
import { ViewEditorDialog } from './ViewEditorDialog.tsx'

const field = 'mt-1 w-full rounded border border-line bg-canvas px-3 py-2 font-normal'
const empty: CockpitEntry = { name: '', location: '', description: '', images: [], actions: [], states: [] }
const toDraft = ({ id: _, version: __, ...rest }: SavedCockpitEntry): CockpitEntry => rest

type Props = {
  aircraftId: string
  content: Content
  bindings?: Bindings
  entry?: SavedCockpitEntry
  start?: Pick<CockpitEntry, 'name'>
  /** Explains how saving the entry relates to other unsaved work. */
  note?: string
  /** Inside the cockpit editor, which adds detailed views itself. Changing the views here would make its unsaved regions outdated. */
  inCockpitEditor?: boolean
  onClose: () => void
  onSaved: (entry: SavedCockpitEntry) => void
  /** Called after the pilot deleted the entry. Without it, the entry cannot be deleted here. */
  onDeleted?: () => void
}

/** Creates or edits a cockpit entry. All tabs are saved together or not at all. */
export function EntryDialog({ aircraftId, content, bindings, entry, start, note, inCockpitEditor = false, onClose, onSaved, onDeleted }: Props) {
  // What was opened, so a change saved elsewhere is always detected.
  const [version, setVersion] = useState(entry?.version)
  const [base, setBase] = useState<CockpitEntry>(() => (entry ? toDraft(entry) : { ...empty, ...start }))
  const [draft, setDraft] = useState(base)
  const [detailDraft, setDetailDraft] = useState<DetailDraft>()
  const [editingView, setEditingView] = useState<string>()
  const [picking, setPicking] = useState(false)
  const [conflict, setConflict] = useState(false)
  /** The cockpit changed after a detailed view was chosen, so the choice was cleared. */
  const [outdated, setOutdated] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string>()
  const next = useRef(1)
  const newId = () => `new-${next.current++}`
  const drafts = usePictureDrafts(aircraftId, newId)

  // The name takes the focus as the window opens, so the window itself cannot tell where it was before.
  // A procedure editor takes the focus back itself, and keeps it.
  const [opener] = useState(() => document.activeElement)
  useEffect(() => () => void setTimeout(() => {
    if (opener instanceof HTMLElement && (!document.activeElement || document.activeElement === document.body)) opener.focus()
  }), [opener])

  // A picture chosen for the detailed view may have been removed from the entry again.
  const source = detailDraft?.next
  const lostSource = !!source && 'picture' in source && !allPictures(draft).some(({ id }) => id === source.picture)
  const detail: DetailDraft | undefined = lostSource ? detailDraft?.old && { version: detailDraft.version, previous: detailDraft.previous, old: detailDraft.old } : detailDraft
  const changed = JSON.stringify(draft) !== JSON.stringify(base) || !!detail
  const set = (part: Partial<CockpitEntry>) => setDraft((current) => clearLostDefaults({ ...current, ...part }))
  const setStates = (change: (states: State[]) => State[]) => setDraft((current) => clearLostDefaults({ ...current, states: change(current.states) }))
  const close = () => (changed && !leaving ? setLeaving(true) : onClose())

  const names = draft.states.map(({ name }) => name.trim().toLowerCase())
  const missing = !draft.name.trim() ? 'Enter a name under General.'
    : names.includes('') ? 'Give every state a name, or remove it.'
    : new Set(names).size !== names.length ? 'Two states have the same name.'
    : undefined
  const canSave = !missing && !saving && (!entry || changed || conflict)
  const closeUps = entry && closeUpsOf(entry.id, content.cockpitViews?.views ?? [])
  const removedStates = base.states.flatMap((state) => {
    if (draft.states.some(({ id }) => id === state.id)) return []
    const uses = [
      ...usesOfState(state.id, content.procedures).map(({ name }) => name),
      ...actionsMentioning(bindings?.actions ?? [], ({ stateId }) => stateId === state.id).map(({ alias, name }) => alias || name.trim()),
    ]
    return uses.length ? [{ state, uses }] : []
  })

  /** Loads what was saved elsewhere, so the pilot can decide which version to keep. */
  async function compare() {
    const newest = await api.content(aircraftId)
    // A choice made before the cockpit changed is never repeated, because it could delete what was added since.
    const viewsChanged = !!detail && newest.cockpitViews?.version !== detail.version
    if (viewsChanged) {
      setDetailDraft(undefined)
      setOutdated(true)
      // Loads the newest views into the page, so the pilot can choose again.
      dispatchEvent(new Event(SAVED))
    }
    if (!entry) return viewsChanged
    const latest = newest.cockpit.find(({ id }) => id === entry.id)
    if (!latest) return false
    if (latest.version === version) return viewsChanged
    // A picture deleted elsewhere no longer has a file, so it cannot be saved again.
    const saved = allPictures(latest)
    const available = (images: Picture[]) => images.filter(({ id }) => id.startsWith('new-') || saved.some((picture) => picture.id === id))
    setDraft((current) => clearLostDefaults({ ...current, images: available(current.images), states: current.states.map((state) => ({ ...state, images: available(state.images) })) }))
    setVersion(latest.version)
    setBase(toDraft(latest))
    setConflict(true)
    return true
  }

  async function save() {
    if (!canSave) return
    setSaving(true)
    setProblem(undefined)
    try {
      onSaved(await api.saveCockpit(aircraftId, entry?.id, {
        version, entry: draft, uploads: drafts.uploadsFor([...allPictures(draft), ...(detail?.upload ? [detail.upload] : [])]),
        detail: detail && { version: detail.version, previous: detail.previous, old: detail.old, next: detail.next },
      }))
    } catch (error) {
      const compared = error instanceof ApiError && error.code === 'stale' && (await compare().catch(() => false))
      if (!compared) setProblem(messageOf(error))
      setSaving(false)
    }
  }

  const general = (
    // Enter in a single line saves, as in other small forms.
    <form className="flex h-full flex-col gap-4 text-sm font-medium" onSubmit={(event) => { event.preventDefault(); void save() }}>
      <div className="grid grid-cols-2 gap-4">
        <label>Name<input autoFocus value={draft.name} maxLength={120} autoComplete="off" onChange={(event) => set({ name: event.target.value })} className={field} /></label>
        <label>Location<input value={draft.location} maxLength={300} placeholder="Left console, front" onChange={(event) => set({ location: event.target.value })} className={field} /></label>
      </div>
      <label className="flex min-h-32 flex-1 flex-col">Description
        <textarea value={draft.description} maxLength={20_000} placeholder="What it does, how to use it, or what to look for" onChange={(event) => set({ description: event.target.value })} className={`${field} flex-1 resize-none`} />
      </label>
      {/* Lets Enter submit without a second visible button. */}
      <button type="submit" hidden />
    </form>
  )
  const pictures = (
    <div className="space-y-5">
      <p className="text-sm text-muted">Optional. Pictures of the item in general. Pictures of one state, such as ON, belong under States.</p>
      <PictureListEditor pictures={draft.images} onChange={(images) => set({ images })} drafts={drafts} />
      {!!closeUps?.length && (
        <section>
          <h3 className="mb-1 text-sm font-medium">Close-ups from the virtual cockpit</h3>
          <p className="mb-2 text-sm text-muted">Shown automatically for every region linked to this entry.</p>
          <div className="flex flex-wrap gap-4">{closeUps.map((closeUp) => <CloseUpPicture key={closeUp.region.id} aircraftId={aircraftId} name={draft.name} closeUp={closeUp} />)}</div>
        </section>
      )}
      {(allPictures(draft).length > 0 || !!closeUps?.length || draft.picture) && (
        <PictureSelect
          label="Show first" none="Automatic" value={draft.picture} closeUps={content.cockpitViews && (closeUps ?? [])} onChange={(picture) => set({ picture })}
          groups={[{ title: 'Pictures', pictures: draft.images }, ...draft.states.map(({ name, images }) => ({ title: `State ${name || 'without a name'}`, pictures: images }))]}
        />
      )}
    </div>
  )
  const attached = [
    ...draft.images.map((picture, index) => ({ picture, label: picture.caption || picture.state || `picture ${index + 1}` })),
    ...draft.states.flatMap(({ name, images }) => images.map((picture, index) => ({ picture, label: `${name || 'State'}: ${picture.caption || `picture ${index + 1}`}` }))),
  ]
  const detailedView = (
    <DetailedViewTab
      aircraftId={aircraftId} entryId={entry?.id} cockpit={content.cockpitViews} closeUps={closeUps ?? []} pictures={attached} drafts={drafts}
      value={detail} onChange={(value) => { setDetailDraft(value); setOutdated(false) }} onEdit={setEditingView}
    />
  )
  const actions = (
    <div>
      <p className="mb-3 text-sm text-muted">Optional. The DCS actions that operate this item. Their current bindings are shown with it.</p>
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
    </div>
  )

  return (
    <Dialog title={entry ? 'Edit cockpit entry' : 'New cockpit entry'} description={entry?.name} size="wide" onClose={close}>
      {note && <p className="mb-4 rounded border border-line px-3 py-2 text-sm text-muted">{note}</p>}
      {conflict && (
        <div className="mb-4">
          <Notice title="Changed somewhere else">
            <p>Another browser saved changes to this entry while you were editing. Nothing has been overwritten. If you save yours, it replaces the whole saved entry. Pictures that were deleted there are no longer in your version.</p>
            <Button variant="outline" className="mt-3" onClick={onClose}>Discard mine and keep the saved version</Button>
          </Notice>
        </div>
      )}
      {outdated && (
        <div className="mb-4">
          <Notice title="The virtual cockpit was changed somewhere else">
            <p>Nothing was saved, and your choice for the detailed view was cleared. Your other changes are still here. Open <strong>Detailed view</strong> to see the newest version, and choose again if you still want to.</p>
          </Notice>
        </div>
      )}
      <Tabs
        label="Parts of this entry"
        tall
        tabs={[
          { id: 'general', title: 'General', content: general },
          { id: 'pictures', title: 'Pictures', content: pictures },
          { id: 'states', title: 'States', content: <StatesEditor states={draft.states} entryPictures={draft.images} closeUps={content.cockpitViews && (closeUps ?? [])} drafts={drafts} newId={newId} onChange={setStates} /> },
          ...(inCockpitEditor ? [] : [{ id: 'detail', title: 'Detailed view', content: detailedView }]),
          { id: 'actions', title: 'Related actions', content: actions },
        ]}
      />
      {removedStates.map(({ state, uses }) => (
        <p key={state.id} className="mt-3 text-sm text-warning">{state.name} is used in {uses.join(', ')}. The text there stays, but marks the state as removed.</p>
      ))}
      {missing && (changed || !!entry) && <p className="mt-3 text-sm text-warning">{missing}</p>}
      {problem && <p role="alert" className="mt-3 text-sm text-warning">{problem}</p>}
      <Footer
        apart={entry && onDeleted && <Button variant="outline" className="text-danger" disabled={saving} onClick={() => setDeleting(true)}><Trash2 aria-hidden="true" />Delete entry</Button>}
        leaving={leaving} canSave={canSave} saveLabel={saving ? 'Saving…' : conflict ? 'Save mine instead' : 'Save entry'} onStay={() => setLeaving(false)} onDiscard={onClose} onCancel={close} onSave={() => void save()}
      />
      {deleting && entry && onDeleted && <DeleteEntry aircraftId={aircraftId} entry={{ ...entry, version: version ?? entry.version }} content={content} bindings={bindings} unsaved={changed} onClose={() => setDeleting(false)} onDeleted={onDeleted} />}
      {editingView && <ViewEditorDialog aircraftId={aircraftId} content={content} bindings={bindings} view={editingView} onClose={() => setEditingView(undefined)} />}
    </Dialog>
  )
}

/** Asks before deleting an entry everywhere, and lists what refers to it. Removing a mention from a text is something else. */
function DeleteEntry({ aircraftId, entry, content, bindings, unsaved, onClose, onDeleted }: {
  aircraftId: string; entry: SavedCockpitEntry; content: Content; bindings?: Bindings; unsaved: boolean; onClose: () => void; onDeleted: () => void
}) {
  const [problem, setProblem] = useState<string>()
  const views = content.cockpitViews?.views ?? []
  const uses = usesOf('cockpit', entry.id, content.procedures).map(({ procedure }) => procedure.name)
  const actions = actionsMentioning(bindings?.actions ?? [], ({ kind, id }) => kind === 'cockpit' && id === entry.id).map(({ alias, name }) => alias || name.trim())
  const places = viewsOf(entry.id, views).map(({ name }) => name)
  const detail = detailOf(entry.id, views)?.name
  const remove = () => api.removeItem(aircraftId, 'cockpit', entry).then(onDeleted, (error) =>
    setProblem(`${messageOf(error)}${error instanceof ApiError && error.code === 'stale' ? ' Nothing was deleted. Close the editor and open the entry again to see the newest version.' : ''}`))
  return (
    <Dialog title="Delete entry?" onClose={onClose}>
      <Notice title="This cannot be undone">
        <p><strong className="break-words">{entry.name}</strong>, its states and its pictures will be permanently deleted from the cockpit reference.</p>
        {unsaved && <p className="mt-2">Your unsaved changes to it are lost too.</p>}
        {uses.length > 0 && <p className="mt-2">It is used in {uses.join(', ')}. Those steps keep the name but mark it as no longer available.</p>}
        {actions.length > 0 && <p className="mt-2">It is mentioned in the description of {actions.join(', ')}. The text stays, but marks it as no longer available.</p>}
        {places.length > 0 && <p className="mt-2">It is marked in {places.join(', ')}. Those regions stay, so you can link them to another entry.</p>}
        {detail && <p className="mt-2">Its detailed view “{detail}” stays with everything marked on it, at the top level of the virtual cockpit.</p>}
      </Notice>
      {problem && <p role="alert" className="mt-3 text-sm text-warning">{problem}</p>}
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" autoFocus onClick={onClose}>Cancel</Button>
        <Button variant="danger" onClick={() => void remove()}>Delete permanently</Button>
      </div>
    </Dialog>
  )
}

/** Named states, such as ON and OFF. One is open at a time. */
function StatesEditor({ states, entryPictures, closeUps, drafts, newId, onChange }: {
  states: State[]; entryPictures: Picture[]; closeUps?: CloseUp[]; drafts: PictureDrafts; newId: () => string; onChange: (change: (states: State[]) => State[]) => void
}) {
  const [open, setOpen] = useState<string>()
  const update = (id: string, part: Partial<State>) => onChange((current) => current.map((state) => (state.id === id ? { ...state, ...part } : state)))
  const move = (index: number, by: -1 | 1) => onChange((current) => {
    const ordered = [...current]
    ordered.splice(index + by, 0, ...ordered.splice(index, 1))
    return ordered
  })
  function add() {
    const id = newId()
    onChange((current) => [...current, { id, name: '', description: '', images: [] }])
    setOpen(id)
  }
  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted">Optional. What the item can show or be set to, such as ON and OFF. A procedure step can ask for one of them.</p>
      {states.length > 0 && (
        <ul className="space-y-2">
          {states.map((state, index) => {
            const title = state.name.trim() || `State ${index + 1}`
            const expanded = state.id === open
            const Icon = expanded ? ChevronDown : ChevronRight
            return (
              <li key={state.id} className="rounded border border-line">
                <div className="flex items-center gap-1 px-2 py-1">
                  <button type="button" aria-expanded={expanded} aria-label={`Edit state ${title}`} onClick={() => setOpen(expanded ? undefined : state.id)} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1 text-left">
                    <Icon aria-hidden="true" className="size-4 shrink-0 text-muted" />
                    <span className="min-w-0 font-medium break-words">{title}</span>
                    {state.images.length > 0 && <span className="shrink-0 text-xs text-muted">{state.images.length} {state.images.length === 1 ? 'picture' : 'pictures'}</span>}
                  </button>
                  <Button variant="ghost" size="icon" className="size-8" aria-label={`Move state ${title} up`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp aria-hidden="true" /></Button>
                  <Button variant="ghost" size="icon" className="size-8" aria-label={`Move state ${title} down`} disabled={index === states.length - 1} onClick={() => move(index, 1)}><ArrowDown aria-hidden="true" /></Button>
                  <Button variant="ghost" size="icon" className="size-8" aria-label={`Remove state ${title}`} onClick={() => onChange((current) => current.filter(({ id }) => id !== state.id))}><Trash2 aria-hidden="true" /></Button>
                </div>
                {expanded && (
                  <div className="space-y-3 border-t border-line p-3">
                    <label className="block font-medium">State name<input autoFocus={!state.name} value={state.name} maxLength={120} autoComplete="off" placeholder="ON" onChange={(event) => update(state.id, { name: event.target.value })} className={field} /></label>
                    <label className="block font-medium">State description
                      <textarea value={state.description} rows={2} maxLength={20_000} placeholder="What it means, or how to recognise it" onChange={(event) => update(state.id, { description: event.target.value })} className={field} />
                    </label>
                    <PictureListEditor pictures={state.images} onChange={(images) => update(state.id, { images })} drafts={drafts} />
                    {(state.images.length > 0 || entryPictures.length > 0 || !!closeUps?.length || state.picture) && (
                      <PictureSelect
                        label="Show first" none="Automatic" value={state.picture} closeUps={closeUps} onChange={(picture) => update(state.id, { picture })}
                        groups={[{ title: 'This state', pictures: state.images }, { title: 'The entry in general', pictures: entryPictures }]}
                      />
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <Button variant="outline" className="h-8" disabled={states.length >= 50} onClick={add}><Plus aria-hidden="true" />Add state</Button>
    </div>
  )
}
