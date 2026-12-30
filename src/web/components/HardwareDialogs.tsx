import { useState, type FormEvent } from 'react'
import { shortDeviceName } from '../../dcs/combos.ts'
import type { Bindings } from '../../shared/dcs.ts'
import type { HardwareDevice } from '../../shared/hardware.ts'
import { api, messageOf } from '../api.ts'
import { Notice } from './Notice.tsx'
import { Button } from './ui/button.tsx'
import { Dialog } from './ui/dialog.tsx'

const field = 'mt-1 h-10 w-full rounded border border-line bg-canvas px-3'

export function DcsDeviceSelect({ id, value, data, onChange }: { id: string; value?: string; data?: Bindings; onChange: (value?: string) => void }) {
  const names = [...new Set([...(data?.devices.map(({ dcsName }) => dcsName) ?? []), ...(value ? [value] : [])])]
  return (
    <>
      <select id={id} value={value ?? ''} onChange={(event) => onChange(event.target.value || undefined)} className={field}>
        <option value="">Not chosen yet</option>
        {names.map((name) => <option key={name} value={name}>{name}</option>)}
      </select>
      <p className="mt-1 text-xs text-muted">The list comes from your imported DCS files. For a macropad that types keys, choose Keyboard.</p>
    </>
  )
}

export function AddDeviceDialog({ data, onClose, onAdded }: { data?: Bindings; onClose: () => void; onAdded: (device: HardwareDevice) => void }) {
  const [name, setName] = useState('')
  const [dcsDevice, setDcsDevice] = useState<string>()
  const [problem, setProblem] = useState<string>()
  async function submit(event: FormEvent) {
    event.preventDefault()
    try {
      onAdded(await api.createHardware(name, dcsDevice))
    } catch (error) {
      setProblem(messageOf(error))
    }
  }
  return (
    <Dialog title="Add device" description="Devices and their layouts are shared by all aircraft." onClose={onClose}>
      <form onSubmit={(event) => void submit(event)} className="space-y-4">
        <div>
          <label htmlFor="dcs-device" className="text-sm font-medium">Device in DCS</label>
          <DcsDeviceSelect id="dcs-device" value={dcsDevice} data={data} onChange={(value) => {
            setDcsDevice(value)
            if (value && (!name || name === shortDeviceName(dcsDevice ?? ''))) setName(shortDeviceName(value))
          }} />
        </div>
        <div>
          <label htmlFor="device-name" className="text-sm font-medium">Name</label>
          <input id="device-name" value={name} maxLength={80} autoComplete="off" onChange={(event) => setName(event.target.value)} className={field} />
        </div>
        {problem && <p role="alert" className="text-sm text-warning">{problem}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={!name.trim()}>Add device</Button>
        </div>
      </form>
    </Dialog>
  )
}

export function ManageDevicesDialog(props: { devices: HardwareDevice[]; onClose: () => void; onAdd: () => void; onEdit: (id: string) => void; onRemove: (device: HardwareDevice) => void }) {
  return (
    <Dialog title="Manage devices" description="Changes here apply to all aircraft." size="wide" onClose={props.onClose}>
      <ul className="divide-y divide-line border-y border-line">
        {props.devices.map((device) => (
          <li key={device.id} className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0">
              <span className="block break-words">{device.name}</span>
              <span className="block text-xs break-words text-muted">
                {device.dcsDevice ?? 'No DCS device chosen'} · {device.views.length} {device.views.length === 1 ? 'view' : 'views'}, {device.controls.length} {device.controls.length === 1 ? 'control' : 'controls'}
              </span>
            </span>
            <span className="flex shrink-0 gap-2">
              <Button variant="outline" aria-label={`Edit layout of ${device.name}`} onClick={() => props.onEdit(device.id)}>Edit layout</Button>
              <Button variant="outline" aria-label={`Remove ${device.name}`} onClick={() => props.onRemove(device)}>Remove</Button>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-6 flex justify-end"><Button onClick={props.onAdd}>Add device</Button></div>
    </Dialog>
  )
}

export function RemoveDeviceDialog({ device, onClose, onRemoved }: { device: HardwareDevice; onClose: () => void; onRemoved: () => void }) {
  const [problem, setProblem] = useState<string>()
  return (
    <Dialog title="Remove device?" onClose={onClose}>
      <Notice title="This cannot be undone">
        <p><strong className="break-words">{device.name}</strong>, its pictures and all its marked controls will be permanently deleted for every aircraft.</p>
        <p className="mt-2">Imported bindings, aliases and categories are not affected. FlightBinder does not keep a backup.</p>
      </Notice>
      {problem && <p role="alert" className="mt-3 text-sm text-warning">{problem}</p>}
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" autoFocus onClick={onClose}>Cancel</Button>
        <Button variant="danger" onClick={() => void api.removeHardware(device).then(onRemoved, (error) => setProblem(messageOf(error)))}>Remove permanently</Button>
      </div>
    </Dialog>
  )
}
