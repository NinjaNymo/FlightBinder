import { useState, type FormEvent, type ReactNode } from 'react'
import type { Aircraft } from '../../shared/aircraft.ts'
import { api, ApiError, messageOf } from '../api.ts'
import { Notice } from './Notice.tsx'
import { Button } from './ui/button.tsx'
import { Dialog } from './ui/dialog.tsx'

function NameForm(props: {
  initialName: string
  submitLabel: string
  onSubmit: (name: string) => Promise<void>
  onCancel: () => void
}) {
  const [name, setName] = useState(props.initialName)
  const [problem, setProblem] = useState<string>()
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setProblem(undefined)
    try {
      await props.onSubmit(name)
    } catch (error) {
      setProblem(messageOf(error))
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit}>
      <label htmlFor="aircraft-name" className="text-sm font-medium">Name</label>
      <input
        id="aircraft-name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={80}
        autoFocus
        autoComplete="off"
        aria-invalid={!!problem}
        aria-describedby={problem ? 'aircraft-name-problem' : undefined}
        className="mt-1 h-10 w-full rounded border border-line bg-canvas px-3"
      />
      {problem && <p id="aircraft-name-problem" role="alert" className="mt-2 text-sm text-warning">{problem}</p>}
      <Actions>
        <Button variant="outline" onClick={props.onCancel}>Cancel</Button>
        <Button type="submit" disabled={saving || !name.trim()}>{props.submitLabel}</Button>
      </Actions>
    </form>
  )
}

const Actions = ({ children }: { children: ReactNode }) => <div className="mt-6 flex flex-wrap justify-end gap-2">{children}</div>

export function AddAircraftDialog({ onClose, onAdded }: { onClose: () => void; onAdded: (aircraft: Aircraft) => void }) {
  return (
    <Dialog title="Add aircraft" description="Use any name you will recognise. You can change it later." onClose={onClose}>
      <NameForm
        initialName=""
        submitLabel="Add aircraft"
        onCancel={onClose}
        onSubmit={async (name) => onAdded(await api.createAircraft(name))}
      />
    </Dialog>
  )
}

export function ManageAircraftDialog(props: {
  aircraft: Aircraft[]
  onClose: () => void
  onAdd: () => void
  onRename: (aircraft: Aircraft) => void
  onRemove: (aircraft: Aircraft) => void
}) {
  return (
    <Dialog title="Manage aircraft" onClose={props.onClose}>
      <ul className="divide-y divide-line border-y border-line">
        {props.aircraft.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0 break-words">{item.name}</span>
            <span className="flex shrink-0 gap-2">
              <Button variant="outline" aria-label={`Rename ${item.name}`} onClick={() => props.onRename(item)}>Rename</Button>
              <Button variant="outline" aria-label={`Remove ${item.name}`} onClick={() => props.onRemove(item)}>Remove</Button>
            </span>
          </li>
        ))}
      </ul>
      <Actions>
        <Button onClick={props.onAdd}>Add aircraft</Button>
      </Actions>
    </Dialog>
  )
}

/** Keeps the version that was opened, so a change saved elsewhere is always detected. */
export function RenameAircraftDialog(props: { aircraft: Aircraft; onClose: () => void; onSaved: (aircraft: Aircraft) => void }) {
  const [conflict, setConflict] = useState<{ name: string; current: Aircraft }>()
  const [problem, setProblem] = useState<string>()

  async function save(base: Aircraft, name: string) {
    try {
      props.onSaved(await api.renameAircraft(base, name))
    } catch (error) {
      if (!(error instanceof ApiError) || !error.current) throw error
      setConflict({ name, current: error.current })
    }
  }

  return (
    <Dialog title="Rename aircraft" onClose={props.onClose}>
      {conflict ? (
        <>
          <Notice title="Changed somewhere else">
            <p>Another browser saved a different name while you were editing. Nothing has been overwritten.</p>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt className="text-muted">Saved name</dt>
              <dd className="break-words">{conflict.current.name}</dd>
              <dt className="text-muted">Your name</dt>
              <dd className="break-words">{conflict.name}</dd>
            </dl>
          </Notice>
          {problem && <p role="alert" className="mt-3 text-sm text-warning">{problem}</p>}
          <Actions>
            <Button variant="outline" onClick={() => props.onSaved(conflict.current)}>Keep saved name</Button>
            <Button
              onClick={() => {
                setProblem(undefined)
                save(conflict.current, conflict.name).catch((error) => setProblem(messageOf(error)))
              }}
            >
              Use my name
            </Button>
          </Actions>
        </>
      ) : (
        <NameForm
          initialName={props.aircraft.name}
          submitLabel="Save"
          onCancel={props.onClose}
          onSubmit={(name) => save(props.aircraft, name)}
        />
      )}
    </Dialog>
  )
}

export function RemoveAircraftDialog(props: { aircraft: Aircraft; onClose: () => void; onRemoved: () => void }) {
  const [aircraft, setAircraft] = useState(props.aircraft)
  const [problem, setProblem] = useState<string>()
  const [removing, setRemoving] = useState(false)

  async function remove() {
    setRemoving(true)
    setProblem(undefined)
    try {
      await api.removeAircraft(aircraft)
      props.onRemoved()
    } catch (error) {
      // Show what would now be removed and ask again, instead of removing a newer version.
      if (error instanceof ApiError && error.current) setAircraft(error.current)
      setProblem(messageOf(error))
      setRemoving(false)
    }
  }

  return (
    <Dialog title="Remove aircraft?" onClose={props.onClose}>
      <Notice title="This cannot be undone">
        <p>
          <strong className="break-words">{aircraft.name}</strong> and everything stored with it will be permanently deleted for
          everyone using this FlightBinder, including its procedures, bindings and cockpit references.
        </p>
        <p className="mt-2">Other aircraft and your hardware layouts are not affected. FlightBinder does not keep a backup.</p>
      </Notice>
      {problem && <p role="alert" className="mt-3 text-sm text-warning">{problem}</p>}
      <Actions>
        <Button variant="outline" autoFocus onClick={props.onClose}>Cancel</Button>
        <Button variant="danger" disabled={removing} onClick={() => void remove()}>Remove permanently</Button>
      </Actions>
    </Dialog>
  )
}
