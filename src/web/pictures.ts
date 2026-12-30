import { useEffect, useRef, useState } from 'react'
import type { Picture, Upload } from '../shared/procedures.ts'
import { readImage } from './lib/files.ts'

export type UrlOf = (picture: Picture) => string
export const savedPictureUrl = (aircraftId: string): UrlOf => ({ file }) => `/api/aircraft/${aircraftId}/images/${file}`

/** Pictures chosen in an editor but not saved yet. */
export function usePictureDrafts(aircraftId: string, newId: () => string) {
  const [drafts, setDrafts] = useState<Record<string, { content: string; url: string }>>({})
  const urls = useRef<string[]>([])
  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), [])
  const saved = savedPictureUrl(aircraftId)
  return {
    urlOf: ((picture) => drafts[picture.id]?.url ?? saved(picture)) as UrlOf,
    async add(file: File): Promise<Picture> {
      const { content, url, width, height } = await readImage(file)
      urls.current.push(url)
      const id = newId()
      setDrafts((current) => ({ ...current, [id]: { content, url } }))
      return { id, width, height, caption: '', annotations: [] }
    },
    uploadsFor: (pictures: Picture[]): Upload[] => pictures.flatMap(({ id }) => (drafts[id] ? [{ id, content: drafts[id].content }] : [])),
  }
}
export type PictureDrafts = ReturnType<typeof usePictureDrafts>
