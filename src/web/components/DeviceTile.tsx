import { useMemo } from 'react'
import { stackLabels } from '../../hardware/label-layout.ts'
import { assignmentsByControl, inputLabel, inputsOfMarker, type Assignment } from '../../hardware/resolve.ts'
import { isVisible, type Visibility } from '../../hardware/visibility.ts'
import type { Action, Bindings } from '../../shared/dcs.ts'
import type { HardwareDevice, Marker, View } from '../../shared/hardware.ts'
import { cn } from '../lib/utils.ts'

const LABEL_WIDTH = 164
const ROW = 20
const HEADER = 18

export const imageUrl = (device: string, image: string) => `/api/hardware/${device}/images/${image}`

type Props = {
  device: HardwareDevice
  view: View
  data?: Bindings
  visibility: Visibility
  highlights: { main: Set<string>; held: Set<string> }
  selectedAction?: Action
  selectedControl?: string
  size: { width: number; height: number }
  zoom: number
  onControl: (id: string) => void
  onAction: (id: string) => void
}

/** One view of a device, with labels beside the picture and a line to each control. */
export function DeviceTile(props: Props) {
  const { device, view, data, visibility, highlights, selectedAction, size, zoom } = props
  const colors = new Map(data?.categories.map((category) => [category.id, category]))

  const groups = useMemo(() => {
    const assignments = data ? assignmentsByControl(device, data) : new Map<string, Assignment[]>()
    const seen = new Set<string>()
    return view.markers.flatMap((marker) => {
      const control = device.controls.find(({ id }) => id === marker.control)!
      const inputs = inputsOfMarker(marker, view, device.controls)
      const place = `${marker.control} ${marker.input ?? ''}`
      // A control marked twice in one view is labelled once.
      if (seen.has(place)) return []
      seen.add(place)
      const rows = (assignments.get(control.id) ?? []).filter(({ input, action }) =>
        inputs.includes(input) && (isVisible(visibility, action) || action.id === selectedAction?.id))
      if (!rows.length) return []
      const title = marker.input ? inputLabel(control, inputs[0]) : control.name
      return [{ marker, title, rows, height: HEADER + rows.length * ROW + 8, left: marker.x + marker.width / 2 < 0.5 }]
    })
  }, [data, device, view, visibility, selectedAction])

  const aspect = view.width / view.height
  const leftWidth = groups.some((group) => group.left) ? LABEL_WIDTH : 0
  const rightWidth = groups.some((group) => !group.left) ? LABEL_WIDTH : 0
  const imageWidth = Math.max(160, Math.min(size.height * aspect, size.width - leftWidth - rightWidth)) * zoom
  const imageHeight = imageWidth / aspect
  const boxes = (left: boolean, offset: number) => groups.filter((group) => group.left === left)
    .map(({ marker, height }) => ({ id: marker.id, height, center: offset + (marker.y + marker.height / 2) * imageHeight }))
  const height = Math.max(stackLabels(boxes(true, 0), imageHeight).height, stackLabels(boxes(false, 0), imageHeight).height)
  const offset = (height - imageHeight) / 2
  const tops = new Map([...stackLabels(boxes(true, offset), height).tops, ...stackLabels(boxes(false, offset), height).tops])
  const totalWidth = leftWidth + imageWidth + rightWidth

  const stateOf = (marker: Marker) => {
    const inputs = inputsOfMarker(marker, view, device.controls)
    return inputs.some(({ id }) => highlights.main.has(id)) ? 'main' : inputs.some(({ id }) => highlights.held.has(id)) ? 'held' : undefined
  }

  return (
    <div className="relative shrink-0" style={{ width: totalWidth, height }}>
      <div className="absolute" style={{ left: leftWidth, top: offset, width: imageWidth, height: imageHeight }}>
        {view.image ? (
          <img src={imageUrl(device.id, view.image)} alt={`${device.name}, ${view.name}`} draggable={false} className="size-full rounded select-none" />
        ) : (
          <div className="size-full rounded border border-dashed border-line bg-panel" />
        )}
      </div>

      <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full">
        {groups.map(({ marker, height: box, left }) => {
          const strong = stateOf(marker) === 'main'
          const y = tops.get(marker.id)! + box / 2
          return (
            <line
              key={marker.id}
              x1={left ? leftWidth - 6 : leftWidth + imageWidth + 6}
              y1={y}
              x2={leftWidth + (left ? marker.x : marker.x + marker.width) * imageWidth}
              y2={offset + (marker.y + marker.height / 2) * imageHeight}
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
        return (
          <button
            key={marker.id}
            type="button"
            data-highlight={state}
            aria-label={`${label}${state === 'main' ? ', highlighted' : state === 'held' ? ', hold' : ''}`}
            aria-pressed={props.selectedControl === control.id}
            title={label}
            onClick={() => props.onControl(control.id)}
            className={cn(
              'absolute cursor-pointer rounded-md border-2 border-accent/70 bg-accent/10 hover:bg-accent/30',
              props.selectedControl === control.id && 'border-accent bg-accent/35',
              state === 'main' && 'border-highlight bg-highlight/35 shadow-[0_0_0_4px_rgb(0_0_0/0.55)]',
              state === 'held' && 'border-dashed border-highlight bg-highlight/15 shadow-[0_0_0_4px_rgb(0_0_0/0.55)]',
            )}
            style={{
              left: leftWidth + marker.x * imageWidth, top: offset + marker.y * imageHeight,
              width: Math.max(10, marker.width * imageWidth), height: Math.max(10, marker.height * imageHeight),
            }}
          >
            {state === 'held' && <span className="absolute -top-5 left-1/2 -translate-x-1/2 rounded bg-canvas px-1 text-xs text-highlight">Hold</span>}
          </button>
        )
      })}

      {groups.map(({ marker, title, rows, left, height: box }) => (
        <div
          key={marker.id}
          className={cn('absolute rounded border border-line bg-panel/95 px-1.5 py-1 text-xs', stateOf(marker) === 'main' && 'border-highlight')}
          style={{ width: LABEL_WIDTH - 10, height: box, top: tops.get(marker.id), left: left ? 0 : totalWidth - LABEL_WIDTH + 10 }}
        >
          <p className="truncate leading-[16px] text-muted" title={title}>{title}</p>
          {rows.map(({ input, action, heldModifiers }, index) => {
            const text = [!marker.input && input.name && `${input.name}: `, heldModifiers.length > 0 && `${heldModifiers.join(' + ')} + `, action.alias || action.name.trim()].filter(Boolean).join('')
            return (
              <button
                key={index}
                type="button"
                title={`${text}\n${action.name}`}
                onClick={() => props.onAction(action.id)}
                className={cn('flex h-5 w-full cursor-pointer items-center gap-1.5 text-left hover:text-accent', action.id === selectedAction?.id && 'font-semibold text-highlight')}
              >
                <span aria-hidden="true" className="flex shrink-0 gap-0.5">
                  {action.categories.slice(0, 3).map((id) => <span key={id} className="size-2 rounded-full" style={{ background: colors.get(id)?.color }} />)}
                </span>
                <span className="truncate">{text}</span>
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}
