import { once } from 'node:events'
import { readdir } from 'node:fs/promises'
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import path from 'node:path'
import { expect, test as base, type Page } from '@playwright/test'
import packageJson from '../../package.json' with { type: 'json' }
import { createGeneratedLibrary } from '../support/library.ts'
import { freePort, startServer } from '../support/server.ts'

type App = { url: string; dataDir: string; restart: () => Promise<void> }
const lanAddress = Object.values(networkInterfaces()).flat().find((a) => a?.family === 'IPv4' && !a.internal)?.address

const test = base.extend<{ app: App; missingData: boolean }>({
  missingData: [false, { option: true }],
  app: async ({ missingData }, use) => {
    const library = await createGeneratedLibrary()
    const port = await freePort()
    const dataDir = missingData ? path.join(library.dir, 'missing') : library.dir
    const options = { port, dataDir, hosts: lanAddress ? `${lanAddress}:${port}` : '' }
    let server = await startServer(options)
    await use({
      url: `http://127.0.0.1:${port}`,
      dataDir,
      restart: async () => {
        await server.stop()
        server = await startServer(options)
      },
    })
    await server.stop()
    await library.remove()
  },
})

async function addAircraft(page: Page, name: string) {
  const dialog = page.getByRole('dialog', { name: 'Add aircraft' })
  if (!(await dialog.isVisible())) {
    await page.getByRole('button', { name: /^Aircraft:/ }).click()
    await page.getByRole('menuitem', { name: 'Add aircraft' }).click()
  }
  await dialog.getByLabel('Name').fill(name)
  await dialog.getByRole('button', { name: 'Add aircraft' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('button', { name: `Aircraft: ${name}` })).toBeVisible()
}

async function openRename(page: Page, name: string) {
  await page.getByRole('button', { name: /^Aircraft:/ }).click()
  await page.getByRole('menuitem', { name: 'Manage aircraft' }).click()
  await page.getByRole('button', { name: `Rename ${name}` }).click()
  return page.getByRole('dialog', { name: 'Rename aircraft' })
}

const heading = (page: Page) => page.getByRole('heading', { level: 1 })

test('first use, workspaces and settings work without external requests', async ({ page, app }) => {
  const external: string[] = []
  const errors: string[] = []
  page.on('request', (request) => !request.url().startsWith(`${app.url}/`) && external.push(request.url()))
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))

  await page.goto(app.url)
  await expect(page).toHaveTitle('FlightBinder')
  await page.getByRole('button', { name: 'Add aircraft' }).click()
  await addAircraft(page, 'Example Trainer')
  for (const name of ['Procedures', 'Actions & Bindings', 'Hardware', 'Cockpit Reference']) {
    await page.getByRole('link', { name }).click()
    await expect(heading(page)).toHaveText(name)
    await expect(page.getByRole('link', { name })).toHaveAttribute('aria-current', 'page')
  }
  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByText(packageJson.version)).toBeVisible()
  expect(external).toEqual([])
  expect(errors).toEqual([])
})

test('switching aircraft keeps the section, and the choice survives reload, restart and a fresh launch', async ({ page, app }) => {
  await page.goto(app.url)
  await addAircraft(page, 'Example A')
  await addAircraft(page, 'Example B')
  await page.getByRole('link', { name: 'Hardware' }).click()
  await page.getByRole('button', { name: 'Aircraft: Example B' }).click()
  await page.getByRole('menuitemradio', { name: 'Example A' }).click()
  await expect(page.getByRole('button', { name: 'Aircraft: Example A' })).toBeVisible()
  await expect(heading(page)).toHaveText('Hardware')

  await app.restart()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Aircraft: Example A' })).toBeVisible()
  await expect(heading(page)).toHaveText('Hardware')

  const fresh = await page.context().newPage()
  await fresh.goto(app.url)
  await expect(fresh.getByRole('button', { name: 'Aircraft: Example A' })).toBeVisible()
  await expect(heading(fresh)).toHaveText('Procedures')
})

test('a hidden sidebar moves the aircraft name to the heading', async ({ page, app }) => {
  await page.goto(app.url)
  await addAircraft(page, 'Example A')
  await page.getByRole('button', { name: 'Hide sidebar' }).click()
  await expect(heading(page)).toHaveText('Example A · Procedures')
  await page.reload()
  await expect(heading(page)).toHaveText('Example A · Procedures')
  await page.getByRole('button', { name: 'Show sidebar' }).click()
  await expect(page.getByRole('navigation')).toBeVisible()
})

test('each browser keeps its own view and a stale edit cannot overwrite a newer one', async ({ page, app, browser }) => {
  await page.goto(app.url)
  await addAircraft(page, 'Original')
  const secondContext = await browser.newContext()
  const second = await secondContext.newPage()
  await second.goto(app.url)
  await second.getByRole('button', { name: 'Original', exact: true }).click()
  await second.getByRole('link', { name: 'Hardware' }).click()
  await expect(heading(page)).toHaveText('Procedures')

  const stale = await openRename(page, 'Original')
  await stale.getByLabel('Name').fill('From first')
  const newer = await openRename(second, 'Original')
  await newer.getByLabel('Name').fill('From second')
  await newer.getByRole('button', { name: 'Save' }).click()
  await expect(second.getByRole('button', { name: 'Rename From second' })).toBeVisible()

  await stale.getByRole('button', { name: 'Save' }).click()
  await expect(stale.getByRole('alert')).toContainText('Nothing has been overwritten')
  await expect(stale.getByRole('alert')).toContainText('From second')
  await stale.getByRole('button', { name: 'Use my name' }).click()
  await expect(page.getByRole('button', { name: 'Rename From first' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Aircraft: From first' })).toBeVisible()
  await secondContext.close()
})

test('removing an aircraft needs confirmation and leaves the others', async ({ page, app }, info) => {
  await page.goto(app.url)
  await addAircraft(page, 'Keep')
  await addAircraft(page, 'Unwanted')
  await page.getByRole('button', { name: 'Aircraft: Unwanted' }).click()
  await page.getByRole('menuitem', { name: 'Manage aircraft' }).click()
  await page.getByRole('button', { name: 'Remove Unwanted' }).click()
  const warning = page.getByRole('dialog', { name: 'Remove aircraft?' })
  await expect(warning.getByRole('alert')).toContainText('permanently deleted')
  await expect(warning.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.screenshot({ path: info.outputPath('remove.png') })
  await warning.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Remove Unwanted' }).click()
  await warning.getByRole('button', { name: 'Remove permanently' }).click()
  await expect(page.getByRole('button', { name: 'Remove Keep' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove Unwanted' })).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Choose an aircraft' })).toBeVisible()
  expect(await readdir(path.join(app.dataDir, 'aircraft'))).toHaveLength(1)
})

test('an unknown aircraft is never replaced silently', async ({ page, app }) => {
  await page.goto(app.url)
  await addAircraft(page, 'Example A')
  await page.goto(`${app.url}/#/hardware?aircraft=6f1c2f0e-3c1b-4b57-9f0a-0d6c1f7f2a11`)
  await expect(page.getByRole('alert')).toContainText('no longer in the library')
  await expect(page.getByRole('button', { name: 'Aircraft: none selected' })).toBeVisible()
})

test('saves over plain HTTP at a LAN address with a stable identifier', async ({ page, app }) => {
  test.skip(!lanAddress, 'This computer has no LAN address')
  await page.goto(app.url.replace('127.0.0.1', lanAddress!))
  expect(await page.evaluate(() => window.isSecureContext)).toBe(false)
  await addAircraft(page, 'Example A')
  const address = page.url()
  const [id] = await readdir(path.join(app.dataDir, 'aircraft'))
  expect(address).toContain(id)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Aircraft: Example A' })).toBeVisible()
  expect(page.url()).toBe(address)
})

test('another website cannot change data through the browser', async ({ page, app }) => {
  const other = createServer((_request, response) => response.setHeader('content-type', 'text/html').end('<p>Other site</p>')).listen(0, '127.0.0.1')
  await once(other, 'listening')
  try {
    await page.goto(`http://127.0.0.1:${(other.address() as { port: number }).port}`)
    const outcomes = await page.evaluate(async (target) => {
      const body = JSON.stringify({ name: 'Injected' })
      const attempts: RequestInit[] = [
        { method: 'POST', mode: 'no-cors', body },
        { method: 'POST', body, headers: { 'content-type': 'application/json', 'x-flightbinder-request': '1' } },
      ]
      return Promise.all(attempts.map((init) => fetch(target, init).then((r) => r.type, () => 'blocked')))
    }, `${app.url}/api/aircraft`)
    expect(outcomes).toEqual(['opaque', 'blocked'])
  } finally {
    other.close()
  }
  await page.goto(app.url)
  await expect(page.getByRole('heading', { name: 'Your aircraft library is empty' })).toBeVisible()
})

test('a failed save keeps the typed name and can be retried', async ({ page, app }) => {
  await page.goto(app.url)
  await page.getByRole('button', { name: 'Add aircraft' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name').fill('Example A')
  await page.route('**/api/aircraft', (route) => route.abort())
  await dialog.getByRole('button', { name: 'Add aircraft' }).click()
  await expect(dialog.getByRole('alert')).toContainText('cannot be reached')
  await expect(dialog.getByLabel('Name')).toHaveValue('Example A')
  await page.unroute('**/api/aircraft')
  await dialog.getByRole('button', { name: 'Add aircraft' }).click()
  await expect(page.getByRole('button', { name: 'Aircraft: Example A' })).toBeVisible()
})

test.describe('without a content folder', () => {
  test.use({ missingData: true })
  test('explains the storage problem', async ({ page, app }) => {
    await page.goto(app.url)
    await expect(page.getByRole('alert')).toContainText('nothing can be saved')
    await expect(page.getByRole('alert')).toContainText('does not exist')
  })
})

for (const viewport of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
  test(`fits ${viewport.width} x ${viewport.height}`, async ({ page, app }, info) => {
    await page.setViewportSize(viewport)
    await page.goto(app.url)
    await addAircraft(page, 'Example Trainer')
    const size = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight])
    expect(size).toEqual([viewport.width, viewport.height])
    await page.screenshot({ path: info.outputPath('workspace.png') })
    await page.getByRole('button', { name: 'Aircraft: Example Trainer' }).click()
    await page.screenshot({ path: info.outputPath('menu.png') })
    await page.getByRole('menuitem', { name: 'Manage aircraft' }).click()
    await page.getByRole('button', { name: 'Rename Example Trainer' }).click()
    await page.screenshot({ path: info.outputPath('dialog.png') })
  })
}
