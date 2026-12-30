import type { Page } from '@playwright/test'
import { keyboardReport, stickReport, throttleReport, upload } from '../support/dcs-samples.ts'
import { addAircraft } from './app.ts'

/** Sends a request as the interface does. */
export async function send(url: string, path: string, body: unknown, method = 'POST') {
  const response = await fetch(url + path, {
    method, headers: { origin: url, 'content-type': 'application/json', 'x-flightbinder-request': '1' }, body: JSON.stringify(body),
  })
  const text = await response.text()
  if (!response.ok) throw new Error(text)
  return text ? JSON.parse(text) : undefined
}

/** Opens the app with one aircraft and generated bindings. Returns the aircraft's identifier. */
export async function openWithBindings(page: Page, url: string): Promise<string> {
  await page.goto(url)
  await addAircraft(page, 'Example Trainer')
  const [aircraft] = (await (await fetch(`${url}/api/aircraft`)).json()).aircraft
  const files = upload({ 'k.html': keyboardReport(), 's.html': stickReport(), 't.html': throttleReport() })
  const { basis, newCategories } = await send(url, `/api/aircraft/${aircraft.id}/import-preview`, { files })
  await send(url, `/api/aircraft/${aircraft.id}/import`, { files, basis, pairings: [], newCategories })
  return aircraft.id
}
