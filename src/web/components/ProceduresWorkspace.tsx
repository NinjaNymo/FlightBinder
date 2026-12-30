import { useEffect, useState } from 'react'
import { lineText, stepsOf } from '../../procedures/document.ts'
import type { Aircraft } from '../../shared/aircraft.ts'
import type { SavedProcedure } from '../../shared/procedures.ts'
import { api, messageOf } from '../api.ts'
import { isTextRecord, useContent, useLoaded, usePreference } from '../hooks.ts'
import type { Route } from '../navigation.ts'
import { savedPictureUrl } from '../pictures.ts'
import { ContentProblems } from './CockpitWorkspace.tsx'
import { Notice } from './Notice.tsx'
import { ProcedureEditor } from './ProcedureEditor.tsx'
import { ProcedureReader } from './ProcedureReader.tsx'
import { ManageSourcesDialog } from './Sources.tsx'
import { Button } from './ui/button.tsx'
import { Dialog } from './ui/dialog.tsx'

export function ProceduresWorkspace({ aircraft, route, navigate }: { aircraft: Aircraft; route: Route; navigate: (route: Route, options?: { replace: boolean }) => void }) {
  const { data: content, problem, refresh, retry } = useContent(aircraft.id)
  const bindings = useLoaded(aircraft.id, () => api.bindings(aircraft.id))
  const hardware = useLoaded('hardware', api.hardware)
  const [last, setLast] = usePreference<Record<string, string>>(`lastProcedure.${aircraft.id}`, {}, isTextRecord)
  const [text, setText] = useState('')
  const [dialog, setDialog] = useState<'sources' | { remove: SavedProcedure }>()
  // A procedure that was just created keeps its editor when it gets its own address.
  const [created, setCreated] = useState<string>()

  const { procedureId, stepId, editId } = route
  useEffect(() => {
    if (procedureId) setLast({ procedure: procedureId, ...(stepId && { step: stepId }) })
  }, [procedureId, stepId])

  if (problem || bindings.problem) {
    return (
      <Notice title="Procedures could not be loaded">
        <p>{problem ?? bindings.problem}</p>
        <Button variant="outline" className="mt-3" onClick={() => { retry(); bindings.retry() }}>Try again</Button>
      </Notice>
    )
  }
  if (!content || !bindings.data) return <p className="text-muted">Loading…</p>

  const home: Route = { section: 'procedures', aircraftId: aircraft.id }
  const learn = (id: string, step?: string) => navigate({ ...home, procedureId: id, stepId: step })
  const edit = (id: string, step?: string) => navigate({ ...home, editId: id, stepId: step })
  const shared = { aircraftId: aircraft.id, content, data: bindings.data, hardware: hardware.data?.devices ?? [], refreshBindings: bindings.refresh }
  const wanted = content.procedures.find(({ id }) => id === (editId ?? procedureId))

  if (editId === 'new' || (editId && (wanted || editId === created))) {
    return (
      <ProcedureEditor
        key={editId === created ? 'new' : editId}
        {...shared}
        saved={wanted}
        startStep={stepId}
        onSaved={(procedure) => {
          if (editId !== 'new') return
          setCreated(procedure.id)
          navigate({ ...home, editId: procedure.id }, { replace: true })
        }}
        onClose={(step) => (editId === 'new' ? navigate(home) : learn(editId, step?.startsWith('new-') ? undefined : step))}
      />
    )
  }
  if (procedureId && wanted) {
    return (
      <ProcedureReader
        key={wanted.id}
        {...shared}
        positionKey={wanted.id}
        procedure={wanted}
        stepId={stepId}
        onStep={(step) => navigate({ ...route, stepId: step }, { replace: true })}
        urlOf={savedPictureUrl(aircraft.id)}
        toolbar={(
          <>
            <Button variant="outline" onClick={() => navigate(home)}>All procedures</Button>
            <Button variant="outline" onClick={() => edit(wanted.id, stepId)}>Edit</Button>
          </>
        )}
      />
    )
  }

  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const found = content.procedures.filter(({ name }) => words.every((word) => name.toLowerCase().includes(word)))
  const resume = content.procedures.find(({ id }) => id === last.procedure)
  const resumeAt = resume ? stepsOf(resume).findIndex(({ id }) => id === last.step) : -1
  return (
    <div className="max-w-4xl space-y-5">
      <ContentProblems content={content} />
      {(procedureId || editId) && <Notice title="This procedure is no longer in the library" />}
      {content.procedures.length ? (
        <>
          {resume && (
            <section className="flex items-center justify-between gap-4 rounded border border-accent bg-panel p-4">
              <div className="min-w-0">
                <h2 className="font-semibold break-words">{resume.name}</h2>
                {resumeAt >= 0 && <p className="mt-1 truncate text-sm text-muted">Step {resumeAt + 1}: {lineText(stepsOf(resume)[resumeAt]!.instruction)}</p>}
              </div>
              <Button onClick={() => learn(resume.id, resumeAt >= 0 ? last.step : undefined)}>Resume</Button>
            </section>
          )}
          <div className="flex gap-3">
            <input type="search" aria-label="Search procedures" placeholder="Search procedures" value={text} onChange={(event) => setText(event.target.value)} className="h-9 w-72 rounded border border-line bg-panel px-3 text-sm" />
            <Button variant="outline" className="ml-auto" onClick={() => setDialog('sources')}>Sources</Button>
            <Button onClick={() => edit('new')}>Create procedure</Button>
          </div>
          <ul className="divide-y divide-line rounded border border-line">
            {found.map((procedure) => {
              const count = stepsOf(procedure).length
              return (
                <li key={procedure.id} className="flex items-center justify-between gap-4 px-4 py-3">
                  <button type="button" onClick={() => learn(procedure.id)} className="min-w-0 flex-1 cursor-pointer text-left hover:text-accent">
                    <span className="block font-medium break-words">{procedure.name}</span>
                    <span className="block text-sm text-muted">{count} {count === 1 ? 'step' : 'steps'}</span>
                  </button>
                  <span className="flex shrink-0 gap-2">
                    <Button variant="outline" aria-label={`Learn ${procedure.name}`} onClick={() => learn(procedure.id)}>Learn</Button>
                    <Button variant="outline" aria-label={`Edit ${procedure.name}`} onClick={() => edit(procedure.id)}>Edit</Button>
                    <Button variant="outline" aria-label={`Delete ${procedure.name}`} onClick={() => setDialog({ remove: procedure })}>Delete</Button>
                  </span>
                </li>
              )
            })}
            {!found.length && <li className="px-4 py-3 text-muted">No procedure matches.</li>}
          </ul>
        </>
      ) : (
        <section className="max-w-2xl rounded border border-dashed border-line p-8">
          <h2 className="font-semibold">No procedures yet</h2>
          <p className="mt-2 text-muted">Write your own steps for this aircraft. Mention DCS actions, switches and instruments, and the steps always show your current bindings.</p>
          <Button className="mt-5" onClick={() => edit('new')}>Create procedure</Button>
        </section>
      )}
      {dialog === 'sources' && <ManageSourcesDialog sources={content.sources} onClose={() => setDialog(undefined)} />}
      {typeof dialog === 'object' && <DeleteProcedure aircraftId={aircraft.id} procedure={dialog.remove} onClose={() => setDialog(undefined)} onDeleted={() => { setDialog(undefined); void refresh().catch(() => {}) }} />}
    </div>
  )
}

function DeleteProcedure({ aircraftId, procedure, onClose, onDeleted }: { aircraftId: string; procedure: SavedProcedure; onClose: () => void; onDeleted: () => void }) {
  const [problem, setProblem] = useState<string>()
  return (
    <Dialog title="Delete procedure?" onClose={onClose}>
      <Notice title="This cannot be undone">
        <p><strong className="break-words">{procedure.name}</strong>, all its steps, notes and pictures will be permanently deleted.</p>
        <p className="mt-2">Bindings, cockpit entries and sources are not affected. FlightBinder does not keep a backup.</p>
      </Notice>
      {problem && <p role="alert" className="mt-3 text-sm text-warning">{problem}</p>}
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" autoFocus onClick={onClose}>Cancel</Button>
        <Button variant="danger" onClick={() => void api.removeItem(aircraftId, 'procedures', procedure).then(onDeleted, (error) => setProblem(messageOf(error)))}>Delete permanently</Button>
      </div>
    </Dialog>
  )
}
