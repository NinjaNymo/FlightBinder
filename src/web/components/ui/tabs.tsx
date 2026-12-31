import { Tabs as Primitive } from 'radix-ui'
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils.ts'

type Tab = { id: string; title: string; content: ReactNode }

/** Every tab stays mounted, so switching never loses what was typed. All tabs share one height, so the window does not jump. */
export function Tabs({ label, tabs, tall = false }: { label: string; tabs: Tab[]; tall?: boolean }) {
  return (
    <Primitive.Root defaultValue={tabs[0]!.id}>
      <Primitive.List aria-label={label} className="flex gap-1 border-b border-line">
        {tabs.map(({ id, title }) => (
          <Primitive.Trigger key={id} value={id} className="-mb-px cursor-pointer border-b-2 border-transparent px-3 py-2 text-sm font-medium text-muted hover:text-ink data-[state=active]:border-accent data-[state=active]:text-ink">
            {title}
          </Primitive.Trigger>
        ))}
      </Primitive.List>
      {tabs.map(({ id, content }) => (
        <Primitive.Content key={id} value={id} forceMount className={cn('-mx-1 overflow-y-auto px-1 pt-4 pb-1 data-[state=inactive]:hidden', tall ? 'h-[clamp(9rem,calc(85dvh-19rem),34rem)]' : 'h-[clamp(9rem,calc(85dvh-16rem),20rem)]')}>
          {content}
        </Primitive.Content>
      ))}
    </Primitive.Root>
  )
}
