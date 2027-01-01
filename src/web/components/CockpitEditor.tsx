import { ArrowLeft, ArrowRight, Layers, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'
import { canPlace, cropFrom, detailOf, rootsOf, trailTo, uniqueName } from '../../cockpit/panels.ts'
import { areaAround, areaBetween, defaultSize, moveArea, replacePicture, reshapeArea, resizeArea, SMALLEST, type Area, type Point } from '../../cockpit/regions.ts'
import type { CockpitView, CockpitViews, Region, RegionShape } from '../../shared/cockpit-views.ts'
import type { Bindings } from '../../shared/dcs.ts'
import type { CockpitEntry, Content, SavedCockpitEntry } from '../../shared/procedures.ts'
import { api, ApiError, messageOf } from '../api.ts'
import { readImage } from '../lib/files.ts'
import { cn } from '../lib/utils.ts'
import { unsaved } from '../navigation.ts'
import { FittedPicture, regionStyle } from './CockpitView.tsx'
import { EntryDialog } from './EntryDialog.tsx'
import { Notice } from './Notice.tsx'
import { PanelTrail } from './PanelTrail.tsx'
import { ReferenceSearch } from './ReferenceSearch.tsx'
import { Button } from './ui/button.tsx'

type Props = {
  aircraftId: string
  saved: CockpitViews
  content: Content
  bindings?: Bindings
  startView?: string
  /** The views above it, from the top level down. */
  startVia?: string[]
  /** Pictures chosen before the editor opened. */
  startFiles?: File[]
  /** Tells a window around the editor whether closing it would lose changes. */
  dirty?: RefObject<boolean>
  onClose: (view?: string, via?: string[]) => void
}
type Drag = { kind: 'draw' | 'move' | 'resize'; start: Point; region?: Region }

const shapes: Record<RegionShape, string> = { rectangle: 'Rectangle', circle: 'Circle', ellipse: 'Ellipse' }
const field = 'h-9 rounded border border-line bg-canvas px-2 text-sm'
const clamp = (value: number) => Math.min(1, Math.max(0, value))
const viewAt = (views: CockpitView[], id?: string) => views.find((view) => view.id === id) ?? rootsOf(views)[0] ?? views[0]

/** Edits the pictures of the virtual cockpit and the regions on them. Everything is saved together. */
export function CockpitEditor({ aircraftId, saved, content, bindings, startView, startVia, startFiles, dirty, onClose }: Props) {
  const [base, setBase] = useState<{ version: string; views: CockpitView[] }>(saved)
  const [views, setViews] = useState<CockpitView[]>(saved.views)
  const [images, setImages] = useState<Record<string, { content: string; url: string }>>({})
  const [viewId, setViewId] = useState(startView)
  /** The views the pilot came through to reach this one. */
  const [via, setVia] = useState(startVia)
  const [regionId, setRegionId] = useState<string>()
  const [shape, setShape] = useState<RegionShape>('rectangle')
  const [area, setArea] = useState<Area>()
  const [linking, setLinking] = useState(false)
  const [creating, setCreating] = useState<{ region: string; start: Pick<CockpitEntry, 'name'> }>()
  const [created, setCreated] = useState<SavedCockpitEntry[]>([])
  const [removingView, setRemovingView] = useState(false)
  const [saving, setSaving] = useState(false)
  const [stale, setStale] = useState(false)
  const [problem, setProblem] = useState<string>()
  const next = useRef(1)
  const drag = useRef<Drag>(undefined)
  const canvas = useRef<HTMLDivElement>(null)
  const urls = useRef<string[]>([])
  const started = useRef(false)
  const newId = () => `new-${next.current++}`

  const changed = JSON.stringify(views) !== JSON.stringify(base.views)
  // In a window above another editor, that editor may have unsaved changes of its own.
  const [before] = useState(() => unsaved.active)
  unsaved.active = changed || before
  if (dirty) dirty.current = changed
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (unsaved.active) event.preventDefault() }
    addEventListener('beforeunload', warn)
    if (startFiles?.length && !started.current) {
      started.current = true
      void addPictures(startFiles)
    }
    return () => {
      unsaved.active = before
      removeEventListener('beforeunload', warn)
      urls.current.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [])

  const view = viewAt(views, viewId)
  const trail = view ? trailTo(view, views, via) : []
  const above = trail.slice(0, -1).map(({ id }) => id)
  const roots = rootsOf(views)
  const region = view?.regions.find(({ id }) => id === regionId)
  // An entry created here is known before the content has loaded again.
  const entries = [...content.cockpit, ...created.filter(({ id }) => !content.cockpit.some((entry) => entry.id === id))]
  const entryOf = (item: Region) => entries.find(({ id }) => id === item.entry)
  const nameOf = (item: Region) => entryOf(item)?.name ?? (item.entry ? 'Deleted entry' : 'Not linked yet')

  const updateView = (id: string, change: (view: CockpitView) => CockpitView) =>
    setViews((current) => current.map((item) => (item.id === id ? change(item) : item)))
  const updateRegion = (id: string, change: (region: Region) => Region) =>
    view && updateView(view.id, (item) => ({ ...item, regions: item.regions.map((other) => (other.id === id ? change(other) : other)) }))
  function select(id?: string) {
    setRegionId(id)
    setLinking(false)
  }
  function openView(id?: string, through?: string[]) {
    setViewId(id)
    setVia(through)
    setRemovingView(false)
    select()
  }
  const openDetail = (id: string) => openView(id, trail.map((item) => item.id))
  /** Opens a view above this one and selects the region that leads back here. */
  function goUp(at: number) {
    const parent = trail[at]!
    const child = trail[at + 1]!
    openView(parent.id, above.slice(0, at))
    setRegionId(parent.regions.find(({ entry }) => entry === child.entry)?.id)
  }
  /** Starts a detailed view with the part of this picture inside a region. Later changes to this view do not affect it. */
  function addDetail(item: Region) {
    if (!view || !item.entry) return
    const id = newId()
    setViews([...views, { id, name: uniqueName(nameOf(item), views), entry: item.entry, ...cropFrom(view, item), regions: [] }])
    openDetail(id)
  }
  function unlinkView() {
    if (!view) return
    updateView(view.id, ({ entry: _, ...rest }) => rest)
    openView(view.id)
  }
  function removeView() {
    if (!view) return
    setViews(views.filter(({ id }) => id !== view.id))
    openView(above.at(-1), above.slice(0, -1))
  }
  function removeRegion(id: string) {
    if (view) updateView(view.id, (item) => ({ ...item, regions: item.regions.filter((other) => other.id !== id) }))
    select()
  }

  async function load(file: File) {
    const { content: data, url, width, height } = await readImage(file)
    urls.current.push(url)
    const image = newId()
    setImages((current) => ({ ...current, [image]: { content: data, url } }))
    return { image, width, height }
  }
  async function addPictures(files: File[]) {
    setProblem(undefined)
    for (const file of files) {
      try {
        const picture = await load(file)
        const id = newId()
        setViews((current) => {
          let number = rootsOf(current).length + 1
          while (current.some(({ name }) => name.toLowerCase() === `view ${number}`)) number++
          return [...current, { id, name: `View ${number}`, ...picture, regions: [] }]
        })
        openView(id)
      } catch (error) {
        setProblem(`${file.name}: ${messageOf(error)}`)
      }
    }
  }
  async function replace(id: string, file?: File) {
    if (!file) return
    setProblem(undefined)
    try {
      const picture = await load(file)
      updateView(id, (item) => replacePicture(item, picture))
    } catch (error) {
      setProblem(messageOf(error))
    }
  }
  /** Trades places with the next view at the top level. Detailed views in between keep their place. */
  function moveView(by: -1 | 1) {
    const other = view && roots[roots.indexOf(view) + by]
    if (!other) return
    setViewId(view.id)
    setViews(views.map((item) => (item === view ? other : item === other ? view : item)))
  }

  const position = (event: PointerEvent): Point => {
    const box = canvas.current!.getBoundingClientRect()
    return { x: clamp((event.clientX - box.left) / box.width), y: clamp((event.clientY - box.top) / box.height) }
  }
  function pointerDown(event: PointerEvent, kind: Drag['kind'], item?: Region) {
    if (event.button !== 0) return
    event.stopPropagation()
    const drawing = kind === 'draw' || event.shiftKey
    drag.current = drawing ? { kind: 'draw', start: position(event) } : { kind, start: position(event), region: item }
    canvas.current!.setPointerCapture(event.pointerId)
    if (drawing) select()
    else if (item!.id !== regionId) select(item!.id)
  }
  function pointerMove(event: PointerEvent) {
    const current = drag.current
    if (!current || !view) return
    const at = position(event)
    const { kind, start, region: item } = current
    if (kind === 'draw') setArea(areaBetween(shape, start, at, view))
    else if (item) updateRegion(item.id, (other) => ({ ...other, ...pick(kind === 'move' ? moveArea(item, at.x - start.x, at.y - start.y) : resizeArea(item, at.x - start.x, at.y - start.y, view)) }))
  }
  function pointerUp(event: PointerEvent) {
    const current = drag.current
    drag.current = undefined
    setArea(undefined)
    if (current?.kind !== 'draw' || !view) return
    const at = position(event)
    const drawn = areaBetween(shape, current.start, at, view)
    // A click without dragging repeats the size of the last region, which suits rows of equal switches.
    const click = drawn.width < SMALLEST || drawn.height < SMALLEST
    const id = newId()
    const placed = click ? areaAround(shape, at, view.regions.at(-1) ?? defaultSize(view), view) : drawn
    updateView(view.id, (item) => ({ ...item, regions: [...item.regions, { id, ...placed }] }))
    select(id)
  }
  function regionKey(event: KeyboardEvent, item: Region) {
    if (event.target !== event.currentTarget || !view) return
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
    if (step) {
      const [dx, dy] = step.map((value) => value * 0.004) as [number, number]
      updateRegion(item.id, (other) => (event.shiftKey ? resizeArea(other, dx, dy, view) : moveArea(other, dx, dy)))
    } else if (event.key === 'Enter' || event.key === ' ') select(item.id)
    else if (event.key === 'Delete') removeRegion(item.id)
    else return
    event.preventDefault()
  }
  function link(id: string, entry: string) {
    updateRegion(id, (item) => ({ ...item, entry }))
    setLinking(false)
  }

  async function save() {
    setSaving(true)
    setProblem(undefined)
    try {
      const used = new Set(views.map(({ image }) => image))
      const result = await api.saveCockpitViews(aircraftId, {
        version: base.version,
        views,
        uploads: Object.entries(images).filter(([id]) => used.has(id)).map(([id, { content: data }]) => ({ id, content: data })),
      })
      unsaved.active = before
      if (dirty) dirty.current = false
      setBase({ version: result.version, views })
      // The order is unchanged, so this finds a new view under its permanent identifier.
      const permanent = (id?: string) => result.views[views.findIndex((item) => item.id === id)]?.id
      onClose(permanent(view?.id), above.flatMap((id) => permanent(id) ?? []))
    } catch (error) {
      setStale(error instanceof ApiError && error.code === 'stale')
      setProblem(messageOf(error))
      setSaving(false)
    }
  }
  async function loadNewest() {
    try {
      const newest = (await api.content(aircraftId)).cockpitViews
      if (!newest) return setProblem('The newest version could not be read.')
      setBase(newest)
      setViews(newest.views)
      setImages({})
      setStale(false)
      setProblem(undefined)
      select()
    } catch (error) {
      setProblem(messageOf(error))
    }
  }

  const index = view ? roots.indexOf(view) : -1
  const detail = region?.entry ? detailOf(region.entry, views) : undefined
  function leave() {
    // A view that was never saved cannot be shown after leaving.
    const known = trail.length > 0 && trail.every(({ id }) => saved.views.some((item) => item.id === id))
    if (known) onClose(view?.id, above)
    else onClose(startView, startVia)
  }
  const imageOf = (item: CockpitView) => images[item.image]?.url ?? `/api/aircraft/${aircraftId}/images/${item.image}`
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold">Edit cockpit</h2>
        <div className="ml-auto flex gap-2">
          <Button variant="outline" onClick={leave}>{changed ? 'Cancel' : 'Done'}</Button>
          <Button disabled={!changed || saving || stale} onClick={() => void save()}>{saving ? 'Saving…' : 'Save cockpit'}</Button>
        </div>
      </div>
      {problem && (
        <Notice title={stale ? 'Changed somewhere else' : 'There is a problem'}>
          <p>{problem}</p>
          {stale && (
            <>
              <p>Another browser saved the cockpit while you were editing. Nothing has been overwritten.</p>
              <Button variant="outline" className="mt-2" onClick={() => void loadNewest()}>Discard my changes and load the newest</Button>
            </>
          )}
        </Notice>
      )}

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <div role="group" aria-label="Views" className="flex flex-wrap rounded border border-line p-0.5">
          {roots.map((item) => (
            <button key={item.id} type="button" aria-pressed={item.id === trail[0]?.id} onClick={() => openView(item.id)} className="cursor-pointer rounded px-3 py-1 text-muted aria-pressed:bg-raised aria-pressed:text-ink">{item.name || 'Unnamed'}</button>
          ))}
          <PictureButton label="Add pictures" multiple onFiles={(files) => void addPictures(files)} />
        </div>
        {view && (
          <>
            <label className="flex items-center gap-2">View name
              <input value={view.name} maxLength={80} autoComplete="off" onFocus={(event) => event.target.select()} onChange={(event) => updateView(view.id, (item) => ({ ...item, name: event.target.value }))} className={cn(field, 'w-44')} />
            </label>
            {index >= 0 && (
              <>
                <Button variant="ghost" size="icon" title="Move view left" aria-label="Move view left" disabled={index === 0} onClick={() => moveView(-1)}><ArrowLeft aria-hidden="true" /></Button>
                <Button variant="ghost" size="icon" title="Move view right" aria-label="Move view right" disabled={index === roots.length - 1} onClick={() => moveView(1)}><ArrowRight aria-hidden="true" /></Button>
              </>
            )}
            <PictureButton label="Replace picture" onFiles={([file]) => void replace(view.id, file)} />
            {view.entry && <button type="button" title="Keeps the view and its regions, but opens it from the top level instead of its item" className="cursor-pointer text-muted underline" onClick={unlinkView}>Move to top level</button>}
            {removingView ? (
              <span className="flex items-center gap-2 text-warning">
                Delete this view and its {view.regions.length} {view.regions.length === 1 ? 'region' : 'regions'}? Cockpit entries and their own detailed views stay.
                <Button variant="danger" className="h-7 px-2" onClick={removeView}>Delete view</Button>
                <Button variant="outline" className="h-7 px-2" autoFocus onClick={() => setRemovingView(false)}>Keep</Button>
              </span>
            ) : <button type="button" className="cursor-pointer text-muted underline" onClick={() => setRemovingView(true)}>Delete view</button>}
          </>
        )}
      </div>

      {view && <PanelTrail trail={trail} views={views} onUp={goUp} onParent={(parent) => openView(view.id, trailTo(parent, views).map(({ id }) => id))} />}

      {view ? (
        <div className="flex min-h-0 flex-1 gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <div role="group" aria-label="Shape of new regions" className="flex rounded border border-line p-0.5">
                {(Object.keys(shapes) as RegionShape[]).map((item) => (
                  <button key={item} type="button" aria-pressed={item === shape} onClick={() => setShape(item)} className="cursor-pointer rounded px-3 py-1 text-muted aria-pressed:bg-raised aria-pressed:text-ink">{shapes[item]}</button>
                ))}
              </div>
              <p className="text-muted">Drag around an item to mark it, or click to repeat the last size. Hold Shift to draw on top of another region.</p>
            </div>
            <div className="min-h-0 flex-1 rounded border border-line">
              <FittedPicture
                view={view}
                image={imageOf(view)}
                ref={canvas}
                data-testid="cockpit-canvas"
                className="cursor-crosshair touch-none select-none"
                onPointerDown={(event) => pointerDown(event, 'draw')}
                onPointerMove={pointerMove}
                onPointerUp={pointerUp}
                onPointerCancel={() => { drag.current = undefined; setArea(undefined) }}
              >
                {[...view.regions].sort((a, b) => b.width * b.height - a.width * a.height).map((item) => {
                  const active = item.id === regionId
                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`Region ${nameOf(item)}`}
                      aria-pressed={active}
                      title={nameOf(item)}
                      onKeyDown={(event) => regionKey(event, item)}
                      onPointerDown={(event) => pointerDown(event, 'move', item)}
                      className={cn('absolute cursor-move border-2 border-accent bg-accent/15', !entryOf(item) && 'border-dashed border-warning bg-warning/15', active && 'border-highlight bg-highlight/20')}
                      style={regionStyle(item)}
                    />
                  )
                })}
                {region && (
                  // Drawn last, so the corner can be reached even below a smaller region.
                  <span
                    data-testid="resize-region"
                    onPointerDown={(event) => pointerDown(event, 'resize', region)}
                    className="absolute size-4 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize rounded-sm border border-canvas bg-highlight"
                    style={{ left: `${(region.x + region.width) * 100}%`, top: `${(region.y + region.height) * 100}%` }}
                  />
                )}
                {area && <div className="pointer-events-none absolute border-2 border-highlight bg-highlight/20" style={regionStyle(area)} />}
              </FittedPicture>
            </div>
          </div>

          <aside aria-label="Cockpit regions" className="w-96 shrink-0 space-y-4 overflow-y-auto rounded border border-line bg-panel p-4 text-sm">
            {region ? (
              <>
                <Button variant="outline" className="h-8" onClick={() => select()}>All regions</Button>
                {entryOf(region) && !linking ? (
                  <div>
                    <h3 className="text-base font-semibold break-words">{nameOf(region)}</h3>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {detail
                        ? <Button variant="outline" className="h-8" onClick={() => openDetail(detail.id)}><Layers aria-hidden="true" />Edit detailed view</Button>
                        : <Button variant="outline" className="h-8" title="Uses the part of this picture inside the region. You can replace the picture afterwards." onClick={() => addDetail(region)}><Layers aria-hidden="true" />Add detailed view</Button>}
                      <Button variant="outline" className="h-8" onClick={() => setLinking(true)}>Link to another entry</Button>
                    </div>
                    {!detail && <p className="mt-2 text-xs text-muted">A detailed view shows this region larger, with its own regions for the controls inside.</p>}
                  </div>
                ) : (
                  <div>
                    <h3 className="mb-2 font-semibold">{region.entry && !entryOf(region) ? 'The linked entry was deleted. What is this?' : 'What is this?'}</h3>
                    <ReferenceSearch
                      key={region.id}
                      actions={[]}
                      cockpit={entries.filter(({ id }) => canPlace(id, view, views))}
                      onPick={({ id }) => link(region.id, id)}
                      onCancel={() => (linking ? setLinking(false) : select())}
                      onCreate={(name) => setCreating({ region: region.id, start: { name } })}
                    />
                    <p className="mt-2 text-xs text-muted">Choose an entry, or type a new name to create one. You can also link it later.{view.entry && ' Items that contain this view are not listed.'}</p>
                  </div>
                )}
                <label className="flex items-center gap-2 font-medium">Shape
                  <select value={region.shape} onChange={(event) => updateRegion(region.id, (item) => reshapeArea(item, event.target.value as RegionShape, view))} className={cn(field, 'font-normal')}>
                    {Object.entries(shapes).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                  </select>
                </label>
                <p className="text-xs text-muted">Drag the region to move it and its corner to resize it. With the region focused, the arrow keys move it, Shift and arrow keys resize it, and Delete removes it.</p>
                <Button variant="outline" className="h-8" onClick={() => removeRegion(region.id)}><Trash2 aria-hidden="true" />Remove region</Button>
              </>
            ) : (
              <section>
                <h3 className="font-semibold">Regions in {view.name || 'this view'} ({view.regions.length})</h3>
                {!view.regions.length && <p className="mt-1 text-muted">Mark a switch, instrument or light on the picture, then say what it is.</p>}
                <ul className="mt-1">
                  {view.regions.map((item) => (
                    <li key={item.id}>
                      <button type="button" onClick={() => select(item.id)} className={cn('w-full cursor-pointer rounded px-2 py-1.5 text-left break-words hover:bg-raised', !entryOf(item) && 'text-warning')}>{nameOf(item)}</button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </aside>
        </div>
      ) : (
        <section className="max-w-2xl rounded border border-dashed border-line p-8">
          <h3 className="font-semibold">Add pictures of the cockpit</h3>
          <p className="mt-2 text-muted">Use screenshots where the switches are easy to see, such as one for each panel. You can choose several at once.</p>
        </section>
      )}

      {creating && (
        <EntryDialog
          aircraftId={aircraftId} content={content} bindings={bindings} start={creating.start} inCockpitEditor
          note="Save entry adds this to your reference right away, even if you cancel editing the cockpit. Its link to the region is saved with Save cockpit."
          onClose={() => setCreating(undefined)}
          onSaved={(entry) => {
            setCreated((current) => [...current, entry])
            link(creating.region, entry.id)
            setCreating(undefined)
          }}
        />
      )}
    </div>
  )
}

/** Only the position and size, so a drag never undoes a link that was made meanwhile. */
const pick = ({ x, y, width, height }: Area) => ({ x, y, width, height })

export function PictureButton({ label, multiple = false, primary = false, onFiles }: { label: string; multiple?: boolean; primary?: boolean; onFiles: (files: File[]) => void }) {
  return (
    <label className={cn('inline-block cursor-pointer rounded px-3 py-1 focus-within:outline-2 focus-within:outline-accent', primary ? 'bg-accent py-2 text-sm font-medium text-canvas hover:bg-accent/85' : 'text-accent hover:bg-raised')}>
      {label}
      <input type="file" multiple={multiple} accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(event) => { onFiles([...(event.target.files ?? [])]); event.target.value = '' }} />
    </label>
  )
}
