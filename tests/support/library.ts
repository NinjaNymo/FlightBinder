import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

/** Creates a temporary folder with generated content. Tests never use a pilot's files. */
export async function createGeneratedLibrary() {
  const dir = await mkdtemp(path.join(tmpdir(), 'flightbinder-test-'))
  await mkdir(path.join(dir, 'example'))
  await writeFile(path.join(dir, 'example', 'record.json'), '{ "name": "Example Trainer" }\n')
  return { dir, snapshot: () => snapshot(dir), remove: () => rm(dir, { recursive: true }) }
}

async function snapshot(dir: string) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true })
  const files = entries.filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name)).sort()
  return Promise.all(files.map(async (file) => [path.relative(dir, file), await readFile(file, 'utf8')]))
}
