import { useState, type ReactNode } from 'react'
import { shortDeviceName } from '../../dcs/combos.ts'
import type { Aircraft } from '../../shared/aircraft.ts'
import type { ImportPreview, ImportRequest } from '../../shared/dcs.ts'
import { api, messageOf } from '../api.ts'
import { Alternatives } from './Combo.tsx'
import { Notice } from './Notice.tsx'
import { Button } from './ui/button.tsx'
import { Dialog } from './ui/dialog.tsx'

type Files = ImportRequest['files']
const NEW_DEVICE = '\0new'

const readFile = (file: File) =>
  new Promise<Files[number]>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve({ name: file.name, content: String(reader.result).split(',')[1] ?? '' })
    reader.onerror = () => reject(new Error(`${file.name} could not be read.`))
    reader.readAsDataURL(file)
  })

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`

export function ImportDialog({ aircraft, onClose, onImported }: { aircraft: Aircraft; onClose: () => void; onImported: () => void }) {
  const [files, setFiles] = useState<Files>([])
  const [preview, setPreview] = useState<ImportPreview>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()

  async function review(next: Files) {
    setProblem(undefined)
    setPreview(undefined)
    setFiles(next)
    if (!next.length) return
    setBusy(true)
    try {
      setPreview(await api.previewImport(aircraft.id, next))
    } catch (error) {
      setProblem(messageOf(error))
    }
    setBusy(false)
  }

  return (
    <Dialog title={`Import DCS files for ${aircraft.name}`} onClose={onClose} wide>
      {preview ? (
        <Review
          aircraft={aircraft}
          files={files}
          preview={preview}
          onRemove={(index) => void review(files.filter((_, position) => position !== index))}
          onReviewAgain={() => void review(files)}
          onClose={onClose}
          onImported={onImported}
        />
      ) : (
        <div className="space-y-4">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
            <li>In DCS, open the controls for this aircraft and choose <strong className="text-ink">Make HTML</strong>.</li>
            <li>To see axis settings too, save each device’s profile, which gives a <span className="font-mono">.diff.lua</span> file.</li>
            <li>Choose all the files here together. Your files and DCS are not changed.</li>
          </ol>
          <div>
            <label htmlFor="dcs-files" className="text-sm font-medium">HTML reports and Lua profiles</label>
            <input
              id="dcs-files"
              type="file"
              multiple
              accept=".html,.htm,.lua"
              disabled={busy}
              onChange={(event) => {
                Promise.all([...(event.target.files ?? [])].map(readFile)).then(review, (error) => setProblem(messageOf(error)))
              }}
              className="mt-1 block w-full rounded border border-line bg-canvas p-3 text-sm file:mr-4 file:cursor-pointer file:rounded file:border-0 file:bg-raised file:px-4 file:py-2 file:text-ink"
            />
          </div>
          {busy && <p role="status" className="text-sm text-muted">Reading files…</p>}
          {problem && <p role="alert" className="text-sm text-warning">{problem}</p>}
          <div className="flex justify-end"><Button variant="outline" onClick={onClose}>Cancel</Button></div>
        </div>
      )}
    </Dialog>
  )
}

function Review(props: {
  aircraft: Aircraft
  files: Files
  preview: ImportPreview
  onRemove: (index: number) => void
  onReviewAgain: () => void
  onClose: () => void
  onImported: () => void
}) {
  const { aircraft, files, preview } = props
  const items = preview.files.map((file, index) => ({ ...file, index }))
  const unreadable = items.filter((file) => file.kind === 'unknown')
  const profiles = items.filter((file) => file.kind === 'profile')
  const [chosen, setChosen] = useState<Record<number, string>>(() =>
    Object.fromEntries(profiles.map((file) => [file.index, file.suggested ?? (file.candidates.length ? '' : NEW_DEVICE)])))
  const [newNames, setNewNames] = useState<Record<number, string>>({})
  const [declined, setDeclined] = useState<string[]>([])
  const [confirmed, setConfirmed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<{ message: string; stale: boolean }>()

  const deviceFor = (index: number) => (chosen[index] === NEW_DEVICE ? newNames[index]?.trim() : chosen[index]) ?? ''
  const mismatchesOf = (file: (typeof profiles)[number]) => file.candidates.find(({ device }) => device === deviceFor(file.index))?.mismatches ?? []
  const devices = profiles.map((file) => deviceFor(file.index))
  const duplicates = devices.filter((device, index) => device && devices.indexOf(device) !== index)
  const ready = !unreadable.length && !duplicates.length && profiles.every((file) => deviceFor(file.index) && !mismatchesOf(file).length)

  async function accept() {
    setSaving(true)
    setProblem(undefined)
    try {
      await api.acceptImport(aircraft.id, {
        files,
        basis: preview.basis,
        pairings: profiles.map((file) => ({ file: file.index, device: deviceFor(file.index) })),
        newCategories: preview.newCategories.filter((name) => !declined.includes(name)),
      })
      props.onImported()
    } catch (error) {
      setProblem({ message: messageOf(error), stale: error instanceof Error && 'code' in error && error.code === 'stale' })
      setSaving(false)
    }
  }

  const { catalogue } = preview
  return (
    <div className="space-y-6">
      {unreadable.length > 0 && (
        <Notice title="Some files cannot be used">
          <ul className="space-y-2">
            {unreadable.map((file) => (
              <li key={file.index} className="flex items-start justify-between gap-4">
                <span className="min-w-0 break-words"><strong>{file.name}</strong>: {file.problem}</span>
                <Button variant="outline" aria-label={`Leave out ${file.name}`} onClick={() => props.onRemove(file.index)}>Leave out</Button>
              </li>
            ))}
          </ul>
        </Notice>
      )}

      {preview.devices.length > 0 && (
        <Part title={`Reports · ${plural(catalogue.total, 'command')}${preview.firstImport ? '' : `, ${catalogue.added} new`}`}>
          <ul className="divide-y divide-line border-y border-line text-sm">
            {preview.devices.map((device) => (
              <li key={device.device} className="py-2">
                <div className="flex justify-between gap-4">
                  <span className="min-w-0 break-words" title={device.device}>{shortDeviceName(device.device)}</span>
                  <span className="shrink-0 text-muted">
                    {device.status === 'new' ? 'New' : device.status === 'unchanged' ? 'No changes' : plural(device.changes.length, 'changed action')}
                    {' · '}{plural(device.combos, 'binding')} on {plural(device.boundActions, 'action')}
                  </span>
                </div>
                {device.changes.length > 0 && (
                  <details className="mt-1">
                    <summary className="cursor-pointer text-accent">Show changes</summary>
                    <ul className="mt-2 space-y-2 pl-4">
                      {device.changes.map((change, index) => (
                        <li key={index}>
                          {change.name}: <Alternatives combos={change.before} /> <span aria-label="becomes">→</span> <Alternatives combos={change.after} />
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {device.outdatedProfile && !devices.includes(device.device) && (
                  <p className="mt-1 text-warning">The profile imported earlier no longer matches this report. Add a new profile for this device to keep its axis settings current.</p>
                )}
              </li>
            ))}
          </ul>
        </Part>
      )}

      {profiles.length > 0 && (
        <Part title="Profiles · choose the device each one belongs to">
          <ul className="space-y-4">
            {profiles.map((file) => {
              const mismatches = mismatchesOf(file)
              const id = `pairing-${file.index}`
              return (
                <li key={file.index} className="text-sm">
                  <label htmlFor={id} className="block break-words">{file.name} <span className="text-muted">· {plural(file.entries, 'changed action')}</span></label>
                  <select
                    id={id}
                    value={chosen[file.index]}
                    onChange={(event) => setChosen({ ...chosen, [file.index]: event.target.value })}
                    className="mt-1 h-10 w-full rounded border border-line bg-canvas px-2"
                  >
                    <option value="">Choose a device</option>
                    {file.candidates.map((candidate) => (
                      <option key={candidate.device} value={candidate.device}>
                        {candidate.device}{candidate.stored ? ' (imported earlier)' : ''} · {candidate.mismatches.length ? plural(candidate.mismatches.length, 'mismatch', 'mismatches') : 'matches'}
                      </option>
                    ))}
                    <option value={NEW_DEVICE}>A device without a report</option>
                  </select>
                  {chosen[file.index] === NEW_DEVICE && (
                    <div className="mt-2">
                      <label htmlFor={`${id}-name`}>Device name, exactly as DCS shows it</label>
                      <input id={`${id}-name`} value={newNames[file.index] ?? ''} onChange={(event) => setNewNames({ ...newNames, [file.index]: event.target.value })} className="mt-1 h-10 w-full rounded border border-line bg-canvas px-3" />
                      <p className="mt-1 text-warning">Without its report, bindings you never changed in DCS are unknown. This device will be marked incomplete.</p>
                    </div>
                  )}
                  {mismatches.length > 0 && (
                    <div role="alert" className="mt-2 text-warning">
                      <p>This profile does not match {shortDeviceName(deviceFor(file.index))}. Choose another device or use files exported at the same time.</p>
                      <ul className="mt-1 list-disc pl-5">{mismatches.slice(0, 5).map((text) => <li key={text}>{text}</li>)}</ul>
                      {mismatches.length > 5 && <p>And {mismatches.length - 5} more.</p>}
                    </div>
                  )}
                  {file.unsupported.length > 0 && (
                    <details className="mt-2 text-muted">
                      <summary className="cursor-pointer">{plural(file.unsupported.length, 'setting')} kept but not understood</summary>
                      <ul className="mt-1 list-disc pl-5">{file.unsupported.map((text) => <li key={text}>{text}</li>)}</ul>
                    </details>
                  )}
                </li>
              )
            })}
          </ul>
          {duplicates.length > 0 && <p role="alert" className="mt-2 text-sm text-warning">Two profiles are paired with {shortDeviceName(duplicates[0]!)}.</p>}
        </Part>
      )}

      {!preview.firstImport && preview.newCategories.length > 0 && (
        <Part title="New DCS categories to add">
          {preview.newCategories.map((name) => (
            <label key={name} className="flex items-center gap-2 py-1 text-sm">
              <input
                type="checkbox"
                checked={!declined.includes(name)}
                onChange={(event) => setDeclined(event.target.checked ? declined.filter((item) => item !== name) : [...declined, name])}
              />
              {name}
            </label>
          ))}
        </Part>
      )}

      {(preview.warnings.length > 0 || catalogue.missing.length > 0 || catalogue.renamed.length > 0) && (
        <Notice title="Please check">
          <ul className="list-disc space-y-1 pl-5">
            {preview.warnings.map((text) => <li key={text}>{text}</li>)}
            {catalogue.missing.length > 0 && <li>No longer listed by DCS, but kept: {catalogue.missing.join(', ')}</li>}
            {catalogue.renamed.map(({ before, after }) => <li key={before}>Renamed by DCS: {before} → {after}</li>)}
          </ul>
        </Notice>
      )}
      {preview.retained.length > 0 && (
        <p className="text-sm text-muted">
          Not in this import, so kept from before: {preview.retained.map((item) => `${shortDeviceName(item.device)} (${new Date(item.importedAt).toLocaleDateString()})`).join(', ')}.
        </p>
      )}

      <label className="flex items-start gap-2 rounded border border-line p-3">
        <input type="checkbox" className="mt-1" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
        <span>These files are for <strong>{aircraft.name}</strong>{profiles.length > 0 && ' and each profile is paired with the right device'}.</span>
      </label>
      {problem && (
        <div role="alert" className="text-sm text-warning">
          <p>{problem.message}</p>
          {problem.stale && <Button variant="outline" className="mt-2" onClick={props.onReviewAgain}>Review again</Button>}
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={props.onClose}>Cancel</Button>
        <Button disabled={!ready || !confirmed || saving} onClick={() => void accept()}>{saving ? 'Importing…' : 'Import'}</Button>
      </div>
    </div>
  )
}

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section>
    <h3 className="mb-2 font-semibold">{title}</h3>
    {children}
  </section>
)
