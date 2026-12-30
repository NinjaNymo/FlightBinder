import type { Page } from '@playwright/test'
import { keyboardReport, stick, stickReport, throttleReport, upload } from '../support/dcs-samples.ts'
import { png } from '../support/images.ts'
import { addAircraft, expect, test } from './app.ts'

const picture = (name: string, color?: [number, number, number]) => ({ name, mimeType: 'image/png', buffer: png(300, 200, color) })
const canvas = (page: Page) => page.getByTestId('layout-canvas')
const details = (page: Page) => page.getByRole('complementary', { name: 'Action details' })

/** Sends a request as the interface does. */
async function send(url: string, path: string, body: unknown, method = 'POST') {
  const response = await fetch(url + path, {
    method, headers: { origin: url, 'content-type': 'application/json', 'x-flightbinder-request': '1' }, body: JSON.stringify(body),
  })
  const text = await response.text()
  if (!response.ok) throw new Error(text)
  return text ? JSON.parse(text) : undefined
}
async function openHardware(page: Page, url: string) {
  await page.goto(url)
  await addAircraft(page, 'Example Trainer')
  const [aircraft] = (await (await fetch(`${url}/api/aircraft`)).json()).aircraft
  const files = upload({ 'k.html': keyboardReport(), 's.html': stickReport(), 't.html': throttleReport() })
  const { basis, newCategories } = await send(url, `/api/aircraft/${aircraft.id}/import-preview`, { files })
  await send(url, `/api/aircraft/${aircraft.id}/import`, { files, basis, pairings: [], newCategories })
  await page.getByRole('link', { name: 'Hardware' }).click()
  return aircraft.id as string
}
/** A stick with a trigger in front and a side button only visible from behind, and a pad. */
async function addExampleHardware(url: string) {
  const area = { x: 0.2, y: 0.3, width: 0.1, height: 0.15 }
  const control = (n: number, name: string, combo: object) => ({ id: `new-${n}`, name, inputs: [{ id: `new-${n + 1}`, name: '', combo }] })
  const device = await send(url, '/api/hardware', { name: 'My stick', dcsDevice: stick })
  await send(url, `/api/hardware/${device.id}`, {
    version: device.version,
    device: {
      name: 'My stick', dcsDevice: stick,
      controls: [control(1, 'Trigger', { key: 'JOY_BTN1' }), control(3, 'Side button', { key: 'JOY_BTN4' })],
      views: [
        { id: 'new-5', name: 'Front', width: 300, height: 200, image: 'new-9', markers: [{ id: 'new-6', control: 'new-1', ...area }] },
        { id: 'new-7', name: 'Back', width: 300, height: 200, markers: [{ id: 'new-8', control: 'new-3', ...area }] },
      ],
    },
    images: [{ id: 'new-9', content: png().toString('base64') }],
  }, 'PUT')
  const pad = await send(url, '/api/hardware', { name: 'My pad', dcsDevice: 'Keyboard' })
  await send(url, `/api/hardware/${pad.id}`, {
    version: pad.version,
    device: {
      name: 'My pad', dcsDevice: 'Keyboard', controls: [control(1, 'Key 1', { key: '7', modifiers: ['LCtrl'] })],
      views: [{ id: 'new-3', name: 'Top', width: 300, height: 200, markers: [{ id: 'new-4', control: 'new-1', ...area }] }],
    },
    images: [],
  }, 'PUT')
}

test('adds a device with two views and marks controls on them', async ({ page, app }, info) => {
  const errors: string[] = []
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  await openHardware(page, app.url)
  await page.getByRole('button', { name: 'Add device' }).click()
  const add = page.getByRole('dialog', { name: 'Add device' })
  await add.getByLabel('Device in DCS').selectOption(stick)
  await expect(add.getByLabel('Name')).toHaveValue('Example Stick')
  await add.getByRole('button', { name: 'Add device' }).click()

  await page.getByLabel('Add picture').setInputFiles(picture('front.png'))
  await page.getByLabel('View name').fill('Front')
  await page.getByRole('button', { name: /JOY_BTN1.*Flaps Toggle/ }).click()
  await expect(page.getByText('to mark JOY_BTN1.')).toBeVisible()
  await canvas(page).click({ position: { x: 100, y: 100 } })
  await page.getByLabel('Control name').fill('Trigger')
  await page.getByRole('button', { name: 'All controls' }).click()

  // A hat with two directions and a position that sends nothing.
  const box = (await canvas(page).boundingBox())!
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.7, { steps: 4 })
  await page.mouse.up()
  await page.getByLabel('Control name').fill('Hat')
  await page.getByLabel('Direction or position 1').fill('Up')
  await page.getByLabel('DCS input 1').fill('4')
  await page.getByRole('button', { name: 'Add direction or position' }).click()
  await page.getByLabel('Direction or position 2').fill('Centre')
  await page.getByRole('button', { name: 'Mark this direction separately' }).first().click()
  await canvas(page).click({ position: { x: box.width * 0.7, y: box.height * 0.3 } })
  await expect(page.getByRole('button', { name: 'Area for Hat · Up' })).toBeVisible()

  await page.getByLabel('Add picture').setInputFiles(picture('back.png', [60, 60, 90]))
  await expect(page.getByLabel('View name')).toHaveValue('View 2')
  await page.getByLabel('View name').fill('Back')
  await page.getByRole('button', { name: 'Mark in Back' }).click()
  await canvas(page).click({ position: { x: 60, y: 60 } })
  await expect(page.getByText('Marked in Front, Back')).toBeVisible()
  await page.screenshot({ path: info.outputPath('editor.png') })
  await page.getByRole('button', { name: 'Save layout' }).click()

  const device = page.getByRole('region', { name: 'Example Stick' })
  await device.getByRole('button', { name: 'Front' }).click()
  await expect(device.getByRole('img', { name: 'Example Stick, Front' })).toBeVisible()
  await expect(device.getByRole('button', { name: 'Flaps Toggle' })).toBeVisible()
  await device.getByRole('button', { name: 'Trigger', exact: true }).click()
  await expect(page.getByRole('complementary', { name: 'Control details' })).toContainText('Flaps Toggle')
  await page.screenshot({ path: info.outputPath('hardware.png') })
  await page.reload()
  await expect(page.getByRole('complementary', { name: 'Control details' })).toContainText('JOY_BTN1')
  expect(errors).toEqual([])
})

test('selecting an action turns to the right view, on every device, and names hidden ones', async ({ page, app }) => {
  await openHardware(page, app.url)
  await addExampleHardware(app.url)
  await page.reload()
  const own = page.getByRole('region', { name: 'My stick' })
  await expect(own.getByRole('button', { name: 'Trigger', exact: true })).toBeVisible()

  await page.getByRole('searchbox', { name: 'Search action labels' }).fill('beacon')
  await page.getByRole('button', { name: 'Beacon', exact: true }).last().click()
  await expect(own.getByRole('button', { name: 'Side button, highlighted' })).toBeVisible()
  await expect(details(page)).toContainText('Side button')
  await expect(details(page)).toContainText('Location not marked')

  await page.getByRole('checkbox', { name: 'My pad' }).uncheck()
  await page.getByRole('link', { name: 'Actions & Bindings' }).click()
  await page.getByRole('button', { name: 'Flaps Toggle' }).click()
  await details(page).getByRole('button', { name: 'Show on hardware' }).click()
  await expect(own.getByRole('button', { name: 'Trigger, highlighted' })).toBeVisible()
  await expect(page.getByText('This action is also on My pad, which is hidden.')).toBeVisible()
  await page.getByRole('button', { name: 'Show My pad' }).click()
  await expect(page.getByRole('region', { name: 'My pad' }).getByRole('button', { name: 'Key 1, highlighted' })).toBeVisible()

  await addAircraft(page, 'Other')
  await expect(own.getByRole('button', { name: 'Trigger', exact: true })).toBeVisible()
  await expect(page.getByText('Flaps Toggle')).toHaveCount(0)
})

test('labels follow categories, single choices and temporary selection', async ({ page, app }) => {
  await openHardware(page, app.url)
  await addExampleHardware(app.url)
  await page.reload()
  const label = page.getByRole('region', { name: 'My stick' }).getByRole('button', { name: 'Flaps Toggle' })
  await expect(label).toHaveCount(1)
  await page.getByRole('button', { name: 'Hide all' }).click()
  await expect(label).toHaveCount(0)
  await page.getByRole('checkbox', { name: 'Show Example Systems' }).check()
  await expect(label).toHaveCount(1)
  await page.getByRole('button', { name: /^Example Systems/ }).click()
  await page.getByRole('checkbox', { name: 'Show label Flaps Toggle' }).uncheck()
  await expect(label).toHaveCount(0)
  await expect(page.getByRole('checkbox', { name: 'Show Example Systems' })).toHaveJSProperty('indeterminate', true)
  await page.getByRole('button', { name: 'Flaps Toggle', exact: true }).click()
  await expect(label).toHaveCount(1)
  await details(page).getByRole('button', { name: 'Close details' }).click()
  await expect(label).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Show all' })).toBeVisible()
  await expect(label).toHaveCount(0)
})

test('edits categories and an action’s groups', async ({ page, app }) => {
  await openHardware(page, app.url)
  await page.getByRole('link', { name: 'Actions & Bindings' }).click()
  await page.getByRole('button', { name: 'Categories', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit categories' })
  await dialog.getByRole('button', { name: 'Add category' }).click()
  await dialog.getByRole('textbox').last().fill('Mine')
  await dialog.getByRole('button', { name: 'Delete Example Radio 1' }).click()
  await expect(dialog).toContainText('Only the group is deleted')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()

  await page.getByRole('button', { name: 'Flaps Toggle' }).click()
  await details(page).getByRole('button', { name: 'Choose categories' }).click()
  const choose = page.getByRole('dialog', { name: 'Choose categories' })
  await choose.getByRole('checkbox', { name: 'Mine' }).check()
  await choose.getByRole('button', { name: 'Save' }).click()
  await expect(details(page)).toContainText('Mine')
  await expect(page.getByText('Example Radio 1', { exact: true })).toHaveCount(0)
})

test('protects unsaved layouts, refuses stale ones and removes a device after a warning', async ({ page, app }) => {
  await openHardware(page, app.url)
  await addExampleHardware(app.url)
  await page.reload()
  const edit = async () => {
    await page.getByRole('button', { name: 'Manage devices' }).click()
    await page.getByRole('button', { name: 'Edit layout of My stick' }).click()
  }
  await edit()
  await page.getByLabel('Device name').fill('Renamed')
  await page.getByRole('link', { name: 'Procedures' }).click()
  const leave = page.getByRole('dialog', { name: 'Discard unsaved changes?' })
  await leave.getByRole('button', { name: 'Keep editing' }).click()
  await expect(page.getByLabel('Device name')).toHaveValue('Renamed')

  const { devices } = await (await fetch(`${app.url}/api/hardware`)).json()
  const { id, version, ...device } = devices.find((item: { name: string }) => item.name === 'My stick')
  await send(app.url, `/api/hardware/${id}`, { version, device: { ...device, name: 'Newer' }, images: [] }, 'PUT')
  await page.getByRole('button', { name: 'Save layout' }).click()
  await expect(page.getByText('Nothing has been overwritten')).toBeVisible()
  await page.getByRole('button', { name: 'Discard my changes and load the newest' }).click()
  await expect(page.getByLabel('Device name')).toHaveValue('Newer')

  // Keyboard placement works without a mouse.
  await page.getByRole('button', { name: 'Area for Trigger' }).press('ArrowRight')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await leave.getByRole('button', { name: 'Discard and leave' }).click()
  await expect(page.getByRole('region', { name: 'Newer' })).toBeVisible()

  await page.getByRole('button', { name: 'Manage devices' }).click()
  await page.getByRole('button', { name: 'Remove Newer' }).click()
  const remove = page.getByRole('dialog', { name: 'Remove device?' })
  await expect(remove).toContainText('cannot be undone')
  await remove.getByRole('button', { name: 'Remove permanently' }).click()
  await expect(remove).toBeHidden()
  await expect(page.getByRole('button', { name: 'Remove Newer' })).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('region', { name: 'Newer' })).toBeHidden()
  await expect(page.getByRole('region', { name: 'My pad' })).toBeVisible()
})

test('labels can be moved to a side and ordered, or placed automatically again', async ({ page, app }, info) => {
  await openHardware(page, app.url)
  const device = await send(app.url, '/api/hardware', { name: 'My stick', dcsDevice: stick })
  const controls = [['Trigger', 'JOY_BTN1'], ['Side button', 'JOY_BTN4'], ['Pitch', 'JOY_Y']].map(([name, key], index) =>
    ({ id: `new-${index * 2 + 1}`, name, inputs: [{ id: `new-${index * 2 + 2}`, name: '', combo: { key } }] }))
  const markers = controls.map(({ id }, index) => ({ id: `new-${index + 20}`, control: id, x: 0.6 + index * 0.12, y: 0.1 + index * 0.2, width: 0.05, height: 0.05 }))
  await send(app.url, `/api/hardware/${device.id}`, {
    version: device.version, images: [], device: { name: 'My stick', dcsDevice: stick, controls, views: [{ id: 'new-30', name: 'Front', width: 300, height: 200, markers }] },
  }, 'PUT')
  await page.reload()
  const names = (side: string) => page.locator(`[data-side=${side}]`).evaluateAll((items) => items.map((item) => item.getAttribute('data-label')))
  await expect.poll(() => names('right')).toContain('Pitch')
  expect(await names('left')).toContain('Trigger')

  await page.getByRole('button', { name: 'Manage devices' }).click()
  await page.getByRole('button', { name: 'Edit layout of My stick' }).click()
  await page.getByRole('button', { name: 'Arrange labels' }).click()
  await page.getByRole('button', { name: 'Move Side button to the left' }).click()
  await page.getByRole('button', { name: 'Move Pitch to the left' }).click()
  await expect.poll(() => names('left')).toEqual(['Trigger', 'Side button', 'Pitch'])
  await page.getByRole('button', { name: 'Move Pitch up' }).click()
  await page.getByRole('button', { name: 'Move Pitch up' }).click()
  await expect(page.getByRole('button', { name: 'Move Pitch up' })).toBeDisabled()
  await page.screenshot({ path: info.outputPath('arrange.png') })
  await page.getByRole('button', { name: 'Save layout' }).click()
  await expect(page.getByRole('region', { name: 'My stick' })).toBeVisible()
  await page.reload()
  await expect.poll(() => names('left')).toEqual(['Pitch', 'Trigger', 'Side button'])

  await page.getByRole('button', { name: 'Manage devices' }).click()
  await page.getByRole('button', { name: 'Edit layout of My stick' }).click()
  await page.getByRole('button', { name: 'Arrange labels' }).click()
  await page.getByRole('button', { name: 'Place all automatically' }).click()
  await expect.poll(() => names('right')).toContain('Pitch')
})
