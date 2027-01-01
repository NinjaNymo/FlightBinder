import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { z } from '../../src/shared/zod.ts'
import { formatJson, recoverChanges, removeTemporaryFiles, stageChanges, writeFileSafely, writeFilesTogether } from '../../src/server/storage/files.ts'
import { openLibrary, type LibraryFormat } from '../../src/server/storage/library.ts'

const id = '6f1c2f0e-3c1b-4b57-9f0a-0d6c1f7f2a11'
const aircraftFile = `aircraft/${id}/aircraft.json`
let root: string
const at = (file: string) => path.join(root, file)
const text = (file: string) => readFile(at(file), 'utf8')

async function snapshot() {
  const entries = await readdir(root, { recursive: true, withFileTypes: true })
  const files = entries.filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name)).sort()
  return Object.fromEntries(await Promise.all(files.map(async (file) => [path.relative(root, file), await readFile(file, 'utf8')])))
}

beforeEach(async () => void (root = await mkdtemp(path.join(tmpdir(), 'flightbinder-test-'))))
afterEach(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))

test('a save killed at any moment leaves a complete file', async () => {
  const file = at('record.json')
  for (let round = 0; round < 6; round++) {
    const writer = spawn(process.execPath, ['tests/support/interrupted-writer.ts', file], { stdio: ['ignore', 'pipe', 'inherit'] })
    const exited = once(writer, 'exit')
    await once(writer.stdout, 'data')
    await new Promise((resolve) => setTimeout(resolve, 7 * round))
    writer.kill('SIGKILL')
    await exited
    const saved = JSON.parse(await readFile(file, 'utf8'))
    expect(saved.end).toBe(saved.count)
  }
  await removeTemporaryFiles(root)
  expect(await readdir(root)).toEqual(['record.json'])
}, 20_000)

test('a failed save keeps the previous file and leaves nothing behind', async () => {
  await mkdir(at('blocked'))
  await writeFile(at('blocked/keep.txt'), 'keep')
  await expect(writeFileSafely(at('blocked'), 'new')).rejects.toThrow()
  expect(await snapshot()).toEqual({ [path.join('blocked', 'keep.txt')]: 'keep' })
})

test('cleanup only removes its own temporary files', async () => {
  await writeFile(at('.gitignore'), 'x')
  await writeFile(at('notes.tmp'), 'x')
  await writeFile(at(`.record.json.${id}.tmp`), 'x')
  await removeTemporaryFiles(root)
  expect((await readdir(root)).sort()).toEqual(['.gitignore', 'notes.tmp'])
})

const changes = [{ path: 'a.json', content: 'new a' }, { path: 'folder/b.json', content: 'new b' }]

test('replaces several files together', async () => {
  await writeFilesTogether(root, changes)
  expect(await snapshot()).toEqual({ 'a.json': 'new a', [path.join('folder', 'b.json')]: 'new b' })
})

test('discards a set interrupted before it was committed', async () => {
  await writeFile(at('a.json'), 'old a')
  await stageChanges(root, changes)
  await rm(at('.flightbinder/commit/journal.json'))
  await recoverChanges(root)
  expect(await snapshot()).toEqual({ 'a.json': 'old a' })
})

test('finishes a set interrupted halfway through', async () => {
  await writeFile(at('a.json'), 'old a')
  await stageChanges(root, changes)
  await rename(at('.flightbinder/commit/0'), at('a.json'))
  await recoverChanges(root)
  expect(await snapshot()).toEqual({ 'a.json': 'new a', [path.join('folder', 'b.json')]: 'new b' })
})

test('finishes a removal that was interrupted', async () => {
  await mkdir(at('.flightbinder/removed-example'), { recursive: true })
  await writeFile(at('.flightbinder/removed-example/a.json'), 'x')
  await recoverChanges(root)
  expect(await readdir(root)).toEqual([])
})

test('stores binary content unchanged', async () => {
  const content = new Uint8Array([0, 255, 13, 10])
  await writeFilesTogether(root, [{ path: 'photo.bin', content }])
  expect(new Uint8Array(await readFile(at('photo.bin')))).toEqual(content)
})

test('refuses to write outside the content folder', async () => {
  await expect(writeFilesTogether(root, [{ path: '../outside.json', content: 'x' }])).rejects.toThrow('outside')
  expect(existsSync(at('../outside.json'))).toBe(false)
})

async function createVersionOne() {
  await writeFile(at('library.json'), formatJson({ schemaVersion: 1 }))
  await mkdir(at(`aircraft/${id}`), { recursive: true })
  await writeFile(at(aircraftFile), formatJson({ schemaVersion: 1, id, name: 'Example Trainer' }))
  await writeFile(at(`aircraft/${id}/photo.bin`), 'not JSON')
}

const versionTwo = (migrate: LibraryFormat['migrations'][number]['migrate']): LibraryFormat => ({
  version: 2,
  migrations: [{ from: 1, migrate }],
  validate: (file, content) => {
    if (file === aircraftFile) z.object({ schemaVersion: z.literal(2), title: z.string() }).parse(content)
  },
})

test('creates an empty library once', async () => {
  await openLibrary(root)
  const first = await snapshot()
  expect(first).toEqual({ 'library.json': '{\n  "schemaVersion": 7\n}\n' })
  await openLibrary(root)
  expect(await snapshot()).toEqual(first)
})

test('upgrades every file and leaves other content alone', async () => {
  await createVersionOne()
  await openLibrary(root, versionTwo((files) => {
    const aircraft = files.get(aircraftFile)!
    aircraft.title = aircraft.name
    delete aircraft.name
  }))
  expect(JSON.parse(await text('library.json'))).toEqual({ schemaVersion: 2 })
  expect(JSON.parse(await text(aircraftFile))).toEqual({ schemaVersion: 2, id, title: 'Example Trainer' })
  expect(await text(`aircraft/${id}/photo.bin`)).toBe('not JSON')
  expect(existsSync(at('.flightbinder/commit'))).toBe(false)
})

test('upgrades format 1 content, including hardware, and changes only the version', async () => {
  await createVersionOne()
  const device = {
    schemaVersion: 1, id, name: 'Example Stick', dcsDevice: 'Example Stick', controls: [{ id, name: 'Trigger', inputs: [{ id, name: '', combo: { key: 'JOY_BTN1' } }] }],
    views: [{ id, name: 'Front', width: 300, height: 200, image: `${id}.png`, markers: [{ id, control: id, x: 0.1, y: 0.2, width: 0.1, height: 0.1 }] }],
  }
  await mkdir(at(`hardware/${id}/images`), { recursive: true })
  await writeFile(at(`hardware/${id}/device.json`), formatJson(device))
  await writeFile(at(`hardware/${id}/images/${id}.png`), 'picture')
  const before = await snapshot()
  await openLibrary(root)
  const upgraded = Object.fromEntries(Object.entries(before).map(([file, content]) => [file, String(content).replace('"schemaVersion": 1', '"schemaVersion": 7')]))
  expect(await snapshot()).toEqual(upgraded)
})

test('upgrades format 2 procedures and cockpit entries without their sources and notes', async () => {
  await createVersionOne()
  const image = { id, file: `${id}.png`, width: 30, height: 20, caption: 'credit', annotations: [] }
  const details = [{ paragraph: [{ text: 'Why' }] }]
  const step = { id, type: 'instruction', learningOnly: false, instruction: [{ text: 'notes' }] }
  const record = { schemaVersion: 2, id, name: 'Example' }
  const cockpit = { kind: 'control', location: '', description: 'Example' }
  const cited = { source: id, place: 'p. 1' }
  const old: Record<string, object> = {
    'library.json': { schemaVersion: 2 },
    [aircraftFile]: record,
    [`aircraft/${id}/procedures/${id}.json`]: { ...record, sections: [{ id, name: '', steps: [{ ...step, explanation: details, notes: 'Mine', images: [{ ...image, credit: cited }], citations: [cited] }] }] },
    [`aircraft/${id}/cockpit/${id}.json`]: { ...record, ...cockpit, images: [{ ...image, personal: true }], citations: [cited], actions: [] },
    [`aircraft/${id}/action-images.json`]: { schemaVersion: 2, actions: [{ action: 'a', images: [{ ...image, credit: cited }] }] },
  }
  for (const [file, content] of Object.entries(old)) {
    await mkdir(path.dirname(at(file)), { recursive: true })
    await writeFile(at(file), formatJson(content))
  }
  await openLibrary(root)
  const read = async (file: string) => JSON.parse(await text(`aircraft/${id}/${file}`))
  const now = { ...record, schemaVersion: 7 }
  expect(await read(`procedures/${id}.json`)).toEqual({ ...now, sections: [{ id, name: '', steps: [{ ...step, details, images: [image] }] }] })
  expect(await read(`cockpit/${id}.json`)).toEqual({ ...now, ...cockpit, images: [image], actions: [], states: [] })
  expect(await read('action-images.json')).toEqual({ schemaVersion: 7, actions: [{ action: 'a', images: [image] }] })
})

test.each([3, 4])('upgrades format %i descriptions line by line and changes no other content', async (schemaVersion) => {
  await createVersionOne()
  const region = { id, entry: id, shape: 'circle', x: 0.1, y: 0.1, width: 0.2, height: 0.2 }
  const image = { id, file: `${id}.png`, width: 30, height: 20, caption: '', annotations: [{ type: 'arrow', x1: 0, y1: 0, x2: 1, y2: 1, color: '#ffd84d' }] }
  const states = [{ id, name: 'ON', description: 'One\nTwo', images: [], picture: { region: id } }]
  const reference = { kind: 'cockpit', id, label: 'Example', state: 'ON', stateId: id, region: id }
  const actions = [
    { id: 'a', alias: 'Mine', description: 'First @line\r\n\n  Indented  text\nLast' },
    { id: 'b', alias: 'Only an alias' },
    { id: 'c', description: 'x'.repeat(5000) },
  ]
  const old: Record<string, object> = {
    'library.json': { schemaVersion },
    [aircraftFile]: { schemaVersion, id, name: 'Example Trainer' },
    [`aircraft/${id}/actions.json`]: { schemaVersion, actions },
    ...(schemaVersion === 4 && {
      [`aircraft/${id}/cockpit/${id}.json`]: { schemaVersion, id, name: 'Example', kind: 'control', location: '', description: 'One\nTwo', images: [image], actions: ['a'], states, picture: { image: id } },
      [`aircraft/${id}/cockpit-views.json`]: { schemaVersion, views: [{ id, name: 'Front', image: `${id}.png`, width: 300, height: 200, regions: [region] }] },
      [`aircraft/${id}/procedures/${id}.json`]: { schemaVersion, id, name: 'Example', sections: [{ id, name: '', steps: [{ id, type: 'instruction', learningOnly: false, instruction: [{ reference }], details: [], images: [] }] }] },
    }),
  }
  for (const [file, content] of Object.entries(old)) {
    await mkdir(path.dirname(at(file)), { recursive: true })
    await writeFile(at(file), formatJson(content))
  }
  await openLibrary(root)
  for (const [file, content] of Object.entries(old)) {
    if (!file.endsWith('/actions.json')) expect(JSON.parse(await text(file))).toEqual({ ...content, schemaVersion: 7 })
  }
  expect(JSON.parse(await text(`aircraft/${id}/actions.json`))).toEqual({
    schemaVersion: 7,
    actions: [
      { id: 'a', alias: 'Mine', description: [{ paragraph: [{ text: 'First @line' }] }, { paragraph: [] }, { paragraph: [{ text: '  Indented  text' }] }, { paragraph: [{ text: 'Last' }] }] },
      { id: 'b', alias: 'Only an alias' },
      { id: 'c', description: [{ paragraph: [{ text: 'x'.repeat(5000) }] }] },
    ],
  })
  const upgraded = await snapshot()
  await openLibrary(root)
  expect(await snapshot()).toEqual(upgraded)
})

test.each([5, 6])('upgrades format %i by changing only the version, so views and mentions stay as they were', async (schemaVersion) => {
  await createVersionOne()
  const annotations = [{ type: 'arrow', x1: 0.1, y1: 0.1, x2: 0.2, y2: 0.2, color: '#ffd84d' }]
  const marks = { target: { region: id, file: `${id}.png` }, annotations }
  const line = [{ text: 'See ' }, { reference: { kind: 'cockpit', id, label: 'Example', region: id, marks } }]
  const image = { id, file: `${id}.png`, width: 30, height: 20, caption: '', annotations }
  const states = [{ id, name: 'ON', description: '', images: [image] }]
  const region = { id, entry: id, shape: 'circle', x: 0.1, y: 0.1, width: 0.2, height: 0.2 }
  const inside = { id, name: 'Inside', entry: id, image: `${id}.png`, crop: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 }, width: 150, height: 100, regions: [] }
  const old: Record<string, object> = {
    'library.json': {},
    [aircraftFile]: { id, name: 'Example Trainer' },
    [`aircraft/${id}/actions.json`]: { actions: [{ id: 'a', description: [{ paragraph: line }] }] },
    [`aircraft/${id}/cockpit/${id}.json`]: { id, name: 'Example', kind: 'instrument', location: '', description: '', images: [], actions: ['a'], states },
    [`aircraft/${id}/cockpit-views.json`]: { views: [{ id, name: 'Front', image: `${id}.png`, width: 300, height: 200, regions: [region] }, ...(schemaVersion === 6 ? [inside] : [])] },
    [`aircraft/${id}/procedures/${id}.json`]: { id, name: 'Example', sections: [{ id, name: '', steps: [{ id, type: 'instruction', learningOnly: false, instruction: line, details: [], images: [] }] }] },
  }
  for (const [file, content] of Object.entries(old)) {
    await mkdir(path.dirname(at(file)), { recursive: true })
    await writeFile(at(file), formatJson({ schemaVersion, ...content }))
  }
  const before = await snapshot()
  await openLibrary(root)
  const upgraded = Object.fromEntries(Object.entries(before).map(([file, content]) => [file, String(content).replace(`"schemaVersion": ${schemaVersion}`, '"schemaVersion": 7')]))
  expect(await snapshot()).toEqual(upgraded)
  await openLibrary(root)
  expect(await snapshot()).toEqual(upgraded)
})

test('upgrades format 3 by adding an empty list of states and changing nothing else', async () => {
  await createVersionOne()
  const image = { id, file: `${id}.png`, width: 30, height: 20, caption: 'Where', state: 'ON', annotations: [] }
  const record = { schemaVersion: 3, id, name: 'Example' }
  const reference = { kind: 'cockpit', id, label: 'Example', state: '24 V', image: id }
  const old: Record<string, object> = {
    'library.json': { schemaVersion: 3 },
    [aircraftFile]: record,
    [`aircraft/${id}/procedures/${id}.json`]: { ...record, sections: [{ id, name: '', steps: [{ id, type: 'instruction', learningOnly: false, instruction: [{ reference }], details: [], images: [] }] }] },
    [`aircraft/${id}/cockpit/${id}.json`]: { ...record, kind: 'control', location: '', description: 'Text', images: [image], actions: ['a'] },
    [`aircraft/${id}/action-images.json`]: { schemaVersion: 3, actions: [{ action: 'a', images: [image] }] },
  }
  for (const [file, content] of Object.entries(old)) {
    await mkdir(path.dirname(at(file)), { recursive: true })
    await writeFile(at(file), formatJson(content))
  }
  await openLibrary(root)
  for (const [file, content] of Object.entries(old)) {
    expect(JSON.parse(await text(file))).toEqual({ ...content, schemaVersion: 7, ...(file.includes('/cockpit/') && { states: [] }) })
  }
  const upgraded = await snapshot()
  await openLibrary(root)
  expect(await snapshot()).toEqual(upgraded)
})

test.each<[string, LibraryFormat]>([
  ['throws', versionTwo(() => { throw new Error('example failure') })],
  ['produces invalid content', versionTwo(() => {})],
  ['is missing', { ...versionTwo(() => {}), migrations: [] }],
])('changes nothing when an upgrade %s', async (_name, format) => {
  await createVersionOne()
  const before = await snapshot()
  await expect(openLibrary(root, format)).rejects.toThrow('Nothing was changed')
  expect(await snapshot()).toEqual(before)
})

test('refuses content from a newer version without changing it', async () => {
  await createVersionOne()
  await writeFile(at('library.json'), formatJson({ schemaVersion: 9 }))
  const before = await snapshot()
  await expect(openLibrary(root)).rejects.toThrow('Install a newer FlightBinder version')
  expect(await snapshot()).toEqual(before)
})

test('refuses a library whose marker is missing or damaged', async () => {
  await createVersionOne()
  await writeFile(at('library.json'), '{ "schema')
  await expect(openLibrary(root)).rejects.toThrow('library.json could not be read')
  await rm(at('library.json'))
  await expect(openLibrary(root)).rejects.toThrow('library.json is missing')
})
