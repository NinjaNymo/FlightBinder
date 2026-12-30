import type { Status } from '../../shared/status.ts'
import type { Section } from '../navigation.ts'

const empty: Record<Exclude<Section, 'settings'>, { title: string; text: string }> = {
  procedures: {
    title: 'No procedures yet',
    text: 'Your checklists for this aircraft will appear here. Writing procedures arrives in milestone M4.',
  },
  actions: {
    title: 'No DCS actions yet',
    text: 'The commands and bindings from your DCS exports will appear here. Importing arrives in milestone M2.',
  },
  hardware: {
    title: 'No devices yet',
    text: 'Your joystick, throttle and other devices will appear here, shared by all aircraft. Hardware layouts arrive in milestone M3.',
  },
  cockpit: {
    title: 'No cockpit entries yet',
    text: 'Switches, instruments and indicators for this aircraft will appear here. Cockpit entries arrive in milestone M4.',
  },
}

export function Workspace({ section, status }: { section: Section; status: Status }) {
  if (section === 'settings') {
    return (
      <dl className="grid max-w-2xl grid-cols-[auto_1fr] gap-x-8 gap-y-3 rounded border border-line bg-panel p-5">
        <dt className="text-muted">Version</dt>
        <dd className="font-mono text-sm leading-6">{status.version}</dd>
        <dt className="text-muted">Content folder</dt>
        <dd className="font-mono text-sm leading-6 break-all">{status.storage.path}</dd>
      </dl>
    )
  }
  const { title, text } = empty[section]
  return (
    <section className="max-w-2xl rounded border border-dashed border-line p-8">
      <h2 className="font-semibold">{title}</h2>
      <p className="mt-2 text-muted">{text}</p>
    </section>
  )
}
