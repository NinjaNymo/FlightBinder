import { ExternalLink, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { Citation, Source, SourceDraft } from '../../shared/procedures.ts'
import { api, messageOf } from '../api.ts'
import { cn } from '../lib/utils.ts'
import { Button } from './ui/button.tsx'
import { Dialog } from './ui/dialog.tsx'

const field = 'h-8 rounded border border-line bg-canvas px-2 text-sm'

export function CreditLine({ citation, sources }: { citation: Citation; sources: Source[] }) {
  const source = sources.find(({ id }) => id === citation.source)
  if (!source) return <span className="text-warning">Source no longer available{citation.place && `, ${citation.place}`}</span>
  return (
    <span className="break-words">
      {source.link ? <a href={source.link} target="_blank" rel="noreferrer" className="text-accent underline">{source.title}<ExternalLink aria-label="opens in a new tab" className="ml-1 inline size-3" /></a> : source.title}
      {citation.place && `, ${citation.place}`}{source.author && ` · ${source.author}`}{source.note && ` · ${source.note}`}
    </span>
  )
}

export function SourceList({ citations, sources }: { citations: Citation[]; sources: Source[] }) {
  return <ul className="space-y-1 text-sm">{citations.map((citation, index) => <li key={index}><CreditLine citation={citation} sources={sources} /></li>)}</ul>
}

/** Chooses a source, or creates one without leaving the page. */
function SourceSelect({ label, value, extra, sources, onChange }: { label: string; value: string; extra?: { value: string; label: string }[]; sources: Source[]; onChange: (value: string) => void }) {
  const [adding, setAdding] = useState(false)
  const [added, setAdded] = useState<Source[]>([])
  const all = [...sources, ...added.filter(({ id }) => !sources.some((source) => source.id === id))]
  return (
    <>
      <select aria-label={label} value={value} onChange={(event) => (event.target.value === 'new' ? setAdding(true) : onChange(event.target.value))} className={cn(field, 'min-w-0 flex-1')}>
        {extra?.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        {value && !extra?.some((item) => item.value === value) && !all.some(({ id }) => id === value) && <option value={value}>Source no longer available</option>}
        {all.map((source) => <option key={source.id} value={source.id}>{source.title}</option>)}
        <option value="new">New source…</option>
      </select>
      {adding && <SourceDialog onClose={() => setAdding(false)} onSaved={(source) => { setAdded([...added, source]); setAdding(false); onChange(source.id) }} />}
    </>
  )
}

const Place = ({ label, value, onChange }: { label: string; value?: string; onChange: (value?: string) => void }) => (
  <input aria-label={label} placeholder="Page or time" value={value ?? ''} maxLength={300} onChange={(event) => onChange(event.target.value || undefined)} className={cn(field, 'w-32')} />
)

export function CreditEditor({ label, personal, citation, sources, onChange }: { label: string; personal?: boolean; citation?: Citation; sources: Source[]; onChange: (personal: boolean, citation?: Citation) => void }) {
  return (
    <div className="flex gap-2">
      <SourceSelect
        label={`Credit for ${label}`}
        value={citation?.source ?? (personal ? 'own' : '')}
        extra={[{ value: '', label: 'No source given' }, { value: 'own', label: 'My own picture' }]}
        sources={sources}
        onChange={(value) => (value === 'own' || !value ? onChange(value === 'own') : onChange(false, { ...citation, source: value }))}
      />
      {citation && <Place label={`Page or time for ${label}`} value={citation.place} onChange={(place) => onChange(false, { source: citation.source, ...(place && { place }) })} />}
    </div>
  )
}

export function CitationsEditor({ citations, sources, onChange }: { citations: Citation[]; sources: Source[]; onChange: (citations: Citation[]) => void }) {
  const update = (index: number, citation: Citation) => onChange(citations.map((item, other) => (other === index ? citation : item)))
  return (
    <div className="space-y-2">
      {citations.map((citation, index) => (
        <div key={index} className="flex gap-2">
          <SourceSelect label={`Source ${index + 1}`} value={citation.source} sources={sources} onChange={(source) => update(index, { ...citation, source })} />
          <Place label={`Page or time of source ${index + 1}`} value={citation.place} onChange={(place) => update(index, { source: citation.source, ...(place && { place }) })} />
          <Button variant="ghost" size="icon" className="size-8" aria-label={`Remove source ${index + 1}`} onClick={() => onChange(citations.filter((_, other) => other !== index))}><Trash2 aria-hidden="true" /></Button>
        </div>
      ))}
      <div className="flex"><SourceSelect label="Add a source" value="" extra={[{ value: '', label: 'Add a source…' }]} sources={sources} onChange={(source) => source && onChange([...citations, { source }])} /></div>
    </div>
  )
}

export function SourceDialog({ source, onClose, onSaved }: { source?: Source; onClose: () => void; onSaved: (source: Source) => void }) {
  const [draft, setDraft] = useState<SourceDraft>({ title: source?.title ?? '', author: source?.author ?? '', link: source?.link ?? '', note: source?.note ?? '' })
  const [problem, setProblem] = useState<string>()
  const input = (key: keyof SourceDraft, label: string, placeholder: string) => (
    <label className="block text-sm font-medium">{label}
      <input value={draft[key]} autoFocus={key === 'title'} maxLength={key === 'title' ? 120 : 300} placeholder={placeholder} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} className="mt-1 h-10 w-full rounded border border-line bg-canvas px-3 font-normal" />
    </label>
  )
  return (
    <Dialog title={source ? 'Edit source' : 'New source'} description="A manual, video or website you can credit in any procedure." onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          // The page behind this window may be a form too.
          event.stopPropagation()
          api.saveSource(draft, source).then(onSaved, (error) => setProblem(messageOf(error)))
        }}
      >
        {input('title', 'Title', 'Flight manual')}
        {input('author', 'Author or creator', '')}
        {input('link', 'Link', 'https://')}
        {input('note', 'Credit or reuse note', '')}
        {problem && <p role="alert" className="text-sm text-warning">{problem}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={!draft.title.trim()}>Save source</Button>
        </div>
      </form>
    </Dialog>
  )
}

export function ManageSourcesDialog({ sources, onClose }: { sources: Source[]; onClose: () => void }) {
  const [open, setOpen] = useState<Source | 'new'>()
  const [problem, setProblem] = useState<string>()
  return (
    <Dialog title="Sources" description="Shared by all aircraft. A change here updates every credit. Page numbers stay with each use." size="wide" onClose={onClose}>
      {!sources.length && <p className="text-muted">No sources yet.</p>}
      <ul className="divide-y divide-line">
        {sources.map((source) => (
          <li key={source.id} className="flex items-center justify-between gap-3 py-2">
            <CreditLine citation={{ source: source.id }} sources={sources} />
            <span className="flex shrink-0 gap-2">
              <Button variant="outline" aria-label={`Edit ${source.title}`} onClick={() => setOpen(source)}>Edit</Button>
              <Button variant="outline" aria-label={`Delete ${source.title}`} onClick={() => { setProblem(undefined); api.removeSource(source).catch((error) => setProblem(messageOf(error))) }}>Delete</Button>
            </span>
          </li>
        ))}
      </ul>
      {problem && <p role="alert" className="mt-3 text-sm text-warning">{problem}</p>}
      <div className="mt-5 flex justify-end"><Button onClick={() => setOpen('new')}>New source</Button></div>
      {open && <SourceDialog source={open === 'new' ? undefined : open} onClose={() => setOpen(undefined)} onSaved={() => setOpen(undefined)} />}
    </Dialog>
  )
}
