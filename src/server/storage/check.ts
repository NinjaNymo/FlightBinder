import { randomUUID } from 'node:crypto'
import { open, readFile, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import type { StorageStatus } from '../../shared/status.ts'

/**
 * Checks that the mapped folder supports everything a safe save needs.
 * It only touches its own uniquely named files and never creates the folder:
 * a missing folder means the mapping is missing, and creating one would hide
 * that by saving into temporary container storage.
 */
export async function checkStorage(dir: string): Promise<StorageStatus> {
  const probe = path.join(dir, `.flightbinder-check-${randomUUID()}`)
  const renamed = `${probe}-renamed`
  let step = 'open the folder'
  try {
    if (!(await stat(dir)).isDirectory()) {
      return { ok: false, path: dir, problem: 'This path is a file. Map a folder instead.' }
    }

    step = 'create and write a file'
    const file = await open(probe, 'wx')
    try {
      await file.writeFile('FlightBinder storage check')
      await file.sync()
    } finally {
      await file.close()
    }

    step = 'rename a file'
    await rename(probe, renamed)
    step = 'read a file'
    if ((await readFile(renamed, 'utf8')) !== 'FlightBinder storage check') {
      throw new Error('the content read back was different')
    }
    step = 'remove a file'
    await rm(renamed)
    return { ok: true, path: dir }
  } catch (error) {
    await Promise.allSettled([rm(probe, { force: true }), rm(renamed, { force: true })])
    return { ok: false, path: dir, problem: describe(step, error) }
  }
}

function describe(step: string, error: unknown): string {
  const { code, message } = error as NodeJS.ErrnoException
  if (code === 'ENOENT') return 'The folder does not exist. Check that a host folder is mapped to this path.'
  const reason =
    code === 'EROFS'
      ? 'The folder is mapped as read-only. Change the mapping to read/write.'
      : code === 'EACCES' || code === 'EPERM'
        ? `Permission denied. ${identity()} needs read and write access to this folder.`
        : code === 'ENOSPC'
          ? 'The disk is full.'
          : message
  return `Could not ${step}. ${reason}`
}

function identity(): string {
  return process.getuid && process.getgid
    ? `User ID ${process.getuid()} and group ID ${process.getgid()}`
    : 'The account running FlightBinder'
}
