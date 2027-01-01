import { useRef, useState } from 'react'
import { marksMessages, marksOn, marksProblem } from '../../cockpit/marks.ts'
import { expectedState, lostParts, mentionPicture, resolveReference, showsPicture } from '../../procedures/document.ts'
import type { Content, Line, Reference } from '../../shared/procedures.ts'
import { savedPictureUrl } from '../pictures.ts'
import { CloseUpPicture } from './CloseUp.tsx'
import { PictureList } from './Pictures.tsx'

type Shared = { aircraftId: string; content: Pick<Content, 'cockpit' | 'actionImages' | 'cockpitViews'> }

/** The pictures of the mentions in one line that ask for it. They follow the line, so its sentence stays in one piece. */
export function MentionPictures({ line, ...rest }: { line: Line } & Shared) {
  const references = line.flatMap((item) => ('reference' in item && showsPicture(item.reference) ? [item.reference] : []))
  if (!references.length) return null
  return <div className="my-2 flex flex-wrap gap-4 whitespace-normal">{references.map((reference, index) => <MentionPicture key={index} reference={reference} {...rest} />)}</div>
}

/** Only the picture, because the text above already names the item. A warning says which item it is about. */
function MentionPicture({ reference, aircraftId, content }: { reference: Reference } & Shared) {
  const [failed, setFailed] = useState<string>()
  const opener = useRef<Element>(null)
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
  // After the enlarged picture closes, the pilot continues where they were, such as in the text they are writing.
  const onClosed = () => void setTimeout(() => opener.current instanceof HTMLElement && opener.current.focus({ preventScroll: true }))
  return (
    <div
      role="group" aria-label={`Picture of ${name}${state ? `, ${state}` : ''}`} className="w-72 max-w-full text-sm"
      // An image reports a failure only to itself, so it is caught on the way down.
      onErrorCapture={() => setFailed(file)}
      // Clicks inside the enlarged picture arrive here too, although it lies elsewhere on the page.
      onClickCapture={(event) => { if (event.currentTarget.contains(event.target as Node)) opener.current = document.activeElement }}
    >
      {missing || !shown ? <div className="break-words text-warning">{name}: {missing}</div>
        : 'image' in shown ? <PictureList plain pictures={[shown.image]} urlOf={savedPictureUrl(aircraftId)} marksOf={(picture) => marksOn({ image: picture }, reference.marks)} onClosed={onClosed} />
        : <CloseUpPicture plain aircraftId={aircraftId} name={name} closeUp={shown.closeUp} marks={marksOn(shown, reference.marks)} onClosed={onClosed} />}
      {!missing && problem && <div className="mt-1 break-words text-warning">{name}: {marksMessages[problem]}</div>}
    </div>
  )
}
