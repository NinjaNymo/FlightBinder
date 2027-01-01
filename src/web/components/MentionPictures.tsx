import { useState } from 'react'
import { marksMessages, marksOn, marksProblem } from '../../cockpit/marks.ts'
import { expectedState, lostParts, mentionPicture, resolveReference } from '../../procedures/document.ts'
import type { Content, Line, Reference } from '../../shared/procedures.ts'
import { savedPictureUrl } from '../pictures.ts'
import { CloseUpPicture } from './CloseUp.tsx'
import { PictureList } from './Pictures.tsx'

type Shared = { aircraftId: string; content: Content }

/** The pictures of the mentions in one line that ask for it. They follow the line, so its sentence stays in one piece. */
export function MentionPictures({ line, ...rest }: { line: Line } & Shared) {
  const references = line.flatMap((item) => ('reference' in item && item.reference.kind === 'cockpit' && item.reference.showPicture ? [item.reference] : []))
  if (!references.length) return null
  return <div className="my-2 flex flex-wrap gap-4 whitespace-normal">{references.map((reference, index) => <MentionPicture key={index} reference={reference} {...rest} />)}</div>
}

function MentionPicture({ reference, aircraftId, content }: { reference: Reference } & Shared) {
  const [failed, setFailed] = useState<string>()
  const target = resolveReference(reference, [], content)
  const shown = mentionPicture(reference, target)
  const file = shown && ('image' in shown ? shown.image.file : shown.closeUp.view.image)
  const name = target?.name ?? reference.label
  const state = expectedState(reference, target)
  const problem = marksProblem(reference, target)
  const missing = !target ? 'This item is no longer available.'
    : lostParts(reference, target).picture ? 'The picture chosen for this mention was removed.'
    : !shown && !target.closeUps ? 'The virtual cockpit could not be read.'
    : !shown ? 'There is no picture to show.'
    : file && file === failed ? 'The picture could not be loaded.'
    : undefined
  return (
    // An image reports a failure only to itself, so it is caught on the way down.
    <div role="group" aria-label={`Picture of ${name}`} onErrorCapture={() => setFailed(file)} className="w-72 max-w-full text-sm">
      <div className="mb-1 font-medium break-words">{name}{state && ` → ${state}`}</div>
      {missing || !shown ? <div className="text-warning">{missing}</div>
        : 'image' in shown ? <PictureList pictures={[shown.image]} urlOf={savedPictureUrl(aircraftId)} marksOf={(picture) => marksOn({ image: picture }, reference.marks)} />
        : <CloseUpPicture aircraftId={aircraftId} name={name} closeUp={shown.closeUp} marks={marksOn(shown, reference.marks)} />}
      {!missing && problem && <div className="mt-1 text-warning">{marksMessages[problem]}</div>}
    </div>
  )
}
