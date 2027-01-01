import { Layers } from 'lucide-react'
import { useRef, useState, type ComponentProps } from 'react'
import type { CockpitView as View, Region } from '../../shared/cockpit-views.ts'
import type { Crop } from '../../shared/text.ts'
import { useSize } from '../hooks.ts'
import { cn } from '../lib/utils.ts'

/** Position and shape of a region as styles. An ellipse only reacts to the pointer inside its outline. */
export const regionStyle = ({ shape, x, y, width, height }: Pick<Region, 'shape' | 'x' | 'y' | 'width' | 'height'>) => ({
  left: `${x * 100}%`, top: `${y * 100}%`, width: `${width * 100}%`, height: `${height * 100}%`, borderRadius: shape === 'rectangle' ? 4 : '50%',
})

/** Makes a part of a picture fill the element around it. */
export const partStyle = ({ x, y, width, height }: Crop) => ({
  width: `${100 / width}%`, height: `${100 / height}%`, left: `${(-x / width) * 100}%`, top: `${(-y / height) * 100}%`,
})

/** Fills a positioned container with a picture or with a part of it. The file itself is never cut. */
export const ViewImage = ({ crop, ...props }: { crop?: Crop } & Omit<ComponentProps<'img'>, 'className' | 'style'>) => (crop
  ? <span className="absolute inset-0 overflow-hidden"><img {...props} draggable={false} className="absolute max-w-none" style={partStyle(crop)} /></span>
  : <img {...props} draggable={false} className="size-full" />)

/** Shows a whole view as large as its container allows, without distorting it. Children are placed over the picture. */
export function FittedPicture({ view, image, className, children, ...props }: { view: Pick<View, 'name' | 'width' | 'height' | 'crop'>; image: string } & ComponentProps<'div'>) {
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
            : <ViewImage src={image} crop={view.crop} alt={view.name} onError={() => setFailed(image)} />}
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
  /** The entries that have a detailed view. A double click opens it. */
  explorable?: string[]
  onExplore?: (entry: string) => void
}

/** One view of the virtual cockpit. It fills its container, so it also fits beside other content. */
export function CockpitView({ view, image, entries, selected, showAll = false, onSelect, explorable = [], onExplore }: Props) {
  const [named, setNamed] = useState<string>()
  // Smaller regions lie on top, so a switch inside a panel can still be chosen.
  const regions = [...view.regions].sort((a, b) => b.width * b.height - a.width * a.height)
  const nameOf = (region: Region) => entries.find(({ id }) => id === region.entry)?.name
  const canExplore = (region: Region) => !!onExplore && !!region.entry && explorable.includes(region.entry)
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
        const panel = canExplore(region)
        return (
          <button
            key={region.id}
            type="button"
            aria-label={name}
            aria-description={panel ? 'Has a detailed view. Open it with Explore panel in its details.' : undefined}
            aria-pressed={active}
            onClick={() => onSelect(region.entry!)}
            onDoubleClick={panel ? () => onExplore!(region.entry!) : undefined}
            onPointerEnter={() => setNamed(region.id)}
            onPointerLeave={() => setNamed(undefined)}
            onFocus={() => setNamed(region.id)}
            onBlur={() => setNamed(undefined)}
            className={cn(
              'group absolute cursor-pointer border-2 border-transparent hover:border-accent hover:bg-accent/15 focus-visible:border-accent',
              panel && 'cursor-zoom-in',
              showAll && 'border-accent/70',
              active && 'border-highlight bg-highlight/20 shadow-[0_0_0_3px_rgb(0_0_0/0.55)] hover:border-highlight',
            )}
            style={regionStyle(region)}
          >
            {panel && (
              <span className={cn('absolute top-0 right-0 rounded bg-canvas/90 p-0.5 text-accent opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100', (showAll || active) && 'opacity-100')}>
                <Layers aria-hidden="true" className="size-4" />
              </span>
            )}
          </button>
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
          {canExplore(hovered) && <span className="block text-xs text-accent">Double-click to explore</span>}
        </span>
      )}
    </FittedPicture>
  )
}
