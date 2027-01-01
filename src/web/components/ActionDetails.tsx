import { useState } from 'react'
import { shortDeviceName } from '../../dcs/combos.ts'
import { inputLabel, locate } from '../../hardware/resolve.ts'
import { blocksText, lostParts, resolveReference } from '../../procedures/document.ts'
import type { Action, Bindings } from '../../shared/dcs.ts'
import type { HardwareDevice } from '../../shared/hardware.ts'
import type { Reference } from '../../shared/procedures.ts'
import { CockpitDetails, DetailPart, ExpectedState, UsedIn } from './CockpitDetails.tsx'
import { Combo, customModifiers } from './Combo.tsx'
import { DetailPanel } from './DetailPanel.tsx'
import { EditActionDialog } from './EditActionDialog.tsx'
import { useContent } from '../hooks.ts'
import { formatRoute } from '../navigation.ts'
import { savedPictureUrl } from '../pictures.ts'
import { Notice } from './Notice.tsx'
import { PictureList } from './Pictures.tsx'
import { BlocksView } from './TextView.tsx'
import { Button } from './ui/button.tsx'

type Props = { aircraftId: string; data: Bindings; action: Action; refresh: () => Promise<Bindings>; onClose: () => void; hardware?: HardwareDevice[]; onShowHardware?: () => void; mention?: Reference }

export function ActionDetails({ aircraftId, data, action, refresh, onClose, hardware = [], onShowHardware, mention }: Props) {
  const { data: content } = useContent(aircraftId)
  const pictures = content?.actionImages.find((item) => item.action === action.id)?.images ?? []
  const entries = content?.cockpit.filter((entry) => entry.actions.includes(action.id)) ?? []
  const [editing, setEditing] = useState(false)
  // A cockpit item opened from the description. It takes the place of the action here, so the page and a procedure's step stay as they are.
  const [opened, setOpened] = useState<Reference>()
  const openedEntry = opened && content?.cockpit.find(({ id }) => id === opened.id)
  const located = action.bindings.some((binding) => locate(binding, data, hardware).length > 0)
  const categories = data.categories.filter(({ id }) => action.categories.includes(id))
  const withBindings = data.devices.filter(({ id }) => [...action.bindings, ...action.removed].some((item) => item.device === id))
  const partial = data.devices.filter((device) => !device.reportImportedAt)
  const custom = [...new Set(action.bindings.flatMap(customModifiers))]

  if (content && openedEntry) {
    return <CockpitDetails aircraftId={aircraftId} entry={openedEntry} content={content} bindings={data} mention={opened} from={{ action, back: () => setOpened(undefined) }} onClose={onClose} />
  }
  return (
    <DetailPanel
      label="Action details"
      title={action.name}
      subtitle={action.alias && <p className="mt-1 break-words text-accent">{action.alias}</p>}
      edit={{ label: 'Edit action', open: () => setEditing(true) }}
      onClose={onClose}
      metadata={
        <>
          {categories.length > 0 && (
            <ul aria-label="Categories" className="flex flex-wrap gap-2">
              {categories.map((category) => (
                <li key={category.id} className="flex min-w-0 items-center gap-2 rounded border border-line px-2 py-1 text-sm">
                  <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: category.color }} />
                  <span className="min-w-0 break-words">{category.name}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="font-mono text-xs break-all text-muted"><span className="mr-3 whitespace-nowrap">DCS ID</span>{action.id}</p>
        </>
      }
    >
      {content && mention && <ExpectedState state={mention.state} lost={lostParts(mention, resolveReference(mention, [action], content))} />}
      {action.missing && (
        <Notice title="Not in the newest reports"><p>DCS no longer listed this command. It is kept so nothing that refers to it breaks.</p></Notice>
      )}
      {action.description.length > 0 && (
        <div className="break-words whitespace-pre-wrap">
          {content ? <BlocksView blocks={action.description} aircraftId={aircraftId} content={content} data={data} onOpen={(reference) => reference.kind === 'cockpit' && setOpened(reference)} /> : <p className="text-sm">{blocksText(action.description)}</p>}
        </div>
      )}

      <DetailPart title="Current bindings">
        {!action.bindings.length && (
          <p className="text-sm">{partial.length === data.devices.length ? 'No recorded binding' : 'Unassigned on imported devices'}</p>
        )}
        <ul className="space-y-4">
          {withBindings.map((device) => {
            const own = action.bindings.filter((item) => item.device === device.id)
            const removed = action.removed.filter((item) => item.device === device.id)
            return (
              <li key={device.id}>
                <p className="text-sm text-muted" title={device.dcsName}>{shortDeviceName(device.dcsName)}</p>
                {own.map((binding, index) => (
                  <div key={index} className="mt-1">
                    {index > 0 && <span className="mr-2 text-sm text-muted">or</span>}
                    <Combo combo={binding} />
                    {locate(binding, data, hardware).map(({ device: item, control, input }) => (
                      <span key={input.id} className="ml-2 text-sm">{inputLabel(control, input)}{item.name !== shortDeviceName(device.dcsName) && <span className="text-muted"> ({item.name})</span>}</span>
                    ))}
                    {hardware.some((item) => item.dcsDevice === device.dcsName) && !locate(binding, data, hardware).length && <span className="ml-2 text-sm text-muted">Location not marked</span>}
                    {binding.filter && (
                      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                        {Object.entries(binding.filter).map(([name, value]) => (
                          <div key={name} className="contents">
                            <dt className="text-muted">{name}</dt>
                            <dd className="font-mono break-all">{Array.isArray(value) ? value.join(', ') : String(value)}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </div>
                ))}
                {removed.length > 0 && (
                  <p className="mt-1 text-sm text-muted">Default removed: {removed.map((item, index) => <span key={index}>{index > 0 && ', '}<Combo combo={item} /></span>)}</p>
                )}
              </li>
            )
          })}
        </ul>
        {custom.length > 0 && (
          <div className="mt-3"><Notice title={`Custom modifier: ${custom.join(', ')}`}><p>The imported files do not say which device or button this modifier is.</p></Notice></div>
        )}
        {partial.length > 0 && (
          <p className="mt-3 text-sm text-warning">
            Incomplete for {partial.map((device) => shortDeviceName(device.dcsName)).join(', ')}: unchanged DCS defaults are unknown without a report.
          </p>
        )}
        {onShowHardware && located && <Button variant="outline" className="mt-3 h-8 px-3" onClick={onShowHardware}>Show on hardware</Button>}
      </DetailPart>

      {(pictures.length > 0 || entries.length > 0) && (
        <DetailPart title="Cockpit reference">
          {pictures.length > 0 && <PictureList pictures={pictures} urlOf={savedPictureUrl(aircraftId)} first={mention?.image} />}
          {entries.map((entry) => (
            <p key={entry.id} className="mt-2 text-sm"><a href={formatRoute({ section: 'cockpit', aircraftId, entryId: entry.id })} className="text-accent underline">{entry.name}</a>{entry.location && <span className="text-muted"> · {entry.location}</span>}</p>
          ))}
        </DetailPart>
      )}
      {content && <DetailPart title="Used in procedures"><UsedIn aircraftId={aircraftId} kind="action" id={action.id} content={content} /></DetailPart>}

      {editing && <EditActionDialog aircraftId={aircraftId} data={data} action={action} content={content} refresh={refresh} onClose={() => setEditing(false)} />}
    </DetailPanel>
  )
}
