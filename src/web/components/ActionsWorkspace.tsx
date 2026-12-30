import { useCallback, useEffect, useMemo, useState } from 'react'
import { shortDeviceName } from '../../dcs/combos.ts'
import type { Aircraft } from '../../shared/aircraft.ts'
import type { Action, Binding, Bindings, Device } from '../../shared/dcs.ts'
import { api, messageOf } from '../api.ts'
import { cn } from '../lib/utils.ts'
import { preference, type Route } from '../navigation.ts'
import { ActionDetails } from './ActionDetails.tsx'
import { Combo } from './Combo.tsx'
import { ImportDialog } from './ImportDialog.tsx'
import { Notice } from './Notice.tsx'
import { Button } from './ui/button.tsx'
import { Dialog } from './ui/dialog.tsx'

const UNCATEGORIZED = 'none'
type Status = 'all' | 'assigned' | 'unassigned'

function readHidden(key: string): string[] {
  try {
    const value: unknown = JSON.parse(preference.get(key) ?? '[]')
    return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []
  } catch {
    return []
  }
}

export function ActionsWorkspace({ aircraft, route, navigate }: { aircraft: Aircraft; route: Route; navigate: (route: Route) => void }) {
  const [data, setData] = useState<Bindings>()
  const [problem, setProblem] = useState<string>()
  const [dialog, setDialog] = useState<'import' | 'devices'>()
  const [text, setText] = useState('')
  const [category, setCategory] = useState('')
  const [status, setStatus] = useState<Status>('all')
  const hiddenKey = `hiddenDevices.${aircraft.id}`
  const [hidden, setHidden] = useState(() => readHidden(hiddenKey))

  const refresh = useCallback(async () => {
    const loaded = await api.bindings(aircraft.id)
    setData(loaded)
    setProblem(undefined)
    return loaded
  }, [aircraft.id])

  useEffect(() => {
    refresh().catch((error) => setProblem(messageOf(error)))
    // Picks up an import made on another computer. If that fails, the current view stays.
    const update = () => void refresh().catch(() => {})
    addEventListener('focus', update)
    return () => removeEventListener('focus', update)
  }, [refresh])

  const shown = useMemo(() => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean)
    return (data?.actions ?? []).filter((action) => {
      const searchable = `${action.name} ${action.alias}`.toLowerCase()
      return (
        words.every((word) => searchable.includes(word)) &&
        (!category || (category === UNCATEGORIZED ? !action.categories.length : action.categories.includes(category))) &&
        (status === 'all' || (status === 'assigned') === action.bindings.length > 0)
      )
    })
  }, [data, text, category, status])

  if (problem && !data) {
    return (
      <Notice title="The bindings could not be loaded">
        <p>{problem}</p>
        <Button variant="outline" className="mt-3" onClick={() => refresh().catch((error) => setProblem(messageOf(error)))}>Try again</Button>
      </Notice>
    )
  }
  if (!data) return <p className="text-muted">Loading…</p>

  const importDialog = dialog === 'import' && (
    <ImportDialog
      aircraft={aircraft}
      onClose={() => setDialog(undefined)}
      onImported={() => {
        setDialog(undefined)
        refresh().catch((error) => setProblem(messageOf(error)))
      }}
    />
  )
  if (!data.actions.length) {
    return (
      <section className="max-w-2xl rounded border border-dashed border-line p-8">
        <h2 className="font-semibold">No DCS actions yet</h2>
        <p className="mt-2 text-muted">Import the reports DCS creates with “Make HTML” to see every command and its bindings.</p>
        <Button className="mt-5" onClick={() => setDialog('import')}>Import DCS files</Button>
        {importDialog}
      </section>
    )
  }

  const go = (change: Partial<Route>) => navigate({ ...route, ...change })
  const axes = route.view === 'axes'
  const devices = data.devices.filter((device) => !hidden.includes(device.dcsName))
  const selected = data.actions.find(({ id }) => id === route.actionId)
  const attention = data.devices.filter((device) => device.mismatches.length || !device.reportImportedAt)
  const control = 'h-9 rounded border border-line bg-panel px-3 text-sm'

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="View" className="flex rounded border border-line p-0.5">
          {([undefined, 'axes'] as const).map((view) => (
            <button
              key={view ?? 'actions'}
              type="button"
              aria-pressed={route.view === view}
              onClick={() => go({ view })}
              className="h-7.5 cursor-pointer rounded px-3 text-sm text-muted aria-pressed:bg-raised aria-pressed:text-ink"
            >
              {view ? 'Axis settings' : 'All actions'}
            </button>
          ))}
        </div>
        {!axes && (
          <>
            <input type="search" aria-label="Search actions" placeholder="Search name or alias" value={text} onChange={(event) => setText(event.target.value)} className={cn(control, 'w-52')} />
            <select aria-label="Category" value={category} onChange={(event) => setCategory(event.target.value)} className={cn(control, 'w-40')}>
              <option value="">All categories</option>
              {data.categories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              <option value={UNCATEGORIZED}>Uncategorized</option>
            </select>
            <select aria-label="Assignment" value={status} onChange={(event) => setStatus(event.target.value as Status)} className={cn(control, 'w-40')}>
              <option value="all">Assigned or not</option>
              <option value="assigned">Assigned</option>
              <option value="unassigned">Unassigned on imported devices</option>
            </select>
          </>
        )}
        <div className="ml-auto flex gap-2">
          <Button variant="outline" onClick={() => setDialog('devices')}>Imported files</Button>
          <Button onClick={() => setDialog('import')}>Import DCS files</Button>
        </div>
      </div>

      <div role="group" aria-label="Shown devices" className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Show</span>
        {data.devices.map((device) => (
          <label key={device.id} title={device.dcsName} className="flex cursor-pointer items-center gap-2 rounded border border-line px-2 py-1">
            <input
              type="checkbox"
              checked={!hidden.includes(device.dcsName)}
              onChange={(event) => {
                const next = event.target.checked ? hidden.filter((name) => name !== device.dcsName) : [...hidden, device.dcsName]
                setHidden(next)
                preference.set(hiddenKey, JSON.stringify(next))
              }}
            />
            {shortDeviceName(device.dcsName)}
          </label>
        ))}
      </div>

      {attention.length > 0 && (
        <p className="text-sm text-warning">
          Needs attention: {attention.map((device) => shortDeviceName(device.dcsName)).join(', ')}.{' '}
          <button type="button" className="cursor-pointer underline" onClick={() => setDialog('devices')}>See imported files</button>
        </p>
      )}

      <div className="flex min-h-0 flex-1 gap-4">
        {axes ? (
          <AxisTable data={data} devices={devices} onSelect={(actionId) => go({ actionId })} selected={selected} />
        ) : (
          <ActionTable data={data} shown={shown} devices={devices} onSelect={(actionId) => go({ actionId })} selected={selected} />
        )}
        {selected && (
          <ActionDetails key={selected.id} aircraftId={aircraft.id} data={data} action={selected} refresh={refresh} onClose={() => go({ actionId: undefined })} />
        )}
      </div>

      {importDialog}
      {dialog === 'devices' && <ImportedFiles devices={data.devices} onClose={() => setDialog(undefined)} />}
    </div>
  )
}

const headCell = 'sticky top-0 z-10 border-b border-line bg-panel px-3 py-2 text-left font-medium'
const nameButton = 'cursor-pointer text-left font-medium hover:text-accent'
const rowClass = (active: boolean) => cn('border-b border-line/60 align-top', active && 'bg-raised')

type TableProps = { data: Bindings; devices: Device[]; selected?: Action; onSelect: (id: string) => void }

function ActionTable({ data, shown, devices, selected, onSelect }: TableProps & { shown: Action[] }) {
  const categories = new Map(data.categories.map((item) => [item.id, item]))
  const visible = new Set(devices.map(({ id }) => id))
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <p role="status" className="mb-2 text-sm text-muted">{shown.length} of {data.actions.length} actions</p>
      <div className="min-h-0 flex-1 overflow-auto rounded border border-line">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th scope="col" className={cn(headCell, 'left-0 z-20 min-w-64 border-r')}>Action</th>
              {devices.map((device) => (
                <th key={device.id} scope="col" title={device.dcsName} className={cn(headCell, 'min-w-28')}>
                  {shortDeviceName(device.dcsName)}
                  {!device.reportImportedAt && <span className="block text-xs font-normal text-warning">Incomplete</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((action) => (
              <tr key={action.id} className={rowClass(action === selected)}>
                <td className={cn('sticky left-0 border-r border-b border-line/60 px-3 py-2', action === selected ? 'border-l-2 border-l-accent bg-raised' : 'bg-canvas')}>
                  <button type="button" className={nameButton} aria-pressed={action === selected} onClick={() => onSelect(action.id)}>{action.name}</button>
                  {action.alias && <span className="block text-accent">{action.alias}</span>}
                  <span className="flex flex-wrap gap-x-3 text-xs text-muted">
                    {action.categories.map((id) => {
                      const category = categories.get(id)
                      return category && (
                        <span key={id} className="flex items-center gap-1.5">
                          <span aria-hidden="true" className="size-2 rounded-full" style={{ background: category.color }} />
                          {category.name}
                        </span>
                      )
                    })}
                    {action.missing && <span className="text-warning">Not in the newest reports</span>}
                    {action.bindings.length > 0 && !action.bindings.some((item) => visible.has(item.device)) && <span>Assigned on a hidden device</span>}
                  </span>
                </td>
                {devices.map((device) => {
                  const own = action.bindings.filter((item) => item.device === device.id)
                  return (
                    <td key={device.id} className="border-b border-line/60 px-3 py-2">
                      {own.map((binding, index) => (
                        <div key={index} className="mb-1 last:mb-0">
                          <Combo combo={binding} />{index < own.length - 1 && <span className="ml-1 text-xs text-muted">or</span>}
                        </div>
                      ))}
                      {!own.length && !device.reportImportedAt && <span className="text-xs text-muted">Unknown</span>}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {!shown.length && <p className="p-6 text-muted">No action matches these filters.</p>}
      </div>
    </div>
  )
}

const settings: [string, string][] = [
  ['deadzone', 'Deadzone'], ['curvature', 'Curvature'], ['saturationX', 'Saturation X'],
  ['saturationY', 'Saturation Y'], ['invert', 'Inverted'], ['slider', 'Slider'],
]
function settingText(value: unknown) {
  if (value === undefined) return 'Not specified'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  return Array.isArray(value) ? value.join(', ') : String(value)
}

function AxisTable({ data, devices, selected, onSelect }: TableProps) {
  const byId = new Map(devices.map((device) => [device.id, device]))
  const rows = data.actions
    .filter((action) => action.kind === 'axis')
    .flatMap((action): { action: Action; binding?: Binding }[] => {
      const own = action.bindings.filter((binding) => byId.has(binding.device))
      return own.length ? own.map((binding) => ({ action, binding })) : [{ action }]
    })
    .sort((a, b) => Number(!a.binding) - Number(!b.binding))
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <p className="mb-2 text-sm text-muted">Values exactly as DCS saved them. Reports do not contain them, so they come from the Lua profiles.</p>
      <div className="min-h-0 flex-1 overflow-auto rounded border border-line">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              {['Axis', 'Device', 'Input', ...settings.map(([, label]) => label)].map((label) => <th key={label} scope="col" className={headCell}>{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ action, binding }, index) => (
              <tr key={index} className={rowClass(action === selected)}>
                <td className="border-b border-line/60 px-3 py-2">
                  <button type="button" className={nameButton} onClick={() => onSelect(action.id)}>{action.name}</button>
                  {action.alias && <span className="block text-accent">{action.alias}</span>}
                </td>
                {binding ? (
                  <>
                    <td className="border-b border-line/60 px-3 py-2">{shortDeviceName(byId.get(binding.device)!.dcsName)}</td>
                    <td className="border-b border-line/60 px-3 py-2"><Combo combo={binding} /></td>
                    {binding.filter ? (
                      settings.map(([name]) => <td key={name} className="border-b border-line/60 px-3 py-2 font-mono text-xs leading-5">{settingText(binding.filter![name])}</td>)
                    ) : (
                      <td colSpan={settings.length} className="border-b border-line/60 px-3 py-2 text-muted">
                        {byId.get(binding.device)!.profileImportedAt ? 'Not specified in the profile' : 'Unknown, no profile imported'}
                      </td>
                    )}
                  </>
                ) : (
                  <td colSpan={2 + settings.length} className="border-b border-line/60 px-3 py-2 text-muted">
                    {action.bindings.length ? 'Assigned on a hidden device' : 'Unassigned on imported devices'}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function ImportedFiles({ devices, onClose }: { devices: Device[]; onClose: () => void }) {
  const date = (value?: string) => (value ? new Date(value).toLocaleString() : undefined)
  return (
    <Dialog title="Imported files" description="FlightBinder only knows the devices listed here. Assignments on any other device are unknown." onClose={onClose} wide>
      <ul className="divide-y divide-line border-y border-line text-sm">
        {devices.map((device) => (
          <li key={device.id} className="py-3">
            <p className="font-medium break-words">{device.dcsName}</p>
            <p className="mt-1 text-muted">Report: {date(device.reportImportedAt) ?? 'not imported'} · Profile: {date(device.profileImportedAt) ?? 'not imported'}</p>
            {!device.reportImportedAt && <p className="mt-1 text-warning">Incomplete. Bindings you never changed in DCS are unknown until you import this device’s report.</p>}
            {device.mismatches.length > 0 && (
              <div className="mt-1 text-warning">
                <p>The profile no longer matches the newer report. Import a new profile for this device.</p>
                <ul className="list-disc pl-5">{device.mismatches.slice(0, 5).map((text) => <li key={text}>{text}</li>)}</ul>
              </div>
            )}
            {device.unsupported.length > 0 && <p className="mt-1 text-muted">Kept but not understood: {device.unsupported.join('; ')}</p>}
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
