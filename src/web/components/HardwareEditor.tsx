import { Plus, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { comboId, formatCombo } from '../../dcs/combos.ts'
import { clearLabelPositions, moveLabel } from '../../hardware/label-layout.ts'
import { dcsDeviceId, heldModifiers, inputLabel, parseInputText } from '../../hardware/resolve.ts'
import { showAll } from '../../hardware/visibility.ts'
import type { Bindings, Combo as ComboValue } from '../../shared/dcs.ts'
import type { Control, ControlInput, HardwareDevice, HardwareList, Layout, Marker, View } from '../../shared/hardware.ts'
import { api, ApiError, messageOf } from '../api.ts'
import { useSize } from '../hooks.ts'
import { readImage } from '../lib/files.ts'
import { cn } from '../lib/utils.ts'
import { unsaved } from '../navigation.ts'
import { DeviceTile, imageUrl } from './DeviceTile.tsx'
import { DcsDeviceSelect } from './HardwareDialogs.tsx'
import { Notice } from './Notice.tsx'
import { Button } from './ui/button.tsx'

type Props = {
  device: HardwareDevice
  data?: Bindings
  startView?: string
  refresh: () => Promise<HardwareList>
  onClose: () => void
}
/** What the next area drawn on the picture belongs to. */
type Placing = { control: string; input?: string } | { combo: ComboValue }
type Drag = { kind: 'draw' | 'move' | 'resize'; startX: number; startY: number; marker?: Marker }
type Area = Pick<Marker, 'x' | 'y' | 'width' | 'height'>

const noHighlights = { main: new Set<string>(), held: new Set<string>() }
const layoutOf = ({ name, dcsDevice, controls, views }: HardwareDevice): Layout => ({ name, dcsDevice, controls, views })
const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value))
const field = 'h-9 w-full rounded border border-line bg-canvas px-2 text-sm'

export function HardwareEditor({ device, data, startView, refresh, onClose }: Props) {
  const [base, setBase] = useState(device)
  const [draft, setDraft] = useState(() => layoutOf(device))
  const [images, setImages] = useState<Record<string, { content: string; url: string }>>({})
  const [viewId, setViewId] = useState(startView)
  const [controlId, setControlId] = useState<string>()
  const [markerId, setMarkerId] = useState<string>()
  const [placing, setPlacing] = useState<Placing>()
  const [area, setArea] = useState<Area>()
  const [problem, setProblem] = useState<string>()
  const [stale, setStale] = useState(false)
  const [saving, setSaving] = useState(false)
  const [removingView, setRemovingView] = useState(false)
  const [arranging, setArranging] = useState(false)
  const preview = useRef<HTMLDivElement>(null)
  const next = useRef(1)
  const drag = useRef<Drag>(undefined)
  const canvas = useRef<HTMLDivElement>(null)
  const urls = useRef<string[]>([])
  const newId = () => `new-${next.current++}`

  const changed = JSON.stringify(draft) !== JSON.stringify(layoutOf(base))
  unsaved.active = changed
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (unsaved.active) event.preventDefault() }
    addEventListener('beforeunload', warn)
    return () => {
      unsaved.active = false
      removeEventListener('beforeunload', warn)
      urls.current.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [])

  const view = draft.views.find(({ id }) => id === viewId) ?? draft.views[0]
  const control = draft.controls.find(({ id }) => id === controlId)
  const showLabels = arranging && !!view
  const previewSize = useSize(preview, showLabels)
  const updateView = (id: string, change: (view: View) => View) =>
    setDraft((current) => ({ ...current, views: current.views.map((item) => (item.id === id ? change(item) : item)) }))
  const updateControl = (id: string, change: (control: Control) => Control) =>
    setDraft((current) => ({ ...current, controls: current.controls.map((item) => (item.id === id ? change(item) : item)) }))
  const updateMarker = (id: string, change: Partial<Marker>) =>
    view && updateView(view.id, (item) => ({ ...item, markers: item.markers.map((marker) => (marker.id === id ? { ...marker, ...change } : marker)) }))

  const url = view?.image && (images[view.image]?.url ?? imageUrl(device.id, view.image))
  const dcsId = data && dcsDeviceId(draft, data)
  const joystick = !!draft.dcsDevice && !/^(keyboard|mouse)$/i.test(draft.dcsDevice)

  // Everything DCS has assigned on this device, by input, to help find what is still unmarked.
  const known = new Map<string, { combo: ComboValue; names: string[] }>()
  for (const action of data?.actions ?? []) {
    for (const binding of action.bindings) {
      if (binding.device !== dcsId) continue
      const combo = { key: binding.key, ...(!joystick && binding.modifiers && { modifiers: binding.modifiers }) }
      const entry = known.get(comboId(combo)) ?? { combo, names: [] as string[] }
      entry.names.push(action.alias || action.name.trim())
      known.set(comboId(combo), entry)
    }
  }
  const inputs = draft.controls.flatMap((item) => item.inputs.map((input) => ({ control: item, input })))
  const unplaced = [...known.values()]
    .filter(({ combo }) => !inputs.some(({ input }) => heldModifiers(input, combo)))
    .sort((a, b) => formatCombo(a.combo).localeCompare(formatCombo(b.combo), 'en', { numeric: true }))

  function place(target: Area, placingNow = placing) {
    if (!view) return
    const id = newId()
    let owner: string
    let input: string | undefined
    if (placingNow && 'control' in placingNow) {
      owner = placingNow.control
      input = placingNow.input
    } else {
      owner = newId()
      const combo = placingNow?.combo
      const created: Control = {
        id: owner,
        name: combo ? formatCombo(combo) : `Control ${draft.controls.length + 1}`,
        inputs: [{ id: newId(), name: '', ...(combo && { combo }) }],
      }
      setDraft((current) => ({ ...current, controls: [...current.controls, created] }))
    }
    updateView(view.id, (item) => ({ ...item, markers: [...item.markers, { id, control: owner, ...(input && { input }), ...target }] }))
    setControlId(owner)
    setMarkerId(id)
    setPlacing(undefined)
  }
  const defaultArea = (x: number, y: number): Area => {
    const width = 0.06
    const height = clamp((width * view!.width) / view!.height, 0.01, 1)
    return { x: clamp(x - width / 2, 0, 1 - width), y: clamp(y - height / 2, 0, 1 - height), width, height }
  }

  const position = (event: PointerEvent) => {
    const box = canvas.current!.getBoundingClientRect()
    return { x: clamp((event.clientX - box.left) / box.width), y: clamp((event.clientY - box.top) / box.height) }
  }
  function pointerDown(event: PointerEvent, kind: Drag['kind'], marker?: Marker) {
    if (event.button !== 0) return
    event.stopPropagation()
    const { x, y } = position(event)
    drag.current = { kind, startX: x, startY: y, marker }
    canvas.current!.setPointerCapture(event.pointerId)
    if (marker) {
      setMarkerId(marker.id)
      setControlId(marker.control)
      setPlacing(undefined)
    }
  }
  function pointerMove(event: PointerEvent) {
    const current = drag.current
    if (!current) return
    const { x, y } = position(event)
    const { kind, startX, startY, marker } = current
    if (kind === 'draw') setArea({ x: Math.min(x, startX), y: Math.min(y, startY), width: Math.abs(x - startX), height: Math.abs(y - startY) })
    else if (marker && kind === 'move') updateMarker(marker.id, { x: clamp(marker.x + x - startX, 0, 1 - marker.width), y: clamp(marker.y + y - startY, 0, 1 - marker.height) })
    else if (marker) updateMarker(marker.id, { width: clamp(marker.width + x - startX, 0.01, 1 - marker.x), height: clamp(marker.height + y - startY, 0.01, 1 - marker.y) })
  }
  function pointerUp(event: PointerEvent) {
    const current = drag.current
    drag.current = undefined
    setArea(undefined)
    if (current?.kind !== 'draw') return
    const { x, y } = position(event)
    const drawn = { x: Math.min(x, current.startX), y: Math.min(y, current.startY), width: Math.abs(x - current.startX), height: Math.abs(y - current.startY) }
    // A click without dragging gives an area of a normal button's size.
    place(drawn.width < 0.01 || drawn.height < 0.01 ? defaultArea(x, y) : drawn)
  }
  function markerKey(event: KeyboardEvent, marker: Marker) {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
    if (!step) return
    event.preventDefault()
    const [dx, dy] = step.map((value) => value * 0.005) as [number, number]
    updateMarker(marker.id, event.shiftKey
      ? { width: clamp(marker.width + dx, 0.01, 1 - marker.x), height: clamp(marker.height + dy, 0.01, 1 - marker.y) }
      : { x: clamp(marker.x + dx, 0, 1 - marker.width), y: clamp(marker.y + dy, 0, 1 - marker.height) })
  }

  async function choosePicture(file: File | undefined, replace?: string) {
    if (!file) return
    setProblem(undefined)
    try {
      const { content, url: preview, width, height } = await readImage(file)
      urls.current.push(preview)
      const image = newId()
      setImages((current) => ({ ...current, [image]: { content, url: preview } }))
      if (replace) updateView(replace, (item) => ({ ...item, image, width, height }))
      else addView({ width, height, image })
    } catch (error) {
      setProblem(messageOf(error))
    }
  }
  function addView(content: Pick<View, 'width' | 'height' | 'image'>) {
    const id = newId()
    setDraft((current) => ({ ...current, views: [...current.views, { id, name: `View ${current.views.length + 1}`, ...content, markers: [] }] }))
    setViewId(id)
    setMarkerId(undefined)
  }

  function removeControl(id: string) {
    setDraft((current) => ({
      ...current,
      controls: current.controls.filter((item) => item.id !== id),
      views: current.views.map((item) => ({ ...item, markers: item.markers.filter((marker) => marker.control !== id) })),
    }))
    setControlId(undefined)
    setMarkerId(undefined)
  }
  function removeInput(owner: string, id: string) {
    updateControl(owner, (item) => ({ ...item, inputs: item.inputs.filter((input) => input.id !== id) }))
    setDraft((current) => ({ ...current, views: current.views.map((item) => ({ ...item, markers: item.markers.filter((marker) => marker.input !== id) })) }))
  }

  async function save() {
    setSaving(true)
    setProblem(undefined)
    try {
      const used = new Set(draft.views.map((item) => item.image))
      await api.saveHardware(device.id, {
        version: base.version,
        device: draft,
        images: Object.entries(images).filter(([id]) => used.has(id)).map(([id, { content }]) => ({ id, content })),
      })
    } catch (error) {
      setStale(error instanceof ApiError && error.code === 'stale')
      setProblem(messageOf(error))
      setSaving(false)
      return
    }
    unsaved.active = false
    setBase({ ...base, ...draft })
    await refresh().catch(() => {})
    onClose()
  }
  async function loadNewest() {
    const newest = await refresh().then((list) => list.devices.find(({ id }) => id === device.id), () => undefined)
    if (!newest) return onClose()
    setBase(newest)
    setDraft(layoutOf(newest))
    setImages({})
    setStale(false)
    setProblem(undefined)
    setControlId(undefined)
  }

  const placingLabel = placing && ('combo' in placing
    ? formatCombo(placing.combo)
    : inputLabel(draft.controls.find(({ id }) => id === placing.control)!, inputs.find(({ input }) => input.id === placing.input)?.input))

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold">Edit layout: {draft.name || 'Unnamed device'}</h2>
        <span className="text-sm text-muted">Applies to all aircraft</span>
        <div className="ml-auto flex gap-2">
          <Button variant="outline" onClick={onClose}>{changed ? 'Cancel' : 'Done'}</Button>
          <Button disabled={!changed || saving || stale} onClick={() => void save()}>{saving ? 'Saving…' : 'Save layout'}</Button>
        </div>
      </div>
      {problem && (
        <Notice title={stale ? 'Changed somewhere else' : 'Not saved'}>
          <p>{problem}</p>
          {stale && (
            <>
              <p>Another browser saved this device while you were editing. Nothing has been overwritten.</p>
              <Button variant="outline" className="mt-2" onClick={() => void loadNewest()}>Discard my changes and load the newest</Button>
            </>
          )}
        </Notice>
      )}

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <div role="group" aria-label="Views" className="flex flex-wrap rounded border border-line p-0.5">
          {draft.views.map((item) => (
            <button key={item.id} type="button" aria-pressed={item.id === view?.id} onClick={() => { setViewId(item.id); setMarkerId(undefined); setRemovingView(false) }} className="cursor-pointer rounded px-3 py-1 text-muted aria-pressed:bg-raised aria-pressed:text-ink">{item.name || 'Unnamed'}</button>
          ))}
          <FileButton label="Add picture" onFile={(file) => void choosePicture(file)} />
          <button type="button" className="cursor-pointer rounded px-3 py-1 text-accent hover:bg-raised" onClick={() => addView({ width: 1200, height: 800 })}>Add blank view</button>
        </div>
        {view && (
          <>
            <label className="flex items-center gap-2">View name
              <input value={view.name} maxLength={80} onChange={(event) => updateView(view.id, (item) => ({ ...item, name: event.target.value }))} className={cn(field, 'w-40')} />
            </label>
            <Button variant={arranging ? 'primary' : 'outline'} className="h-8" aria-pressed={arranging} onClick={() => { setArranging(!arranging); setPlacing(undefined) }}>Arrange labels</Button>
            <FileButton label={view.image ? 'Replace picture' : 'Use a picture'} onFile={(file) => void choosePicture(file, view.id)} />
            {removingView ? (
              <span className="flex items-center gap-2 text-warning">
                Remove this view and its {view.markers.length} {view.markers.length === 1 ? 'area' : 'areas'}? Controls stay.
                <Button variant="danger" className="h-7 px-2" onClick={() => {
                  setDraft({ ...draft, views: draft.views.filter(({ id }) => id !== view.id) })
                  setRemovingView(false)
                  setMarkerId(undefined)
                }}>Remove view</Button>
                <Button variant="outline" className="h-7 px-2" onClick={() => setRemovingView(false)}>Keep</Button>
              </span>
            ) : <button type="button" className="cursor-pointer text-muted underline" onClick={() => setRemovingView(true)}>Remove view</button>}
          </>
        )}
      </div>

      <div className="flex min-h-0 flex-1 gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          {showLabels && (
            <p role="status" className="flex items-center gap-3 text-sm text-muted">
              Use the arrows on a label to move it. The others stay on their side.
              {view.markers.some(({ label }) => label) && <button type="button" className="cursor-pointer text-accent underline" onClick={() => updateView(view.id, clearLabelPositions)}>Place all automatically</button>}
            </p>
          )}
          {view && !arranging && (
            <p role="status" className={cn('text-sm', placing ? 'text-highlight' : 'text-muted')}>
              {placing ? `Click or drag on the picture to mark ${placingLabel}.` : 'Click a button on the picture, or drag around it, to mark a new control.'}
              {placing && <button type="button" className="ml-3 cursor-pointer underline" onClick={() => setPlacing(undefined)}>Cancel marking</button>}
            </p>
          )}
          <div ref={preview} className="min-h-0 flex-1 overflow-auto rounded border border-line">
            {showLabels ? (
              <div className="w-max p-3">
                {previewSize && (
                  <DeviceTile
                    device={draft} view={view} image={url} data={data} visibility={showAll} highlights={noHighlights} zoom={1}
                    size={{ width: previewSize.width - 24, height: previewSize.height - 24 }}
                    onMoveLabel={(shown, id, move) => updateView(view.id, (item) => moveLabel(item, shown, id, move))}
                  />
                )}
              </div>
            ) : view ? (
              <div className="flex min-h-full items-start justify-center p-2">
                <div
                  ref={canvas}
                  data-testid="layout-canvas"
                  className="relative cursor-crosshair touch-none select-none"
                  style={{ width: `min(100%, calc((100dvh - 250px) * ${view.width / view.height}))`, aspectRatio: `${view.width} / ${view.height}` }}
                  onPointerDown={(event) => pointerDown(event, 'draw')}
                  onPointerMove={pointerMove}
                  onPointerUp={pointerUp}
                  onPointerCancel={() => { drag.current = undefined; setArea(undefined) }}
                >
                  {url ? <img src={url} alt={view.name} draggable={false} className="size-full" /> : <div className="size-full border border-dashed border-line bg-panel" />}
                  {view.markers.map((marker) => {
                    const owner = draft.controls.find(({ id }) => id === marker.control)!
                    const label = inputLabel(owner, owner.inputs.find(({ id }) => id === marker.input))
                    const selected = marker.id === markerId
                    return (
                      <div
                        key={marker.id}
                        role="button"
                        tabIndex={0}
                        aria-label={`Area for ${label}`}
                        aria-pressed={selected}
                        title={label}
                        onFocus={() => { setMarkerId(marker.id); setControlId(marker.control) }}
                        onKeyDown={(event) => markerKey(event, marker)}
                        onPointerDown={(event) => pointerDown(event, 'move', marker)}
                        className={cn('absolute cursor-move rounded-md border-2 border-accent bg-accent/20', marker.control === controlId && 'bg-accent/45', selected && 'border-highlight')}
                        style={{ left: `${marker.x * 100}%`, top: `${marker.y * 100}%`, width: `${marker.width * 100}%`, height: `${marker.height * 100}%` }}
                      >
                        <span className="pointer-events-none absolute top-full left-0 mt-0.5 rounded bg-canvas/85 px-1 text-[11px] leading-4 whitespace-nowrap">{label}</span>
                        {selected && <span onPointerDown={(event) => pointerDown(event, 'resize', marker)} className="absolute -right-2 -bottom-2 size-4 cursor-nwse-resize rounded-sm border border-canvas bg-highlight" />}
                      </div>
                    )
                  })}
                  {area && <div className="pointer-events-none absolute border-2 border-highlight bg-highlight/20" style={{ left: `${area.x * 100}%`, top: `${area.y * 100}%`, width: `${area.width * 100}%`, height: `${area.height * 100}%` }} />}
                </div>
              </div>
            ) : (
              <div className="p-8">
                <h3 className="font-semibold">Add a picture of this device</h3>
                <p className="mt-2 max-w-lg text-muted">Use a photo or diagram where the buttons are easy to see. Add one view for each side, such as front and back. You can mark the same control in several views.</p>
              </div>
            )}
          </div>
        </div>

        <aside aria-label="Layout controls" className="w-96 shrink-0 space-y-5 overflow-y-auto rounded border border-line bg-panel p-4 text-sm">
          {control ? (
            <ControlForm
              key={control.id}
              control={control}
              view={view}
              views={draft.views}
              marker={view?.markers.find(({ id }) => id === markerId)}
              known={[...known.values()]}
              joystick={joystick}
              others={inputs.filter((item) => item.control.id !== control.id)}
              onChange={(change) => updateControl(control.id, change)}
              onAddInput={() => updateControl(control.id, (item) => ({ ...item, inputs: [...item.inputs, { id: newId(), name: '' }] }))}
              onRemoveInput={(id) => removeInput(control.id, id)}
              onPlace={(input) => setPlacing({ control: control.id, input })}
              onRemoveMarker={(id) => { view && updateView(view.id, (item) => ({ ...item, markers: item.markers.filter((marker) => marker.id !== id) })); setMarkerId(undefined) }}
              onRemove={() => removeControl(control.id)}
              onBack={() => { setControlId(undefined); setMarkerId(undefined) }}
            />
          ) : (
            <>
              <section className="space-y-3">
                <div>
                  <label htmlFor="edit-device-name" className="font-medium">Device name</label>
                  <input id="edit-device-name" value={draft.name} maxLength={80} onChange={(event) => setDraft({ ...draft, name: event.target.value })} className={cn(field, 'mt-1')} />
                </div>
                <div>
                  <label htmlFor="edit-dcs-device" className="font-medium">Device in DCS</label>
                  <DcsDeviceSelect id="edit-dcs-device" value={draft.dcsDevice} data={data} onChange={(dcsDevice) => setDraft({ ...draft, dcsDevice })} />
                </div>
              </section>
              <section>
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold">Controls ({draft.controls.length})</h3>
                  {view && <Button variant="ghost" className="h-8 px-2" onClick={() => place(defaultArea(0.5, 0.5), undefined)}><Plus aria-hidden="true" />Add control</Button>}
                </div>
                <ul className="mt-1">
                  {draft.controls.map((item) => {
                    const places = draft.views.filter(({ markers }) => markers.some((marker) => marker.control === item.id)).map(({ name }) => name)
                    return (
                      <li key={item.id}>
                        <button type="button" onClick={() => setControlId(item.id)} className="flex w-full cursor-pointer justify-between gap-3 rounded px-2 py-1.5 text-left hover:bg-raised">
                          <span className="min-w-0 break-words">{item.name}</span>
                          <span className="shrink-0 text-xs leading-5 text-muted">{places.join(', ') || 'Not marked'}</span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
              {unplaced.length > 0 && (
                <section>
                  <h3 className="font-semibold">Not marked yet ({unplaced.length})</h3>
                  <p className="mt-1 text-xs text-muted">Inputs with a DCS action on this device. Choose one, then mark it on the picture.</p>
                  <ul className="mt-1">
                    {unplaced.map(({ combo, names }) => (
                      <li key={comboId(combo)}>
                        <button type="button" disabled={!view} onClick={() => setPlacing({ combo })} className="flex w-full cursor-pointer items-start gap-2 rounded px-2 py-1.5 text-left hover:bg-raised disabled:cursor-default">
                          <span className="shrink-0 font-mono text-xs leading-5">{formatCombo(combo)}</span>
                          <span className="min-w-0 text-muted">{names.join(', ')}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </aside>
      </div>
    </div>
  )
}

function FileButton({ label, onFile }: { label: string; onFile: (file?: File) => void }) {
  return (
    <label className="cursor-pointer rounded px-3 py-1 text-accent focus-within:outline-2 focus-within:outline-accent hover:bg-raised">
      {label}
      <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(event) => { onFile(event.target.files?.[0]); event.target.value = '' }} />
    </label>
  )
}

function ControlForm(props: {
  control: Control; view?: View; views: View[]; marker?: Marker; joystick: boolean
  known: { combo: ComboValue; names: string[] }[]
  others: { control: Control; input: ControlInput }[]
  onChange: (change: (control: Control) => Control) => void
  onAddInput: () => void
  onRemoveInput: (id: string) => void
  onPlace: (input?: string) => void
  onRemoveMarker: (id: string) => void
  onRemove: () => void
  onBack: () => void
}) {
  const { control, view, views, marker, known } = props
  const single = control.inputs.length === 1
  const updateInput = (id: string, change: Partial<ControlInput>) =>
    props.onChange((item) => ({ ...item, inputs: item.inputs.map((input) => (input.id === id ? { ...input, ...change } : input)) }))
  const markedIn = views.filter(({ markers }) => markers.some((item) => item.control === control.id))
  return (
    <>
      <Button variant="outline" className="h-8" onClick={props.onBack}>All controls</Button>
      <div>
        <label htmlFor="control-name" className="font-medium">Control name</label>
        <input id="control-name" value={control.name} maxLength={80} autoComplete="off" onFocus={(event) => event.target.select()} onChange={(event) => props.onChange((item) => ({ ...item, name: event.target.value }))} className={cn(field, 'mt-1')} />
      </div>
      <section>
        <h3 className="font-semibold">Inputs</h3>
        <p className="mt-1 text-xs text-muted">A simple button has one input. A hat or switch has one for each direction, position or press. Leave the DCS input empty if a position sends nothing.</p>
        <datalist id="known-inputs">{known.map(({ combo, names }) => <option key={comboId(combo)} value={formatCombo(combo)}>{names.join(', ')}</option>)}</datalist>
        <ul className="mt-2 space-y-3">
          {control.inputs.map((input, index) => {
            const repeated = input.combo && props.others.find((item) => item.input.combo && comboId(item.input.combo) === comboId(input.combo!))
            const names = input.combo && known.find(({ combo }) => comboId(combo) === comboId(input.combo!))?.names
            return (
              <li key={input.id} className="rounded border border-line p-2">
                <div className="flex items-center gap-2">
                  <input aria-label={`Direction or position ${index + 1}`} placeholder={single ? 'Direction (optional)' : 'Up, Down, Press…'} value={input.name} maxLength={80} onChange={(event) => updateInput(input.id, { name: event.target.value })} className={field} />
                  <InputField label={`DCS input ${index + 1}`} input={input} joystick={props.joystick} onChange={(combo) => updateInput(input.id, { combo })} />
                  <Button variant="ghost" size="icon" aria-label={`Remove input ${index + 1}`} onClick={() => props.onRemoveInput(input.id)}><Trash2 aria-hidden="true" /></Button>
                </div>
                {names && <p className="mt-1 text-xs text-muted">{names.join(', ')}</p>}
                {repeated && <p className="mt-1 text-xs text-warning">Also linked to {inputLabel(repeated.control, repeated.input)}</p>}
                {view && !single && <button type="button" className="mt-1 cursor-pointer text-xs text-accent underline" onClick={() => props.onPlace(input.id)}>Mark this direction separately</button>}
              </li>
            )
          })}
        </ul>
        <Button variant="ghost" className="mt-2 h-8 px-2" onClick={props.onAddInput}><Plus aria-hidden="true" />Add direction or position</Button>
      </section>
      <section className="space-y-2">
        <h3 className="font-semibold">On the pictures</h3>
        <p className="text-muted">{markedIn.length ? `Marked in ${markedIn.map(({ name }) => name).join(', ')}` : 'Not marked in any view'}</p>
        {view && <Button variant="outline" className="h-8" onClick={() => props.onPlace()}>Mark in {view.name}</Button>}
        {marker && marker.control === control.id && <Button variant="outline" className="ml-2 h-8" onClick={() => props.onRemoveMarker(marker.id)}>Remove selected area</Button>}
        {marker && <p className="text-xs text-muted">Drag the area to move it and its corner to resize it. The arrow keys also move it, and with Shift resize it.</p>}
      </section>
      <Button variant="outline" className="h-8" onClick={props.onRemove}><Trash2 aria-hidden="true" />Delete control</Button>
    </>
  )
}

function InputField({ label, input, joystick, onChange }: { label: string; input: ControlInput; joystick: boolean; onChange: (combo?: ComboValue) => void }) {
  const [text, setText] = useState(input.combo ? formatCombo(input.combo) : '')
  return (
    <input
      aria-label={label}
      list="known-inputs"
      placeholder={joystick ? 'JOY_BTN1' : 'LCtrl + 7'}
      value={text}
      onChange={(event) => {
        setText(event.target.value)
        onChange(parseInputText(event.target.value, joystick))
      }}
      onBlur={() => setText(input.combo ? formatCombo(input.combo) : '')}
      className={cn(field, 'font-mono')}
    />
  )
}
