import type { Locator, Page } from '@playwright/test'
import { closeUpArea } from '../../src/cockpit/pictures.ts'
import { emptyStep } from '../../src/procedures/document.ts'
import { ids } from '../support/dcs-samples.ts'
import { png } from '../support/images.ts'
import { expect, test } from './app.ts'
import { openWithBindings, send } from './content.ts'

test.use({ viewport: { width: 1920, height: 1080 } })

const details = (page: Page) => page.getByRole('complementary', { name: 'Cockpit details' })
const load = async (url: string, base: string) => (await fetch(`${url}${base}/content`)).json()
const upload = (id: string) => ({ id, content: png(800, 450).toString('base64') })

/** Drags between two points of the picture that is being annotated, as fractions. */
async function drag(page: Page, dialog: Locator, from: [number, number], to: [number, number]) {
  const box = (await dialog.getByTestId('drawing').boundingBox())!
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1])
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 5 })
  await page.mouse.up()
}

test('moves existing annotations on a picture without drawing new ones, and draws new ones in red', async ({ page, app }, info) => {
  const base = `/api/aircraft/${await openWithBindings(page, app.url)}`
  const annotations = [
    { type: 'rectangle', x1: 0.1, y1: 0.1, x2: 0.3, y2: 0.3, color: '#ffd84d' },
    { type: 'text', x1: 0.5, y1: 0.5, x2: 0.5, y2: 0.5, color: '#5ab8ff', text: 'Here' },
  ]
  const image = { id: 'new-3', width: 800, height: 450, caption: 'Panel', annotations }
  await send(app.url, `${base}/procedures`, { procedure: { name: 'Example', sections: [{ id: 'new-1', name: '', steps: [{ ...emptyStep('new-2'), instruction: [{ text: 'Look' }], images: [image] }] }] }, uploads: [upload('new-3')] })
  await page.reload()
  await page.getByRole('link', { name: 'Procedures' }).click()
  await page.getByRole('button', { name: 'Edit Example' }).click()
  const dialog = page.getByRole('dialog', { name: 'Annotate picture' })
  const annotate = () => page.getByRole('button', { name: 'Annotate', exact: true }).click()
  const stored = async () => {
    await dialog.getByRole('button', { name: 'Done' }).click()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('status').getByText('Saved')).toBeVisible()
    return (await load(app.url, base)).procedures[0].sections[0].steps[0].images[0].annotations
  }

  // The text and the rectangle move. Dragging beside them does nothing.
  await annotate()
  await expect(dialog.getByRole('button', { name: 'move', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await drag(page, dialog, [0.52, 0.52], [0.62, 0.72])
  await drag(page, dialog, [0.1, 0.2], [0.3, 0.2])
  await drag(page, dialog, [0.9, 0.9], [0.7, 0.9])
  await expect(dialog.getByRole('button', { name: /^Remove annotation/ })).toHaveCount(2)
  await page.screenshot({ path: info.outputPath('move.png') })
  const [rectangle, text] = await stored()
  expect(rectangle).toMatchObject({ type: 'rectangle', color: '#ffd84d' })
  expect(rectangle.x1).toBeCloseTo(0.3, 1)
  expect(rectangle.x2 - rectangle.x1).toBeCloseTo(0.2, 5)
  expect(rectangle.y1).toBeCloseTo(0.1, 5)
  expect(text).toMatchObject({ color: '#5ab8ff', text: 'Here' })
  expect(text.x1).toBeCloseTo(0.6, 1)
  expect(text.y1).toBeCloseTo(0.7, 1)

  // The arrow keys move the one chosen in the list, and nothing leaves the picture.
  await annotate()
  await dialog.getByRole('button', { name: 'Select annotation 1: rectangle' }).click()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Shift+ArrowDown')
  await drag(page, dialog, [0.62, 0.72], [1, 1])
  await dialog.getByRole('button', { name: 'arrow', exact: true }).click()
  await drag(page, dialog, [0.1, 0.9], [0.2, 0.8])
  const after = await stored()
  expect(after).toHaveLength(3)
  expect(after[0].y1).toBeGreaterThan(rectangle.y1 + 0.02)
  expect(after[0].x1).toBeCloseTo(rectangle.x1, 5)
  expect(after[1].x1).toBeGreaterThan(text.x1)
  expect(after[1].x1).toBeLessThan(0.99)
  expect(after[2]).toMatchObject({ type: 'arrow', color: '#ff5a4f' })
})

test('annotations stay usable when the automatic picture is the one they were drawn on', async ({ page, app }) => {
  const aircraft = await openWithBindings(page, app.url)
  const base = `/api/aircraft/${aircraft}`
  const states = ['ON', 'OFF'].map((name, index) => ({ id: `new-${index + 1}`, name, description: '', images: [] }))
  const gauge = await send(app.url, `${base}/cockpit`, { entry: { name: 'Gauge', location: '', description: '', images: [], actions: [], states }, uploads: [] })
  const region = { id: 'new-2', entry: gauge.id, shape: 'rectangle', x: 0.3, y: 0.3, width: 0.3, height: 0.3 }
  const { views: [view] } = await send(app.url, `${base}/cockpit-views`, {
    version: (await load(app.url, base)).cockpitViews.version, uploads: [upload('new-9')],
    views: [{ id: 'new-1', name: 'Front', image: 'new-9', width: 800, height: 450, regions: [region] }],
  }, 'PUT')
  const marks = { target: { region: view.regions[0].id, file: view.image }, annotations: [{ type: 'arrow', x1: 0.35, y1: 0.35, x2: 0.5, y2: 0.5, color: '#ff5a4f' }] }
  const reference = { kind: 'cockpit', id: gauge.id, label: 'Gauge', state: 'ON', stateId: gauge.states[0].id, region: view.regions[0].id, marks, showPicture: true }
  const action = async () => (await (await fetch(`${app.url}${base}/bindings`)).json()).actions.find(({ id }: { id: string }) => id === ids.flaps)
  await send(app.url, `${base}/actions`, { action: ids.flaps, details: { version: (await action()).version, alias: '', description: [{ paragraph: [{ reference }] }] } }, 'PUT')
  await page.goto(`${page.url().split('#')[0]}#/actions?aircraft=${aircraft}&action=${ids.flaps}`)
  await page.reload()

  // Another state makes the picture automatic. It is still the same close-up.
  const panel = page.getByRole('complementary', { name: 'Action details' })
  await panel.getByRole('button', { name: 'Edit action' }).click()
  const editor = page.getByRole('dialog', { name: 'Edit action' })
  await editor.getByRole('textbox', { name: 'Description', exact: true }).getByText('Gauge').click()
  const options = editor.getByRole('group', { name: 'Reference to Gauge' })
  await options.getByLabel('Named state').selectOption('OFF')
  await expect(options.getByRole('combobox', { name: /^Picture/ }).locator('option:checked')).toHaveText('Automatic')
  await expect(options.getByRole('button', { name: 'Edit annotations (1)' })).toBeVisible()
  await expect(options).not.toContainText('on another picture')
  await editor.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(editor).toBeHidden()
  await page.reload()
  const stored = (await action()).description[0].paragraph[0].reference
  expect(stored).toMatchObject({ state: 'OFF', marks })
  expect(stored).not.toHaveProperty('region')

  const inline = panel.getByRole('group', { name: 'Picture of Gauge' })
  await expect(inline.getByTestId('mention-marks').locator('path')).toHaveCount(1)
  await expect(inline).not.toContainText('on another picture')
  await panel.getByRole('button', { name: 'Gauge → OFF' }).click()
  await expect(details(page).getByTestId('mention-marks').locator('path')).toHaveCount(1)
  await expect(details(page)).not.toContainText('on another picture')
  await expect(details(page).locator('footer')).toHaveText('The picture shows annotations for this mention only.')
})

test('shows pictures of mentions in the text, with their own annotations, in steps and actions', async ({ page, app }, info) => {
  const base = `/api/aircraft/${await openWithBindings(page, app.url)}`
  const entry = (name: string, extra: object = {}) => ({ entry: { name, location: '', description: '', images: [], actions: [], ...extra }, uploads: [] as object[] })
  const receiver = await send(app.url, `${base}/cockpit`, entry('Receiver'))
  const knob = await send(app.url, `${base}/cockpit`, entry('Left knob'))
  const lamp = await send(app.url, `${base}/cockpit`, { ...entry('Lamp', { images: [{ id: 'new-1', width: 800, height: 450, caption: 'Lit', annotations: [] }] }), uploads: [upload('new-1')] })
  const region = (id: string, of: string) => ({ id, entry: of, shape: 'rectangle' as const, x: 0.3, y: 0.3, width: 0.3, height: 0.3 })
  const inside = region('new-4', knob.id)
  // The knob is marked only inside the receiver, which is a part of the same screenshot.
  const crop = { x: 0.3, y: 0.3, width: 0.3, height: 0.3 }
  await send(app.url, `${base}/cockpit-views`, {
    version: (await load(app.url, base)).cockpitViews.version, uploads: [upload('new-9')],
    views: [
      { id: 'new-1', name: 'Front', image: 'new-9', width: 800, height: 450, regions: [region('new-2', receiver.id)] },
      { id: 'new-3', name: 'Receiver', entry: receiver.id, image: 'new-9', crop, width: 240, height: 135, regions: [inside] },
    ],
  }, 'PUT')
  const mention = ({ id, name }: { id: string; name: string }, extra: object = {}) => ({ reference: { kind: 'cockpit', id, label: name, ...extra } })
  const steps = [{ ...emptyStep('new-2'), instruction: [{ text: 'Turn ' }, mention(knob), { text: ' now' }], details: [{ paragraph: [{ text: 'Watch ' }, mention(lamp, { showPicture: true })] }] }]
  await send(app.url, `${base}/procedures`, { procedure: { name: 'Example', sections: [{ id: 'new-1', name: '', steps }] }, uploads: [] })
  await page.reload()
  const pictureOf = (name: string) => page.getByRole('group', { name: `Picture of ${name}` })
  await page.getByRole('link', { name: 'Procedures' }).click()
  await page.getByRole('button', { name: 'Learn Example' }).click()
  await expect(pictureOf('Lamp').getByRole('img', { name: 'Lit' })).toBeVisible()
  await expect(pictureOf('Left knob')).toHaveCount(0)

  // Turn it on for the knob, and move an annotation on its close-up inside the receiver.
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('textbox', { name: 'Instruction of step 1' }).getByText('Left knob').click()
  const options = page.getByRole('group', { name: 'Reference to Left knob' })
  await expect(options.getByRole('checkbox', { name: 'Show picture' })).not.toBeChecked()
  await options.getByRole('checkbox', { name: 'Show picture' }).check()
  await options.getByRole('button', { name: 'Annotate for this mention' }).click()
  const dialog = page.getByRole('dialog', { name: 'Annotate for this mention' })
  await drag(page, dialog, [0.3, 0.3], [0.6, 0.6])
  await dialog.getByRole('button', { name: 'move', exact: true }).click()
  await drag(page, dialog, [0.45, 0.45], [0.55, 0.45])
  await expect(dialog.getByRole('button', { name: /^Remove annotation/ })).toHaveCount(1)
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(options.getByRole('button', { name: 'Edit annotations (1)' })).toBeVisible()
  await page.getByRole('button', { name: 'Preview' }).click()
  await expect(pictureOf('Left knob').getByTestId('mention-marks').locator('path')).toHaveAttribute('stroke', '#ff5a4f')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('status').getByText('Saved')).toBeVisible()
  await page.getByRole('button', { name: 'Done' }).click()
  await page.reload()

  const { reference } = (await load(app.url, base)).procedures[0].sections[0].steps[0].instruction[1]
  const area = closeUpArea(inside, { width: 240, height: 135 })
  expect(reference).toMatchObject({ showPicture: true, marks: { target: { crop } } })
  const [arrow] = reference.marks.annotations
  expect(arrow.x1).toBeCloseTo(area.x + 0.4 * area.width, 1)
  expect(arrow.x2 - arrow.x1).toBeCloseTo(0.3 * area.width, 1)
  expect(arrow.y1).toBeCloseTo(area.y + 0.3 * area.height, 1)

  // The sentence stays whole, and the mention still opens its details.
  await expect(pictureOf('Left knob').getByTestId('mention-marks')).toBeVisible()
  await expect(pictureOf('Lamp')).toBeVisible()
  await expect(page.locator('[data-step] p').first()).toHaveText('Turn Left knob now')
  await page.screenshot({ path: info.outputPath('inline.png') })
  await page.locator('[data-step]').getByRole('button', { name: 'Left knob', exact: true }).click()
  await expect(details(page).locator('footer')).toHaveText('The picture shows annotations for this mention only.')
  const space = await details(page).evaluate((element) => element.getBoundingClientRect().bottom - element.querySelector('footer')!.getBoundingClientRect().bottom)
  expect(space).toBeLessThan(25)
  await expect(details(page).getByRole('button', { name: 'Delete entry' })).toHaveCount(0)

  // An action's description does the same, and a deleted item is reported in place.
  const bindings = await (await fetch(`${app.url}${base}/bindings`)).json()
  const { version } = bindings.actions.find(({ id }: { id: string }) => id === ids.flaps)
  await send(app.url, `${base}/actions`, { action: ids.flaps, details: { version, alias: '', description: [{ paragraph: [{ text: 'See ' }, mention(lamp, { showPicture: true })] }] } }, 'PUT')
  await page.goto(`${page.url().split('#')[0]}#/actions?aircraft=${base.split('/').at(-1)}&action=${ids.flaps}`)
  await page.reload()
  const panel = page.getByRole('complementary', { name: 'Action details' })
  await expect(panel.getByRole('group', { name: 'Picture of Lamp' }).getByRole('img', { name: 'Lit' })).toBeVisible()
  await send(app.url, `${base}/cockpit/${lamp.id}`, { version: lamp.version }, 'DELETE')
  await page.reload()
  await expect(panel.getByRole('group', { name: 'Picture of Lamp' })).toContainText('This item is no longer available')
})
