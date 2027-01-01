import { Layers, MapPin } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { marksMessages, marksOn, marksProblem, type MarksProblem } from '../../cockpit/marks.ts'
import { detailOf, trailFrom } from '../../cockpit/panels.ts'
import { chosenPicture, closeUpsOf, firstPicture, stateOf, type CloseUp } from '../../cockpit/pictures.ts'
import { actionsMentioning, expectedState, lostParts, resolveReference, usesOf } from '../../procedures/document.ts'
import type { CockpitView } from '../../shared/cockpit-views.ts'
import type { Action, Bindings } from '../../shared/dcs.ts'
import type { Content, Reference, SavedCockpitEntry } from '../../shared/procedures.ts'
import { formatRoute } from '../navigation.ts'
import { savedPictureUrl } from '../pictures.ts'
import { CloseUpPicture } from './CloseUp.tsx'
import { Alternatives } from './Combo.tsx'
import { DetailPanel } from './DetailPanel.tsx'
import { EntryDialog } from './EntryDialog.tsx'
import { PanelDialog } from './PanelDialog.tsx'
import { trailText } from './PanelTrail.tsx'
import { PictureList } from './Pictures.tsx'
import { Button } from './ui/button.tsx'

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

type ExpectedProps = {
  state?: string
  lost: { state: boolean; picture: boolean }
  /** What is wrong with the annotations of the mention. */
  problem?: MarksProblem
  /** Where the mention is written. */
  place?: 'step' | 'action'
}

/** What a step or an action's description asks for when it mentions this item. */
export function ExpectedState({ state, lost, problem, place = 'step' }: ExpectedProps) {
  if (!state && !lost.state && !lost.picture && !problem) return null
  return (
    <div className="space-y-1 rounded border border-highlight px-3 py-2 text-sm">
      {state && <p>{place === 'step' ? 'At this step' : 'For this action'}: <strong className="break-words text-highlight">{state}</strong></p>}
      {lost.state && <p className="text-warning">The state chosen for this {place} was removed.</p>}
      {lost.picture && <p className="text-warning">The picture chosen for this {place} was removed.</p>}
      {problem && <p className="text-warning">{marksMessages[problem]}</p>}
    </div>
  )
}

type Props = {
  aircraftId: string
  entry: SavedCockpitEntry
  content: Content
  bindings?: Bindings
  /** The mention that opened the details, with what its step asks for. */
  mention?: Reference
  /** Shows the entry in a view, reached through the views in `via`. Without it, the view opens in a window above the current page. */
  onShowInCockpit?: (view: string, via: string[]) => void
  /** Opens the entry's detailed view. Without it, the view opens in a window too. */
  onExplore?: (view: string) => void
  /** The view that is open beside the details, after the views that led to it. */
  shownTrail?: CockpitView[]
  /** The action whose description opened the details. */
  from?: { action: Action; back: () => void }
  onClose: () => void
}

export function CockpitDetails({ aircraftId, entry, content, bindings, mention, onShowInCockpit, onExplore, shownTrail = [], from, onClose }: Props) {
  const [dialog, setDialog] = useState<'edit' | { view: string }>()
  const views = content.cockpitViews?.views ?? []
  const detail = detailOf(entry.id, views)
  const closeUps = closeUpsOf(entry.id, views)
  const uses = usesOf('cockpit', entry.id, content.procedures)
  const target = mention && resolveReference(mention, [], content)
  const expected = mention && stateOf(entry.states, mention)
  // Only what is shown here. Looking at another state never changes the step.
  const [stateId, setStateId] = useState(expected?.id)
  const state = entry.states.find(({ id }) => id === stateId)
  // A picture chosen for the step shows what the step asks for, so it does not belong to the other states.
  const chosen = mention && state?.id === expected?.id ? chosenPicture(mention) : undefined

  const shown = firstPicture(entry, closeUps, state, chosen)
  const image = shown && 'image' in shown ? shown.image : undefined
  const main = shown && 'closeUp' in shown ? shown.closeUp : undefined
  const own = state ? state.images : entry.images
  const pictures = image ? [image, ...own.filter(({ id }) => id !== image.id)] : own
  const others = closeUps.filter(({ region }) => region.id !== main?.region.id)

  const marks = mention?.marks
  const problem = mention && marksProblem(mention, target)
  const place = from ? 'action' : 'step'
  const mentioning = actionsMentioning(bindings?.actions ?? [], ({ kind, id }) => kind === 'cockpit' && id === entry.id)
  // The action that opened these details is still open behind them.
  const actionLink = ({ id, name }: Action) => (from?.action.id === id
    ? <button type="button" onClick={from.back} className="cursor-pointer text-left text-accent underline">{name}</button>
    : <a href={formatRoute({ section: 'actions', aircraftId, actionId: id })} className="text-accent underline">{name}</a>)

  const wayTo = (view: CockpitView) => trailFrom(shownTrail, view, views)
  const show = (view: CockpitView) => (onShowInCockpit ? onShowInCockpit(view.id, wayTo(view).slice(0, -1).map(({ id }) => id)) : setDialog({ view: view.id }))
  const closeUp = (item: CloseUp) => (
    <div key={item.region.id}>
      <CloseUpPicture aircraftId={aircraftId} name={entry.name} closeUp={item} marks={marksOn({ closeUp: item }, marks)} />
      {item.view.entry && <p className="mt-1 text-sm break-words text-muted">In {trailText(wayTo(item.view))}</p>}
      <Button variant="outline" className="mt-2 h-8" aria-label={`Show in cockpit, ${item.view.name}`} onClick={() => show(item.view)}><MapPin aria-hidden="true" />Show in cockpit</Button>
    </div>
  )
  const tab = 'max-w-full cursor-pointer rounded border border-line px-2.5 py-1 break-words text-muted hover:bg-raised aria-pressed:border-accent aria-pressed:bg-raised aria-pressed:text-ink'
  return (
    <DetailPanel
      label="Cockpit details"
      title={entry.name}
      subtitle={entry.location && <p className="text-sm break-words text-muted">{entry.location}</p>}
      edit={{ label: 'Edit entry', open: () => setDialog('edit') }}
      onClose={onClose}
      back={from && { name: from.action.alias || from.action.name.trim(), go: from.back }}
      metadata={marks && !problem && <p className="text-xs text-muted">The picture shows annotations for this mention only.</p>}
    >
      {mention && <ExpectedState state={expectedState(mention, target)} lost={lostParts(mention, target)} problem={problem} place={place} />}
      {detail && detail.id !== shownTrail.at(-1)?.id && (
        <Button variant="outline" className="h-8 self-start" onClick={() => (onExplore ? onExplore(detail.id) : setDialog({ view: detail.id }))}><Layers aria-hidden="true" />Explore panel</Button>
      )}
      {entry.description && <p className="text-sm break-words whitespace-pre-wrap">{entry.description}</p>}
      {entry.states.length > 0 && (
        <DetailPart title="States">
          <div role="group" aria-label="States" className="flex flex-wrap gap-1.5 text-sm">
            <button type="button" aria-pressed={!state} onClick={() => setStateId(undefined)} className={tab}>General</button>
            {entry.states.map(({ id, name }) => (
              <button key={id} type="button" aria-pressed={id === state?.id} title={id === expected?.id ? `This ${place} asks for it` : undefined} onClick={() => setStateId(id)} className={tab}>
                {id === expected?.id && <span aria-hidden="true" className="mr-1.5 inline-block size-2 rounded-full bg-highlight" />}{name}
              </button>
            ))}
          </div>
          {state?.description && <p className="mt-3 text-sm break-words whitespace-pre-wrap">{state.description}</p>}
        </DetailPart>
      )}
      {main && closeUp(main)}
      {pictures.length > 0 && <PictureList pictures={pictures} urlOf={savedPictureUrl(aircraftId)} first={chosen && 'image' in chosen ? chosen.image : undefined} marksOf={(picture) => marksOn({ image: picture }, marks)} />}
      {others.length > 0 && <DetailPart title="In the cockpit"><div className="space-y-4">{others.map(closeUp)}</div></DetailPart>}
      {entry.actions.length > 0 && (
        <DetailPart title="Related actions">
          <ul className="space-y-2 text-sm">
            {entry.actions.map((id) => {
              const action = bindings?.actions.find((item) => item.id === id)
              return (
                <li key={id}>
                  {action ? actionLink(action) : <span className="text-warning">Action no longer available</span>}
                  {action?.alias && <span className="text-muted"> · {action.alias}</span>}
                  {action && <span className="mt-1 block"><Alternatives combos={action.bindings} none="Unassigned" /></span>}
                </li>
              )
            })}
          </ul>
        </DetailPart>
      )}
      {uses.length > 0 && <DetailPart title="Used in procedures"><UsedIn aircraftId={aircraftId} kind="cockpit" id={entry.id} content={content} /></DetailPart>}
      {mentioning.length > 0 && <DetailPart title="Mentioned in actions"><ul className="space-y-1 text-sm">{mentioning.map((action) => <li key={action.id}>{actionLink(action)}</li>)}</ul></DetailPart>}

      {dialog === 'edit' && <EntryDialog aircraftId={aircraftId} content={content} bindings={bindings} entry={entry} onClose={() => setDialog(undefined)} onSaved={() => setDialog(undefined)} onDeleted={from?.back ?? onClose} />}
      {typeof dialog === 'object' && <PanelDialog aircraftId={aircraftId} entry={entry} content={content} bindings={bindings} start={dialog.view} onClose={() => setDialog(undefined)} />}
    </DetailPanel>
  )
}
