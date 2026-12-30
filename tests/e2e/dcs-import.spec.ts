import { expect, test, addAircraft } from './app.ts'
import { ids, keyboardReport, report, stick, stickProfile, stickReport, throttle, throttleReport } from '../support/dcs-samples.ts'
import type { Page } from '@playwright/test'

const file = (name: string, content: string) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(content) })
const reports = () => [file('k.html', keyboardReport()), file('s.html', stickReport()), file('t.html', throttleReport())]

async function openActions(page: Page, url: string) {
  await page.goto(url)
  await addAircraft(page, 'Example Trainer')
  await page.getByRole('link', { name: 'Actions & Bindings' }).click()
}
async function review(page: Page, files: ReturnType<typeof reports>) {
  await page.getByRole('button', { name: /^Import( DCS files)?$/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('HTML reports and Lua profiles').setInputFiles(files)
  await expect(dialog.getByRole('checkbox', { name: /These files are for/ })).toBeVisible()
  return dialog
}
async function accept(dialog: Awaited<ReturnType<typeof review>>) {
  await dialog.getByRole('checkbox', { name: /These files are for/ }).check()
  await dialog.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(dialog).toBeHidden()
}
const row = (page: Page, name: string) => page.getByRole('row').filter({ has: page.getByRole('button', { name, exact: true }) })

test('imports reports with a profile and shows bindings, axes and details', async ({ page, app }, info) => {
  const errors: string[] = []
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  await openActions(page, app.url)
  const dialog = await review(page, [file('own.diff.lua', stickProfile), ...reports()])

  const pairing = dialog.getByLabel(/own\.diff\.lua/)
  await expect(pairing).toHaveValue(stick)
  await pairing.selectOption(throttle)
  await expect(dialog.getByRole('alert')).toContainText('does not match Example Throttle')
  await dialog.getByRole('checkbox', { name: /These files are for/ }).check()
  await expect(dialog.getByRole('button', { name: 'Import', exact: true })).toBeDisabled()
  await pairing.selectOption(stick)
  await page.screenshot({ path: info.outputPath('review.png') })
  await accept(dialog)

  await expect(page.getByRole('status')).toHaveText('6 of 6 actions')
  await expect(row(page, 'Flaps Toggle')).toContainText('LCtrl + 7')
  await expect(row(page, 'Flaps Toggle')).toContainText('JOY_BTN1or')
  await page.getByLabel('Assignment').selectOption('unassigned')
  await expect(page.getByText('No action matches')).toBeVisible()
  await page.getByLabel('Assignment').selectOption('all')
  await page.getByLabel('Category').selectOption({ label: 'Example Radio 1' })
  await expect(page.getByRole('status')).toHaveText('1 of 6 actions')
  await page.getByLabel('Category').selectOption('')

  await page.getByRole('button', { name: 'Flaps Toggle' }).click()
  const details = page.getByRole('complementary', { name: 'Action details' })
  await expect(details).toContainText('Default removed: JOY_BTN3')
  await details.getByRole('button', { name: 'Edit alias and description' }).click()
  const editor = page.getByRole('dialog', { name: 'Edit alias and description' })
  await editor.getByLabel('Alias').fill('My flaps')
  await page.keyboard.press('Escape')
  await expect(editor.getByRole('alert')).toContainText('Discard your changes?')
  await editor.getByRole('button', { name: 'Keep editing' }).click()
  await editor.getByRole('button', { name: 'Save' }).click()
  await expect(row(page, 'Flaps Toggle')).toContainText('My flaps')
  await page.getByLabel('Search actions').fill('my fl')
  await expect(page.getByRole('status')).toHaveText('1 of 6 actions')
  await page.reload()
  await expect(details).toContainText('My flaps')

  await page.getByRole('button', { name: 'Axis settings' }).click()
  await expect(row(page, 'Example Pitch')).toContainText('0.25')
  await expect(row(page, 'Example Zoom')).toContainText('Unknown, no profile imported')
  expect(errors).toEqual([])
})

test('cancelling a reimport changes nothing, and accepting updates only that device', async ({ page, app }) => {
  await openActions(page, app.url)
  await accept(await review(page, reports()))
  const changed = [file('s.html', report(stick, { [ids.flaps]: 'JOY_BTN9' }))]

  const cancelled = await review(page, changed)
  await expect(cancelled).toContainText(/kept from before: Example Throttle .*, Keyboard/)
  await cancelled.getByRole('button', { name: 'Cancel' }).click()
  await expect(row(page, 'Flaps Toggle')).toContainText('JOY_BTN1')

  await accept(await review(page, changed))
  await expect(row(page, 'Flaps Toggle')).toContainText('JOY_BTN9')
  await expect(row(page, 'Flaps Toggle')).toContainText('LCtrl + 7')
  await expect(row(page, 'Lights & Signals')).toContainText('JOY_BTN1')
})

test('leaves out unusable files, marks partial devices and hides devices per browser', async ({ page, app }) => {
  await openActions(page, app.url)
  const dialog = await review(page, [file('other.html', '<p>Other</p>'), file('own.diff.lua', stickProfile)])
  await dialog.getByRole('button', { name: 'Leave out other.html' }).click()
  await dialog.getByLabel('Device name, exactly as DCS shows it').fill('Example Stick')
  await accept(dialog)
  await expect(page.getByRole('columnheader', { name: 'Example Stick Incomplete' })).toBeVisible()

  await page.getByRole('checkbox', { name: 'Example Stick' }).uncheck()
  await expect(page.getByRole('columnheader', { name: /Example Stick/ })).toBeHidden()
  await expect(row(page, 'Flaps Toggle')).toContainText('Assigned on a hidden device')
  await page.reload()
  await expect(page.getByRole('checkbox', { name: 'Example Stick' })).not.toBeChecked()
})

test('switching aircraft never shows the previous bindings', async ({ page, app }) => {
  await openActions(page, app.url)
  await accept(await review(page, reports()))
  await page.getByRole('button', { name: 'Flaps Toggle' }).click()
  await addAircraft(page, 'Other')
  await expect(page.getByRole('heading', { name: 'No DCS actions yet' })).toBeVisible()
  await expect(page.getByText('Flaps Toggle')).toBeHidden()
})

test('an import window stays open while the first import is still loading', async ({ page, app }) => {
  await openActions(page, app.url)
  await expect(page.getByRole('heading', { name: 'No DCS actions yet' })).toBeVisible()
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/bindings', async (route) => {
    await held
    await route.continue()
  })
  await accept(await review(page, reports()))
  const dialog = await review(page, [file('s.html', report(stick, { [ids.flaps]: 'JOY_BTN9' }))])
  release()
  await expect(page.getByText('6 of 6 actions')).toBeVisible()
  await expect(dialog.getByRole('checkbox', { name: /These files are for/ })).toBeVisible()
})
