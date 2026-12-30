import type { Status } from '../../shared/status.ts'

export const Settings = ({ status }: { status: Status }) => (
  <dl className="grid max-w-2xl grid-cols-[auto_1fr] gap-x-8 gap-y-3 rounded border border-line bg-panel p-5">
    <dt className="text-muted">Version</dt>
    <dd className="font-mono text-sm leading-6">{status.version}</dd>
    <dt className="text-muted">Content folder</dt>
    <dd className="font-mono text-sm leading-6 break-all">{status.storage.path}</dd>
  </dl>
)
