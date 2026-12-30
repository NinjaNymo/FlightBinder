import { DropdownMenu as Primitive } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '../../lib/utils.ts'

export const DropdownMenu = Primitive.Root
export const DropdownMenuTrigger = Primitive.Trigger
export const DropdownMenuRadioGroup = Primitive.RadioGroup

const itemClass =
  'flex cursor-pointer items-center gap-2 rounded px-2 py-2 text-sm outline-none select-none data-[highlighted]:bg-raised [&_svg]:size-4 [&_svg]:shrink-0'

export function DropdownMenuContent({ className, ...props }: ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Content
        align="start"
        sideOffset={4}
        className={cn('z-50 max-h-[70dvh] w-(--radix-dropdown-menu-trigger-width) overflow-y-auto rounded-lg border border-line bg-panel p-1 shadow-lg', className)}
        {...props}
      />
    </Primitive.Portal>
  )
}

export function DropdownMenuItem(props: ComponentProps<typeof Primitive.Item>) {
  return <Primitive.Item className={itemClass} {...props} />
}

export function DropdownMenuRadioItem(props: ComponentProps<typeof Primitive.RadioItem>) {
  return <Primitive.RadioItem className={cn(itemClass, 'data-[state=checked]:text-accent')} {...props} />
}

export const DropdownMenuIndicator = Primitive.ItemIndicator

export function DropdownMenuSeparator() {
  return <Primitive.Separator className="my-1 h-px bg-line" />
}
