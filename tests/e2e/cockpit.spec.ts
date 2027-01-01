import type { Page } from '@playwright/test'
import { emptyStep } from '../../src/procedures/document.ts'
import { png } from '../support/images.ts'
import { addAircraft, expect, test } from './app.ts'
import { openWithBindings, send } from './content.ts'

const picture = (name: string, color: [number, number, number]) => ({ name, mimeType: 'image/png', buffer: png(800, 450, color) })
const search = (page: Page) => page.getByRole('combobox', { name: 'Search actions and cockpit items' })
const details = (page: Page) => page.getByRole('complementary', { name: 'Cockpit details' })

async function draw(page: Page, from: [number, number], to: [number, number]) {
  const box = (await page.getByTestId('cockpit-canvas').boundingBox())!
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1])
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 4 })
  await page.mouse.up()
}

test('builds a virtual cockpit, opens details from it and finds an entry in several views', async ({ page, app }, info) => {
  await page.goto(app.url)
  await addAircraft(page, 'Example Trainer')
  const [aircraft] = (await (await fetch(`${app.url}/api/aircraft`)).json()).aircraft
  await send(app.url, `/api/aircraft/${aircraft.id}/cockpit`, { entry: { name: 'Panel switch', kind: 'control', location: 'Left', description: 'Example notes', images: [], actions: [] }, uploads: [] })
  await page.getByRole('link', { name: 'Cockpit Reference' }).click()
  await expect(page.getByRole('button', { name: 'Reference list' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Virtual cockpit' }).click()
  await page.getByLabel('Add cockpit pictures').setInputFiles([picture('a.png', [90, 100, 110]), picture('b.png', [60, 70, 80])])

  // The second view is open. Mark the existing entry there.
  await expect(page.getByRole('button', { name: 'View 2', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel('View name').fill('Side')
  await draw(page, [0.2, 0.2], [0.4, 0.4])
  await search(page).fill('panel')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Region Panel switch' })).toBeVisible()

  // Mark it in the first view too, and create a new entry from a circle.
  await page.getByRole('button', { name: 'View 1', exact: true }).click()
  await draw(page, [0.1, 0.1], [0.3, 0.3])
  await search(page).fill('panel')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Circle' }).click()
  await draw(page, [0.6, 0.3], [0.7, 0.4])
  await search(page).fill('Voltmeter')
  await page.getByRole('option', { name: 'Create “Voltmeter”' }).click()
  const create = page.getByRole('dialog', { name: 'New cockpit entry' })
  await expect(create).toContainText('even if you cancel editing the cockpit')
  await expect(create.getByRole('button', { name: 'Delete entry' })).toHaveCount(0)
  await create.getByRole('button', { name: 'Save entry' }).click()
  await expect(page.getByRole('button', { name: 'Region Voltmeter' })).toBeVisible()
  await page.screenshot({ path: info.outputPath('editor.png') })

  // Leaving asks first.
  await page.getByRole('link', { name: 'Procedures' }).click()
  await page.getByRole('dialog', { name: 'Discard unsaved changes?' }).getByRole('button', { name: 'Keep editing' }).click()
  await page.getByRole('button', { name: 'Save cockpit' }).click()

  const voltmeter = page.getByRole('button', { name: 'Voltmeter', exact: true })
  await voltmeter.click()
  await expect(details(page)).toContainText('Voltmeter')
  await page.getByRole('button', { name: 'Show all regions' }).click()
  await page.screenshot({ path: info.outputPath('cockpit.png') })
  const box = (await voltmeter.boundingBox())!
  expect(Math.abs(box.width - box.height)).toBeLessThan(2)

  await page.getByRole('button', { name: 'Reference list' }).click()
  await page.getByRole('button', { name: 'Show Panel switch in cockpit' }).click()
  await expect(page.getByRole('button', { name: 'Panel switch', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: /^Side/ }).click()
  await expect(page.getByRole('button', { name: 'Panel switch', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(details(page)).toContainText('Example notes')

  // A deleted entry leaves an unlinked region behind instead of a broken page.
  await expect(details(page).getByRole('button', { name: /Delete/ })).toHaveCount(0)
  await details(page).getByRole('button', { name: 'Edit entry' }).click()
  await page.getByRole('dialog', { name: 'Edit cockpit entry' }).getByRole('button', { name: 'Delete entry' }).click()
  const remove = page.getByRole('dialog', { name: 'Delete entry?' })
  await expect(remove).toContainText('It is marked in View 1, Side')
  await remove.getByRole('button', { name: 'Delete permanently' }).click()
  await expect(details(page)).toBeHidden()
  await page.getByRole('button', { name: 'Edit cockpit' }).click()
  await expect(page.getByRole('button', { name: 'Region Deleted entry' })).toBeVisible()
})

test('creates an entry from a new region with one choice and no type', async ({ page, app }) => {
  await page.goto(app.url)
  await addAircraft(page, 'Example Trainer')
  const [aircraft] = (await (await fetch(`${app.url}/api/aircraft`)).json()).aircraft
  await page.getByRole('link', { name: 'Cockpit Reference' }).click()
  await page.getByRole('button', { name: 'Virtual cockpit' }).click()
  await page.getByLabel('Add cockpit pictures').setInputFiles(picture('a.png', [90, 100, 110]))
  await draw(page, [0.3, 0.2], [0.6, 0.6])
  await search(page).fill('HUD')
  await expect(page.getByRole('listbox', { name: 'Results' }).getByRole('option')).toHaveText(['Create “HUD”'])
  await page.getByRole('option', { name: 'Create “HUD”' }).click()
  const create = page.getByRole('dialog', { name: 'New cockpit entry' })
  await expect(create.getByLabel('Name')).toHaveValue('HUD')
  await expect(create.getByLabel('Type')).toHaveCount(0)
  await create.getByRole('button', { name: 'Save entry' }).click()
  await expect(page.getByRole('button', { name: 'Region HUD' })).toBeVisible()
  const { cockpit } = await (await fetch(`${app.url}/api/aircraft/${aircraft.id}/content`)).json()
  expect(cockpit).toMatchObject([{ name: 'HUD' }])
  expect(cockpit[0]).not.toHaveProperty('kind')
})

/** An aircraft with one entry that is marked in a view named Side. */
async function withMarkedEntry(page: Page, url: string, extra: object = {}) {
  const aircraft = await openWithBindings(page, url)
  const base = `/api/aircraft/${aircraft}`
  const entry = await send(url, `${base}/cockpit`, { entry: { name: 'Panel switch', kind: 'control', location: 'Left', description: 'Example notes', images: [], actions: [], ...extra }, uploads: [] })
  const { cockpitViews } = await (await fetch(`${url}${base}/content`)).json()
  const region = { id: 'new-3', entry: entry.id, shape: 'rectangle', x: 0.2, y: 0.2, width: 0.1, height: 0.2 }
  const views = [{ id: 'new-1', name: 'Side', image: 'new-2', width: 800, height: 450, regions: [region] }]
  await send(url, `${base}/cockpit-views`, { version: cockpitViews.version, views, uploads: [{ id: 'new-2', content: png(800, 450).toString('base64') }] }, 'PUT')
  await page.reload()
  return { base, entry }
}

test('edits an entry in tabs, with states, pictures and an automatic close-up', async ({ page, app }, info) => {
  const { base } = await withMarkedEntry(page, app.url)
  await page.getByRole('link', { name: 'Cockpit Reference' }).click()
  await page.getByRole('button', { name: 'Panel switch', exact: true }).click()
  await expect(details(page).getByRole('button', { name: 'Enlarge close-up in Side' })).toBeVisible()
  await expect(details(page).getByRole('group', { name: 'States' })).toHaveCount(0)
  await expect(details(page).getByRole('heading', { name: 'Used in procedures' })).toHaveCount(0)

  await details(page).getByRole('button', { name: 'Edit entry' }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit cockpit entry' })
  await expect(dialog.getByRole('button', { name: 'Save entry' })).toBeDisabled()
  await dialog.getByRole('tab', { name: 'States' }).click()
  const states = dialog.getByRole('tabpanel', { name: 'States' })
  await states.getByRole('button', { name: 'Add state' }).click()
  await expect(dialog.getByText('Give every state a name')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Save entry' })).toBeDisabled()
  await states.getByLabel('State name').fill('OFF')
  await states.getByRole('button', { name: 'Add state' }).click()
  await states.getByLabel('State name').fill('ON')
  await states.getByLabel('State description').fill('The light is lit')
  await states.getByLabel('Add pictures').setInputFiles(picture('on.png', [200, 180, 40]))
  await states.getByLabel('Caption of picture 1').fill('Lit')

  // Other tabs and an interrupted Cancel keep everything.
  await dialog.getByRole('tab', { name: 'General' }).click()
  await dialog.getByRole('tabpanel', { name: 'General' }).getByLabel('Location').fill('Left console')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await dialog.getByRole('button', { name: 'Keep editing' }).click()
  await dialog.getByRole('tab', { name: 'States' }).click()
  await expect(states.getByLabel('State description')).toHaveValue('The light is lit')
  await page.screenshot({ path: info.outputPath('entry-editor.png') })
  await dialog.getByRole('button', { name: 'Save entry' }).click()
  await expect(dialog).toBeHidden()

  await expect(details(page)).toContainText('Left console')
  await expect(details(page)).not.toContainText('The light is lit')
  await details(page).getByRole('button', { name: 'ON', exact: true }).click()
  await expect(details(page)).toContainText('The light is lit')
  await expect(details(page).getByRole('button', { name: 'Enlarge Lit' })).toBeVisible()
  await page.screenshot({ path: info.outputPath('details.png') })
  await details(page).getByRole('button', { name: 'OFF', exact: true }).click()
  await expect(details(page).getByRole('button', { name: 'Enlarge Lit' })).toHaveCount(0)
  const { cockpit } = await (await fetch(`${app.url}${base}/content`)).json()
  expect(cockpit[0].states.map(({ name, images }: { name: string; images: unknown[] }) => [name, images.length])).toEqual([['OFF', 0], ['ON', 1]])
})

test('an entry changed elsewhere is never overwritten without asking', async ({ page, app }) => {
  const { base, entry } = await withMarkedEntry(page, app.url)
  await page.getByRole('link', { name: 'Cockpit Reference' }).click()
  await page.getByRole('button', { name: 'Panel switch', exact: true }).click()
  await details(page).getByRole('button', { name: 'Edit entry' }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit cockpit entry' })
  await dialog.getByLabel('Location').fill('Mine')
  const { id, version, ...rest } = entry
  await send(app.url, `${base}/cockpit/${id}`, { version, entry: { ...rest, location: 'Theirs' }, uploads: [] }, 'PUT')
  await dialog.getByRole('button', { name: 'Save entry' }).click()
  await expect(dialog.getByText('Nothing has been overwritten')).toBeVisible()
  await expect(dialog.getByLabel('Location')).toHaveValue('Mine')
  await dialog.getByRole('button', { name: 'Save mine instead' }).click()
  await expect(dialog).toBeHidden()
  await expect(details(page)).toContainText('Mine')
})

test('a step asks for a named state, shows it while learning and reports when it is removed', async ({ page, app }, info) => {
  const states = [{ id: 'new-1', name: 'OFF', description: '', images: [] }, { id: 'new-2', name: 'ON', description: 'The light is lit', images: [] }]
  const { base, entry } = await withMarkedEntry(page, app.url, { states })
  const reference = { kind: 'cockpit', id: entry.id, label: 'Panel switch', state: 'ready' }
  const steps = [{ ...emptyStep('new-2'), instruction: [{ text: 'Set ' }, { reference }] }, { ...emptyStep('new-3'), instruction: [{ text: 'Wait' }] }]
  await send(app.url, `${base}/procedures`, { procedure: { name: 'Example', sections: [{ id: 'new-1', name: '', steps }] }, uploads: [] })
  await page.reload()
  await page.getByRole('link', { name: 'Procedures' }).click()
  const instruction = page.getByRole('textbox', { name: 'Instruction of step 1' })
  const options = page.getByRole('group', { name: 'Reference to Panel switch' })

  // Free text stays available beside the named states.
  await page.getByRole('button', { name: 'Edit Example' }).click()
  await instruction.getByText('Panel switch').click()
  await expect(options.getByLabel('Expected state')).toHaveValue('ready')
  await options.getByLabel('Named state').selectOption('ON')
  await expect(instruction).toHaveText('Set Panel switch → ON')
  await expect(options.getByLabel('Expected state')).toHaveCount(0)
  await options.getByRole('combobox', { name: /^Picture/ }).selectOption('Side')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('status').getByText('Saved')).toBeVisible()

  // Opened again, the choices are still there.
  await page.reload()
  await instruction.getByText('Panel switch').click()
  await expect(options.getByLabel('Named state').locator('option:checked')).toHaveText('ON')
  await expect(options.getByRole('combobox', { name: /^Picture/ }).locator('option:checked')).toHaveText('Side')
  await page.getByRole('button', { name: 'Done' }).click()

  await page.getByRole('button', { name: 'Go to step 2' }).click()
  await page.getByRole('button', { name: 'Panel switch → ON' }).click()
  const on = details(page).getByRole('button', { name: 'ON', exact: true })
  await expect(on).toHaveAttribute('aria-pressed', 'true')
  await expect(details(page)).toContainText('At this step: ON')
  await expect(details(page)).toContainText('The light is lit')
  await page.screenshot({ path: info.outputPath('learn.png') })

  // Browsing states and locating the switch change neither the step nor the position.
  await details(page).getByRole('button', { name: 'OFF', exact: true }).click()
  await expect(details(page)).toContainText('At this step: ON')
  await details(page).getByRole('button', { name: 'Show in cockpit, Side' }).click()
  const place = page.getByRole('dialog', { name: 'Panel switch in the cockpit' })
  await expect(place.getByRole('button', { name: 'Panel switch', exact: true })).toBeVisible()
  await place.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByText('Step 2 of 2')).toBeVisible()

  // The state is removed. The step keeps its text and says so.
  const { id, version, ...rest } = entry
  await send(app.url, `${base}/cockpit/${id}`, { version, entry: { ...rest, states: [rest.states[0]] }, uploads: [] }, 'PUT')
  await page.reload()
  await page.getByRole('button', { name: 'Panel switch → ON' }).click()
  await expect(details(page)).toContainText('The state chosen for this step was removed')
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('button', { name: 'Edit step 1' }).click()
  await instruction.getByText('Panel switch').click()
  await expect(options).toContainText('The chosen state was removed')
  await options.getByLabel('Named state').selectOption('OFF')
  await expect(options).not.toContainText('removed')
  await expect(instruction).toHaveText('Set Panel switch → OFF')
})

/** Draws in the window that is open, then closes it. */
async function mark(page: Page, tool: 'arrow' | 'rectangle') {
  const dialog = page.getByRole('dialog', { name: 'Annotate for this mention' })
  await expect(dialog).toContainText('Only this mention shows these annotations')
  await dialog.getByRole('button', { name: tool, exact: true }).click()
  const box = (await dialog.getByTestId('drawing').boundingBox())!
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6, { steps: 4 })
  await page.mouse.up()
  await expect(dialog.getByRole('button', { name: 'Remove annotation 1' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
}

test('each mention has its own marks on a shared picture or close-up, and never on another one', async ({ page, app }, info) => {
  const { base, entry } = await withMarkedEntry(page, app.url)
  const load = async () => (await fetch(`${app.url}${base}/content`)).json()
  const { id, version, ...rest } = entry
  const photo = { id: 'new-1', width: 800, height: 450, caption: 'Photo', annotations: [{ type: 'circle', x1: 0.1, y1: 0.1, x2: 0.2, y2: 0.2, color: '#ff5a4f' }] }
  await send(app.url, `${base}/cockpit/${id}`, { version, entry: { ...rest, images: [photo] }, uploads: [{ id: 'new-1', content: png(800, 450, [80, 90, 100]).toString('base64') }] }, 'PUT')
  const reference = { kind: 'cockpit', id, label: 'Panel switch' }
  const instruction = [{ reference }, { text: ' then ' }, { reference }, { text: ' then ' }, { reference }]
  await send(app.url, `${base}/procedures`, { procedure: { name: 'Example', sections: [{ id: 'new-1', name: '', steps: [{ ...emptyStep('new-2'), instruction }] }] }, uploads: [] })
  const before = await load()
  await page.reload()
  await page.getByRole('link', { name: 'Procedures' }).click()
  await page.getByRole('button', { name: 'Edit Example' }).click()
  const editor = page.getByRole('textbox', { name: 'Instruction of step 1' })
  const options = page.getByRole('group', { name: 'Reference to Panel switch' })
  const choose = (index: number) => editor.locator('.mention').nth(index).click()

  // Two mentions mark the same photo differently, and the third marks the close-up.
  await choose(0)
  await options.getByRole('button', { name: 'Annotate for this mention' }).click()
  await mark(page, 'arrow')
  await expect(options.getByRole('combobox', { name: /^Picture/ }).locator('option:checked')).toHaveText('Photo')
  await choose(1)
  await options.getByRole('button', { name: 'Annotate for this mention' }).click()
  await mark(page, 'rectangle')
  await choose(2)
  await options.getByRole('combobox', { name: /^Picture/ }).selectOption('Side')
  await options.getByRole('button', { name: 'Annotate for this mention' }).click()
  await mark(page, 'arrow')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('status').getByText('Saved')).toBeVisible()
  expect((await load()).cockpit).toEqual(before.cockpit)
  expect((await load()).cockpitViews).toEqual(before.cockpitViews)

  await page.getByRole('button', { name: 'Done' }).click()
  await page.reload()
  const read = (index: number) => page.locator('[data-step]').getByRole('button', { name: 'Panel switch', exact: true }).nth(index).click()
  const marks = details(page).getByTestId('mention-marks')
  const expectMarks = async (arrows: number, rectangles: number) => {
    await expect(marks).toHaveCount(1)
    await expect(marks.locator('path')).toHaveCount(arrows)
    await expect(marks.locator('rect')).toHaveCount(rectangles)
  }
  await read(0)
  await expectMarks(1, 0)
  // The shared circle is still there, and the enlarged picture shows both.
  await details(page).getByRole('button', { name: 'Enlarge Photo' }).click()
  const large = page.getByRole('dialog', { name: 'Photo' })
  await expect(large.locator('ellipse')).toHaveCount(1)
  await expect(large.getByTestId('mention-marks').locator('path')).toHaveCount(1)
  await large.getByRole('button', { name: 'Close' }).click()
  await read(1)
  await expectMarks(0, 1)
  await read(2)
  await expectMarks(1, 0)
  await page.screenshot({ path: info.outputPath('close-up.png') })
  await details(page).getByRole('button', { name: 'Enlarge close-up in Side' }).click()
  const closeUp = page.getByRole('dialog', { name: 'Panel switch in Side' })
  await expect(closeUp.getByTestId('mention-marks').locator('path')).toHaveCount(1)
  await closeUp.getByRole('button', { name: 'Close' }).click()

  // Choosing another picture never moves the marks to it.
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await choose(0)
  await expect(options.getByRole('button', { name: 'Edit annotations (1)' })).toBeVisible()
  await options.getByRole('combobox', { name: /^Picture/ }).selectOption('Side')
  await expect(options).toContainText('The annotations for this mention are on another picture')
  await options.getByRole('button', { name: 'Use the annotated picture' }).click()
  await expect(options.getByRole('button', { name: 'Edit annotations (1)' })).toBeVisible()
  await choose(1)
  await options.getByRole('button', { name: 'Clear annotations' }).click()
  await expect(options.getByRole('button', { name: 'Annotate for this mention' })).toBeVisible()

  // Cancel keeps what was saved.
  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('dialog', { name: 'Discard unsaved changes?' }).getByRole('button', { name: 'Discard and leave' }).click()
  await read(1)
  await expectMarks(0, 1)

  // A replaced screenshot no longer fits the marks drawn on it.
  const { cockpitViews } = before
  const views = [{ ...cockpitViews.views[0], image: 'new-1' }]
  await send(app.url, `${base}/cockpit-views`, { version: cockpitViews.version, views, uploads: [{ id: 'new-1', content: png(800, 450, [10, 20, 30]).toString('base64') }] }, 'PUT')
  await page.reload()
  await read(2)
  await expect(details(page)).toContainText('The cockpit picture was replaced')
  await expect(marks).toHaveCount(0)
  await expect(details(page).locator('footer')).toHaveCount(0)
  await read(0)
  await expectMarks(1, 0)
  await expect(details(page).locator('footer')).toHaveText('The picture shows annotations for this mention only.')
})

test('refuses to overwrite a cockpit that was changed elsewhere', async ({ page, app }) => {
  await page.goto(app.url)
  await addAircraft(page, 'Example Trainer')
  const [aircraft] = (await (await fetch(`${app.url}/api/aircraft`)).json()).aircraft
  const { cockpitViews } = await (await fetch(`${app.url}/api/aircraft/${aircraft.id}/content`)).json()
  const uploads = [{ id: 'new-2', content: png(800, 450).toString('base64') }]
  const saved = await send(app.url, `/api/aircraft/${aircraft.id}/cockpit-views`, { version: cockpitViews.version, views: [{ id: 'new-1', name: 'Front', image: 'new-2', width: 800, height: 450, regions: [] }], uploads }, 'PUT')
  await page.reload()
  await page.getByRole('link', { name: 'Cockpit Reference' }).click()
  await page.getByRole('button', { name: 'Edit cockpit' }).click()
  await page.getByLabel('View name').fill('Mine')
  await send(app.url, `/api/aircraft/${aircraft.id}/cockpit-views`, { version: saved.version, views: [{ ...saved.views[0], name: 'Theirs' }], uploads: [] }, 'PUT')
  await page.getByRole('button', { name: 'Save cockpit' }).click()
  await expect(page.getByText('Nothing has been overwritten')).toBeVisible()
  await page.getByRole('button', { name: 'Discard my changes and load the newest' }).click()
  await expect(page.getByLabel('View name')).toHaveValue('Theirs')
})
