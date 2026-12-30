import { PanelLeft } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { Aircraft, AircraftList } from '../shared/aircraft.ts'
import type { Status } from '../shared/status.ts'
import { api, messageOf } from './api.ts'
import { AddAircraftDialog, ManageAircraftDialog, RemoveAircraftDialog, RenameAircraftDialog } from './components/AircraftDialogs.tsx'
import { ActionsWorkspace } from './components/ActionsWorkspace.tsx'
import { CockpitWorkspace } from './components/CockpitWorkspace.tsx'
import { HardwareWorkspace } from './components/HardwareWorkspace.tsx'
import { Notice } from './components/Notice.tsx'
import { ProceduresWorkspace } from './components/ProceduresWorkspace.tsx'
import { sectionTitles, Sidebar } from './components/Sidebar.tsx'
import { Button } from './components/ui/button.tsx'
import { Dialog } from './components/ui/dialog.tsx'
import { Settings } from './components/Settings.tsx'
import { preference, useRoute } from './navigation.ts'

type OpenDialog = { kind: 'add' } | { kind: 'manage' } | { kind: 'rename' | 'remove'; aircraft: Aircraft }

export function App() {
  const [status, setStatus] = useState<Status>()
  const [library, setLibrary] = useState<AircraftList>()
  const [problem, setProblem] = useState<string>()

  const load = useCallback(async () => {
    setProblem(undefined)
    try {
      const loaded = await api.status()
      if (loaded.storage.ok) setLibrary(await api.listAircraft())
      setStatus(loaded)
    } catch (error) {
      setProblem(messageOf(error))
    }
  }, [])
  const refresh = useCallback(async () => setLibrary(await api.listAircraft()), [])

  useEffect(() => void load(), [load])
  useEffect(() => {
    // Picks up changes from another computer. If that fails, the current view stays.
    const update = () => void (library && refresh().catch(() => {}))
    addEventListener('focus', update)
    return () => removeEventListener('focus', update)
  }, [library, refresh])

  if (problem) {
    return (
      <Centered>
        <Notice title="FlightBinder could not load">
          <p>{problem}</p>
          <Button variant="outline" className="mt-4" onClick={() => void load()}>Try again</Button>
        </Notice>
      </Centered>
    )
  }
  if (!status) return <Centered><p className="text-muted">Loading…</p></Centered>
  if (!status.storage.ok) {
    return (
      <Centered>
        <Notice title="Storage problem: nothing can be saved">
          <p className="font-mono break-all">{status.storage.path}</p>
          <p className="mt-2">{status.storage.problem}</p>
          <p className="mt-2">Fix this, then restart the container.</p>
        </Notice>
        <p className="mt-4 font-mono text-sm text-muted">Version {status.version}</p>
      </Centered>
    )
  }
  return library && <Shell status={status} library={library} refresh={refresh} />
}

const Centered = ({ children }: { children: React.ReactNode }) => (
  <main className="mx-auto max-w-2xl px-6 py-16">
    <h1 className="mb-8 text-xl font-semibold">FlightBinder</h1>
    {children}
  </main>
)

function Shell({ status, library, refresh }: { status: Status; library: AircraftList; refresh: () => Promise<void> }) {
  const { route: addressRoute, navigate, pending, stay, leave } = useRoute()
  const [dialog, setDialog] = useState<OpenDialog>()
  const [sidebar, setSidebar] = useState(preference.get('sidebar') !== 'hidden')

  // An address without a view is a fresh launch: Procedures for the last aircraft.
  const lastId = preference.get('lastAircraft')
  const route = addressRoute ?? {
    section: 'procedures' as const,
    aircraftId: library.aircraft.some(({ id }) => id === lastId) ? lastId : undefined,
  }
  const active = library.aircraft.find(({ id }) => id === route.aircraftId)
  const { section } = route

  useEffect(() => {
    if (active) preference.set('lastAircraft', active.id)
  }, [active?.id])

  const select = (id: string) => navigate({ section, aircraftId: id })
  const closeAndRefresh = async (next?: OpenDialog) => {
    // The change is already saved, so a failed refresh must not look like a failed save.
    await refresh().catch(() => {})
    setDialog(next)
  }

  return (
    <div className="flex h-dvh">
      {sidebar && (
        <Sidebar
          aircraft={library.aircraft}
          active={active}
          section={section}
          onSelect={select}
          onAdd={() => setDialog({ kind: 'add' })}
          onManage={() => setDialog({ kind: 'manage' })}
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-4">
          <Button
            variant="ghost"
            size="icon"
            aria-label={sidebar ? 'Hide sidebar' : 'Show sidebar'}
            aria-expanded={sidebar}
            onClick={() => {
              preference.set('sidebar', sidebar ? 'hidden' : 'shown')
              setSidebar(!sidebar)
            }}
          >
            <PanelLeft aria-hidden="true" />
          </Button>
          <h1 className="min-w-0 truncate text-lg font-semibold">
            {!sidebar && active && section !== 'settings' && <span className="text-muted">{active.name} · </span>}
            {sectionTitles[section]}
          </h1>
        </header>
        <main className="min-h-0 flex-1 space-y-6 overflow-y-auto p-6">
          {library.problems.length > 0 && (
            <Notice title="Some aircraft could not be read">
              <p>Their files are unchanged. Correct them or restore them from your own copy, then reload.</p>
              <ul className="mt-2 space-y-1">
                {library.problems.map(({ file, problem }) => (
                  <li key={file}><span className="font-mono break-all">{file}</span>: {problem}</li>
                ))}
              </ul>
            </Notice>
          )}
          {active && section === 'actions' ? (
            // The key discards everything about the previous aircraft.
            <ActionsWorkspace key={active.id} aircraft={active} route={route} navigate={navigate} />
          ) : active && section === 'hardware' ? (
            <HardwareWorkspace aircraft={active} route={route} navigate={navigate} />
          ) : active && section === 'procedures' ? (
            <ProceduresWorkspace key={active.id} aircraft={active} route={route} navigate={navigate} />
          ) : active && section === 'cockpit' ? (
            <CockpitWorkspace key={active.id} aircraft={active} route={route} navigate={navigate} />
          ) : section === 'settings' ? (
            <Settings status={status} />
          ) : library.aircraft.length > 0 ? (
            <section className="max-w-2xl">
              {route.aircraftId && (
                <div className="mb-6"><Notice title="This aircraft is no longer in the library" /></div>
              )}
              <h2 className="text-xl font-semibold">Choose an aircraft</h2>
              <ul className="mt-4 space-y-2">
                {library.aircraft.map((item) => (
                  <li key={item.id}>
                    <Button variant="outline" className="h-auto min-h-11 w-full justify-start py-2 text-left text-base" onClick={() => select(item.id)}>
                      {item.name}
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ) : (
            <section className="max-w-2xl">
              <h2 className="text-2xl font-semibold">Your aircraft library is empty</h2>
              <p className="mt-3 text-muted">
                Each aircraft keeps its own procedures, bindings and cockpit reference. Add the one you are learning to begin.
              </p>
              <Button className="mt-6" onClick={() => setDialog({ kind: 'add' })}>Add aircraft</Button>
            </section>
          )}
        </main>
      </div>

      {pending !== undefined && (
        <Dialog title="Discard unsaved changes?" onClose={stay}>
          <p>You have changes that are not saved yet. Leaving now discards them.</p>
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="outline" autoFocus onClick={stay}>Keep editing</Button>
            <Button variant="danger" onClick={leave}>Discard and leave</Button>
          </div>
        </Dialog>
      )}
      {dialog?.kind === 'add' && (
        <AddAircraftDialog
          onClose={() => setDialog(undefined)}
          onAdded={async (added) => {
            await closeAndRefresh()
            navigate({ section: section === 'settings' ? 'procedures' : section, aircraftId: added.id })
          }}
        />
      )}
      {dialog?.kind === 'manage' && (
        <ManageAircraftDialog
          aircraft={library.aircraft}
          onClose={() => setDialog(undefined)}
          onAdd={() => setDialog({ kind: 'add' })}
          onRename={(aircraft) => setDialog({ kind: 'rename', aircraft })}
          onRemove={(aircraft) => setDialog({ kind: 'remove', aircraft })}
        />
      )}
      {dialog?.kind === 'remove' && (
        <RemoveAircraftDialog
          aircraft={dialog.aircraft}
          onClose={() => setDialog({ kind: 'manage' })}
          onRemoved={() => {
            if (dialog.aircraft.id === route.aircraftId) navigate({ section })
            void closeAndRefresh(library.aircraft.length > 1 ? { kind: 'manage' } : undefined)
          }}
        />
      )}
      {dialog?.kind === 'rename' && (
        <RenameAircraftDialog
          aircraft={dialog.aircraft}
          onClose={() => setDialog({ kind: 'manage' })}
          onSaved={() => void closeAndRefresh({ kind: 'manage' })}
        />
      )}
    </div>
  )
}
