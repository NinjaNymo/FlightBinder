import { ArrowDown, ArrowUp, GripVertical, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  emptyStep, insertStep, lineText, moveStep, removeSection, removeStep, shiftSection, shiftStep, stepsOf, stepTypes, updateSection, updateStep,
} from '../../procedures/document.ts'
import type { Bindings } from '../../shared/dcs.ts'
import type { HardwareDevice } from '../../shared/hardware.ts'
import type { CockpitEntry, Content, Procedure, SavedCockpitEntry, SavedProcedure, Step, StepType } from '../../shared/procedures.ts'
import { api, ApiError, messageOf } from '../api.ts'
import { cn } from '../lib/utils.ts'
import { unsaved } from '../navigation.ts'
import { usePictureDrafts, type PictureDrafts } from '../pictures.ts'
import { EntryDialog } from './CockpitWorkspace.tsx'
import { Notice } from './Notice.tsx'
import { PictureListEditor } from './Pictures.tsx'
import { LineView, ProcedureReader, TypeBadge } from './ProcedureReader.tsx'
import { ReferenceContext, RichTextEditor, type ReferenceTools } from './RichText.tsx'
import { CitationsEditor } from './Sources.tsx'
import { Button } from './ui/button.tsx'

type Props = {
  aircraftId: string
  saved?: SavedProcedure
  startStep?: string
  content: Content
  data?: Bindings
  hardware: HardwareDevice[]
  refreshBindings: () => Promise<Bindings>
  onSaved: (procedure: SavedProcedure) => void
  onClose: (stepId?: string) => void
}
type Creating = { start: Pick<CockpitEntry, 'name' | 'kind'>; finish: (entry?: SavedCockpitEntry) => void }

const toDraft = ({ name, sections }: SavedProcedure): Procedure => ({ name, sections })

export function ProcedureEditor({ aircraftId, saved, startStep, content, data, hardware, refreshBindings, onSaved, onClose }: Props) {
  const next = useRef(3)
  const newId = () => `new-${next.current++}`
  const [version, setVersion] = useState(saved?.version)
  const [savedId, setSavedId] = useState(saved?.id)
  const [base, setBase] = useState<Procedure>(() => (saved ? toDraft(saved) : { name: '', sections: [{ id: 'new-1', name: '', steps: [emptyStep('new-2')] }] }))
  const [draft, setDraft] = useState(base)
  const [active, setActive] = useState(startStep ?? stepsOf(base)[0]?.id)
  const [preview, setPreview] = useState(false)
  const [creating, setCreating] = useState<Creating>()
  const [added, setAdded] = useState<SavedCockpitEntry[]>([])
  const [dragging, setDragging] = useState<string>()
  const [over, setOver] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ text: string; kind: 'problem' | 'stale' | 'saved' }>()
  const pictures = usePictureDrafts(aircraftId, newId)

  const changed = JSON.stringify(draft) !== JSON.stringify(base)
  unsaved.active = changed
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (unsaved.active) event.preventDefault() }
    addEventListener('beforeunload', warn)
    return () => {
      unsaved.active = false
      removeEventListener('beforeunload', warn)
    }
  }, [])

  // An entry created from a mention is usable at once, before the content reloads.
  const known = useMemo<Content>(() => ({ ...content, cockpit: [...content.cockpit, ...added.filter(({ id }) => !content.cockpit.some((entry) => entry.id === id))] }), [content, added])
  const tools: ReferenceTools = {
    actions: data?.actions ?? [],
    content: known,
    create: (kind, name) => new Promise((resolve) => setCreating({
      start: { kind, name },
      finish: (entry) => {
        setCreating(undefined)
        if (entry) setAdded((current) => [...current, entry])
        resolve(entry)
      },
    })),
  }

  const change = (id: string, part: Partial<Step>) => setDraft((current) => updateStep(current, id, (step) => ({ ...step, ...part })))
  function addStep(sectionId: string, after?: string) {
    const step = emptyStep(newId())
    setDraft((current) => insertStep(current, sectionId, step, after))
    setActive(step.id)
  }

  async function save(over = version) {
    setSaving(true)
    setMessage(undefined)
    const at = stepsOf(draft).findIndex(({ id }) => id === active)
    try {
      const result = await api.saveProcedure(aircraftId, savedId, {
        version: over, procedure: draft, uploads: pictures.uploadsFor(stepsOf(draft).flatMap(({ images }) => images)),
      })
      setVersion(result.version)
      setSavedId(result.id)
      setBase(toDraft(result))
      setDraft(toDraft(result))
      setActive(stepsOf(result)[at]?.id)
      setMessage({ text: 'Saved', kind: 'saved' })
      onSaved(result)
    } catch (error) {
      setMessage({ text: messageOf(error), kind: error instanceof ApiError && error.code === 'stale' ? 'stale' : 'problem' })
    }
    setSaving(false)
  }
  async function resolveStale(keepMine: boolean) {
    try {
      const newest = (await api.content(aircraftId)).procedures.find(({ id }) => id === savedId)
      if (keepMine) return await save(newest?.version)
      if (!newest) return onClose()
      setVersion(newest.version)
      setBase(toDraft(newest))
      setDraft(toDraft(newest))
      setActive(stepsOf(newest)[0]?.id)
      setMessage(undefined)
    } catch (error) {
      setMessage({ text: messageOf(error), kind: 'problem' })
    }
  }

  const buttons = (
    <>
      {message?.kind === 'saved' && !changed && <span role="status" className="text-sm text-muted">Saved</span>}
      <Button variant="outline" aria-pressed={preview} onClick={() => setPreview(!preview)}>{preview ? 'Back to editing' : 'Preview'}</Button>
      <Button variant="outline" onClick={() => onClose(active)}>{changed ? 'Cancel' : 'Done'}</Button>
      <Button disabled={!changed || saving || !draft.name.trim()} onClick={() => void save()}>{saving ? 'Saving…' : 'Save'}</Button>
    </>
  )
  const problem = message && message.kind !== 'saved' && (
    <Notice title={message.kind === 'stale' ? 'Changed somewhere else' : 'Not saved'}>
      <p>{message.text}{message.kind === 'stale' && ' Nothing has been overwritten.'}</p>
      {message.kind === 'stale' && (
        <div className="mt-3 flex gap-2">
          <Button variant="outline" onClick={() => void resolveStale(true)}>Save mine instead</Button>
          <Button variant="outline" onClick={() => void resolveStale(false)}>Discard mine and load the newest</Button>
        </div>
      )}
    </Notice>
  )
  if (preview) {
    return (
      <div className="flex h-full min-h-0 flex-col gap-3">
        {problem}
        <div className="min-h-0 flex-1">
          <ProcedureReader aircraftId={aircraftId} procedure={draft} stepId={active} onStep={setActive} content={known} data={data} hardware={hardware} urlOf={pictures.urlOf} refreshBindings={refreshBindings} toolbar={buttons} />
        </div>
      </div>
    )
  }

  let number = 0
  const dropBefore = (sectionId: string, before?: string) => ({
    onDragOver: (event: React.DragEvent) => {
      if (!dragging) return
      event.preventDefault()
      event.stopPropagation()
      setOver(before ?? sectionId)
    },
    onDrop: (event: React.DragEvent) => {
      if (!dragging) return
      event.preventDefault()
      event.stopPropagation()
      setDraft((current) => moveStep(current, dragging, sectionId, before))
      setDragging(undefined)
      setOver(undefined)
    },
  })
  return (
    <ReferenceContext value={tools}>
      <div className="flex h-full min-h-0 flex-col gap-3" inert={saving}>
        <div className="flex flex-wrap items-center gap-2">
          <input aria-label="Procedure name" placeholder="Procedure name, such as Cold Start" value={draft.name} maxLength={120} autoFocus={!saved} onChange={(event) => setDraft({ ...draft, name: event.target.value })} className="h-10 w-96 max-w-full rounded border border-line bg-canvas px-3 text-lg font-semibold" />
          <div className="ml-auto flex items-center gap-2">{buttons}</div>
        </div>
        {problem}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto pr-2 pb-24">
          {draft.sections.map((section, sectionIndex) => (
            <section key={section.id} aria-label={section.name || `Section ${sectionIndex + 1}`} {...dropBefore(section.id)} className={cn('rounded', over === section.id && 'outline-2 outline-accent')}>
              {(draft.sections.length > 1 || section.name) && (
                <div className="mb-2 flex items-center gap-1">
                  <input aria-label={`Name of section ${sectionIndex + 1}`} placeholder="Section name (optional)" value={section.name} maxLength={120} onChange={(event) => setDraft(updateSection(draft, section.id, (item) => ({ ...item, name: event.target.value })))} className="h-9 w-80 rounded border border-line bg-canvas px-3 font-semibold" />
                  <Button variant="ghost" size="icon" aria-label={`Move section ${sectionIndex + 1} up`} disabled={sectionIndex === 0} onClick={() => setDraft(shiftSection(draft, section.id, -1))}><ArrowUp aria-hidden="true" /></Button>
                  <Button variant="ghost" size="icon" aria-label={`Move section ${sectionIndex + 1} down`} disabled={sectionIndex === draft.sections.length - 1} onClick={() => setDraft(shiftSection(draft, section.id, 1))}><ArrowDown aria-hidden="true" /></Button>
                  {draft.sections.length > 1 && <Button variant="ghost" title="Its steps join the section next to it" onClick={() => setDraft(removeSection(draft, section.id))}>Remove heading</Button>}
                </div>
              )}
              <ol className="space-y-2">
                {section.steps.map((step) => {
                  number++
                  return (
                    <li key={step.id} {...dropBefore(section.id, step.id)} className={cn('rounded border border-line bg-panel', step.id === active && 'border-accent', over === step.id && 'border-t-4 border-t-accent', dragging === step.id && 'opacity-40')}>
                      <StepRow
                        step={step} number={number} open={step.id === active} content={known} data={data} drafts={pictures}
                        onOpen={() => setActive(step.id)}
                        onChange={(part) => change(step.id, part)}
                        onEnter={() => addStep(section.id, step.id)}
                        onShift={(by) => setDraft(shiftStep(draft, step.id, by))}
                        onRemove={() => {
                          const steps = stepsOf(draft)
                          const at = steps.findIndex(({ id }) => id === step.id)
                          setDraft(removeStep(draft, step.id))
                          setActive((steps[at + 1] ?? steps[at - 1])?.id)
                        }}
                        onDrag={(on) => { setDragging(on ? step.id : undefined); setOver(undefined) }}
                      />
                    </li>
                  )
                })}
              </ol>
              <Button variant="ghost" className="mt-1" onClick={() => addStep(section.id)}><Plus aria-hidden="true" />Add step</Button>
            </section>
          ))}
          <Button variant="outline" onClick={() => {
            const step = emptyStep(newId())
            setDraft({ ...draft, sections: [...draft.sections, { id: newId(), name: '', steps: [step] }] })
            setActive(step.id)
          }}><Plus aria-hidden="true" />Add section</Button>
        </div>
      </div>
      {creating && <EntryDialog aircraftId={aircraftId} content={known} bindings={data} start={creating.start} onClose={() => creating.finish()} onSaved={creating.finish} />}
    </ReferenceContext>
  )
}

function StepRow({ step, number, open, content, data, drafts, onOpen, onChange, onEnter, onShift, onRemove, onDrag }: {
  step: Step; number: number; open: boolean; content: Content; data?: Bindings; drafts: PictureDrafts
  onOpen: () => void; onChange: (part: Partial<Step>) => void; onEnter: () => void; onShift: (by: -1 | 1) => void; onRemove: () => void; onDrag: (on: boolean) => void
}) {
  const [removing, setRemoving] = useState(false)
  const filled = lineText(step.instruction).trim() || step.explanation.length || step.notes || step.images.length || step.citations.length
  const extras = [step.explanation.length && 'explanation', step.notes && 'notes', step.images.length && `${step.images.length} ${step.images.length === 1 ? 'picture' : 'pictures'}`, step.citations.length && 'sources'].filter(Boolean)
  const grip = (
    <span
      draggable
      title="Drag to move"
      onDragStart={(event) => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', String(number)); onDrag(true) }}
      onDragEnd={() => onDrag(false)}
      className="flex shrink-0 cursor-grab items-center gap-1 self-start pt-1.5 text-muted"
    >
      <GripVertical aria-hidden="true" className="size-4" /><span className="w-5 text-right font-semibold">{number}</span>
    </span>
  )
  if (!open) {
    return (
      <div className="flex gap-2 px-2 py-1">
        {grip}
        <button type="button" aria-label={`Edit step ${number}`} onClick={onOpen} className="flex min-w-0 flex-1 cursor-text flex-wrap items-baseline gap-2 py-1 text-left">
          <TypeBadge step={step} />
          <span className="min-w-0 break-words"><LineView line={step.instruction} content={content} data={data} /></span>
          {extras.length > 0 && <span className="text-xs text-muted">+ {extras.join(', ')}</span>}
        </button>
      </div>
    )
  }
  return (
    <div className="flex gap-2 p-2">
      {grip}
      <div className="min-w-0 flex-1 space-y-3">
        <RichTextEditor kind="line" label={`Instruction of step ${number}`} placeholder="What to do. Type @ to mention an action, switch or instrument." autoFocus value={step.instruction} onChange={(instruction) => onChange({ instruction })} onEnter={onEnter} />
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-2">Type
            <select value={step.type} onChange={(event) => onChange({ type: event.target.value as StepType })} className="h-8 rounded border border-line bg-canvas px-2">
              {(Object.keys(stepTypes) as StepType[]).map((type) => <option key={type} value={type}>{type === 'conditional' ? 'Conditional (If…)' : stepTypes[type].label}</option>)}
            </select>
          </label>
          <label className="flex cursor-pointer items-center gap-2" title="Leaves this step out of the in-flight checklist">
            <input type="checkbox" checked={step.learningOnly} onChange={(event) => onChange({ learningOnly: event.target.checked })} />Learning only
          </label>
          <span className="ml-auto flex items-center">
            <Button variant="ghost" size="icon" aria-label={`Move step ${number} up`} onClick={() => onShift(-1)}><ArrowUp aria-hidden="true" /></Button>
            <Button variant="ghost" size="icon" aria-label={`Move step ${number} down`} onClick={() => onShift(1)}><ArrowDown aria-hidden="true" /></Button>
            {removing ? (
              <>
                <Button variant="danger" className="h-8" autoFocus onClick={onRemove}>Delete step</Button>
                <Button variant="ghost" className="h-8" onClick={() => setRemoving(false)}>Keep</Button>
              </>
            ) : <Button variant="ghost" size="icon" aria-label={`Delete step ${number}`} onClick={() => (filled ? setRemoving(true) : onRemove())}><Trash2 aria-hidden="true" /></Button>}
          </span>
        </div>
        <details open={extras.length > 0 || undefined} className="group">
          <summary className="cursor-pointer text-sm text-accent">Explanation, notes, pictures and sources</summary>
          <div className="mt-3 space-y-4">
            <div>
              <h4 className="mb-1 text-sm font-medium">Explanation</h4>
              <RichTextEditor kind="blocks" label={`Explanation of step ${number}`} value={step.explanation} onChange={(explanation) => onChange({ explanation })} />
            </div>
            <label className="block text-sm font-medium">Personal notes
              <textarea rows={2} value={step.notes} onChange={(event) => onChange({ notes: event.target.value })} className="mt-1 w-full rounded border border-line bg-canvas px-3 py-2 font-normal" />
            </label>
            <div>
              <h4 className="mb-1 text-sm font-medium">Pictures</h4>
              <PictureListEditor pictures={step.images} onChange={(images) => onChange({ images })} drafts={drafts} sources={content.sources} />
            </div>
            <div>
              <h4 className="mb-1 text-sm font-medium">Sources</h4>
              <CitationsEditor citations={step.citations} sources={content.sources} onChange={(citations) => onChange({ citations })} />
            </div>
          </div>
        </details>
      </div>
    </div>
  )
}
