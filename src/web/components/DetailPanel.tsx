import { ArrowLeft, Pencil, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from './ui/button.tsx'

type Props = {
  label: string; title: string; subtitle?: ReactNode; edit: { label: string; open: () => void }; onClose: () => void; metadata?: ReactNode; children: ReactNode
  /** Returns to the details that opened these. */
  back?: { name: string; go: () => void }
}

/** Details beside the main view. Metadata sits at the bottom, or follows the content when that is taller than the panel. */
export function DetailPanel({ label, title, subtitle, edit, onClose, metadata, back, children }: Props) {
  return (
    <aside aria-label={label} className="flex w-96 shrink-0 flex-col gap-5 overflow-y-auto rounded border border-line bg-panel p-5">
      {back && (
        <Button variant="outline" autoFocus className="h-auto min-h-8 max-w-full self-start px-3 py-1 text-left" onClick={back.go}>
          <ArrowLeft aria-hidden="true" /><span className="min-w-0 break-words">Back to {back.name}</span>
        </Button>
      )}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold break-words">{title}</h2>
          {subtitle}
        </div>
        <div className="flex shrink-0">
          <Button variant="ghost" size="icon" title={edit.label} aria-label={edit.label} onClick={edit.open}><Pencil aria-hidden="true" /></Button>
          <Button variant="ghost" size="icon" aria-label="Close details" onClick={onClose}><X aria-hidden="true" /></Button>
        </div>
      </div>
      {children}
      {metadata && <footer className="mt-auto space-y-3 border-t border-line pt-4">{metadata}</footer>}
    </aside>
  )
}
