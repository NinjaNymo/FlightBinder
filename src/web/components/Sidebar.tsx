import { Check, ChevronsUpDown, Gauge, Joystick, ListChecks, Plus, Settings, SlidersHorizontal, SquarePen, type LucideIcon } from 'lucide-react'
import type { Aircraft } from '../../shared/aircraft.ts'
import { formatRoute, type Section } from '../navigation.ts'
import { cn } from '../lib/utils.ts'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuIndicator, DropdownMenuItem, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from './ui/dropdown-menu.tsx'

export const sectionTitles: Record<Section, string> = {
  procedures: 'Procedures',
  actions: 'Actions & Bindings',
  hardware: 'Hardware',
  cockpit: 'Cockpit Reference',
  settings: 'Settings',
}

const icons: Record<Section, LucideIcon> = {
  procedures: ListChecks,
  actions: SlidersHorizontal,
  hardware: Joystick,
  cockpit: Gauge,
  settings: Settings,
}

type Props = {
  aircraft: Aircraft[]
  active?: Aircraft
  section: Section
  onSelect: (id: string) => void
  onAdd: () => void
  onManage: () => void
}

export function Sidebar({ aircraft, active, section, onSelect, onAdd, onManage }: Props) {
  const link = (target: Section) => {
    const Icon = icons[target]
    return (
      <a
        key={target}
        href={formatRoute({ section: target, aircraftId: active?.id })}
        aria-current={target === section ? 'page' : undefined}
        className={cn(
          'flex items-center gap-3 rounded border-l-2 border-transparent px-3 py-2 text-sm text-muted hover:bg-raised hover:text-ink',
          target === section && 'border-accent bg-raised text-ink',
        )}
      >
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        {sectionTitles[target]}
      </a>
    )
  }

  return (
    <aside id="sidebar" className="flex w-60 shrink-0 flex-col border-r border-line bg-panel p-3">
      <p className="px-2 pt-1 pb-3 font-semibold">FlightBinder</p>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`Aircraft: ${active?.name ?? 'none selected'}`}
          className="flex w-full cursor-pointer items-center justify-between gap-2 rounded border border-line bg-canvas px-3 py-2 text-left hover:bg-raised"
        >
          <span className="min-w-0">
            <span className="block text-xs text-muted">Aircraft</span>
            <span className="block truncate font-medium">{active?.name ?? 'Choose an aircraft'}</span>
          </span>
          <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 text-muted" />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuRadioGroup value={active?.id ?? ''} onValueChange={onSelect}>
            {aircraft.map((item) => (
              <DropdownMenuRadioItem key={item.id} value={item.id}>
                <span className="size-4 shrink-0"><DropdownMenuIndicator><Check /></DropdownMenuIndicator></span>
                <span className="min-w-0 break-words">{item.name}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          {aircraft.length > 0 && <DropdownMenuSeparator />}
          <DropdownMenuItem onSelect={onAdd}><Plus aria-hidden="true" />Add aircraft</DropdownMenuItem>
          {aircraft.length > 0 && (
            <DropdownMenuItem onSelect={onManage}><SquarePen aria-hidden="true" />Manage aircraft</DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <nav aria-label="Main" className="mt-4 flex flex-1 flex-col gap-1">
        {(['procedures', 'actions', 'hardware', 'cockpit'] as const).map(link)}
        <div className="mt-auto">{link('settings')}</div>
      </nav>
    </aside>
  )
}
