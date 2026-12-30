import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { networkInterfaces } from 'node:os'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import packageJson from '../../package.json' with { type: 'json' }
import { createGeneratedLibrary } from '../support/library.ts'

async function freePort(): Promise<number> {
  const server = createServer().listen(0)
  await once(server, 'listening')
  const { port } = server.address() as { port: number }
  server.close()
  await once(server, 'close')
  return port
}

/** Runs the real server process against a temporary library. */
async function withServer(run: (port: number) => Promise<void>, options: { missingData?: boolean; host?: string } = {}) {
  const library = await createGeneratedLibrary()
  const port = await freePort()
  const server = spawn(process.execPath, ['src/server/main.ts'], {
    env: {
      ...process.env,
      FLIGHTBINDER_PORT: String(port),
      FLIGHTBINDER_DATA_DIR: options.missingData ? path.join(library.dir, 'missing') : library.dir,
      FLIGHTBINDER_ALLOWED_HOSTS: options.host ? `${options.host}:${port}` : '',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const exited = once(server, 'exit')
  try {
    await new Promise<void>((resolve, reject) => {
      server.stdout.on('data', (text) => String(text).includes('Listening') && resolve())
      server.once('exit', () => reject(new Error('The server stopped during startup')))
    })
    await run(port)
  } finally {
    server.kill()
    await exited
    await library.remove()
  }
}

function recordExternalRequests(page: Page, origin: string) {
  const external: string[] = []
  page.on('request', (request) => {
    if (!request.url().startsWith(`${origin}/`)) external.push(request.url())
  })
  return external
}

test('opens without a login, shows the version and stays local', async ({ page }) => {
  await withServer(async (port) => {
    const origin = `http://127.0.0.1:${port}`
    const external = recordExternalRequests(page, origin)
    const errors: string[] = []
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))

    await page.goto(origin, { waitUntil: 'networkidle' })
    await expect(page).toHaveTitle('FlightBinder')
    await expect(page.getByText(`Version ${packageJson.version}`)).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Storage ready' })).toBeVisible()
    expect(external).toEqual([])
    expect(errors).toEqual([])
  })
})

test('works over plain HTTP at a LAN address', async ({ page }) => {
  const address = Object.values(networkInterfaces()).flat().find((a) => a?.family === 'IPv4' && !a.internal)?.address
  test.skip(!address, 'This computer has no LAN address')
  await withServer(
    async (port) => {
      await page.goto(`http://${address}:${port}`)
      expect(await page.evaluate(() => window.isSecureContext)).toBe(false)
      await expect(page.getByRole('heading', { name: 'Storage ready' })).toBeVisible()
    },
    { host: address },
  )
})

test('explains a storage problem', async ({ page }) => {
  await withServer(
    async (port) => {
      await page.goto(`http://127.0.0.1:${port}`)
      await expect(page.getByRole('alert')).toContainText('nothing can be saved')
      await expect(page.getByRole('alert')).toContainText('does not exist')
    },
    { missingData: true },
  )
})

for (const viewport of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
  test(`fits ${viewport.width} x ${viewport.height}`, async ({ page }, info) => {
    await page.setViewportSize(viewport)
    await withServer(async (port) => {
      await page.goto(`http://127.0.0.1:${port}`)
      await expect(page.getByRole('heading', { name: 'Storage ready' })).toBeVisible()
      const size = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight])
      expect(size).toEqual([viewport.width, viewport.height])
      await page.screenshot({ path: info.outputPath('shell.png') })
    })
  })
}
