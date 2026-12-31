import type { Page } from '@playwright/test'
import { emptyStep } from '../../src/procedures/document.ts'
import { ids } from '../support/dcs-samples.ts'
import { png } from '../support/images.ts'
import { expect, test } from './app.ts'
import { openWithBindings, send } from './content.ts'

const panel = (page: Page) => page.getByRole('complementary', { name: 'Action details' })
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Edit action' })
const tab = (page: Page, name: string) => dialog(page).getByRole('tab', { name }).click()
const picture = (name: string) => ({ name, mimeType: 'image/png', buffer: png(300, 200) })
const open = async (page: Page, aircraft: string, action: string) => {
  await page.goto(`${page.url().split('#')[0]}#/actions?aircraft=${aircraft}&action=${action}`)
  await expect(panel(page)).toBeVisible()
}
const saved = async (url: string, aircraft: string) => {
  const load = async (part: string) => (await fetch(`${url}/api/aircraft/${aircraft}/${part}`)).json()
  const [bindings, content] = await Promise.all([load('bindings'), load('content')])
  return { bindings, action: bindings.actions.find(({ id }: { id: string }) => id === ids.flaps), images: content.actionImages[0]?.images ?? [] }
}

test('edits an action in tabs that are saved or discarded together', async ({ page, app }) => {
  const aircraft = await openWithBindings(page, app.url)
  await open(page, aircraft, ids.flaps)
  const before = await saved(app.url, aircraft)
  const edit = async () => {
    await panel(page).getByRole('button', { name: 'Edit action' }).click()
    await expect(dialog(page).getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
    await dialog(page).getByLabel('Alias').fill('My flaps')
    await dialog(page).getByLabel('Description').fill('First line\nSecond line')
    await tab(page, 'Categories')
    await dialog(page).getByRole('checkbox', { name: 'Example Radio', exact: true }).check()
    await tab(page, 'Cockpit pictures')
    await dialog(page).getByLabel('Add pictures').setInputFiles([picture('a.png'), picture('b.png')])
    await dialog(page).getByLabel('Caption of picture 2').fill('Second')
    await tab(page, 'General')
    await expect(dialog(page).getByLabel('Description')).toHaveValue('First line\nSecond line')
    await tab(page, 'Cockpit pictures')
    await expect(dialog(page).getByLabel('Caption of picture 2')).toHaveValue('Second')
  }

  await edit()
  await dialog(page).getByRole('button', { name: 'Cancel' }).click()
  await dialog(page).getByRole('button', { name: 'Discard' }).click()
  await expect(dialog(page)).toBeHidden()
  expect(await saved(app.url, aircraft)).toEqual(before)

  await edit()
  await dialog(page).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog(page)).toBeHidden()
  await expect(panel(page)).toContainText('My flaps')
  await expect(panel(page)).toContainText('Second line')
  await expect(panel(page).getByRole('list', { name: 'Categories' }).getByRole('listitem')).toHaveText(['Example Radio', 'Example Systems'])
  await expect(panel(page).getByRole('button', { name: /^Enlarge/ })).toHaveCount(2)
  // Focus returns to the pencil, so the keyboard can continue from there.
  await expect(panel(page).getByRole('button', { name: 'Edit action' })).toBeFocused()
})

test('keeps newer changes from elsewhere until the pilot decides', async ({ page, app }) => {
  const aircraft = await openWithBindings(page, app.url)
  await open(page, aircraft, ids.flaps)
  await panel(page).getByRole('button', { name: 'Edit action' }).click()
  await dialog(page).getByLabel('Alias').fill('Mine')
  const { bindings, action } = await saved(app.url, aircraft)
  const all = bindings.categories.map(({ id }: { id: string }) => id)
  await send(app.url, `/api/aircraft/${aircraft}/actions`, {
    action: ids.flaps, details: { version: action.version, alias: 'Theirs', description: 'Newer' }, categories: { categories: all, previous: action.categories },
  }, 'PUT')

  await dialog(page).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog(page).getByRole('alert')).toContainText('Saved alias: Theirs')
  expect((await saved(app.url, aircraft)).action.alias).toBe('Theirs')
  await expect(dialog(page).getByLabel('Alias')).toHaveValue('Mine')
  await dialog(page).getByRole('button', { name: 'Save mine instead' }).click()
  await expect(dialog(page)).toBeHidden()
  // The categories were not edited here, so the newer ones stay.
  expect((await saved(app.url, aircraft)).action).toMatchObject({ alias: 'Mine', description: '', categories: all })
})

test('keeps metadata at the bottom, and below the content when that is taller', async ({ page, app }) => {
  const aircraft = await openWithBindings(page, app.url)
  const base = page.url().split('#')[0]
  const measure = () => panel(page).evaluate((element) => {
    const box = element.getBoundingClientRect()
    const footer = element.querySelector('footer')!.getBoundingClientRect()
    const above = element.querySelector('footer')!.previousElementSibling!.getBoundingClientRect()
    return { fromBottom: Math.round(box.bottom - footer.bottom), gap: Math.round(footer.top - above.bottom), scrolls: element.scrollHeight > element.clientHeight, sideways: element.scrollWidth > element.clientWidth }
  })

  // Little content: no empty headings, and the free space lies above the metadata.
  const zoom = (await saved(app.url, aircraft)).bindings.actions.find(({ id }: { id: string }) => id === ids.zoom)
  await send(app.url, `/api/aircraft/${aircraft}/actions`, { action: ids.zoom, categories: { categories: [], previous: zoom.categories } }, 'PUT')
  await open(page, aircraft, ids.zoom)
  for (const name of ['Cockpit reference', 'Categories', 'DCS identifier']) await expect(panel(page).getByRole('heading', { name })).toHaveCount(0)
  await expect(panel(page).getByRole('list', { name: 'Categories' })).toHaveCount(0)
  await expect(panel(page)).toContainText(`DCS ID${ids.zoom}`)
  const sparse = await measure()
  expect(sparse).toMatchObject({ scrolls: false, sideways: false })
  expect(sparse.fromBottom).toBeLessThan(25)
  expect(sparse.gap).toBeGreaterThan(100)

  // Much content: everything follows naturally and can be scrolled to.
  const { bindings, action } = await saved(app.url, aircraft)
  const names = Array.from({ length: 12 }, (_, index) => ({ name: `Example group with a longer name ${index + 1}`, color: '#6fb1e0' }))
  await send(app.url, `/api/aircraft/${aircraft}/categories`, { version: bindings.categoriesVersion, categories: [...bindings.categories.map(({ id, name, color }: Record<string, string>) => ({ id, name, color })), ...names] }, 'PUT')
  const categories = (await saved(app.url, aircraft)).bindings.categories.map(({ id }: { id: string }) => id)
  const images = [1, 2, 3].map((number) => ({ id: `new-${number}`, width: 300, height: 200, caption: `Picture ${number}`, annotations: [] }))
  await send(app.url, `/api/aircraft/${aircraft}/actions`, {
    action: ids.flaps,
    details: { version: action.version, alias: 'A long alias '.repeat(5), description: 'A long description. '.repeat(60) + 'x'.repeat(200) },
    categories: { categories, previous: action.categories },
    pictures: { images, previous: [], uploads: images.map(({ id }) => ({ id, content: png(300, 200).toString('base64') })) },
  }, 'PUT')
  await send(app.url, '/api/hardware', { name: 'My stick' })
  const reference = { kind: 'action', id: ids.flaps, label: 'Flaps Toggle' }
  const { id: procedureId } = await send(app.url, `/api/aircraft/${aircraft}/procedures`, { procedure: { name: 'Example', sections: [{ id: 'new-1', name: '', steps: [{ ...emptyStep('new-2'), instruction: [{ reference }] }] }] }, uploads: [] })

  const views = [`actions?aircraft=${aircraft}&action=${ids.flaps}`, `hardware?aircraft=${aircraft}&action=${ids.flaps}`, `procedures?aircraft=${aircraft}&procedure=${procedureId}`]
  for (const view of views) {
    await page.goto(`${base}#/${view}`)
    if (view.startsWith('procedures')) await page.getByRole('button', { name: /^A long alias/ }).click()
    await expect(panel(page).getByRole('button', { name: /^Enlarge/ })).toHaveCount(3)
    for (const height of [600, 768, 1200]) {
      await page.setViewportSize({ width: 1366, height })
      await panel(page).evaluate((element) => element.scrollTo(0, 0))
      expect(await measure()).toMatchObject({ gap: 20, scrolls: true, sideways: false })
      await panel(page).evaluate((element) => element.scrollTo(0, element.scrollHeight))
      await expect(panel(page).getByText(ids.flaps)).toBeInViewport({ ratio: 1 })
    }
  }

  // The window's buttons stay reachable on a low screen, on every tab.
  await page.setViewportSize({ width: 1366, height: 600 })
  await panel(page).evaluate((element) => element.scrollTo(0, 0))
  await panel(page).getByRole('button', { name: 'Edit action' }).click()
  for (const name of ['General', 'Categories', 'Cockpit pictures']) {
    await tab(page, name)
    await expect(dialog(page).getByRole('button', { name: 'Save', exact: true })).toBeInViewport({ ratio: 1 })
  }
})
