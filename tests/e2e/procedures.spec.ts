import type { Page } from '@playwright/test'
import { emptyStep } from '../../src/procedures/document.ts'
import { ids } from '../support/dcs-samples.ts'
import { png } from '../support/images.ts'
import { expect, test } from './app.ts'
import { openWithBindings, send } from './content.ts'

const picture = (name: string) => ({ name, mimeType: 'image/png', buffer: png(300, 200) })
const editor = (page: Page, step: number, part = 'Instruction') => page.getByRole('textbox', { name: `${part} of step ${step}` })
const picker = (page: Page) => page.getByRole('dialog', { name: 'Insert reference' })
const step = (page: Page, number: number) => page.getByRole('listitem').filter({ has: page.getByRole('button', { name: `Go to step ${number}`, exact: true }) })

async function mention(page: Page, search: string, option: RegExp) {
  await page.keyboard.type('@')
  await page.getByRole('combobox', { name: 'Search actions and cockpit items' }).fill(search)
  await picker(page).getByRole('option', { name: option }).click()
  await expect(picker(page)).toBeHidden()
}
const entry = (name: string, kind: string, extra: object = {}) => ({ entry: { name, kind, location: 'Left console', description: 'Example notes', images: [], actions: [], ...extra }, uploads: [] })

test('writes a step with mixed mentions, creates missing items in place and reads it back', async ({ page, app }, info) => {
  const errors: string[] = []
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  const aircraft = await openWithBindings(page, app.url)
  await send(app.url, `/api/aircraft/${aircraft}/cockpit`, entry('Panel switch', 'control'))
  await page.reload()
  await page.getByRole('button', { name: 'Create procedure' }).click()
  await page.getByLabel('Procedure name').fill('Cold Start')

  await editor(page, 1).click()
  await page.keyboard.type('Use ')
  await mention(page, 'flaps', /Flaps Toggle/)
  await page.keyboard.type(' and ')
  await mention(page, 'radio sel', /Radio Select/)
  await page.keyboard.type(', set ')
  await mention(page, 'panel', /Panel switch/)
  await page.keyboard.type(', then read ')

  // An unknown instrument is created without leaving the sentence.
  await page.keyboard.type('@')
  await page.keyboard.type('Voltmeter')
  await picker(page).getByRole('option', { name: 'Create “Voltmeter”' }).click()
  const create = page.getByRole('dialog', { name: 'New cockpit entry' })
  await expect(create.getByLabel('Name')).toHaveValue('Voltmeter')
  await create.getByRole('button', { name: 'Save entry' }).click()
  await expect(create).toBeHidden()
  await page.keyboard.type(' now')
  await expect(editor(page, 1)).toHaveText('Use Flaps Toggle and Radio Select, set Panel switch, then read Voltmeter now')

  // Cancelling leaves the sentence and the cursor as they were.
  await page.keyboard.type('@Nothing')
  await picker(page).getByRole('option', { name: 'Create “Nothing”' }).click()
  await create.getByRole('button', { name: 'Cancel' }).click()
  await create.getByRole('button', { name: 'Discard' }).click({ timeout: 500 }).catch(() => {})
  await expect(create).toBeHidden()
  await page.keyboard.type('.')
  await expect(editor(page, 1)).toHaveText(/Voltmeter now\.$/)

  // One mention gets an expected state. Enter starts the next step.
  await editor(page, 1).getByText('Panel switch').click()
  await page.getByLabel('Expected state').fill('ON')
  await expect(editor(page, 1)).toContainText('Panel switch → ON')
  await editor(page, 1).press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Check ')
  await mention(page, 'volt', /Voltmeter/)
  await page.getByLabel('Type').selectOption('verification')
  await page.screenshot({ path: info.outputPath('editor.png') })
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('status').getByText('Saved')).toBeVisible()
  await page.getByRole('button', { name: 'Done' }).click()

  // Learning mode shows the bindings, and every mention opens its own item.
  await page.reload()
  await expect(step(page, 1)).toContainText('LCtrl + 7')
  await step(page, 2).click()
  for (const [name, region, text] of [
    ['Flaps Toggle', 'Action details', 'JOY_BTN1'], ['Radio Select', 'Action details', 'RShift + -'],
    ['Panel switch → ON', 'Cockpit details', 'At this step: ON'],
  ] as const) {
    await step(page, 1).getByRole('button', { name, exact: true }).click()
    const details = page.getByRole('complementary', { name: region })
    await expect(details).toContainText(text)
    await expect(details.getByRole('link', { name: 'Cold Start' })).toBeVisible()
    await expect(step(page, 2)).toHaveAttribute('aria-current', 'step')
  }
  await page.getByRole('button', { name: 'Close details' }).click()
  // A step that only checks an instrument never asks for a key.
  await expect(step(page, 2)).toContainText('Check')
  await expect(step(page, 2)).not.toContainText(/binding|assigned/i)
  await page.screenshot({ path: info.outputPath('learn.png') })
  expect(errors).toEqual([])
})

test('keeps every letter typed right after a mention, even when the screen redraws slowly', async ({ page, app }) => {
  await page.addInitScript(() => { window.requestAnimationFrame = (callback) => window.setTimeout(() => callback(performance.now()), 400) })
  await openWithBindings(page, app.url)
  await page.reload()
  await page.getByRole('button', { name: 'Create procedure' }).click()
  await editor(page, 1).click()
  await mention(page, 'flaps', /Flaps Toggle/)
  await page.keyboard.type(' and ')
  await mention(page, 'radio sel', /Radio Select/)
  await page.keyboard.type(' or @')
  await page.keyboard.press('Escape')
  await page.keyboard.type('none')
  await expect(editor(page, 1)).toHaveText('Flaps Toggle and Radio Select or none')
})

test('moves through steps with buttons and arrow keys, and resumes after a reload and later', async ({ page, app }) => {
  const aircraft = await openWithBindings(page, app.url)
  const steps = Array.from({ length: 12 }, (_, index) => ({ ...emptyStep(`new-${index + 2}`), instruction: [{ text: `Do thing ${index + 1}` }], details: ['A', 'B', 'C', 'D'].map((text) => ({ paragraph: [{ text }] })) }))
  await send(app.url, `/api/aircraft/${aircraft}/procedures`, { procedure: { name: 'Example', sections: [{ id: 'new-1', name: '', steps }] }, uploads: [] })
  await page.reload()
  await page.getByRole('button', { name: 'Learn Example' }).click()
  await page.getByRole('button', { name: 'Next' }).click()
  for (let index = 0; index < 7; index++) await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByText('Step 8 of 12')).toBeVisible()
  await expect(step(page, 8)).toBeInViewport()
  await page.reload()
  await expect(page.getByText('Step 8 of 12')).toBeVisible()
  await expect(step(page, 8)).toBeInViewport()
  // Moving through steps is not a page visit, so Back leaves the procedure.
  await page.goBack()
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible()
  await page.goto('about:blank')
  await page.goto(app.url)
  await expect(page.getByText('Step 8: Do thing 8')).toBeVisible()
  await page.getByRole('button', { name: 'Resume' }).click()
  await expect(page.getByText('Step 8 of 12')).toBeVisible()
})

test('organizes steps, protects unsaved work and never overwrites a newer version', async ({ page, app }) => {
  const aircraft = await openWithBindings(page, app.url)
  const steps = ['One', 'Two', 'Three'].map((text, index) => ({ ...emptyStep(`new-${index + 2}`), instruction: [{ text }] }))
  const saved = await send(app.url, `/api/aircraft/${aircraft}/procedures`, { procedure: { name: 'Example', sections: [{ id: 'new-1', name: '', steps }] }, uploads: [] })
  await page.reload()
  await page.getByRole('button', { name: 'Edit Example' }).click()
  await page.getByRole('button', { name: 'Add section' }).click()
  await page.getByLabel('Name of section 2').fill('Later')
  await editor(page, 4).click()
  await page.keyboard.type('Four')
  const later = page.getByRole('region', { name: 'Later' })
  // Drag a step into the other section.
  await page.getByTitle('Drag to move').first().dragTo(later.getByTitle('Drag to move'))
  await expect(later.getByRole('listitem')).toHaveCount(2)
  await expect(later).toContainText('One')

  await page.getByRole('button', { name: 'Preview' }).click()
  await expect(step(page, 3)).toContainText('One')
  await page.getByRole('link', { name: 'Hardware' }).click()
  await page.getByRole('dialog', { name: 'Discard unsaved changes?' }).getByRole('button', { name: 'Keep editing' }).click()
  await page.getByRole('button', { name: 'Back to editing' }).click()
  await expect(later).toContainText('One')

  const { id, version, ...rest } = saved
  await send(app.url, `/api/aircraft/${aircraft}/procedures/${id}`, { version, procedure: { ...rest, name: 'Newer' }, uploads: [] }, 'PUT')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Nothing has been overwritten')).toBeVisible()
  await page.getByRole('button', { name: 'Save mine instead' }).click()
  await expect(page.getByRole('status').getByText('Saved')).toBeVisible()
  const { procedures } = await (await fetch(`${app.url}/api/aircraft/${aircraft}/content`)).json()
  expect(procedures[0].name).toBe('Example')
  expect(procedures[0].sections.map((section: { steps: unknown[] }) => section.steps.length)).toEqual([2, 2])
})

test('adds details and an annotated picture to a step, and pictures to an action', async ({ page, app }, info) => {
  const aircraft = await openWithBindings(page, app.url)
  const flaps = { reference: { kind: 'action', id: ids.beacon, label: 'Beacon' } }
  await send(app.url, `/api/aircraft/${aircraft}/procedures`, { procedure: { name: 'Example', sections: [{ id: 'new-1', name: '', steps: [{ ...emptyStep('new-2'), instruction: [flaps] }] }] }, uploads: [] })
  await page.reload()
  await page.getByRole('button', { name: 'Edit Example' }).click()
  const details = editor(page, 1, 'Details')
  expect((await details.boundingBox())!.height).toBeGreaterThan(80)
  await details.click()
  await page.keyboard.type('First line')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Second line')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('Third line')
  await page.getByLabel('Add pictures').setInputFiles(picture('panel.png'))
  await page.getByLabel('Caption of picture 1').fill('Panel')
  await page.getByRole('button', { name: 'Annotate', exact: true }).click()
  const draw = page.getByRole('dialog', { name: 'Annotate picture' })
  const box = (await draw.getByTestId('drawing').boundingBox())!
  await page.mouse.move(box.x + 50, box.y + 50)
  await page.mouse.down()
  await page.mouse.move(box.x + 200, box.y + 150, { steps: 4 })
  await page.mouse.up()
  await draw.getByRole('button', { name: 'text' }).click()
  await draw.getByLabel('Text to place').fill('Here')
  await draw.getByTestId('drawing').click({ position: { x: 250, y: 200 } })
  await expect(draw.getByRole('button', { name: /Remove annotation/ })).toHaveCount(2)
  await page.screenshot({ path: info.outputPath('draw.png') })
  await draw.getByRole('button', { name: 'Done' }).click()

  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('status').getByText('Saved')).toBeVisible()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(step(page, 1).locator('.rich-text p')).toHaveText(['First line', 'Second line', 'Third line'])
  await step(page, 1).getByRole('button', { name: 'Enlarge Panel' }).click()
  await page.getByRole('dialog', { name: 'Panel' }).getByRole('button', { name: 'Close' }).click()

  // The action's own pictures are available from every step that mentions it.
  await step(page, 1).getByRole('button', { name: 'Beacon' }).click()
  const action = page.getByRole('complementary', { name: 'Action details' })
  await expect(action.getByRole('heading', { name: 'Cockpit reference' })).toHaveCount(0)
  await action.getByRole('button', { name: 'Edit action' }).click()
  const pictures = page.getByRole('dialog', { name: 'Edit action' })
  await pictures.getByRole('tab', { name: 'Cockpit pictures' }).click()
  await pictures.getByLabel('Add pictures').setInputFiles(picture('beacon.png'))
  await pictures.getByLabel('State shown in picture 1').fill('Lit')
  await pictures.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(action.getByRole('button', { name: 'Enlarge Lit' })).toBeVisible()
})

test('manages cockpit entries, and a deleted one stays named and marked in its steps', async ({ page, app }) => {
  const aircraft = await openWithBindings(page, app.url)
  await page.getByRole('link', { name: 'Cockpit Reference' }).click()
  await page.getByRole('button', { name: 'Add entry' }).click()
  const dialog = page.getByRole('dialog', { name: 'New cockpit entry' })
  await dialog.getByLabel('Name').fill('Beacon switch')
  await dialog.getByLabel('Location').fill('Right console')
  await dialog.getByRole('tab', { name: 'Related actions' }).click()
  await dialog.getByRole('button', { name: 'Add related action' }).click()
  await dialog.getByRole('combobox', { name: /Search/ }).fill('beac')
  await dialog.getByRole('option', { name: /Beacon/ }).click()
  await dialog.getByRole('tab', { name: 'Pictures' }).click()
  await dialog.getByLabel('Add pictures').setInputFiles(picture('switch.png'))
  await dialog.getByLabel('Caption of picture 1').fill('Where it is')
  await dialog.getByRole('button', { name: 'Save entry' }).click()
  const details = page.getByRole('complementary', { name: 'Cockpit details' })
  await expect(details).toContainText('Where it is')
  await expect(details).toContainText('JOY_BTN4')

  const { cockpit } = await (await fetch(`${app.url}/api/aircraft/${aircraft}/content`)).json()
  const reference = { kind: 'cockpit', id: cockpit[0].id, label: 'Beacon switch', state: 'ON' }
  await send(app.url, `/api/aircraft/${aircraft}/procedures`, { procedure: { name: 'Example', sections: [{ id: 'new-1', name: '', steps: [{ ...emptyStep('new-2'), instruction: [{ text: 'Set ' }, { reference }] }] }] }, uploads: [] })
  await page.reload()
  await details.getByRole('button', { name: 'Edit entry' }).click()
  await page.getByRole('dialog', { name: 'Edit cockpit entry' }).getByRole('button', { name: 'Delete entry' }).click()
  const remove = page.getByRole('dialog', { name: 'Delete entry?' })
  await expect(remove).toContainText('It is used in Example')
  await remove.getByRole('button', { name: 'Delete permanently' }).click()
  await expect(page.getByRole('heading', { name: 'No cockpit entries yet' })).toBeVisible()

  await page.getByRole('link', { name: 'Procedures' }).click()
  await page.getByRole('button', { name: 'Edit Example' }).click()
  await expect(editor(page, 1)).toHaveText('Set Beacon switch → ON')
  await editor(page, 1).getByText('Beacon switch').click()
  await expect(page.getByRole('group', { name: 'Reference to Beacon switch' })).toContainText('no longer available')
  await page.getByRole('button', { name: 'Choose another' }).click()
  await page.getByRole('combobox', { name: 'Search actions and cockpit items' }).fill('beacon')
  await page.keyboard.press('Enter')
  await expect(editor(page, 1)).toHaveText('Set Beacon')
})
