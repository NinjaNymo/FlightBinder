import { ArrowLeft, ArrowRight } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { shortDeviceName } from '../../dcs/combos.ts'
import { inputLabel, locate } from '../../hardware/resolve.ts'
import { referencesIn, stepsOf, stepTypes } from '../../procedures/document.ts'
import type { Action, Bindings } from '../../shared/dcs.ts'
import type { HardwareDevice } from '../../shared/hardware.ts'
import type { Content, Procedure, Reference, Step } from '../../shared/procedures.ts'
import { cn } from '../lib/utils.ts'
import { formatRoute, sessionPreference } from '../navigation.ts'
import type { UrlOf } from '../pictures.ts'
import { ActionDetails } from './ActionDetails.tsx'
import { CockpitDetails } from './CockpitDetails.tsx'
import { Combo } from './Combo.tsx'
import { MentionPictures } from './MentionPictures.tsx'
import { Notice } from './Notice.tsx'
import { PictureList } from './Pictures.tsx'
import { BlocksView, LineView } from './TextView.tsx'
import { Button } from './ui/button.tsx'

type Context = { content: Content; data?: Bindings; hardware: HardwareDevice[] }

function ActionBindings({ action, data, hardware }: { action: Action; data: Bindings; hardware: HardwareDevice[] }) {
  if (!action.bindings.length) {
    const unsure = data.devices.some((device) => !device.reportImportedAt)
    return <span className="text-muted">{unsure ? 'No recorded binding' : 'Unassigned'}</span>
  }
  return data.devices.filter(({ id }) => action.bindings.some((binding) => binding.device === id)).map((device) => (
    <span key={device.id} className="mr-4 inline-block">
      <span className="text-muted">{hardware.find((item) => item.dcsDevice === device.dcsName)?.name ?? shortDeviceName(device.dcsName)} </span>
      {action.bindings.filter((binding) => binding.device === device.id).map((binding, index) => {
        const places = locate(binding, data, hardware).map(({ control, input }) => inputLabel(control, input))
        return <span key={index}>{index > 0 && <span className="text-muted"> or </span>}<Combo combo={binding} />{places.length > 0 && ` ${places.join(', ')}`}</span>
      })}
    </span>
  ))
}

/** The current bindings of every action a step mentions, looked up and never stored in the step. */
function StepBindings({ step, data, hardware }: { step: Step } & Omit<Context, 'content'>) {
  const ids = [...new Set(referencesIn(step).flatMap(({ kind, id }) => (kind === 'action' ? [id] : [])))]
  const actions = ids.flatMap((id) => data?.actions.find((action) => action.id === id) ?? [])
  if (!data || !actions.length) return null
  return (
    <dl aria-label="Bindings" className="mt-2 space-y-1.5 text-sm">
      {actions.map((action) => (
        <div key={action.id}>
          <dt className="inline">{action.name.trim()}{action.alias && <span className="text-muted"> ({action.alias})</span>}: </dt>
          <dd className="inline"><ActionBindings action={action} data={data} hardware={hardware} /></dd>
        </div>
      ))}
    </dl>
  )
}

export const TypeBadge = ({ step }: { step: Pick<Step, 'type' | 'learningOnly'> }) => (
  <>
    {step.type !== 'instruction' && (
      <span className={cn('rounded border px-1.5 text-xs leading-5', step.type === 'warning' ? 'border-warning text-warning' : 'border-line text-muted')}>
        <span aria-hidden="true" className="mr-1 font-bold">{stepTypes[step.type].symbol}</span>{stepTypes[step.type].label}
      </span>
    )}
    {step.learningOnly && <span className="rounded border border-dashed border-line px-1.5 text-xs leading-5 text-muted">Learning only</span>}
  </>
)

type Props = Context & {
  aircraftId: string
  /** Identifies the procedure for the remembered reading position. */
  positionKey?: string
  procedure: Procedure
  stepId?: string
  onStep: (id: string) => void
  urlOf: UrlOf
  refreshBindings: () => Promise<Bindings>
  toolbar: ReactNode
}

/** Learning mode: every step with its details and pictures. */
export function ProcedureReader({ aircraftId, positionKey, procedure, stepId, onStep, content, data, hardware, urlOf, refreshBindings, toolbar }: Props) {
  const [mention, setMention] = useState<Reference>()
  const list = useRef<HTMLDivElement>(null)
  const steps = stepsOf(procedure)
  const index = Math.max(0, steps.findIndex(({ id }) => id === stepId))
  const current = steps[index]
  const removed = !!stepId && steps.length > 0 && !steps.some(({ id }) => id === stepId)
  const scrollTo = (id?: string) => list.current?.querySelector(`[data-step="${id}"]`)?.scrollIntoView({ block: 'nearest' })

  function go(to: number) {
    const step = steps[to]
    if (!step) return
    onStep(step.id)
    scrollTo(step.id)
  }
  const latest = useRef({ go, index })
  latest.current = { go, index }
  useEffect(() => {
    const saved = positionKey && Number(sessionPreference.get(`reading.${positionKey}`))
    if (saved) list.current!.scrollTop = saved
    scrollTo(current?.id)
    const key = (event: KeyboardEvent) => {
      const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
      const target = event.target as HTMLElement
      if (!by || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (target.closest('input, textarea, select, [contenteditable=true]') || document.querySelector('[role=dialog], [role=menu]')) return
      event.preventDefault()
      latest.current.go(latest.current.index + by)
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [])

  const action = mention?.kind === 'action' ? data?.actions.find(({ id }) => id === mention.id) : undefined
  const entry = mention?.kind === 'cockpit' ? content.cockpit.find(({ id }) => id === mention.id) : undefined
  let number = 0
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="min-w-0 text-xl font-semibold break-words">{procedure.name || 'Unnamed procedure'}</h2>
        <div className="ml-auto flex items-center gap-2">{toolbar}</div>
      </div>
      {removed && <Notice title="The step you were reading was removed"><p>The procedure opens at its first step instead.</p></Notice>}
      <div className="flex min-h-0 flex-1 gap-4">
        <div className="flex min-w-0 flex-1 flex-col">
          <div
            ref={list}
            onScroll={(event) => positionKey && sessionPreference.set(`reading.${positionKey}`, String(event.currentTarget.scrollTop))}
            className="min-h-0 flex-1 space-y-6 overflow-y-auto rounded border border-line p-4"
          >
            {!steps.length && <p className="text-muted">This procedure has no steps yet.</p>}
            {procedure.sections.map((section) => section.steps.length > 0 && (
              <section key={section.id}>
                {section.name && <h3 className="mb-2 text-lg font-semibold">{section.name}</h3>}
                <ol className="space-y-2">
                  {section.steps.map((step) => {
                    number++
                    const own = step.id === current?.id
                    return (
                      <li
                        key={step.id}
                        data-step={step.id}
                        aria-current={own ? 'step' : undefined}
                        className={cn('rounded border border-l-4 border-line px-4 py-3', own && 'border-highlight bg-panel')}
                        onClick={() => onStep(step.id)}
                      >
                        <div className="flex items-start gap-3">
                          <button type="button" aria-label={`Go to step ${number}`} onClick={() => onStep(step.id)} className={cn('w-7 shrink-0 cursor-pointer text-right leading-7 font-semibold', own ? 'text-highlight' : 'text-muted')}>{number}</button>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-baseline gap-2">
                              <TypeBadge step={step} />
                              <p className="min-w-0 text-base leading-7 break-words"><LineView line={step.instruction} content={content} data={data} onOpen={setMention} /></p>
                            </div>
                            <MentionPictures line={step.instruction} aircraftId={aircraftId} content={content} />
                            <StepBindings step={step} data={data} hardware={hardware} />
                            <div className="mt-2 space-y-3 empty:hidden">
                              {step.details.length > 0 && <BlocksView blocks={step.details} aircraftId={aircraftId} content={content} data={data} onOpen={setMention} />}
                              {step.images.length > 0 && <PictureList pictures={step.images} urlOf={urlOf} />}
                            </div>
                          </div>
                        </div>
                      </li>
                    )
                  })}
                </ol>
              </section>
            ))}
          </div>
          {steps.length > 0 && (
            <nav aria-label="Steps" className="mt-3 flex items-center justify-center gap-4">
              <Button variant="outline" disabled={index === 0} onClick={() => go(index - 1)}><ArrowLeft aria-hidden="true" />Previous</Button>
              <span role="status" className="text-sm text-muted">Step {index + 1} of {steps.length}</span>
              <Button variant="outline" disabled={index === steps.length - 1} onClick={() => go(index + 1)}>Next<ArrowRight aria-hidden="true" /></Button>
            </nav>
          )}
        </div>
        {action && data && (
          <ActionDetails
            key={action.id} aircraftId={aircraftId} data={data} action={action} hardware={hardware} mention={mention} refresh={refreshBindings}
            onClose={() => setMention(undefined)}
            onShowHardware={() => void (location.hash = formatRoute({ section: 'hardware', aircraftId, actionId: action.id }))}
          />
        )}
        {entry && <CockpitDetails key={JSON.stringify(mention)} aircraftId={aircraftId} entry={entry} content={content} bindings={data} mention={mention} onClose={() => setMention(undefined)} />}
      </div>
    </div>
  )
}
