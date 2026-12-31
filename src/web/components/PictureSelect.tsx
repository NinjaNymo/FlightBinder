import { findPicture, type CloseUp, type PictureChoice } from '../../cockpit/pictures.ts'
import type { Picture } from '../../shared/procedures.ts'

type Props = {
  label: string
  value?: PictureChoice
  groups: { title: string; pictures: Picture[] }[]
  /** Absent if the virtual cockpit could not be read. */
  closeUps?: CloseUp[]
  /** What choosing nothing means. */
  none: string
  onChange: (choice?: PictureChoice) => void
}

/** Chooses one of the existing pictures or a close-up from the virtual cockpit. */
export function PictureSelect({ label, value, groups, closeUps, none, onChange }: Props) {
  const current = !value ? '' : 'image' in value ? `image ${value.image}` : `region ${value.region}`
  const lost = value && !findPicture(value, groups.flatMap(({ pictures }) => pictures), closeUps ?? [])
  const unreadable = value && 'region' in value && !closeUps
  return (
    <label className="flex items-center gap-2 text-sm">{label}
      <select
        value={current}
        onChange={(event) => {
          const [kind, id] = event.target.value.split(' ')
          onChange(!id ? undefined : kind === 'image' ? { image: id } : { region: id })
        }}
        className="h-8 max-w-64 min-w-0 rounded border border-line bg-canvas px-2 font-normal"
      >
        <option value="">{none}</option>
        {lost && <option value={current}>{unreadable ? 'Close-up that cannot be read' : 'Removed picture'}</option>}
        {groups.map(({ title, pictures }, index) => pictures.length > 0 && (
          <optgroup key={index} label={title}>
            {pictures.map((picture, position) => <option key={picture.id} value={`image ${picture.id}`}>{picture.state || picture.caption || `Picture ${position + 1}`}</option>)}
          </optgroup>
        ))}
        {!!closeUps?.length && (
          <optgroup label="Close-ups from the virtual cockpit">
            {closeUps.map(({ view, region }, index) => {
              const before = closeUps.slice(0, index).filter((other) => other.view.id === view.id).length
              return <option key={region.id} value={`region ${region.id}`}>{view.name}{before > 0 && ` (${before + 1})`}</option>
            })}
          </optgroup>
        )}
      </select>
    </label>
  )
}
