import { ArrowDown, ArrowUp, Circle, Move, MoveUpRight, Pencil, Square, Trash2, Type } from 'lucide-react'
import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type Ref } from 'react'
import { annotationAt, moveAnnotation } from '../../cockpit/annotations.ts'
import type { Annotation, Picture } from '../../shared/procedures.ts'
import { messageOf } from '../api.ts'
import { cn } from '../lib/utils.ts'
import type { PictureDrafts, UrlOf } from '../pictures.ts'
import { Button } from './ui/button.tsx'
import { Dialog } from './ui/dialog.tsx'

type Size = Pick<Picture, 'width' | 'height'>

/** Draws over a picture in its own pixels, so drawings scale with it. */
export function Drawing({ picture, annotations, selected, testId, ref }: { picture: Size; annotations: Annotation[]; selected?: number; testId?: string; ref?: Ref<SVGSVGElement> }) {
  const { width, height } = picture
  const unit = Math.max(width, height) / 100
  return (
    <svg ref={ref} aria-hidden="true" data-testid={testId} viewBox={`0 0 ${width} ${height}`} className="pointer-events-none absolute inset-0 size-full">
      {annotations.map((item, index) => {
        const [x1, y1, x2, y2] = [item.x1 * width, item.y1 * height, item.x2 * width, item.y2 * height]
        const style = index === selected ? { filter: `drop-shadow(0 0 ${unit * 0.6}px #fff)` } : undefined
        const line = { fill: 'none', stroke: item.color, strokeWidth: unit * (index === selected ? 0.9 : 0.55), strokeLinejoin: 'round', strokeLinecap: 'round', style } as const
        if (item.type === 'text') {
          return <text key={index} style={style} x={x1} y={y1} fill={item.color} stroke="#000" strokeWidth={unit * 0.5} paintOrder="stroke" fontSize={unit * 3.4} fontWeight="600" textDecoration={index === selected ? 'underline' : undefined} dominantBaseline="hanging">{item.text}</text>
        }
        if (item.type === 'rectangle') return <rect key={index} x={Math.min(x1, x2)} y={Math.min(y1, y2)} width={Math.abs(x2 - x1)} height={Math.abs(y2 - y1)} {...line} />
        if (item.type === 'circle') return <ellipse key={index} cx={(x1 + x2) / 2} cy={(y1 + y2) / 2} rx={Math.abs(x2 - x1) / 2} ry={Math.abs(y2 - y1) / 2} {...line} />
        const angle = Math.atan2(y2 - y1, x2 - x1)
        const head = (turn: number) => `${x2 - Math.cos(angle + turn) * unit * 3},${y2 - Math.sin(angle + turn) * unit * 3}`
        return <path key={index} d={`M${x1},${y1} L${x2},${y2} M${head(0.5)} L${x2},${y2} L${head(-0.5)}`} {...line} />
      })}
    </svg>
  )
}

/** Drawings that belong to one mention, over the shared ones. */
export const MentionMarks = ({ size, annotations }: { size: Size; annotations: Annotation[] }) =>
  annotations.length > 0 && <Drawing picture={size} annotations={annotations} testId="mention-marks" />

/** Pictures with captions. Selecting one enlarges it. `marksOf` adds drawings that are not part of the picture. `plain` shows captions only when enlarged. */
export function PictureList({ pictures, urlOf, first, marksOf = () => [], plain = false, onClosed }: { pictures: Picture[]; urlOf: UrlOf; first?: string; marksOf?: (picture: Picture) => Annotation[]; plain?: boolean; onClosed?: () => void }) {
  const [open, setOpen] = useState<Picture>()
  const ordered = [...pictures].sort((a, b) => Number(b.id === first) - Number(a.id === first))
  const alt = (picture: Picture) => [picture.state, picture.caption].filter(Boolean).join(': ') || 'Picture'
  return (
    <ul className="pictures flex flex-wrap gap-4">
      {ordered.map((picture) => (
        <li key={picture.id} className={cn('w-72 max-w-full', picture.id === first && 'rounded outline-2 outline-offset-4 outline-highlight')}>
          <button type="button" aria-label={`Enlarge ${alt(picture)}`} onClick={() => setOpen(picture)} className="relative block w-full cursor-zoom-in">
            <img src={urlOf(picture)} alt={alt(picture)} className="w-full rounded" style={{ aspectRatio: `${picture.width} / ${picture.height}` }} />
            <Drawing picture={picture} annotations={picture.annotations} />
            <MentionMarks size={picture} annotations={marksOf(picture)} />
          </button>
          {!plain && <Caption picture={picture} />}
        </li>
      ))}
      {open && (
        <Dialog title={alt(open)} size="full" onClose={() => { setOpen(undefined); onClosed?.() }}>
          <div className="relative mx-auto" style={{ aspectRatio: `${open.width} / ${open.height}`, width: `min(100%, calc((100dvh - 190px) * ${open.width / open.height}))` }}>
            <img src={urlOf(open)} alt={alt(open)} className="size-full" />
            <Drawing picture={open} annotations={open.annotations} />
            <MentionMarks size={open} annotations={marksOf(open)} />
          </div>
          <Caption picture={open} />
        </Dialog>
      )}
    </ul>
  )
}

const Caption = ({ picture }: { picture: Picture }) => (picture.state || picture.caption) && (
  <p className="mt-1 text-sm break-words">{picture.state && <strong>{picture.state}{picture.caption && ': '}</strong>}{picture.caption}</p>
)

export function PictureListEditor({ pictures, onChange, drafts }: { pictures: Picture[]; onChange: (pictures: Picture[]) => void; drafts: PictureDrafts }) {
  const [problem, setProblem] = useState<string>()
  const [annotating, setAnnotating] = useState<string>()
  const latest = useRef(pictures)
  latest.current = pictures
  const update = (id: string, change: Partial<Picture>) => onChange(pictures.map((picture) => (picture.id === id ? { ...picture, ...change } : picture)))
  const move = (index: number, by: number) => {
    const next = [...pictures]
    next.splice(index + by, 0, ...next.splice(index, 1))
    onChange(next)
  }
  async function add(files: File[]) {
    setProblem(undefined)
    for (const file of files) {
      try {
        const picture = await drafts.add(file)
        onChange([...latest.current, picture])
        latest.current = [...latest.current, picture]
      } catch (error) {
        setProblem(messageOf(error))
      }
    }
  }
  const open = pictures.find(({ id }) => id === annotating)
  const field = 'h-8 w-full rounded border border-line bg-canvas px-2 text-sm'
  return (
    <div>
      <ul className="space-y-3">
        {pictures.map((picture, index) => (
          <li key={picture.id} className="flex gap-3 rounded border border-line p-2">
            <button type="button" aria-label={`Annotate picture ${index + 1}`} onClick={() => setAnnotating(picture.id)} className="relative w-36 shrink-0 cursor-pointer self-start">
              <img src={drafts.urlOf(picture)} alt="" className="w-full rounded" style={{ aspectRatio: `${picture.width} / ${picture.height}` }} />
              <Drawing picture={picture} annotations={picture.annotations} />
            </button>
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex gap-2">
                <input aria-label={`Caption of picture ${index + 1}`} placeholder="Caption" value={picture.caption} maxLength={300} onChange={(event) => update(picture.id, { caption: event.target.value })} className={field} />
                <input aria-label={`State shown in picture ${index + 1}`} placeholder="State, such as ON" value={picture.state ?? ''} maxLength={300} onChange={(event) => update(picture.id, { state: event.target.value || undefined })} className={cn(field, 'w-40')} />
              </div>
              <div className="flex gap-1">
                <Button variant="outline" className="h-8" onClick={() => setAnnotating(picture.id)}><Pencil aria-hidden="true" />Annotate</Button>
                <Button variant="ghost" size="icon" className="size-8" aria-label={`Move picture ${index + 1} up`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp aria-hidden="true" /></Button>
                <Button variant="ghost" size="icon" className="size-8" aria-label={`Move picture ${index + 1} down`} disabled={index === pictures.length - 1} onClick={() => move(index, 1)}><ArrowDown aria-hidden="true" /></Button>
                <Button variant="ghost" size="icon" className="size-8" aria-label={`Remove picture ${index + 1}`} onClick={() => onChange(pictures.filter(({ id }) => id !== picture.id))}><Trash2 aria-hidden="true" /></Button>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <label className="mt-2 inline-block cursor-pointer rounded border border-line px-3 py-1.5 text-sm text-accent focus-within:outline-2 focus-within:outline-accent hover:bg-raised">
        Add pictures
        <input type="file" multiple accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(event) => { void add([...(event.target.files ?? [])]); event.target.value = '' }} />
      </label>
      {problem && <p role="alert" className="mt-2 text-sm text-warning">{problem}</p>}
      {open && <AnnotateDialog title="Annotate picture" description="The original picture stays unchanged." size={open} annotations={open.annotations} background={<img src={drafts.urlOf(open)} alt="" draggable={false} className="size-full" />} onChange={(annotations) => update(open.id, { annotations })} onClose={() => setAnnotating(undefined)} />}
    </div>
  )
}

const colors = { Red: '#ff5a4f', Yellow: '#ffd84d', Blue: '#5ab8ff', White: '#ffffff' }
const tools = { move: Move, arrow: MoveUpRight, rectangle: Square, circle: Circle, text: Type }
type Drag = { index: number; item: Annotation; start: { x: number; y: number }; bounds?: ReturnType<SVGGraphicsElement['getBBox']>; moved: boolean }

type AnnotateProps = {
  title: string
  description: string
  size: Size
  /** The picture, filling its container. */
  background: ReactNode
  annotations: Annotation[]
  /** Shown below the drawings, but not changed here. */
  shared?: Annotation[]
  onChange: (annotations: Annotation[]) => void
  onClose: () => void
}

/** Draws arrows, shapes and text over a picture, and moves them. The picture itself is never changed. */
export function AnnotateDialog({ title, description, size, background, annotations, shared = [], onChange, onClose }: AnnotateProps) {
  // What is already there can be moved at once. With an empty picture, drawing comes first.
  const [tool, setTool] = useState<keyof typeof tools>(annotations.length ? 'move' : 'arrow')
  const [color, setColor] = useState(colors.Red)
  const [text, setText] = useState('')
  const [current, setCurrent] = useState<Annotation>()
  const [selected, setSelected] = useState<number>()
  /** The one the pointer is over in the list. */
  const [listed, setListed] = useState<number>()
  const [over, setOver] = useState(false)
  const [moving, setMoving] = useState<{ index: number; item: Annotation }>()
  const drag = useRef<Drag>(undefined)
  const canvas = useRef<HTMLDivElement>(null)
  const own = useRef<SVGSVGElement>(null)

  /** The area of a text as fractions of the picture. Only the browser knows how wide it is. */
  const boxOf = (index: number) => {
    const element = own.current?.children[index]
    if (!(element instanceof SVGGraphicsElement)) return undefined
    const { x, y, width, height } = element.getBBox()
    return new DOMRect(x / size.width, y / size.height, width / size.width, height / size.height)
  }
  const boundsAt = (index: number) => (annotations[index]?.type === 'text' ? boxOf(index) : undefined)
  const find = (event: PointerEvent) => annotationAt(annotations, position(event), size, 8 * size.width / canvas.current!.getBoundingClientRect().width, boxOf)
  const put = (index: number, item: Annotation) => onChange(annotations.map((other, at) => (at === index ? item : other)))
  function choose(index?: number) {
    setTool('move')
    setSelected(index)
  }
  function dragged(event: PointerEvent, from: Drag) {
    const at = position(event)
    const [dx, dy] = [at.x - from.start.x, at.y - from.start.y]
    const box = canvas.current!.getBoundingClientRect()
    // A click only selects, even if the hand is not quite still.
    from.moved ||= Math.hypot(dx * box.width, dy * box.height) > 3
    return from.moved ? moveAnnotation(from.item, dx, dy, from.bounds) : from.item
  }
  function nudge(event: KeyboardEvent, index?: number) {
    const item = index === undefined ? undefined : annotations[index]
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
    if (!item || !step) return
    event.preventDefault()
    const by = Math.max(size.width, size.height) * (event.shiftKey ? 0.02 : 0.002)
    put(index!, moveAnnotation(item, step[0]! * by / size.width, step[1]! * by / size.height, boundsAt(index!)))
  }

  const position = (event: PointerEvent) => {
    const box = canvas.current!.getBoundingClientRect()
    const within = (value: number) => Math.min(1, Math.max(0, value))
    return { x: within((event.clientX - box.left) / box.width), y: within((event.clientY - box.top) / box.height) }
  }
  const drawn = moving ? annotations.map((item, index) => (index === moving.index ? moving.item : item)) : current ? [...annotations, current] : annotations
  return (
    <Dialog title={title} description={description} size="full" onClose={onClose}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Tool" className="flex gap-1">
          {(Object.keys(tools) as (keyof typeof tools)[]).map((name) => {
            const Icon = tools[name]
            return <Button key={name} variant={tool === name ? 'primary' : 'outline'} className="h-9 capitalize" aria-pressed={tool === name} onClick={() => setTool(name)}><Icon aria-hidden="true" />{name}</Button>
          })}
        </div>
        <label className="flex items-center gap-2 text-sm">Colour
          <select value={color} onChange={(event) => setColor(event.target.value)} className="h-9 rounded border border-line bg-canvas px-2">
            {Object.entries(colors).map(([name, value]) => <option key={name} value={value}>{name}</option>)}
          </select>
        </label>
        {tool === 'text' && <input aria-label="Text to place" placeholder="Type the text, then click the picture" value={text} maxLength={300} onChange={(event) => setText(event.target.value)} className="h-9 w-72 rounded border border-line bg-canvas px-3 text-sm" />}
        <Button className="ml-auto" onClick={onClose}>Done</Button>
      </div>
      <div className="flex gap-4">
        <div className="min-w-0 flex-1">
          <div
            ref={canvas}
            data-testid="drawing"
            role="group"
            aria-label="Drawing area"
            tabIndex={0}
            className={cn('relative mx-auto touch-none select-none', tool !== 'move' ? 'cursor-crosshair' : over || moving ? 'cursor-move' : 'cursor-default')}
            style={{ aspectRatio: `${size.width} / ${size.height}`, width: `min(100%, calc((100dvh - 220px) * ${size.width / size.height}))` }}
            onPointerDown={(event) => {
              if (event.button !== 0) return
              const { x, y } = position(event)
              if (tool === 'move') {
                const index = find(event)
                setSelected(index)
                if (index === undefined) return
                canvas.current!.setPointerCapture(event.pointerId)
                drag.current = { index, item: annotations[index]!, start: { x, y }, bounds: boundsAt(index), moved: false }
                return
              }
              if (tool === 'text') {
                if (text.trim()) onChange([...annotations, { type: 'text', x1: x, y1: y, x2: x, y2: y, color, text: text.trim() }])
                return
              }
              canvas.current!.setPointerCapture(event.pointerId)
              setCurrent({ type: tool, x1: x, y1: y, x2: x, y2: y, color })
            }}
            onPointerMove={(event) => {
              const { x, y } = position(event)
              if (current) setCurrent({ ...current, x2: x, y2: y })
              else if (drag.current) setMoving({ index: drag.current.index, item: dragged(event, drag.current) })
              else if (tool === 'move') setOver(find(event) !== undefined)
            }}
            onPointerUp={(event) => {
              const from = drag.current
              if (from) {
                const item = dragged(event, from)
                drag.current = undefined
                setMoving(undefined)
                if (item !== from.item) put(from.index, item)
                return
              }
              // A click without dragging draws nothing.
              if (current && Math.hypot(current.x2 - current.x1, current.y2 - current.y1) > 0.01) onChange([...annotations, current])
              setCurrent(undefined)
            }}
            onPointerCancel={() => { drag.current = undefined; setMoving(undefined); setCurrent(undefined) }}
            onKeyDown={(event) => tool === 'move' && nudge(event, selected)}
          >
            {background}
            <Drawing picture={size} annotations={shared} />
            <Drawing ref={own} picture={size} annotations={drawn} selected={listed ?? (tool === 'move' ? selected : undefined)} testId="own-annotations" />
          </div>
        </div>
        <div className="w-52 shrink-0 text-sm">
          <h3 className="font-semibold">Annotations</h3>
          <p className="mt-1 text-muted">
            {!annotations.length ? (tool === 'move' ? 'Choose a shape or text above to add one.' : tool === 'text' ? 'Type a text above, then click the picture.' : 'Drag on the picture to add one.')
              : tool === 'move' ? 'Drag an annotation to move it. The arrow keys move the selected one, and further with Shift.' : 'To move an annotation, select Move above, or choose it here.'}
          </p>
          {shared.length > 0 && <p className="mt-1 text-muted">The picture’s own annotations are shown too. Change them in its cockpit entry.</p>}
          <ul className="mt-1">
            {annotations.map((item, index) => (
              <li key={index} onMouseEnter={() => setListed(index)} onMouseLeave={() => setListed(undefined)} className="flex items-center gap-1 py-0.5">
                <button
                  type="button" aria-label={`Select annotation ${index + 1}: ${item.type === 'text' ? item.text : item.type}`} aria-pressed={tool === 'move' && index === selected}
                  onClick={() => choose(index)} onKeyDown={(event) => tool === 'move' && index === selected && nudge(event, index)}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-left hover:bg-raised aria-pressed:bg-raised"
                >
                  <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: item.color }} />
                  <span className={cn('min-w-0 flex-1 truncate', item.type !== 'text' && 'capitalize')}>{item.type === 'text' ? item.text : item.type}</span>
                </button>
                <Button variant="ghost" size="icon" className="size-7" aria-label={`Remove annotation ${index + 1}`} onClick={() => { setSelected(undefined); setListed(undefined); onChange(annotations.filter((_, other) => other !== index)) }}><Trash2 aria-hidden="true" /></Button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Dialog>
  )
}
