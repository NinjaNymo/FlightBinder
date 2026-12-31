import { useEffect, useRef, useState } from 'react'
import type { Action, Bindings } from '../../shared/dcs.ts'
import type { Content, Picture } from '../../shared/procedures.ts'
import { api, ApiError, messageOf } from '../api.ts'
import { usePictureDrafts } from '../pictures.ts'
import { Footer } from './CategoryDialogs.tsx'
import { Notice } from './Notice.tsx'
import { PictureListEditor } from './Pictures.tsx'
import { Button } from './ui/button.tsx'
import { Dialog } from './ui/dialog.tsx'
import { Tabs } from './ui/tabs.tsx'

type Props = { aircraftId: string; data: Bindings; action: Action; content?: Content; refresh: () => Promise<Bindings>; onClose: () => void }
type Changed = { details: boolean; categories: boolean; pictures: boolean }

const sameItems = (a: string[], b: string[]) => a.length === b.length && a.every((item) => b.includes(item))
const samePictures = (a: Picture[] = [], b: Picture[] = []) => JSON.stringify(a) === JSON.stringify(b)
const picturesOf = (content: Content, action: string) => content.actionImages.find((item) => item.action === action)?.images ?? []

/** Edits everything the pilot can add to a DCS action. All tabs are saved together or not at all. */
export function EditActionDialog({ aircraftId, data, action, content, refresh, onClose }: Props) {
  // What was opened, so a change saved elsewhere is always detected.
  const [base, setBase] = useState(action)
  const [basePictures, setBasePictures] = useState(() => content && picturesOf(content, action.id))
  if (!basePictures && content) setBasePictures(picturesOf(content, action.id))

  const [alias, setAlias] = useState(action.alias)
  const [description, setDescription] = useState(action.description)
  const [categories, setCategories] = useState(action.categories)
  const [ownPictures, setPictures] = useState<Picture[]>()
  const pictures = ownPictures ?? basePictures
  const next = useRef(1)
  const drafts = usePictureDrafts(aircraftId, () => `new-${next.current++}`)

  // The alias takes the focus as the window opens, so the window itself cannot tell where it was before.
  const [opener] = useState(() => document.activeElement)
  useEffect(() => () => void setTimeout(() => opener instanceof HTMLElement && opener.focus()), [opener])

  const [conflict, setConflict] = useState<Changed>()
  const [leaving, setLeaving] = useState(false)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string>()
  const changed: Changed = {
    details: alias !== base.alias || description !== base.description,
    categories: !sameItems(categories, base.categories),
    pictures: !samePictures(pictures, basePictures),
  }
  const anyChange = Object.values(changed).some(Boolean)
  const close = () => (anyChange && !leaving ? setLeaving(true) : onClose())

  /** Loads what was saved elsewhere. Tabs the pilot did not change show it, the others keep the pilot's version. */
  async function compare() {
    const [bindings, latest] = await Promise.all([refresh(), api.content(aircraftId)])
    const newest = bindings.actions.find(({ id }) => id === action.id)
    if (!newest) return false
    const saved = picturesOf(latest, action.id)
    if (!changed.details) {
      setAlias(newest.alias)
      setDescription(newest.description)
    }
    setCategories(changed.categories ? categories.filter((id) => bindings.categories.some((item) => item.id === id)) : newest.categories)
    // A picture deleted elsewhere no longer has a file, so it cannot be saved again.
    setPictures(changed.pictures ? pictures?.filter(({ id }) => id.startsWith('new-') || saved.some((item) => item.id === id)) : undefined)
    setConflict({
      details: changed.details && newest.version !== base.version,
      categories: changed.categories && !(sameItems(newest.categories, base.categories) && categories.every((id) => bindings.categories.some((item) => item.id === id))),
      pictures: changed.pictures && !samePictures(saved, basePictures),
    })
    setBase(newest)
    setBasePictures(saved)
    return true
  }

  async function save() {
    if (!anyChange || saving) return
    setSaving(true)
    setProblem(undefined)
    try {
      await api.saveAction(aircraftId, {
        action: action.id,
        details: changed.details ? { version: base.version, alias, description } : undefined,
        categories: changed.categories ? { categories, previous: base.categories } : undefined,
        pictures: changed.pictures && pictures && basePictures ? { images: pictures, previous: basePictures, uploads: drafts.uploadsFor(pictures) } : undefined,
      })
    } catch (error) {
      const compared = error instanceof ApiError && error.code === 'stale' && (await compare().catch(() => false))
      if (!compared) setProblem(messageOf(error))
      setSaving(false)
      return
    }
    await refresh().catch(() => {})
    onClose()
  }

  const field = 'mt-1 w-full rounded border border-line bg-canvas px-3 py-2'
  const general = (
    // Enter in the alias saves, as in other small forms.
    <form className="flex h-full flex-col gap-4" onSubmit={(event) => { event.preventDefault(); void save() }}>
      <div>
        <label htmlFor="alias" className="text-sm font-medium">Alias</label>
        <input id="alias" value={alias} maxLength={80} autoFocus autoComplete="off" onChange={(event) => setAlias(event.target.value)} className={field} />
        <p className="mt-1 text-xs text-muted">A shorter name of your own. The DCS name stays visible.</p>
      </div>
      <div className="flex min-h-32 flex-1 flex-col">
        <label htmlFor="description" className="text-sm font-medium">Description</label>
        <textarea id="description" value={description} maxLength={5000} onChange={(event) => setDescription(event.target.value)} className={`${field} flex-1 resize-none`} />
      </div>
    </form>
  )
  const groups = data.categories.length ? data.categories.map((category) => (
    <label key={category.id} className="flex cursor-pointer items-center gap-3 rounded px-2 py-1.5 hover:bg-raised">
      <input type="checkbox" checked={categories.includes(category.id)} onChange={(event) => setCategories(event.target.checked ? [...categories, category.id] : categories.filter((id) => id !== category.id))} />
      <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: category.color }} />
      {category.name}
    </label>
  )) : <p className="text-muted">There are no categories yet. Add one under Edit categories.</p>

  return (
    <Dialog title="Edit action" description={action.name} size="medium" onClose={close}>
      {conflict && (
        <div className="mb-4">
          <Notice title="Changed somewhere else">
            <p>Another browser saved changes to this action while you were editing. Nothing has been overwritten. If you save yours, it replaces:</p>
            <div className="mt-2 max-h-40 space-y-1 overflow-y-auto break-words">
              {conflict.details && (
                <>
                  <p><span className="text-muted">Saved alias:</span> {base.alias || 'none'}</p>
                  <p className="whitespace-pre-wrap"><span className="text-muted">Saved description:</span> {base.description || 'none'}</p>
                </>
              )}
              {conflict.categories && <p><span className="text-muted">Saved categories:</span> {data.categories.filter(({ id }) => base.categories.includes(id)).map(({ name }) => name).join(', ') || 'none'}</p>}
              {conflict.pictures && <p><span className="text-muted">Saved pictures:</span> {basePictures?.length || 'none'}. Pictures that were deleted there are no longer in your list.</p>}
            </div>
            <Button variant="outline" className="mt-3" onClick={onClose}>Discard mine and keep the saved version</Button>
          </Notice>
        </div>
      )}
      <Tabs
        label="Parts of this action"
        tabs={[
          { id: 'general', title: 'General', content: general },
          { id: 'categories', title: 'Categories', content: groups },
          { id: 'pictures', title: 'Cockpit pictures', content: pictures ? <PictureListEditor pictures={pictures} onChange={setPictures} drafts={drafts} /> : <p className="text-muted">The pictures are not loaded.</p> },
        ]}
      />
      {problem && <p role="alert" className="mt-4 text-sm text-warning">{problem}</p>}
      <Footer leaving={leaving} canSave={anyChange && !saving} saveLabel={saving ? 'Saving…' : conflict ? 'Save mine instead' : 'Save'} onStay={() => setLeaving(false)} onDiscard={onClose} onCancel={close} onSave={() => void save()} />
    </Dialog>
  )
}
