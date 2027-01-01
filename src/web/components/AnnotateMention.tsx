import { fromArea, intoArea } from '../../cockpit/marks.ts'
import type { Shown } from '../../cockpit/pictures.ts'
import type { Annotation } from '../../shared/procedures.ts'
import { savedPictureUrl } from '../pictures.ts'
import { CropContent, cropOf } from './CloseUp.tsx'
import { AnnotateDialog } from './Pictures.tsx'

type Props = { aircraftId: string; shown: Shown; annotations: Annotation[]; onChange: (annotations: Annotation[]) => void; onClose: () => void }

/** Draws on a saved picture or close-up for one mention. Neither the picture nor its own annotations change. */
export function AnnotateMention({ aircraftId, shown, annotations, onChange, onClose }: Props) {
  const texts = { title: 'Annotate for this mention', description: 'Only this mention shows these annotations. The picture, its own annotations and other mentions stay unchanged.', onClose }
  if ('image' in shown) {
    const { image } = shown
    return <AnnotateDialog {...texts} size={image} shared={image.annotations} annotations={annotations} background={<img src={savedPictureUrl(aircraftId)(image)} alt="" draggable={false} className="size-full" />} onChange={onChange} />
  }
  const { area, size } = cropOf(shown.closeUp)
  const inCloseUp = annotations.map((mark) => intoArea(mark, area))
  return (
    <AnnotateDialog
      {...texts} size={size} annotations={inCloseUp}
      background={<CropContent aircraftId={aircraftId} closeUp={shown.closeUp} alt="" />}
      // Annotations that did not change keep their exact stored position.
      onChange={(next) => onChange(next.map((mark) => annotations[inCloseUp.indexOf(mark)] ?? fromArea(mark, area)))}
    />
  )
}
