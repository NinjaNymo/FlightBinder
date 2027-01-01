import { useState } from 'react'
import { contains, cropFrom, detailOf, rootsOf } from '../../cockpit/panels.ts'
import type { CloseUp } from '../../cockpit/pictures.ts'
import type { CockpitView, CockpitViews } from '../../shared/cockpit-views.ts'
import type { DetailSave, Picture } from '../../shared/procedures.ts'
import { messageOf } from '../api.ts'
import type { PictureDrafts } from '../pictures.ts'
import { ViewImage } from './CockpitView.tsx'
import { Notice } from './Notice.tsx'
import { Button } from './ui/button.tsx'

/** What the pilot chose for the detailed view. It is saved with the entry. */
export type DetailDraft = DetailSave & { upload?: Picture }
type Shown = Pick<CockpitView, 'image' | 'width' | 'height' | 'crop'> & { url?: string }

type Props = {
  aircraftId: string
  entryId?: string
  /** Absent if the virtual cockpit could not be read. */
  cockpit?: CockpitViews
  closeUps: CloseUp[]
  pictures: { label: string; picture: Picture }[]
  drafts: PictureDrafts
  value?: DetailDraft
  onChange: (value?: DetailDraft) => void
  onEdit: (view: string) => void
}

/** Gives an entry a view of its own inside, such as the controls on a radio. Other views and pictures never change. */
export function DetailedViewTab({ aircraftId, entryId, cockpit, closeUps, pictures, drafts, value, onChange, onEdit }: Props) {
  const [problem, setProblem] = useState<string>()
  const [deleting, setDeleting] = useState(false)
  if (!cockpit) return <p className="text-sm text-muted">The virtual cockpit could not be read, so its detailed views cannot be changed.</p>
  const { views } = cockpit
  const current = entryId ? detailOf(entryId, views) : undefined
  // What the pilot saw at the first choice. It stays the same if newer content loads before saving, so the server can refuse.
  const seen = value ? { version: value.version, previous: value.previous } : { version: cockpit.version, previous: current?.id }
  const regions = (view: CockpitView) => `${view.regions.length} marked ${view.regions.length === 1 ? 'item' : 'items'}`
  const thumb = ({ url, image, width, height, crop }: Shown) => (
    <span className="relative block max-w-full overflow-hidden rounded border border-line" style={{ aspectRatio: `${width} / ${height}`, width: `min(15rem, calc(10rem * ${width / height}))` }}>
      <ViewImage src={url ?? `/api/aircraft/${aircraftId}/images/${image}`} crop={crop} alt="" />
    </span>
  )
  const choose = (next: DetailSave['next'], upload?: Picture) => {
    setProblem(undefined)
    onChange({ ...seen, old: value?.old, next, upload })
  }

  const next = value?.next
  if (next) {
    const closeUp = 'region' in next ? closeUps.find(({ region }) => region.id === next.region) : undefined
    const linked = 'link' in next ? views.find(({ id }) => id === next.link) : undefined
    const picture = 'picture' in next ? pictures.find((item) => item.picture.id === next.picture)?.picture : value?.upload
    const shown: Shown | undefined = closeUp ? cropFrom(closeUp.view, closeUp.region) : linked ?? (picture && { ...picture, image: '', url: drafts.urlOf(picture) })
    return (
      <div className="space-y-3 text-sm">
        {shown && thumb(shown)}
        <p>{linked ? `“${linked.name}” becomes the detailed view and leaves the top level` : 'This becomes the detailed view'} when you save the entry.</p>
        <p className="text-muted">Then select <strong>Explore panel</strong> in its details. To mark the items inside, select <strong>Edit cockpit</strong> in the virtual cockpit, or <strong>Edit panel</strong> if it opened in a window.</p>
        <Button variant="outline" className="h-8" onClick={() => onChange(value?.old && { ...seen, old: value.old })}>Choose something else</Button>
      </div>
    )
  }
  if (current && !value?.old) {
    return (
      <div className="space-y-3 text-sm">
        {thumb(current)}
        <p><strong>{current.name}</strong> <span className="text-muted">· {regions(current)}</span></p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="h-8" onClick={() => onEdit(current.id)}>Edit panel</Button>
          <Button variant="outline" className="h-8" title="Keeps the view and its regions at the top level of the virtual cockpit" onClick={() => onChange({ ...seen, old: 'keep' })}>Unlink</Button>
          <Button variant="outline" className="h-8" onClick={() => setDeleting(true)}>Delete detailed view</Button>
        </div>
        {deleting && (
          <Notice title="Delete the detailed view when you save?">
            <p>Its {regions(current)} lose their place there. Their entries, and the pictures of this entry, stay.</p>
            <div className="mt-3 flex gap-2">
              <Button variant="outline" autoFocus onClick={() => setDeleting(false)}>Keep it</Button>
              <Button variant="danger" onClick={() => { setDeleting(false); onChange({ ...seen, old: 'delete' }) }}>Delete when saving</Button>
            </div>
          </Notice>
        )}
      </div>
    )
  }

  const linkable = rootsOf(views).filter((view) => !entryId || !contains(view, entryId, views))
  const choice = 'cursor-pointer rounded p-1 text-left hover:bg-raised'
  return (
    <div className="space-y-5 text-sm">
      {current && value?.old && (
        <div className="flex flex-wrap items-center gap-3 rounded border border-warning px-3 py-2">
          <p>{value.old === 'delete' ? `“${current.name}” is deleted when you save.` : `“${current.name}” moves to the top level when you save.`}</p>
          <Button variant="outline" className="h-8" onClick={() => onChange(undefined)}>Undo</Button>
        </div>
      )}
      <p className="text-muted">Optional. A closer picture of this item, on which you can mark the controls inside it. Choose where it comes from. Nothing is copied or changed.</p>
      {closeUps.length > 0 && (
        <section>
          <h3 className="mb-1 font-medium">From the virtual cockpit</h3>
          <div className="flex flex-wrap gap-3">
            {closeUps.map(({ view, region }) => (
              <button key={region.id} type="button" aria-label={`Use the region in ${view.name}`} onClick={() => choose({ region: region.id })} className={choice}>
                {thumb(cropFrom(view, region))}<span className="mt-1 block text-muted">Region in {view.name}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {pictures.length > 0 && (
        <section>
          <h3 className="mb-1 font-medium">From the pictures of this entry</h3>
          <div className="flex flex-wrap gap-3">
            {pictures.map(({ label, picture }) => (
              <button key={picture.id} type="button" aria-label={`Use ${label}`} onClick={() => choose({ picture: picture.id })} className={choice}>
                {thumb({ ...picture, image: '', url: drafts.urlOf(picture) })}<span className="mt-1 block max-w-60 break-words text-muted">{label}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      <section>
        <h3 className="mb-1 font-medium">Another picture</h3>
        <label className="inline-block cursor-pointer rounded border border-line px-3 py-1.5 text-accent focus-within:outline-2 focus-within:outline-accent hover:bg-raised">
          Upload for the detailed view
          <input
            type="file" accept="image/png,image/jpeg,image/webp" className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) drafts.add(file).then((picture) => choose({ upload: picture.id, width: picture.width, height: picture.height }, picture), (error) => setProblem(messageOf(error)))
            }}
          />
        </label>
        {problem && <p role="alert" className="mt-2 text-warning">{problem}</p>}
      </section>
      {linkable.length > 0 && (
        <section>
          <h3 className="mb-1 font-medium">A view you already have</h3>
          <select aria-label="Link an existing view" value="" onChange={(event) => event.target.value && choose({ link: event.target.value })} className="h-9 max-w-full rounded border border-line bg-canvas px-2">
            <option value="">Choose a view…</option>
            {linkable.map((view) => <option key={view.id} value={view.id}>{view.name} ({regions(view)})</option>)}
          </select>
          <p className="mt-1 text-muted">It keeps its regions, but is opened from this entry instead of the top level.</p>
        </section>
      )}
    </div>
  )
}
