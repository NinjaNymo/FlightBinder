import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, open, readdir, readFile, rename, rm } from 'node:fs/promises'
import path from 'node:path'

/** Holds files that are never content: staged changes and their journal. */
const WORK_DIR = '.flightbinder'
const TEMPORARY = /^\..+\.[0-9a-f-]{36}\.tmp$/

export type FileChange = { path: string; content: string | Uint8Array }

/** One format for all stored JSON, so an edit gives a focused Git diff. */
export const formatJson = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

async function writeFlushed(file: string, content: string | Uint8Array) {
  const handle = await open(file, 'wx')
  try {
    await handle.writeFile(content)
    await handle.sync()
  } finally {
    await handle.close()
  }
}

/** Makes renames in a folder durable. Not every platform or file system supports it. */
async function flushFolder(dir: string) {
  if (process.platform === 'win32') return
  const handle = await open(dir, 'r')
  try {
    await handle.sync()
  } catch (error) {
    if (!['EINVAL', 'ENOTSUP', 'ENOSYS'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
  } finally {
    await handle.close()
  }
}

/** Replaces one file. An interruption leaves either the old or the new version, complete. */
export async function writeFileSafely(file: string, content: string) {
  const dir = path.dirname(file)
  const temporary = path.join(dir, `.${path.basename(file)}.${randomUUID()}.tmp`)
  await mkdir(dir, { recursive: true })
  try {
    await writeFlushed(temporary, content)
    await rename(temporary, file)
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {})
    throw error
  }
  await flushFolder(dir)
}

const commitDir = (root: string) => path.join(root, WORK_DIR, 'commit')
const journalFile = (root: string) => path.join(commitDir(root), 'journal.json')

/**
 * Replaces several files as one change. Everything is staged first. Writing the
 * journal is the commit point: before it nothing has changed, and after it
 * `recoverChanges` finishes the work even if the process stops.
 */
export async function writeFilesTogether(root: string, changes: FileChange[]) {
  try {
    await stageChanges(root, changes)
  } catch (error) {
    if (!hasUnfinishedChanges(root)) await rm(commitDir(root), { recursive: true, force: true }).catch(() => {})
    throw error
  }
  await applyStagedChanges(root)
}

/** True if a committed set of changes could not be completed. */
export const hasUnfinishedChanges = (root: string) => existsSync(journalFile(root))

export async function stageChanges(root: string, changes: FileChange[]) {
  for (const change of changes) resolveInside(root, change.path)
  await rm(commitDir(root), { recursive: true, force: true })
  await mkdir(commitDir(root), { recursive: true })
  for (const [index, change] of changes.entries()) {
    await writeFlushed(path.join(commitDir(root), String(index)), change.content)
  }
  await writeFileSafely(journalFile(root), formatJson(changes.map((change) => change.path)))
}

async function applyStagedChanges(root: string) {
  const targets = JSON.parse(await readFile(journalFile(root), 'utf8')) as string[]
  for (const [index, relative] of targets.entries()) {
    const staged = path.join(commitDir(root), String(index))
    const target = resolveInside(root, relative)
    // A missing staged file was already moved before an interruption.
    if (!existsSync(staged)) {
      if (!existsSync(target)) throw new Error(`${relative} is missing from an interrupted change.`)
      continue
    }
    await mkdir(path.dirname(target), { recursive: true })
    await rename(staged, target)
    await flushFolder(path.dirname(target))
  }
  await rm(journalFile(root))
  await rm(commitDir(root), { recursive: true, force: true })
}

/**
 * Removes a folder in one step by moving it out of the content first. If the
 * process stops before the deletion finishes, `recoverChanges` completes it.
 */
export async function removeFolderSafely(root: string, relative: string) {
  const folder = resolveInside(root, relative)
  const removed = path.join(root, WORK_DIR, `removed-${randomUUID()}`)
  await mkdir(path.dirname(removed), { recursive: true })
  await rename(folder, removed)
  await flushFolder(path.dirname(folder))
  // The content is already gone from the library, so leftovers are not a failure.
  await rm(removed, { recursive: true, force: true }).catch(() => {})
}

/** Run at startup: finishes a committed change, then discards all temporary work. */
export async function recoverChanges(root: string) {
  if (existsSync(journalFile(root))) await applyStagedChanges(root)
  await rm(path.join(root, WORK_DIR), { recursive: true, force: true })
}

/** Run at startup: removes temporary files left by interrupted saves, and nothing else. */
export async function removeTemporaryFiles(dir: string, options = { recursive: false }) {
  for (const entry of await readdir(dir, { withFileTypes: true, ...options })) {
    if (entry.isFile() && TEMPORARY.test(entry.name)) await rm(path.join(entry.parentPath, entry.name))
  }
}

function resolveInside(root: string, relative: string): string {
  const resolved = path.resolve(root, relative)
  if (!resolved.startsWith(path.resolve(root) + path.sep)) throw new Error(`${relative} is outside the content folder.`)
  return resolved
}
