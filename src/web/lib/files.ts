/** Reads a chosen file as base64 for a JSON request. */
export const readFile = (file: File) =>
  new Promise<{ name: string; content: string }>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve({ name: file.name, content: String(reader.result).split(',')[1] ?? '' })
    reader.onerror = () => reject(new Error(`${file.name} could not be read.`))
    reader.readAsDataURL(file)
  })

export const MAX_IMAGE_BYTES = 15 * 1024 * 1024

export async function readImage(file: File) {
  if (file.size > MAX_IMAGE_BYTES) throw new Error('This picture is larger than 15 MB. Use a smaller one.')
  const { content } = await readFile(file)
  const url = URL.createObjectURL(file)
  const image = new Image()
  image.src = url
  try {
    await image.decode()
  } catch {
    URL.revokeObjectURL(url)
    throw new Error('This picture could not be opened. Use a PNG, JPEG or WebP file.')
  }
  return { content, url, width: image.naturalWidth, height: image.naturalHeight }
}
