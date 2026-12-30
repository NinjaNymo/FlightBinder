import { Minus, PanelRight, Plus, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { assignmentsByControl, highlightsFor, inputsOfMarker, locate } from '../../hardware/resolve.ts'
import {
  categoryShown, clearAction, hideAll, groupsOf, isVisible, setAction, setCategory, showAll, UNCATEGORIZED, type Visibility,
} from '../../hardware/visibility.ts'
import type { Aircraft } from '../../shared/aircraft.ts'
import type { Bindings } from '../../shared/dcs.ts'
import type { HardwareDevice } from '../../shared/hardware.ts'
import { api } from '../api.ts'
import { isTextList, isTextRecord, useLoaded, usePreference } from '../hooks.ts'
import { cn } from '../lib/utils.ts'
import type { Route } from '../navigation.ts'
import { ActionDetails } from './ActionDetails.tsx'
import { EditCategoriesDialog } from './CategoryDialogs.tsx'
import { Combo } from './Combo.tsx'
import { DeviceTile } from './DeviceTile.tsx'
import { AddDeviceDialog, ManageDevicesDialog, RemoveDeviceDialog } from './HardwareDialogs.tsx'
import { HardwareEditor } from './HardwareEditor.tsx'
import { Notice } from './Notice.tsx'
import { Button } from './ui/button.tsx'

type OpenDialog = { kind: 'add' | 'manage' | 'categories' } | { kind: 'remove'; device: HardwareDevice }

const isVisibility = (value: unknown): value is Visibility => {
  const item = value as Visibility | null
  const flags = (part: unknown) => typeof part === 'object' && part !== null && Object.values(part).every((flag) => typeof flag === 'boolean')
  return typeof item === 'object' && item !== null && typeof item.fallback === 'boolean' && flags(item.categories) && flags(item.actions)
}
const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean'
/** Below this width a picture between its labels is too small to read. */
const MIN_TILE = 560
const none = { main: new Set<string>(), held: new Set<string>() }

export function HardwareWorkspace({ aircraft, route, navigate }: { aircraft: Aircraft; route: Route; navigate: (route: Route) => void }) {
  const hardware = useLoaded('hardware', api.hardware)
  // Devices stay in view when the aircraft changes. Only the bindings are replaced.
  const bindings = useLoaded(aircraft.id, () => api.bindings(aircraft.id))
  const data = bindings.data
  const [dialog, setDialog] = useState<OpenDialog>()
  const [hidden, setHidden] = usePreference('hiddenHardware', [], isTextList)
  const [views, setViews] = usePreference('hardwareViews', {}, isTextRecord)
  const [visibility, setVisibility] = usePreference(`labels.${aircraft.id}`, showAll, isVisibility)
  const [panel, setPanel] = usePreference('hardwarePanel', true, isBoolean)
  const [zoom, setZoom] = useState(1)

  const go = (change: Partial<Route>) => navigate({ ...route, ...change })
  const devices = hardware.data?.devices ?? []
  const shown = devices.filter(({ id }) => !hidden.includes(id))
  const action = data?.actions.find(({ id }) => id === route.actionId)
  const highlights = useMemo(() => (action && data ? highlightsFor(action, data, devices) : none), [action, data, hardware.data])
  const viewOf = (device: HardwareDevice) => device.views.find(({ id }) => id === views[device.id]) ?? device.views[0]
  const viewsWithHighlight = (device: HardwareDevice) =>
    device.views.filter((view) => view.markers.some((marker) => inputsOfMarker(marker, view, device.controls).some(({ id }) => highlights.main.has(id))))
  const hiddenWithAction = devices.filter((device) =>
    hidden.includes(device.id) && device.controls.some((control) => control.inputs.some(({ id }) => highlights.main.has(id))))

  // Turn each device to a view that shows the selected action.
  useEffect(() => {
    if (!highlights.main.size) return
    const change: Record<string, string> = {}
    for (const device of devices) {
      const useful = viewsWithHighlight(device)
      const current = viewOf(device)
      if (useful.length && !useful.some((view) => view.id === current?.id)) change[device.id] = useful[0]!.id
    }
    if (Object.keys(change).length) setViews({ ...views, ...change })
  }, [highlights])

  if (hardware.problem || bindings.problem) {
    return (
      <Notice title="The hardware view could not be loaded">
        <p>{hardware.problem ?? bindings.problem}</p>
        <Button variant="outline" className="mt-3" onClick={() => { hardware.retry(); bindings.retry() }}>Try again</Button>
      </Notice>
    )
  }
  if (!hardware.data) return <p className="text-muted">Loading…</p>

  const editing = devices.find(({ id }) => id === route.editId)
  if (editing) {
    return (
      <HardwareEditor
        key={editing.id}
        device={editing}
        data={data}
        startView={viewOf(editing)?.id}
        refresh={hardware.refresh}
        onClose={() => go({ editId: undefined })}
      />
    )
  }

  const dialogs = (
    <>
      {dialog?.kind === 'add' && (
        <AddDeviceDialog data={data} onClose={() => setDialog(undefined)} onAdded={async (device) => {
          await hardware.refresh().catch(() => {})
          setDialog(undefined)
          go({ editId: device.id, actionId: undefined, controlId: undefined })
        }} />
      )}
      {dialog?.kind === 'manage' && (
        <ManageDevicesDialog
          devices={devices}
          onClose={() => setDialog(undefined)}
          onAdd={() => setDialog({ kind: 'add' })}
          onEdit={(id) => { setDialog(undefined); go({ editId: id, actionId: undefined, controlId: undefined }) }}
          onRemove={(device) => setDialog({ kind: 'remove', device })}
        />
      )}
      {dialog?.kind === 'remove' && (
        <RemoveDeviceDialog device={dialog.device} onClose={() => setDialog({ kind: 'manage' })} onRemoved={async () => {
          await hardware.refresh().catch(() => {})
          setDialog(devices.length > 1 ? { kind: 'manage' } : undefined)
        }} />
      )}
      {dialog?.kind === 'categories' && data && (
        <EditCategoriesDialog aircraftId={aircraft.id} data={data} refresh={bindings.refresh} onClose={() => setDialog(undefined)} />
      )}
    </>
  )

  const problems = hardware.data.problems.length > 0 && (
    <Notice title="Some devices could not be read">
      <ul>{hardware.data.problems.map(({ file, problem }) => <li key={file}><span className="font-mono">{file}</span>: {problem}</li>)}</ul>
    </Notice>
  )
  if (!devices.length) {
    return (
      <>
        {problems}
        <section className="max-w-2xl rounded border border-dashed border-line p-8">
          <h2 className="font-semibold">No devices yet</h2>
          <p className="mt-2 text-muted">Add your joystick, throttle or macropad, then mark its buttons on your own pictures. All aircraft share the layout.</p>
          <Button className="mt-5" onClick={() => setDialog({ kind: 'add' })}>Add device</Button>
        </section>
        {dialogs}
      </>
    )
  }

  const control = devices.flatMap((device) => device.controls.map((item) => ({ device, control: item }))).find((item) => item.control.id === route.controlId)
  const showDevice = (id: string) => setHidden(hidden.filter((item) => item !== id))

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {problems}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Show</span>
        {devices.map((device) => (
          <label key={device.id} className="flex cursor-pointer items-center gap-2 rounded border border-line px-2 py-1">
            <input type="checkbox" checked={!hidden.includes(device.id)} onChange={(event) => (event.target.checked ? showDevice(device.id) : setHidden([...hidden, device.id]))} />
            {device.name}
          </label>
        ))}
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Zoom out" disabled={zoom <= 0.5} onClick={() => setZoom(Math.max(0.5, zoom / 1.25))}><Minus aria-hidden="true" /></Button>
          <Button variant="ghost" aria-label="Reset zoom" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</Button>
          <Button variant="ghost" size="icon" aria-label="Zoom in" disabled={zoom >= 5} onClick={() => setZoom(Math.min(5, zoom * 1.25))}><Plus aria-hidden="true" /></Button>
          <Button variant="outline" onClick={() => setDialog({ kind: 'manage' })}>Manage devices</Button>
          <Button variant="ghost" size="icon" aria-label={panel ? 'Hide action list' : 'Show action list'} aria-expanded={panel} onClick={() => setPanel(!panel)}><PanelRight aria-hidden="true" /></Button>
        </div>
      </div>
      {hiddenWithAction.map((device) => (
        <p key={device.id} role="status" className="text-sm text-warning">
          This action is also on {device.name}, which is hidden.{' '}
          <button type="button" className="cursor-pointer underline" onClick={() => showDevice(device.id)}>Show {device.name}</button>
        </p>
      ))}

      <div className="flex min-h-0 flex-1 gap-4">
        <Canvas count={shown.length} zoom={zoom} onZoom={setZoom} focus={highlights.main.size ? `${route.actionId} ${shown.map((device) => viewOf(device)?.id).join()}` : undefined}>
          {(size) => shown.map((device) => {
            const view = viewOf(device)
            const useful = viewsWithHighlight(device)
            return (
              <section key={device.id} aria-label={device.name} className="shrink-0">
                <div className="mb-2 flex h-9 flex-wrap items-center gap-2">
                  <h2 className="font-semibold">{device.name}</h2>
                  {device.views.length > 1 && (
                    <div role="group" aria-label={`Views of ${device.name}`} className="flex rounded border border-line p-0.5">
                      {device.views.map((item) => (
                        <button key={item.id} type="button" aria-pressed={item.id === view?.id} onClick={() => setViews({ ...views, [device.id]: item.id })} className="flex cursor-pointer items-center gap-1.5 rounded px-2 py-0.5 text-sm text-muted aria-pressed:bg-raised aria-pressed:text-ink">
                          {item.name}
                          {useful.includes(item) && <span role="img" aria-label="shows the selected action" className="size-2 rounded-full bg-highlight" />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {view ? (
                  <DeviceTile
                    device={device} view={view} data={data} visibility={visibility} highlights={highlights} zoom={zoom}
                    selectedAction={action} selectedControl={route.controlId} size={size}
                    onControl={(controlId) => go({ controlId, actionId: undefined })}
                    onAction={(actionId) => go({ actionId, controlId: undefined })}
                  />
                ) : (
                  <div className="rounded border border-dashed border-line p-6 text-sm">
                    <p className="text-muted">This device has no picture yet.</p>
                    <Button className="mt-3" onClick={() => go({ editId: device.id, actionId: undefined, controlId: undefined })}>Edit layout</Button>
                  </div>
                )}
              </section>
            )
          })}
        </Canvas>

        {action && data ? (
          <ActionDetails key={action.id} aircraftId={aircraft.id} data={data} action={action} hardware={devices} refresh={bindings.refresh} onClose={() => go({ actionId: undefined })} />
        ) : control && data ? (
          <ControlDetails device={control.device} controlId={control.control.id} data={data} onAction={(actionId) => go({ actionId, controlId: undefined })} onClose={() => go({ controlId: undefined })} />
        ) : null}
        {data && (
          <div hidden={!panel || !!action || !!control} className="w-80 shrink-0 overflow-y-auto rounded border border-line bg-panel">
            <LabelPanel data={data} devices={devices} visibility={visibility} onChange={setVisibility} onAction={(actionId) => go({ actionId, controlId: undefined })} onEditCategories={() => setDialog({ kind: 'categories' })} />
          </div>
        )}
      </div>
      {dialogs}
    </div>
  )
}

/** A shared scrolling area. Drag the background to pan, or use Ctrl and the wheel to zoom. */
function Canvas({ count, zoom, onZoom, focus, children }: { count: number; zoom: number; onZoom: (zoom: number) => void; focus?: string; children: (size: { width: number; height: number }) => React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; left: number; top: number }>(undefined)
  const [size, setSize] = useState<{ width: number; height: number }>()

  useEffect(() => {
    const element = ref.current!
    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const element = ref.current!
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      onZoom(Math.min(5, Math.max(0.5, zoom * (event.deltaY < 0 ? 1.1 : 1 / 1.1))))
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [zoom, onZoom])

  // Bring a selected action's control into sight.
  useEffect(() => {
    if (focus) ref.current!.querySelector('[data-highlight=main]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [focus, !size])

  const gap = 24
  const inner = size && size.width - 24
  const beside = inner && (inner - gap * (count - 1)) / Math.max(1, count)
  const stacked = !!beside && count > 1 && beside < MIN_TILE
  const tile = size && { width: Math.max(320, stacked ? inner! : beside!), height: Math.max(240, size.height - 76) }
  return (
    <div
      ref={ref}
      className="min-w-0 flex-1 cursor-grab overflow-auto rounded border border-line p-3 active:cursor-grabbing"
      onPointerDown={(event) => {
        if (event.button !== 0 || (event.target as Element).closest('button')) return
        drag.current = { x: event.clientX, y: event.clientY, left: ref.current!.scrollLeft, top: ref.current!.scrollTop }
        ref.current!.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        if (drag.current) ref.current!.scrollTo(drag.current.left + drag.current.x - event.clientX, drag.current.top + drag.current.y - event.clientY)
      }}
      onPointerUp={() => (drag.current = undefined)}
      onPointerCancel={() => (drag.current = undefined)}
    >
      {count === 0 && <p className="text-muted">All devices are hidden. Tick a device above to show it.</p>}
      <div className={cn('flex w-max items-start', stacked && 'flex-col')} style={{ gap }}>{tile && children(tile)}</div>
    </div>
  )
}

function ControlDetails({ device, controlId, data, onAction, onClose }: { device: HardwareDevice; controlId: string; data: Bindings; onAction: (id: string) => void; onClose: () => void }) {
  const control = device.controls.find(({ id }) => id === controlId)!
  const assignments = assignmentsByControl(device, data).get(controlId) ?? []
  return (
    <aside aria-label="Control details" className="w-96 shrink-0 space-y-4 overflow-y-auto rounded border border-line bg-panel p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold break-words">{control.name}</h2>
          <p className="text-sm text-muted">{device.name}</p>
        </div>
        <Button variant="ghost" size="icon" aria-label="Close details" onClick={onClose}><X aria-hidden="true" /></Button>
      </div>
      {!control.inputs.length && <p className="text-sm text-muted">No input is linked to this control.</p>}
      <ul className="space-y-4">
        {control.inputs.map((input) => {
          const own = assignments.filter((item) => item.input.id === input.id)
          return (
            <li key={input.id}>
              <p className="flex items-center gap-2 text-sm">
                {input.name && <span className="font-medium">{input.name}</span>}
                {input.combo ? <Combo combo={input.combo} /> : <span className="text-muted">Sends nothing, or not known</span>}
              </p>
              {input.combo && !own.length && <p className="mt-1 text-sm text-muted">No action assigned for this aircraft</p>}
              {own.map(({ action, heldModifiers }, index) => (
                <button key={index} type="button" onClick={() => onAction(action.id)} className="mt-1 block w-full cursor-pointer rounded border border-line px-3 py-2 text-left text-sm hover:bg-raised">
                  {heldModifiers.length > 0 && <span className="block text-xs text-highlight">Hold {heldModifiers.join(' + ')}</span>}
                  {action.name}
                  {action.alias && <span className="block text-accent">{action.alias}</span>}
                </button>
              ))}
            </li>
          )
        })}
      </ul>
    </aside>
  )
}

function LabelPanel({ data, devices, visibility, onChange, onAction, onEditCategories }: {
  data: Bindings; devices: HardwareDevice[]; visibility: Visibility; onChange: (value: Visibility) => void; onAction: (id: string) => void; onEditCategories: () => void
}) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState<string[]>([])
  const mapped = useMemo(() => data.actions.filter((action) => action.bindings.length).map((action) => ({
    action, located: action.bindings.some((binding) => locate(binding, data, devices).length > 0),
  })), [data, devices])
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const matching = mapped.filter(({ action }) => words.every((word) => `${action.name} ${action.alias}`.toLowerCase().includes(word)))
  const categories = [...data.categories, { id: UNCATEGORIZED, name: 'Uncategorized', color: '#8a949e' }]

  return (
    <div className="p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">Action labels</h2>
        <Button variant="ghost" className="px-2" onClick={onEditCategories}>Edit categories</Button>
      </div>
      <div className="mt-2 flex gap-2">
        <Button variant="outline" className="flex-1" onClick={() => onChange(showAll)}>Show all</Button>
        <Button variant="outline" className="flex-1" onClick={() => onChange(hideAll)}>Hide all</Button>
      </div>
      <input type="search" aria-label="Search action labels" placeholder="Search name or alias" value={text} onChange={(event) => setText(event.target.value)} className="mt-3 h-9 w-full rounded border border-line bg-canvas px-3 text-sm" />
      {!mapped.length && <p className="mt-4 text-sm text-muted">No bindings for this aircraft. Import your DCS files under Actions & Bindings.</p>}
      <ul className="mt-3 space-y-1">
        {categories.map((category) => {
          const members = matching.filter(({ action }) => groupsOf(action).includes(category.id))
          if (!members.length) return null
          const visible = members.filter(({ action }) => isVisible(visibility, action)).length
          const expanded = words.length > 0 || open.includes(category.id)
          return (
            <li key={category.id}>
              <div className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  aria-label={`Show ${category.name}`}
                  checked={categoryShown(visibility, category.id)}
                  ref={(element) => { if (element) element.indeterminate = visible > 0 && visible < members.length }}
                  onChange={() => onChange(setCategory(visibility, category.id, !categoryShown(visibility, category.id)))}
                />
                <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? open.filter((id) => id !== category.id) : [...open, category.id])} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded py-1 text-left hover:text-accent">
                  <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: category.color }} />
                  <span className="truncate">{category.name}</span>
                  <span className="ml-auto text-xs text-muted">{visible === members.length ? visible : `${visible} of ${members.length}`}</span>
                </button>
              </div>
              {expanded && (
                <ul className="mb-2 ml-6">
                  {members.map(({ action, located }) => (
                    <li key={action.id} className="flex items-start gap-2 py-1 text-sm">
                      <input type="checkbox" className="mt-1" aria-label={`Show label ${action.name.trim()}`} checked={isVisible(visibility, action)} onChange={(event) => onChange(setAction(visibility, action.id, event.target.checked))} />
                      <span className="min-w-0 flex-1">
                        <button type="button" onClick={() => onAction(action.id)} className="cursor-pointer text-left break-words hover:text-accent">{action.name}</button>
                        {action.alias && <span className="block text-accent">{action.alias}</span>}
                        {!located && <span className="block text-xs text-muted">Location not marked</span>}
                      </span>
                      {action.id in visibility.actions && (
                        <button type="button" aria-label={`Follow categories for ${action.name.trim()}`} title="Set individually. Follow the categories again." onClick={() => onChange(clearAction(visibility, action.id))} className={cn('cursor-pointer text-xs text-muted underline')}>Reset</button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
