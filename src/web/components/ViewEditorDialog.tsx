import { useRef, useState } from 'react'
import type { Bindings } from '../../shared/dcs.ts'
import type { Content } from '../../shared/procedures.ts'
import { CockpitEditor } from './CockpitEditor.tsx'
import { Notice } from './Notice.tsx'
import { Button } from './ui/button.tsx'
import { Dialog } from './ui/dialog.tsx'

type Props = {
  aircraftId: string
  content: Content
  bindings?: Bindings
  view: string
  /** The views above it, from the top level down. */
  via?: string[]
  onClose: (view?: string, via?: string[]) => void
}

/** The cockpit editor in a window above the current page, so a procedure, an action or an entry stays open behind it. */
export function ViewEditorDialog({ aircraftId, content, bindings, view, via, onClose }: Props) {
  const dirty = useRef(false)
  const [asking, setAsking] = useState(false)
  const close = (next = view, above = via) => (dirty.current ? setAsking(true) : onClose(next, above))
  if (!content.cockpitViews) return null
  return (
    <Dialog title="Edit panel" size="full" onClose={() => close()}>
      {asking && (
        <div className="mb-4">
          <Notice title="Discard your changes?">
            <p>Your changes to the cockpit are not saved yet.</p>
            <div className="mt-3 flex gap-2">
              <Button variant="outline" autoFocus onClick={() => setAsking(false)}>Keep editing</Button>
              <Button variant="danger" onClick={() => onClose(view, via)}>Discard</Button>
            </div>
          </Notice>
        </div>
      )}
      <div className="h-[calc(96dvh-8rem)]">
        <CockpitEditor aircraftId={aircraftId} saved={content.cockpitViews} content={content} bindings={bindings} startView={view} startVia={via} dirty={dirty} onClose={close} />
      </div>
    </Dialog>
  )
}
