import { useRef, useState, type ComponentProps } from 'react'
import type { CockpitView as View, Region } from '../../shared/cockpit-views.ts'
import { useSize } from '../hooks.ts'
import { cn } from '../lib/utils.ts'

/** Position and shape of a region as styles. An ellipse only reacts to the pointer inside its outline. */
export const regionStyle = ({ shape, x, y, width, height }: Pick<Region, 'shape' | 'x' | 'y' | 'width' | 'height'>) => ({
  left: `${x * 100}%`, top: `${y * 100}%`, width: `${width * 100}%`, height: `${height * 100}%`, borderRadius: shape === 'rectangle' ? 4 : '50%',
})

/** Shows a whole picture as large as its container allows, without distorting it. Children are placed over the picture. */
export function FittedPicture({ view, image, className, children, ...props }: { view: Pick<View, 'name' | 'width' | 'height'>; image: string } & ComponentProps<'div'>) {
  const frame = useRef<HTMLDivElement>(null)
  const size = useSize(frame)
  const [failed, setFailed] = useState<string>()
  const scale = size ? Math.min(size.width / view.width, size.height / view.height) : 0
  return (
    <div ref={frame} className="flex size-full min-h-0 items-center justify-center overflow-hidden">
      {scale > 0 && (
        <div {...props} className={cn('relative shrink-0', className)} style={{ width: view.width * scale, height: view.height * scale }}>
          {failed === image
            ? <p role="alert" className="flex size-full items-center justify-center border border-dashed border-warning bg-panel text-sm text-warning">This picture could not be loaded.</p>
            : <img src={image} alt={view.name} draggable={false} onError={() => setFailed(image)} className="size-full" />}
          {children}
        </div>
      )}
    </div>
  )
}

type Props = {
  view: View
  image: string
  entries: { id: string; name: string }[]
  /** The entry whose regions are marked. */
  selected?: string
  showAll?: boolean
  onSelect: (entry: string) => void
}

/** One view of the virtual cockpit. It fills its container, so it also fits beside other content. */
export function CockpitView({ view, image, entries, selected, showAll = false, onSelect }: Props) {
  const [named, setNamed] = useState<string>()
  // Smaller regions lie on top, so a switch inside a panel can still be chosen.
  const regions = [...view.regions].sort((a, b) => b.width * b.height - a.width * a.height)
  const nameOf = (region: Region) => entries.find(({ id }) => id === region.entry)?.name
  const hovered = regions.find(({ id }) => id === named)
  return (
    <FittedPicture view={view} image={image}>
      {regions.map((region) => {
        const name = nameOf(region)
        // Without an entry there is nothing to open. It only appears among all regions.
        if (!name) {
          return showAll && (
            <span
              key={region.id}
              title={region.entry ? 'The linked entry was deleted' : 'Not linked yet'}
              onPointerEnter={() => setNamed(region.id)}
              onPointerLeave={() => setNamed(undefined)}
              className="absolute border-2 border-dashed border-warning"
              style={regionStyle(region)}
            />
          )
        }
        const active = region.entry === selected
        return (
          <button
            key={region.id}
            type="button"
            aria-label={name}
            aria-pressed={active}
            onClick={() => onSelect(region.entry!)}
            onPointerEnter={() => setNamed(region.id)}
            onPointerLeave={() => setNamed(undefined)}
            onFocus={() => setNamed(region.id)}
            onBlur={() => setNamed(undefined)}
            className={cn(
              'absolute cursor-pointer border-2 border-transparent hover:border-accent hover:bg-accent/15 focus-visible:border-accent',
              showAll && 'border-accent/70',
              active && 'border-highlight bg-highlight/20 shadow-[0_0_0_3px_rgb(0_0_0/0.55)] hover:border-highlight',
            )}
            style={regionStyle(region)}
          />
        )
      })}
      {hovered && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute z-10 max-w-64 rounded border border-line bg-canvas/95 px-2 py-0.5 text-sm break-words"
          style={{
            ...(hovered.x + hovered.width / 2 > 0.6 ? { right: `${(1 - hovered.x - hovered.width) * 100}%` } : { left: `${hovered.x * 100}%` }),
            ...(hovered.y + hovered.height > 0.9 ? { bottom: `calc(${(1 - hovered.y) * 100}% + 4px)` } : { top: `calc(${(hovered.y + hovered.height) * 100}% + 4px)` }),
          }}
        >
          {nameOf(hovered) ?? (hovered.entry ? 'The linked entry was deleted' : 'Not linked yet')}
        </span>
      )}
    </FittedPicture>
  )
}
