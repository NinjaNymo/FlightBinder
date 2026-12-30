import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react'
import { useMemo } from 'react'
import { arrangeLabels, labelledMarkers, labelSides, stackHeight, type Side } from '../../hardware/label-layout.ts'
import { assignmentsByControl, inputLabel, inputsOfMarker, type Assignment } from '../../hardware/resolve.ts'
import { isVisible, type Visibility } from '../../hardware/visibility.ts'
import type { Action, Bindings } from '../../shared/dcs.ts'
import type { Layout, Marker, View } from '../../shared/hardware.ts'
import { cn } from '../lib/utils.ts'

const LABEL_WIDTH = 164
const ROW = 20

export const imageUrl = (device: string, image: string) => `/api/hardware/${device}/images/${image}`

type Props = {
  device: Layout
  view: View
  /** Address of the view's picture. */
  image?: string
  data?: Bindings
  visibility: Visibility
  highlights: { main: Set<string>; held: Set<string> }
  selectedAction?: Action
  selectedControl?: string
  size: { width: number; height: number }
  zoom: number
  onControl?: (id: string) => void
  onAction?: (id: string) => void
  /** Shows a box for every control, with buttons to move it. */
  onMoveLabel?: (shown: Record<Side, string[]>, id: string, move: -1 | 1 | 'side') => void
}

/** One view of a device, with labels beside the picture and a line to each control. */
export function DeviceTile(props: Props) {
  const { device, view, data, visibility, highlights, selectedAction, size, zoom, onMoveLabel } = props
  const colors = new Map(data?.categories.map((category) => [category.id, category]))
  const arranging = !!onMoveLabel
  const header = arranging ? 26 : 18

  const groups = useMemo(() => {
    const assignments = data ? assignmentsByControl(device, data) : new Map<string, Assignment[]>()
    const sides = labelSides(view, device.controls)
    return labelledMarkers(view).flatMap((marker) => {
      const control = device.controls.find(({ id }) => id === marker.control)!
      const inputs = inputsOfMarker(marker, view, device.controls)
      const rows = (assignments.get(control.id) ?? []).filter(({ input, action }) =>
        inputs.includes(input) && (isVisible(visibility, action) || action.id === selectedAction?.id))
      if (!rows.length && !arranging) return []
      const title = marker.input ? inputLabel(control, inputs[0]) : control.name
      return [{ marker, title, rows, height: header + Math.max(1, rows.length) * ROW + 8, side: sides.get(marker.id)! }]
    })
  }, [data, device, view, visibility, selectedAction, arranging])

  const aspect = view.width / view.height
  const on = (side: Side) => groups.filter((group) => group.side === side)
  const leftWidth = on('left').length ? LABEL_WIDTH : 0
  const rightWidth = on('right').length ? LABEL_WIDTH : 0
  const imageWidth = Math.max(160, Math.min(size.height * aspect, size.width - leftWidth - rightWidth)) * zoom
  const imageHeight = imageWidth / aspect
  const height = Math.max(imageHeight, stackHeight(on('left')), stackHeight(on('right')))
  const offset = (height - imageHeight) / 2
  const totalWidth = leftWidth + imageWidth + rightWidth

  const edges = { left: leftWidth - 6, right: leftWidth + imageWidth + 6 }
  const lineEnd = ({ marker, side }: (typeof groups)[number]) => ({
    x: leftWidth + (side === 'left' ? marker.x : marker.x + marker.width) * imageWidth,
    center: offset + (marker.y + marker.height / 2) * imageHeight,
  })
  const arrange = (side: Side) =>
    arrangeLabels(on(side).map((group) => ({ id: group.marker.id, height: group.height, order: group.marker.label?.order, ...lineEnd(group) })), edges[side], height)
  const arranged = { left: arrange('left'), right: arrange('right') }
  const shown = { left: arranged.left.boxes.map(({ id }) => id), right: arranged.right.boxes.map(({ id }) => id) }
  const topOf = ({ marker, side }: (typeof groups)[number]) => arranged[side].tops.get(marker.id)!
  // Reading and Tab order follow what is on the screen.
  const ordered = [...groups].sort((a, b) => (a.side === b.side ? topOf(a) - topOf(b) : a.side === 'left' ? -1 : 1))

  const stateOf = (marker: Marker) => {
    const inputs = inputsOfMarker(marker, view, device.controls)
    return inputs.some(({ id }) => highlights.main.has(id)) ? 'main' : inputs.some(({ id }) => highlights.held.has(id)) ? 'held' : undefined
  }

  return (
    <div className="relative shrink-0" style={{ width: totalWidth, height }}>
      <div className="absolute" style={{ left: leftWidth, top: offset, width: imageWidth, height: imageHeight }}>
        {props.image ? (
          <img src={props.image} alt={`${device.name}, ${view.name}`} draggable={false} className="size-full rounded select-none" />
        ) : (
          <div className="size-full rounded border border-dashed border-line bg-panel" />
        )}
      </div>

      <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full">
        {ordered.map((group) => {
          const strong = stateOf(group.marker) === 'main'
          const end = lineEnd(group)
          return (
            <line
              key={group.marker.id}
              x1={edges[group.side]}
              y1={topOf(group) + group.height / 2}
              x2={end.x}
              y2={end.center}
              stroke={strong ? 'var(--color-highlight)' : '#8a949e'}
              strokeWidth={strong ? 2.5 : 1}
            />
          )
        })}
      </svg>

      {view.markers.map((marker) => {
        const control = device.controls.find(({ id }) => id === marker.control)!
        const state = stateOf(marker)
        const label = inputLabel(control, control.inputs.find(({ id }) => id === marker.input))
        const place = {
          left: leftWidth + marker.x * imageWidth, top: offset + marker.y * imageHeight,
          width: Math.max(10, marker.width * imageWidth), height: Math.max(10, marker.height * imageHeight),
        }
        if (arranging) return <div key={marker.id} title={label} className="absolute rounded-md border-2 border-accent/70 bg-accent/10" style={place} />
        return (
          <button
            key={marker.id}
            type="button"
            data-highlight={state}
            aria-label={`${label}${state === 'main' ? ', highlighted' : state === 'held' ? ', hold' : ''}`}
            aria-pressed={props.selectedControl === control.id}
            title={label}
            onClick={() => props.onControl?.(control.id)}
            className={cn(
              'absolute cursor-pointer rounded-md border-2 border-accent/70 bg-accent/10 hover:bg-accent/30',
              props.selectedControl === control.id && 'border-accent bg-accent/35',
              state === 'main' && 'border-highlight bg-highlight/35 shadow-[0_0_0_4px_rgb(0_0_0/0.55)]',
              state === 'held' && 'border-dashed border-highlight bg-highlight/15 shadow-[0_0_0_4px_rgb(0_0_0/0.55)]',
            )}
            style={place}
          >
            {state === 'held' && <span className="absolute -top-5 left-1/2 -translate-x-1/2 rounded bg-canvas px-1 text-xs text-highlight">Hold</span>}
          </button>
        )
      })}

      {ordered.map((group) => {
        const { marker, title, rows, side, height: box } = group
        const position = shown[side].indexOf(marker.id)
        return (
          <div
            key={marker.id}
            data-label={title}
            data-side={side}
            className={cn('absolute rounded border border-line bg-panel/95 px-1.5 py-1 text-xs', stateOf(marker) === 'main' && 'border-highlight')}
            style={{ width: LABEL_WIDTH - 10, height: box, top: topOf(group), left: side === 'left' ? 0 : totalWidth - LABEL_WIDTH + 10 }}
          >
            <div className="flex items-start gap-0.5">
              <p className="min-w-0 flex-1 truncate leading-[16px] text-muted" title={title}>{title}</p>
              {onMoveLabel && (
                <>
                  <MoveButton label={`Move ${title} up`} icon={ArrowUp} disabled={position === 0} onClick={() => onMoveLabel(shown, marker.id, -1)} />
                  <MoveButton label={`Move ${title} down`} icon={ArrowDown} disabled={position === shown[side].length - 1} onClick={() => onMoveLabel(shown, marker.id, 1)} />
                  <MoveButton label={`Move ${title} to the ${side === 'left' ? 'right' : 'left'}`} icon={side === 'left' ? ArrowRight : ArrowLeft} onClick={() => onMoveLabel(shown, marker.id, 'side')} />
                </>
              )}
            </div>
            {!rows.length && <p className="truncate leading-5 text-muted italic">No action here</p>}
            {rows.map(({ input, action, heldModifiers }, index) => {
              const text = [!marker.input && input.name && `${input.name}: `, heldModifiers.length > 0 && `${heldModifiers.join(' + ')} + `, action.alias || action.name.trim()].filter(Boolean).join('')
              return (
                <button
                  key={index}
                  type="button"
                  disabled={arranging}
                  title={`${text}\n${action.name}`}
                  onClick={() => props.onAction?.(action.id)}
                  className={cn('flex h-5 w-full items-center gap-1.5 text-left', !arranging && 'cursor-pointer hover:text-accent', action.id === selectedAction?.id && 'font-semibold text-highlight')}
                >
                  <span aria-hidden="true" className="flex shrink-0 gap-0.5">
                    {action.categories.slice(0, 3).map((id) => <span key={id} className="size-2 rounded-full" style={{ background: colors.get(id)?.color }} />)}
                  </span>
                  <span className="truncate">{text}</span>
                </button>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}

function MoveButton({ label, icon: Icon, disabled, onClick }: { label: string; icon: typeof ArrowUp; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded text-accent hover:bg-raised disabled:cursor-default disabled:opacity-30">
      <Icon aria-hidden="true" className="size-3.5" />
    </button>
  )
}
