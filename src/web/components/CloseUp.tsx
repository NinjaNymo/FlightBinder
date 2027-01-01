import { useState } from 'react'
import { intoArea } from '../../cockpit/marks.ts'
import { inFile } from '../../cockpit/panels.ts'
import { closeUpArea, type CloseUp } from '../../cockpit/pictures.ts'
import type { Annotation } from '../../shared/procedures.ts'
import { partStyle, regionStyle } from './CockpitView.tsx'
import { MentionMarks } from './Pictures.tsx'
import { Dialog } from './ui/dialog.tsx'

/** The part of the view that a close-up shows, with its size in pixels of the view. */
export function cropOf({ view, region }: CloseUp) {
  const area = closeUpArea(region, view)
  return { area, size: { width: area.width * view.width, height: area.height * view.height } }
}

/** Fills its container with a part of the view's picture and the outline of the region. No second picture is made. */
export function CropContent({ aircraftId, closeUp, alt }: { aircraftId: string; closeUp: CloseUp; alt: string }) {
  const { view, region } = closeUp
  const { area } = cropOf(closeUp)
  const outline = { shape: region.shape, x: (region.x - area.x) / area.width, y: (region.y - area.y) / area.height, width: region.width / area.width, height: region.height / area.height }
  return (
    <span className="absolute inset-0 overflow-hidden">
      <img
        src={`/api/aircraft/${aircraftId}/images/${view.image}`}
        alt={alt}
        draggable={false}
        className="absolute max-w-none"
        style={partStyle(inFile(area, view.crop))}
      />
      <span aria-hidden="true" className="pointer-events-none absolute border-2 border-highlight" style={regionStyle(outline)} />
    </span>
  )
}

type Props = { aircraftId: string; closeUp: CloseUp; marks: Annotation[] }

function Crop({ alt, maxHeight, marks, ...rest }: Props & { alt: string; maxHeight: string }) {
  const { area, size } = cropOf(rest.closeUp)
  const ratio = size.width / size.height
  return (
    <span className="relative mx-auto block overflow-hidden rounded" style={{ aspectRatio: `${ratio}`, width: `min(100%, calc(${maxHeight} * ${ratio}))` }}>
      <CropContent {...rest} alt={alt} />
      <MentionMarks size={size} annotations={marks.map((mark) => intoArea(mark, area))} />
    </span>
  )
}

/** An item enlarged from the virtual cockpit. Selecting it shows it larger. `marks` are fractions of the whole view. `plain` leaves out the caption. */
export function CloseUpPicture({ aircraftId, name, closeUp, marks = [], plain = false, onClosed }: { aircraftId: string; name: string; closeUp: CloseUp; marks?: Annotation[]; plain?: boolean; onClosed?: () => void }) {
  const [open, setOpen] = useState(false)
  const title = `${name || 'Close-up'} in ${closeUp.view.name}`
  const shared = { aircraftId, closeUp, marks, alt: title }
  return (
    <figure className="w-72 max-w-full">
      <button type="button" aria-label={`Enlarge close-up in ${closeUp.view.name}`} onClick={() => setOpen(true)} className="block w-full cursor-zoom-in">
        <Crop {...shared} maxHeight="16rem" />
      </button>
      {!plain && <figcaption className="mt-1 text-sm break-words text-muted">Close-up from {closeUp.view.name}</figcaption>}
      {open && <Dialog title={title} size="full" onClose={() => { setOpen(false); onClosed?.() }}><Crop {...shared} maxHeight="(96dvh - 10rem)" /></Dialog>}
    </figure>
  )
}
