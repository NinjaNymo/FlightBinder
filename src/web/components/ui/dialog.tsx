import { X } from 'lucide-react'
import { Dialog as Primitive } from 'radix-ui'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../../lib/utils.ts'

type Props = { title: string; description?: string; onClose: () => void; size?: 'medium' | 'wide' | 'full'; children: ReactNode }

const sizes = { medium: 'max-w-2xl', wide: 'max-w-3xl', full: 'max-h-[96dvh] max-w-[96vw]' }

/** Mount it to open it. Focus returns to the previous control when it closes. */
export function Dialog({ title, description, onClose, size, children }: Props) {
  // Without a description, Radix needs to be told that this is intentional.
  const extra: ComponentProps<typeof Primitive.Content> = description ? {} : { 'aria-describedby': undefined }
  return (
    <Primitive.Root open onOpenChange={(open) => !open && onClose()}>
      <Primitive.Portal>
        <Primitive.Overlay className="fixed inset-0 z-40 bg-black/60" />
        <Primitive.Content
          {...extra}
          // In an open search list, Escape closes the list and not the window around it.
          onEscapeKeyDown={(event) => { if ((event.target as HTMLElement).getAttribute?.('role') === 'combobox') event.preventDefault() }}
          className={cn('fixed top-1/2 left-1/2 z-50 max-h-[85dvh] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg border border-line bg-panel p-6', size ? sizes[size] : 'max-w-md')}
        >
          <Primitive.Title className="pr-8 text-lg font-semibold">{title}</Primitive.Title>
          {description && <Primitive.Description className="mt-1 text-sm text-muted">{description}</Primitive.Description>}
          <Primitive.Close aria-label="Close" className="absolute top-5 right-5 cursor-pointer rounded p-1 text-muted hover:text-ink">
            <X className="size-4" />
          </Primitive.Close>
          <div className="mt-5">{children}</div>
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  )
}
