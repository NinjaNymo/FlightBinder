import { ArrowDown, ArrowUp, Circle, MoveUpRight, Square, Trash2, Type } from 'lucide-react'
import { useRef, useState, type PointerEvent } from 'react'
import type { Annotation, Picture, Source } from '../../shared/procedures.ts'
import { messageOf } from '../api.ts'
import { cn } from '../lib/utils.ts'
import type { PictureDrafts, UrlOf } from '../pictures.ts'
import { CreditEditor, CreditLine } from './Sources.tsx'
import { Button } from './ui/button.tsx'
import { Dialog } from './ui/dialog.tsx'

/** Draws over a picture in its own pixels, so drawings scale with it. */
function Drawing({ picture, annotations, selected }: { picture: Picture; annotations: Annotation[]; selected?: number }) {
  const { width, height } = picture
  const unit = Math.max(width, height) / 100
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${width} ${height}`} className="pointer-events-none absolute inset-0 size-full">
      {annotations.map((item, index) => {
        const [x1, y1, x2, y2] = [item.x1 * width, item.y1 * height, item.x2 * width, item.y2 * height]
        const line = { fill: 'none', stroke: item.color, strokeWidth: unit * (index === selected ? 0.9 : 0.55), strokeLinejoin: 'round', strokeLinecap: 'round' } as const
        if (item.type === 'text') {
          return <text key={index} x={x1} y={y1} fill={item.color} stroke="#000" strokeWidth={unit * 0.5} paintOrder="stroke" fontSize={unit * 3.4} fontWeight="600" textDecoration={index === selected ? 'underline' : undefined} dominantBaseline="hanging">{item.text}</text>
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

type Shared = { urlOf: UrlOf; sources: Source[] }

/** Pictures with captions and credits. Selecting one enlarges it. */
export function PictureList({ pictures, urlOf, sources, first }: Shared & { pictures: Picture[]; first?: string }) {
  const [open, setOpen] = useState<Picture>()
  const ordered = [...pictures].sort((a, b) => Number(b.id === first) - Number(a.id === first))
  const alt = (picture: Picture) => [picture.state, picture.caption].filter(Boolean).join(': ') || 'Picture'
  return (
    <ul className="flex flex-wrap gap-4">
      {ordered.map((picture) => (
        <li key={picture.id} className={cn('w-72 max-w-full', picture.id === first && 'rounded outline-2 outline-offset-4 outline-highlight')}>
          <button type="button" aria-label={`Enlarge ${alt(picture)}`} onClick={() => setOpen(picture)} className="relative block w-full cursor-zoom-in">
            <img src={urlOf(picture)} alt={alt(picture)} className="w-full rounded" style={{ aspectRatio: `${picture.width} / ${picture.height}` }} />
            <Drawing picture={picture} annotations={picture.annotations} />
          </button>
          <Caption picture={picture} sources={sources} />
        </li>
      ))}
      {open && (
        <Dialog title={alt(open)} size="full" onClose={() => setOpen(undefined)}>
          <div className="relative mx-auto" style={{ aspectRatio: `${open.width} / ${open.height}`, width: `min(100%, calc((100dvh - 190px) * ${open.width / open.height}))` }}>
            <img src={urlOf(open)} alt={alt(open)} className="size-full" />
            <Drawing picture={open} annotations={open.annotations} />
          </div>
          <Caption picture={open} sources={sources} />
        </Dialog>
      )}
    </ul>
  )
}

const Caption = ({ picture, sources }: { picture: Picture; sources: Source[] }) => (
  <div className="mt-1 text-sm">
    {(picture.state || picture.caption) && <p className="break-words">{picture.state && <strong>{picture.state}{picture.caption && ': '}</strong>}{picture.caption}</p>}
    <p className="text-xs text-muted">{picture.personal ? 'My own picture' : picture.credit ? <CreditLine citation={picture.credit} sources={sources} /> : 'No source given'}</p>
  </div>
)

export function PictureListEditor({ pictures, onChange, drafts, sources }: { pictures: Picture[]; onChange: (pictures: Picture[]) => void; drafts: PictureDrafts; sources: Source[] }) {
  const [problem, setProblem] = useState<string>()
  const [drawing, setDrawing] = useState<string>()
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
  const open = pictures.find(({ id }) => id === drawing)
  const field = 'h-8 w-full rounded border border-line bg-canvas px-2 text-sm'
  return (
    <div>
      <ul className="space-y-3">
        {pictures.map((picture, index) => (
          <li key={picture.id} className="flex gap-3 rounded border border-line p-2">
            <button type="button" aria-label={`Draw on picture ${index + 1}`} onClick={() => setDrawing(picture.id)} className="relative w-36 shrink-0 cursor-pointer self-start">
              <img src={drafts.urlOf(picture)} alt="" className="w-full rounded" style={{ aspectRatio: `${picture.width} / ${picture.height}` }} />
              <Drawing picture={picture} annotations={picture.annotations} />
            </button>
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex gap-2">
                <input aria-label={`Caption of picture ${index + 1}`} placeholder="Caption" value={picture.caption} maxLength={300} onChange={(event) => update(picture.id, { caption: event.target.value })} className={field} />
                <input aria-label={`State shown in picture ${index + 1}`} placeholder="State, such as ON" value={picture.state ?? ''} maxLength={300} onChange={(event) => update(picture.id, { state: event.target.value || undefined })} className={cn(field, 'w-40')} />
              </div>
              <CreditEditor
                label={`picture ${index + 1}`}
                personal={picture.personal}
                citation={picture.credit}
                sources={sources}
                onChange={(personal, credit) => update(picture.id, { personal: personal || undefined, credit })}
              />
              <div className="flex gap-1">
                <Button variant="outline" className="h-8" onClick={() => setDrawing(picture.id)}>Draw on it</Button>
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
      {open && <DrawDialog picture={open} url={drafts.urlOf(open)} onChange={(annotations) => update(open.id, { annotations })} onClose={() => setDrawing(undefined)} />}
    </div>
  )
}

const colors = { Yellow: '#ffd84d', Red: '#ff5a4f', Blue: '#5ab8ff', White: '#ffffff' }
const drawTools = { arrow: MoveUpRight, rectangle: Square, circle: Circle, text: Type }

/** Draws arrows, shapes and text over a picture. The picture itself is never changed. */
function DrawDialog({ picture, url, onChange, onClose }: { picture: Picture; url: string; onChange: (annotations: Annotation[]) => void; onClose: () => void }) {
  const [tool, setTool] = useState<Annotation['type']>('arrow')
  const [color, setColor] = useState(colors.Yellow)
  const [text, setText] = useState('')
  const [current, setCurrent] = useState<Annotation>()
  const [selected, setSelected] = useState<number>()
  const canvas = useRef<HTMLDivElement>(null)
  const { annotations } = picture

  const position = (event: PointerEvent) => {
    const box = canvas.current!.getBoundingClientRect()
    const within = (value: number) => Math.min(1, Math.max(0, value))
    return { x: within((event.clientX - box.left) / box.width), y: within((event.clientY - box.top) / box.height) }
  }
  const drawn = current ? [...annotations, current] : annotations
  return (
    <Dialog title="Draw on picture" description="The original picture stays unchanged." size="full" onClose={onClose}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Tool" className="flex gap-1">
          {(Object.keys(drawTools) as Annotation['type'][]).map((name) => {
            const Icon = drawTools[name]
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
            className="relative mx-auto cursor-crosshair touch-none select-none"
            style={{ aspectRatio: `${picture.width} / ${picture.height}`, width: `min(100%, calc((100dvh - 220px) * ${picture.width / picture.height}))` }}
            onPointerDown={(event) => {
              if (event.button !== 0) return
              const { x, y } = position(event)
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
            }}
            onPointerUp={() => {
              // A click without dragging draws nothing.
              if (current && Math.hypot(current.x2 - current.x1, current.y2 - current.y1) > 0.01) onChange([...annotations, current])
              setCurrent(undefined)
            }}
            onPointerCancel={() => setCurrent(undefined)}
          >
            <img src={url} alt="" draggable={false} className="size-full" />
            <Drawing picture={picture} annotations={drawn} selected={selected} />
          </div>
        </div>
        <div className="w-52 shrink-0 text-sm">
          <h3 className="font-semibold">Drawings</h3>
          {!annotations.length && <p className="mt-1 text-muted">Drag on the picture to draw.</p>}
          <ul className="mt-1">
            {annotations.map((item, index) => (
              <li key={index} onMouseEnter={() => setSelected(index)} onMouseLeave={() => setSelected(undefined)} className="flex items-center gap-2 py-0.5">
                <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: item.color }} />
                <span className="min-w-0 flex-1 truncate capitalize">{item.type === 'text' ? item.text : item.type}</span>
                <Button variant="ghost" size="icon" className="size-7" aria-label={`Remove drawing ${index + 1}`} onClick={() => { setSelected(undefined); onChange(annotations.filter((_, other) => other !== index)) }}><Trash2 aria-hidden="true" /></Button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Dialog>
  )
}
