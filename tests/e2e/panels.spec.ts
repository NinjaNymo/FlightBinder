import type { Page } from '@playwright/test'
import { emptyStep } from '../../src/procedures/document.ts'
import { png } from '../support/images.ts'
import { expect, test } from './app.ts'
import { openWithBindings, send } from './content.ts'

const details = (page: Page) => page.getByRole('complementary', { name: 'Cockpit details' })
const path = (page: Page) => page.getByRole('navigation', { name: 'Panel path' })
const tabs = (page: Page) => page.getByRole('group', { name: 'Views', exact: true }).getByRole('button')
const item = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).and(page.locator('[aria-pressed]'))

const entry = (name: string, kind = 'control') => ({ entry: { name, kind, location: '', description: `Notes on ${name}`, images: [], actions: [] }, uploads: [] })
const region = (id: string, of: string) => ({ id, entry: of, shape: 'rectangle', x: 0.2, y: 0.2, width: 0.4, height: 0.4 })
const view = (id: string, name: string, regions: object[], owner?: string) => ({ id, name, image: 'new-99', width: 800, height: 450, regions, ...(owner && { entry: owner }) })
const load = async (url: string, base: string) => (await fetch(`${url}${base}/content`)).json()

async function saveViews(url: string, base: string, views: object[]) {
  const { version } = (await load(url, base)).cockpitViews
  return send(url, `${base}/cockpit-views`, { version, views, uploads: [{ id: 'new-99', content: png(800, 450).toString('base64') }] }, 'PUT')
}

test.use({ viewport: { width: 1920, height: 1080 } })

test('builds a panel inside a panel from one screenshot, explores it and unlinks it', async ({ page, app }, info) => {
  const base = `/api/aircraft/${await openWithBindings(page, app.url)}`
  const receiver = await send(app.url, `${base}/cockpit`, entry('Receiver'))
  await saveViews(app.url, base, [view('new-1', 'Front', [region('new-2', receiver.id)])])
  await page.reload()
  await page.getByRole('link', { name: 'Cockpit Reference' }).click()
  await item(page, 'Receiver').click()
  await expect(details(page).getByRole('button', { name: 'Explore panel' })).toHaveCount(0)

  // The marked region becomes the detailed view, without another upload.
  await details(page).getByRole('button', { name: 'Edit entry' }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit cockpit entry' })
  await dialog.getByRole('tab', { name: 'Detailed view' }).click()
  await dialog.getByRole('button', { name: 'Use the region in Front' }).click()
  await page.screenshot({ path: info.outputPath('tab.png') })
  await dialog.getByRole('button', { name: 'Save entry' }).click()
  await expect(dialog).toBeHidden()
  await details(page).getByRole('button', { name: 'Explore panel' }).click()
  await expect(path(page)).toHaveText('FrontReceiver')
  await expect(tabs(page)).toHaveText([/^Front/])

  // Mark a control inside, and give that one a detailed view too.
  await page.getByRole('button', { name: 'Edit cockpit' }).click()
  const box = (await page.getByTestId('cockpit-canvas').boundingBox())!
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6, { steps: 4 })
  await page.mouse.up()
  const search = page.getByRole('combobox', { name: 'Search actions and cockpit items' })
  // The receiver cannot contain itself.
  await search.fill('Receiver')
  await expect(page.getByRole('listbox', { name: 'Results' }).getByRole('option')).toHaveText(['Create “Receiver”'])
  await search.fill('Volume')
  await page.getByRole('option', { name: 'Create “Volume”' }).click()
  // The editor adds detailed views itself, so saving the entry never makes its unsaved regions outdated.
  const created = page.getByRole('dialog', { name: 'New cockpit entry' })
  await expect(created.getByRole('tab', { name: 'General' })).toBeVisible()
  await expect(created.getByRole('tab', { name: 'Detailed view' })).toHaveCount(0)
  await created.getByRole('button', { name: 'Save entry' }).click()
  await page.getByRole('button', { name: 'Add detailed view' }).click()
  await expect(path(page)).toHaveText('FrontReceiverVolume')
  await page.getByRole('button', { name: 'Save cockpit' }).click()
  await expect(page.getByRole('button', { name: 'Edit cockpit' })).toBeVisible()
  await expect(path(page)).toHaveText('FrontReceiverVolume')
  const { cockpitViews } = await load(app.url, base)
  expect(cockpitViews.views).toHaveLength(3)
  expect(new Set(cockpitViews.views.map(({ image }: { image: string }) => image)).size).toBe(1)

  // Going up marks where the pilot came from. A double click goes down again.
  await path(page).getByRole('button', { name: 'Receiver' }).click()
  await expect(item(page, 'Volume')).toHaveAttribute('aria-pressed', 'true')
  await item(page, 'Volume').hover()
  await expect(page.getByText('Double-click to explore')).toBeVisible()
  await page.screenshot({ path: info.outputPath('panel.png') })
  await item(page, 'Volume').dblclick()
  await expect(path(page)).toHaveText('FrontReceiverVolume')
  await page.reload()
  await expect(path(page)).toHaveText('FrontReceiverVolume')
  await path(page).getByRole('button', { name: 'Front' }).click()
  await expect(path(page)).toHaveCount(0)
  await expect(item(page, 'Receiver')).toHaveAttribute('aria-pressed', 'true')

  // Cancelling changes nothing. Unlinking keeps the view at the top level.
  const edit = async () => {
    await details(page).getByRole('button', { name: 'Edit entry' }).click()
    await dialog.getByRole('tab', { name: 'Detailed view' }).click()
    await dialog.getByRole('button', { name: 'Unlink' }).click()
    await expect(dialog).toContainText('“Receiver” moves to the top level when you save')
  }
  await edit()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await dialog.getByRole('button', { name: 'Discard' }).click()
  await expect(tabs(page)).toHaveCount(1)
  await edit()
  await dialog.getByRole('button', { name: 'Save entry' }).click()
  await expect(tabs(page)).toHaveCount(2)
  await tabs(page).nth(1).click()
  await expect(item(page, 'Volume')).toBeVisible()
})

test('locates and explores panels from a procedure, edits one and keeps the step', async ({ page, app }, info) => {
  const base = `/api/aircraft/${await openWithBindings(page, app.url)}`
  const receiver = await send(app.url, `${base}/cockpit`, entry('Receiver', 'other'))
  const volume = await send(app.url, `${base}/cockpit`, entry('Volume'))
  await saveViews(app.url, base, [
    view('new-1', 'Front', [region('new-2', receiver.id)]), view('new-3', 'Side', [region('new-4', receiver.id)]),
    view('new-5', 'Receiver', [region('new-6', volume.id)], receiver.id),
  ])
  const mention = ({ id, name }: { id: string; name: string }) => ({ reference: { kind: 'cockpit', id, label: name } })
  const steps = [{ ...emptyStep('new-2'), instruction: [mention(volume), { text: ' on ' }, mention(receiver)] }, { ...emptyStep('new-3'), instruction: [{ text: 'Wait' }] }]
  await send(app.url, `${base}/procedures`, { procedure: { name: 'Example', sections: [{ id: 'new-1', name: '', steps }] }, uploads: [] })
  await page.reload()
  await page.getByRole('button', { name: 'Learn Example' }).click()
  await page.getByRole('button', { name: 'Go to step 2' }).click()
  const step = page.locator('[data-step]').first()

  // The child is found with its parents.
  await step.getByRole('button', { name: 'Volume', exact: true }).click()
  await expect(details(page)).toContainText('In Front › Receiver')
  await details(page).getByRole('button', { name: 'Show in cockpit, Receiver' }).click()
  const place = page.getByRole('dialog', { name: 'Volume in the cockpit' })
  await expect(item(page, 'Volume')).toHaveAttribute('aria-pressed', 'true')
  await expect(path(page)).toHaveText('FrontReceiver')
  await place.getByRole('button', { name: 'Side', exact: true }).click()
  await expect(path(page)).toHaveText('SideReceiver')
  await path(page).getByRole('button', { name: 'Side' }).click()
  await expect(item(page, 'Receiver')).toHaveAttribute('aria-pressed', 'true')
  await page.screenshot({ path: info.outputPath('parent.png') })
  await place.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByText('Step 2 of 2')).toBeVisible()

  // Exploring shows what is inside. Editing there returns to the same panel.
  await step.getByRole('button', { name: 'Receiver', exact: true }).click()
  await details(page).getByRole('button', { name: 'Explore panel' }).click()
  const explore = page.getByRole('dialog', { name: 'Receiver in the cockpit' })
  await item(page, 'Volume').click()
  await expect(details(page)).toContainText('Notes on Volume')
  await explore.getByRole('button', { name: 'Edit panel' }).click()
  const editor = page.getByRole('dialog', { name: 'Edit panel' })
  await editor.getByLabel('View name').fill('Receiver panel')
  await editor.getByRole('button', { name: 'Cancel' }).click()
  await expect(editor).toContainText('Discard your changes?')
  await editor.getByRole('button', { name: 'Keep editing' }).click()
  await editor.getByRole('button', { name: 'Save cockpit' }).click()
  await expect(editor).toBeHidden()
  await expect(path(page)).toHaveText('FrontReceiver panel')
  await explore.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByText('Step 2 of 2')).toBeVisible()
})

test('details keep the way through the chosen parent, in the workspace and above a step', async ({ page, app }) => {
  const base = `/api/aircraft/${await openWithBindings(page, app.url)}`
  const receiver = await send(app.url, `${base}/cockpit`, entry('Receiver'))
  const knob = await send(app.url, `${base}/cockpit`, entry('Left knob'))
  await saveViews(app.url, base, [
    view('new-1', 'Main', [region('new-2', receiver.id)]), view('new-3', 'Right', [region('new-4', receiver.id)]),
    view('new-5', 'Receiver', [region('new-6', knob.id)], receiver.id),
  ])
  const instruction = [{ reference: { kind: 'cockpit', id: knob.id, label: 'Left knob' } }]
  await send(app.url, `${base}/procedures`, { procedure: { name: 'Example', sections: [{ id: 'new-1', name: '', steps: [{ ...emptyStep('new-2'), instruction }] }] }, uploads: [] })
  await page.reload()
  const show = details(page).getByRole('button', { name: 'Show in cockpit, Receiver' })

  await page.getByRole('link', { name: 'Cockpit Reference' }).click()
  await tabs(page).nth(1).click()
  await item(page, 'Receiver').click()
  await details(page).getByRole('button', { name: 'Explore panel' }).click()
  await item(page, 'Left knob').click()
  await expect(path(page)).toHaveText('RightReceiver')
  await expect(details(page)).toContainText('In Right › Receiver')
  await show.click()
  await expect(path(page)).toHaveText('RightReceiver')
  await page.reload()
  await expect(path(page)).toHaveText('RightReceiver')
  await expect(details(page)).toContainText('In Right › Receiver')
  // Choosing the other parent changes the details too.
  await page.getByText('Also in').getByRole('button', { name: 'Main' }).click()
  await expect(path(page)).toHaveText('MainReceiver')
  await expect(details(page)).toContainText('In Main › Receiver')

  await page.getByRole('link', { name: 'Procedures' }).click()
  await page.getByRole('button', { name: 'Learn Example' }).click()
  await page.locator('[data-step]').first().getByRole('button', { name: 'Left knob', exact: true }).click()
  await show.click()
  const dialog = page.getByRole('dialog', { name: 'Left knob in the cockpit' })
  await expect(path(page)).toHaveText('MainReceiver')
  await dialog.getByRole('button', { name: 'Right', exact: true }).click()
  await item(page, 'Left knob').click()
  await expect(details(page)).toContainText('In Right › Receiver')
  await show.click()
  await expect(path(page)).toHaveText('RightReceiver')
})

test('never deletes regions that were added elsewhere after the choice', async ({ page, app }) => {
  const base = `/api/aircraft/${await openWithBindings(page, app.url)}`
  const receiver = await send(app.url, `${base}/cockpit`, entry('Receiver'))
  await saveViews(app.url, base, [view('new-1', 'Front', [region('new-2', receiver.id)]), view('new-3', 'Receiver', [], receiver.id)])
  await page.reload()
  await page.getByRole('link', { name: 'Cockpit Reference' }).click()
  await item(page, 'Receiver').click()
  await details(page).getByRole('button', { name: 'Edit entry' }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit cockpit entry' })
  await dialog.getByLabel('Description').fill('My own text')
  await dialog.getByRole('tab', { name: 'Detailed view' }).click()
  const remove = async () => {
    await dialog.getByRole('button', { name: 'Delete detailed view' }).click()
    await dialog.getByRole('button', { name: 'Delete when saving' }).click()
  }
  await remove()

  const { version, views: [front, panel] } = (await load(app.url, base)).cockpitViews
  const { id: _, entry: __, ...area } = region('new-1', receiver.id)
  await send(app.url, `${base}/cockpit-views`, { version, views: [front, { ...panel, regions: [{ id: 'new-1', ...area }] }], uploads: [] }, 'PUT')
  await dialog.getByRole('button', { name: 'Save entry' }).click()
  await expect(dialog).toContainText('your choice for the detailed view was cleared')
  await expect(dialog).toContainText('1 marked item')
  // Saving again keeps the new region. Only a new choice can delete it.
  await dialog.getByRole('button', { name: 'Save entry' }).click()
  await expect(dialog).toBeHidden()
  const kept = await load(app.url, base)
  expect(kept.cockpit[0].description).toBe('My own text')
  expect(kept.cockpitViews.views[1].regions).toHaveLength(1)

  await details(page).getByRole('button', { name: 'Edit entry' }).click()
  await dialog.getByRole('tab', { name: 'Detailed view' }).click()
  await remove()
  await dialog.getByRole('button', { name: 'Save entry' }).click()
  await expect(dialog).toBeHidden()
  expect((await load(app.url, base)).cockpitViews.views).toHaveLength(1)
})

test('lists all entries alphabetically without types', async ({ page, app }) => {
  const base = `/api/aircraft/${await openWithBindings(page, app.url)}`
  for (const [name, kind] of [['Voltmeter', 'instrument'], ['Beacon light', 'indicator'], ['HUD', 'display']] as const) await send(app.url, `${base}/cockpit`, entry(name, kind))
  await page.reload()
  await page.getByRole('link', { name: 'Cockpit Reference' }).click()
  await expect(page.getByRole('list', { name: 'Cockpit entries' }).getByRole('listitem')).toHaveText(['Beacon light', 'HUD', 'Voltmeter'])
  await expect(page.getByText(/Instruments and gauges|Displays|Other references/)).toHaveCount(0)
  // Older entries keep what was stored, although it is no longer shown.
  expect((await load(app.url, base)).cockpit.map(({ kind }: { kind: string }) => kind)).toEqual(['indicator', 'display', 'instrument'])
})
