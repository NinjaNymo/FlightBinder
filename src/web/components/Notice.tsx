import { TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'

export function Notice({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section role="alert" className="rounded border border-warning bg-panel p-4">
      <h2 className="flex items-center gap-2 font-semibold text-warning">
        <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
        {title}
      </h2>
      {children && <div className="mt-2 text-sm">{children}</div>}
    </section>
  )
}
