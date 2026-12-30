import { useEffect, useState } from 'react'
import { statusSchema, type Status } from '../shared/status.ts'

type LoadState = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; status: Status }

export function App() {
  const [state, setState] = useState<LoadState>({ kind: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/status', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Status ${response.status}`)
        setState({ kind: 'ready', status: statusSchema.parse(await response.json()) })
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ kind: 'failed' })
      })
    return () => controller.abort()
  }, [])

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between border-b border-line bg-panel px-6 py-3">
        <p className="text-lg font-semibold">FlightBinder</p>
        {state.kind === 'ready' && (
          <p className="font-mono text-sm text-muted">Version {state.status.version}</p>
        )}
      </header>
      <main className="mx-auto w-full max-w-2xl flex-1 px-6 py-16">
        <h1 className="text-2xl font-semibold">Your aircraft library is empty</h1>
        <p className="mt-3 text-muted">This test version checks the installation. Adding aircraft comes next.</p>
        <Storage state={state} />
      </main>
    </div>
  )
}

function Storage({ state }: { state: LoadState }) {
  if (state.kind === 'loading') return <p className="mt-10 text-muted">Checking storage…</p>
  if (state.kind === 'failed') {
    return (
      <Problem title="Cannot reach the FlightBinder server">
        Check that the container is running, then reload this page.
      </Problem>
    )
  }

  const { storage } = state.status
  if (!storage.ok) {
    return (
      <Problem title="Storage problem: nothing can be saved">
        <span className="block font-mono text-sm">{storage.path}</span>
        <span className="mt-2 block">{storage.problem}</span>
        <span className="mt-2 block">Fix this in the container settings, then restart the container.</span>
      </Problem>
    )
  }
  return (
    <section className="mt-10 rounded border border-line bg-panel p-5">
      <h2 className="font-semibold">
        <span aria-hidden="true" className="mr-2 text-accent">✓</span>
        Storage ready
      </h2>
      <p className="mt-2 font-mono text-sm text-muted">{storage.path}</p>
    </section>
  )
}

function Problem({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section role="alert" className="mt-10 rounded border border-warning bg-panel p-5">
      <h2 className="font-semibold text-warning">
        <span aria-hidden="true" className="mr-2">⚠</span>
        {title}
      </h2>
      <p className="mt-2">{children}</p>
    </section>
  )
}
