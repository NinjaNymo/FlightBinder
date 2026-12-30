import { networkInterfaces } from 'node:os'
import path from 'node:path'
import { expect, test as base, type Page } from '@playwright/test'
import { createGeneratedLibrary } from '../support/library.ts'
import { freePort, startServer } from '../support/server.ts'

export { expect }

type App = { url: string; dataDir: string; restart: () => Promise<void> }
export const lanAddress = Object.values(networkInterfaces()).flat().find((a) => a?.family === 'IPv4' && !a.internal)?.address

export const test = base.extend<{ app: App; missingData: boolean }>({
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

export async function addAircraft(page: Page, name: string) {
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
