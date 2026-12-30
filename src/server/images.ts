import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, rm } from 'node:fs/promises'
import { RequestProblem } from './problem.ts'
import type { Library } from './storage/library.ts'

const types: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }
export const IMAGE_NAME = /^[0-9a-f-]{36}\.(png|jpg|webp)$/

/** The content decides the type, never the file name. SVG is refused because it can contain scripts. */
function extensionOf(bytes: Buffer): string {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png'
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'jpg'
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'webp'
  throw new RequestProblem(422, 'invalid-image', 'Use a PNG, JPEG or WebP picture.')
}

export type NewImage = { file: string; bytes: Buffer }

/** Checks uploaded pictures and gives each a permanent file name, by temporary identifier. */
export function readUploads(uploads: { id: string; content: string }[]): Map<string, NewImage> {
  return new Map(uploads.map(({ id, content }) => {
    const bytes = Buffer.from(content, 'base64')
    return [id, { file: `${randomUUID()}.${extensionOf(bytes)}`, bytes }]
  }))
}

/** Reads a picture from a record's `images` folder. */
export async function readImage(library: Library, folder: string[], file: string) {
  const path = library.file(...folder, 'images', file)
  if (!IMAGE_NAME.test(file) || !existsSync(path)) throw new RequestProblem(404, 'not-found', 'This picture does not exist.')
  return { type: types[file.split('.')[1]!]!, bytes: await readFile(path) }
}

/** Deletes pictures after the content that used them was saved without them. A leftover is untidy, not a failure. */
export async function removeImages(library: Library, folder: string[], files: Iterable<string>) {
  for (const file of files) if (IMAGE_NAME.test(file)) await rm(library.file(...folder, 'images', file)).catch(() => {})
}
