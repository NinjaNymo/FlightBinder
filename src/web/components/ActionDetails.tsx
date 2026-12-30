import { X } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { shortDeviceName } from '../../dcs/combos.ts'
import { inputLabel, locate } from '../../hardware/resolve.ts'
import type { Action, Bindings } from '../../shared/dcs.ts'
import type { HardwareDevice } from '../../shared/hardware.ts'
import type { Reference } from '../../shared/procedures.ts'
import { api, ApiError, messageOf } from '../api.ts'
import { ChooseCategoriesDialog } from './CategoryDialogs.tsx'
import { ActionPicturesDialog, ExpectedState, UsedIn } from './CockpitWorkspace.tsx'
import { Combo, customModifiers } from './Combo.tsx'
import { useContent } from '../hooks.ts'
import { formatRoute } from '../navigation.ts'
import { savedPictureUrl } from '../pictures.ts'
import { Notice } from './Notice.tsx'
import { PictureList } from './Pictures.tsx'
import { Button } from './ui/button.tsx'
import { Dialog } from './ui/dialog.tsx'

type Props = { aircraftId: string; data: Bindings; action: Action; refresh: () => Promise<Bindings>; onClose: () => void; hardware?: HardwareDevice[]; onShowHardware?: () => void; mention?: Reference }

export function ActionDetails({ aircraftId, data, action, refresh, onClose, hardware = [], onShowHardware, mention }: Props) {
  const { data: content } = useContent(aircraftId)
  const [picturing, setPicturing] = useState(false)
  const pictures = content?.actionImages.find((item) => item.action === action.id)?.images ?? []
  const entries = content?.cockpit.filter((entry) => entry.actions.includes(action.id)) ?? []
  const [editing, setEditing] = useState(false)
  const [grouping, setGrouping] = useState(false)
  const located = action.bindings.some((binding) => locate(binding, data, hardware).length > 0)
  const categories = data.categories.filter(({ id }) => action.categories.includes(id))
  const withBindings = data.devices.filter(({ id }) => [...action.bindings, ...action.removed].some((item) => item.device === id))
  const partial = data.devices.filter((device) => !device.reportImportedAt)
  const custom = [...new Set(action.bindings.flatMap(customModifiers))]

  return (
    <aside aria-label="Action details" className="flex w-96 shrink-0 flex-col gap-5 overflow-y-auto rounded border border-line bg-panel p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold break-words">{action.name}</h2>
          {action.alias && <p className="mt-1 break-words text-accent">{action.alias}</p>}
        </div>
        <Button variant="ghost" size="icon" aria-label="Close details" onClick={onClose}><X aria-hidden="true" /></Button>
      </div>

      {content && <ExpectedState mention={mention} pictures={pictures} />}
      {action.missing && (
        <Notice title="Not in the newest reports"><p>DCS no longer listed this command. It is kept so nothing that refers to it breaks.</p></Notice>
      )}
      {action.description && <p className="text-sm break-words whitespace-pre-wrap">{action.description}</p>}
      <div className="flex flex-wrap gap-2">
        {onShowHardware && located && <Button onClick={onShowHardware}>Show on hardware</Button>}
        <Button variant="outline" onClick={() => setEditing(true)}>Edit alias and description</Button>
      </div>

      <Part title="Categories">
        {categories.length ? (
          <ul className="flex flex-wrap gap-2">
            {categories.map((category) => (
              <li key={category.id} className="flex items-center gap-2 rounded border border-line px-2 py-1 text-sm">
                <span aria-hidden="true" className="size-2.5 rounded-full" style={{ background: category.color }} />
                {category.name}
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted">Uncategorized</p>}
        <button type="button" className="mt-2 cursor-pointer text-sm text-accent underline" onClick={() => setGrouping(true)}>Choose categories</button>
      </Part>

      <Part title="Current bindings">
        {!action.bindings.length && (
          <p className="text-sm">{partial.length === data.devices.length ? 'No recorded binding' : 'Unassigned on imported devices'}</p>
        )}
        <ul className="space-y-4">
          {withBindings.map((device) => {
            const own = action.bindings.filter((item) => item.device === device.id)
            const removed = action.removed.filter((item) => item.device === device.id)
            return (
              <li key={device.id}>
                <p className="text-sm text-muted" title={device.dcsName}>{shortDeviceName(device.dcsName)}</p>
                {own.map((binding, index) => (
                  <div key={index} className="mt-1">
                    {index > 0 && <span className="mr-2 text-sm text-muted">or</span>}
                    <Combo combo={binding} />
                    {locate(binding, data, hardware).map(({ device: item, control, input }) => (
                      <span key={input.id} className="ml-2 text-sm">{inputLabel(control, input)}{item.name !== shortDeviceName(device.dcsName) && <span className="text-muted"> ({item.name})</span>}</span>
                    ))}
                    {hardware.some((item) => item.dcsDevice === device.dcsName) && !locate(binding, data, hardware).length && <span className="ml-2 text-sm text-muted">Location not marked</span>}
                    {binding.filter && (
                      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                        {Object.entries(binding.filter).map(([name, value]) => (
                          <div key={name} className="contents">
                            <dt className="text-muted">{name}</dt>
                            <dd className="font-mono break-all">{Array.isArray(value) ? value.join(', ') : String(value)}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </div>
                ))}
                {removed.length > 0 && (
                  <p className="mt-1 text-sm text-muted">Default removed: {removed.map((item, index) => <span key={index}>{index > 0 && ', '}<Combo combo={item} /></span>)}</p>
                )}
              </li>
            )
          })}
        </ul>
        {custom.length > 0 && (
          <div className="mt-3"><Notice title={`Custom modifier: ${custom.join(', ')}`}><p>The imported files do not say which device or button this modifier is.</p></Notice></div>
        )}
        {partial.length > 0 && (
          <p className="mt-3 text-sm text-warning">
            Incomplete for {partial.map((device) => shortDeviceName(device.dcsName)).join(', ')}: unchanged DCS defaults are unknown without a report.
          </p>
        )}
      </Part>

      {content && (
        <>
          <Part title="Cockpit reference">
            {pictures.length > 0 && <PictureList pictures={pictures} urlOf={savedPictureUrl(aircraftId)} sources={content.sources} first={mention?.image} />}
            {entries.map((entry) => (
              <p key={entry.id} className="mt-2 text-sm"><a href={formatRoute({ section: 'cockpit', aircraftId, entryId: entry.id })} className="text-accent underline">{entry.name}</a>{entry.location && <span className="text-muted"> · {entry.location}</span>}</p>
            ))}
            <button type="button" className="mt-2 cursor-pointer text-sm text-accent underline" onClick={() => setPicturing(true)}>{pictures.length ? 'Edit pictures' : 'Add pictures'}</button>
          </Part>
          <Part title="Used in procedures"><UsedIn aircraftId={aircraftId} kind="action" id={action.id} content={content} /></Part>
        </>
      )}
      <Part title="DCS identifier"><p className="font-mono text-xs break-all text-muted">{action.id}</p></Part>

      {picturing && content && <ActionPicturesDialog aircraftId={aircraftId} actionId={action.id} name={action.name} content={content} onClose={() => setPicturing(false)} />}
      {grouping && <ChooseCategoriesDialog aircraftId={aircraftId} data={data} action={action} refresh={refresh} onClose={() => setGrouping(false)} />}
      {editing && (
        <EditDetails aircraftId={aircraftId} action={action} refresh={refresh} onClose={() => setEditing(false)} />
      )}
    </aside>
  )
}

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section>
    <h3 className="mb-2 text-sm font-semibold">{title}</h3>
    {children}
  </section>
)

function EditDetails({ aircraftId, action, refresh, onClose }: Pick<Props, 'aircraftId' | 'action' | 'refresh' | 'onClose'>) {
  // The version that was opened, so a change saved elsewhere is always detected.
  const [base, setBase] = useState(action)
  const [alias, setAlias] = useState(action.alias)
  const [description, setDescription] = useState(action.description)
  const [conflict, setConflict] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [problem, setProblem] = useState<string>()
  const changed = alias !== base.alias || description !== base.description

  async function save(event?: FormEvent) {
    event?.preventDefault()
    setProblem(undefined)
    try {
      await api.saveActionDetails(aircraftId, base, alias, description)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'stale') {
        const newest = await refresh().then((data) => data.actions.find(({ id }) => id === action.id), () => undefined)
        if (newest) {
          setBase(newest)
          setConflict(true)
          return
        }
      }
      setProblem(messageOf(error))
      return
    }
    await refresh().catch(() => {})
    onClose()
  }

  const field = 'mt-1 w-full rounded border border-line bg-canvas px-3 py-2'
  return (
    <Dialog title="Edit alias and description" description={action.name} onClose={() => (changed && !leaving ? setLeaving(true) : onClose())}>
      <form onSubmit={(event) => void save(event)} className="space-y-4">
        {conflict && (
          <Notice title="Changed somewhere else">
            <p>Another browser saved different details while you were editing. Nothing has been overwritten.</p>
            <p className="mt-2"><span className="text-muted">Saved alias:</span> {base.alias || 'none'}</p>
            <p className="whitespace-pre-wrap"><span className="text-muted">Saved description:</span> {base.description || 'none'}</p>
            <Button variant="outline" className="mt-3" onClick={onClose}>Keep the saved details</Button>
          </Notice>
        )}
        <div>
          <label htmlFor="alias" className="text-sm font-medium">Alias</label>
          <input id="alias" value={alias} maxLength={80} autoFocus autoComplete="off" onChange={(event) => setAlias(event.target.value)} className={field} />
          <p className="mt-1 text-xs text-muted">A shorter name of your own. The DCS name stays visible.</p>
        </div>
        <div>
          <label htmlFor="description" className="text-sm font-medium">Description</label>
          <textarea id="description" value={description} rows={5} maxLength={5000} onChange={(event) => setDescription(event.target.value)} className={field} />
        </div>
        {problem && <p role="alert" className="text-sm text-warning">{problem}</p>}
        {leaving ? (
          <Notice title="Discard your changes?">
            <div className="mt-3 flex gap-2">
              <Button variant="outline" autoFocus onClick={() => setLeaving(false)}>Keep editing</Button>
              <Button variant="danger" onClick={onClose}>Discard</Button>
            </div>
          </Notice>
        ) : (
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => (changed ? setLeaving(true) : onClose())}>Cancel</Button>
            <Button type="submit" disabled={!changed}>{conflict ? 'Save mine instead' : 'Save'}</Button>
          </div>
        )}
      </form>
    </Dialog>
  )
}
