import type { CockpitView, Region } from '../shared/cockpit-views.ts'
import type { CockpitEntry, Picture, Reference } from '../shared/procedures.ts'

export type State = CockpitEntry['states'][number]
export type PictureChoice = NonNullable<CockpitEntry['picture']>
/** A region of a view, shown enlarged. It is drawn from the view's picture and never stored. */
export type CloseUp = { view: CockpitView; region: Region }
export type Shown = { image: Picture } | { closeUp: CloseUp }

export const closeUpsOf = (entry: string, views: CockpitView[]): CloseUp[] =>
  views.flatMap((view) => view.regions.flatMap((region) => (region.entry === entry ? [{ view, region }] : [])))

/** The pictures of an entry and of all its states. */
export const allPictures = ({ images, states }: Pick<CockpitEntry, 'images' | 'states'>): Picture[] => [...images, ...states.flatMap((state) => state.images)]

/** The chosen picture, or undefined if it is no longer there. */
export function findPicture(choice: PictureChoice | undefined, pictures: Picture[], closeUps: CloseUp[]): Shown | undefined {
  if (!choice) return undefined
  if ('image' in choice) {
    const image = pictures.find(({ id }) => id === choice.image)
    return image && { image }
  }
  const closeUp = closeUps.find(({ region }) => region.id === choice.region)
  return closeUp && { closeUp }
}

export const chosenPicture = ({ image, region }: Pick<Reference, 'image' | 'region'>): PictureChoice | undefined =>
  image ? { image } : region ? { region } : undefined

const sameText = (a: string | undefined, b: string) => a?.trim().toLowerCase() === b.trim().toLowerCase()

/** The named state a mention asks for. Free text counts if it is exactly the name of a state. */
export const stateOf = (states: State[], { state, stateId }: Pick<Reference, 'state' | 'stateId'>): State | undefined =>
  states.find(({ id, name }) => (stateId ? id === stateId : sameText(state, name)))

/**
 * The picture to show first: the one chosen for a step, then the state's, then the entry's, then a close-up.
 * A named state never falls back to a picture that shows another state. It may then have no picture.
 */
export function firstPicture(entry: Pick<CockpitEntry, 'images' | 'states' | 'picture'>, closeUps: CloseUp[], state?: State, chosen?: PictureChoice): Shown | undefined {
  const pictures = allPictures(entry)
  const image = (picture?: Picture): Shown | undefined => picture && { image: picture }
  const own = state && (findPicture(state.picture, pictures, closeUps) ?? image(state.images[0] ?? entry.images.find((picture) => sameText(picture.state, state.name))))
  // Pictures of the entry itself that do not say which state they show suit every state.
  const general = state ? entry.images.filter((picture) => !picture.state?.trim()) : entry.images
  return findPicture(chosen, pictures, closeUps)
    ?? own
    ?? findPicture(entry.picture, state ? general : pictures, closeUps)
    ?? image(general[0])
    ?? (closeUps[0] && { closeUp: closeUps[0] })
}

/** Clears default pictures that were removed from the entry. Removed regions stay visible as removed. */
export function clearLostDefaults(entry: CockpitEntry): CockpitEntry {
  const keep = (choice: PictureChoice | undefined, pictures: Picture[]) =>
    choice && 'image' in choice && !pictures.some(({ id }) => id === choice.image) ? undefined : choice
  return {
    ...entry,
    states: entry.states.map((state) => ({ ...state, picture: keep(state.picture, [...state.images, ...entry.images]) })),
    picture: keep(entry.picture, allPictures(entry)),
  }
}

/** The part of a view to show for a region: the region with some surroundings, inside the picture. */
export function closeUpArea({ x, y, width, height }: Pick<Region, 'x' | 'y' | 'width' | 'height'>, picture: Pick<CockpitView, 'width' | 'height'>) {
  const margin = Math.max(width * picture.width, height * picture.height) * 0.35
  const left = Math.max(0, x - margin / picture.width)
  const top = Math.max(0, y - margin / picture.height)
  return {
    x: left,
    y: top,
    width: Math.min(1, x + width + margin / picture.width) - left,
    height: Math.min(1, y + height + margin / picture.height) - top,
  }
}
