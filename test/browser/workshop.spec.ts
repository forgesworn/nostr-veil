import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { verifyWorkshop } from '../../examples/workshop/verify.js'

test('two chapters compare policies locally and a second reader verifies the downloaded evidence', async ({ page, baseURL }) => {
  test.setTimeout(90_000)
  const contacts: string[] = []
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === new URL(baseURL!).origin) return route.continue()
    contacts.push(url.origin)
    return route.abort()
  })
  await page.routeWebSocket(/.*/, socket => { contacts.push(socket.url()) })
  await page.goto('./')
  await page.getByRole('link', { name: 'Try cross-group agreement' }).click()
  const status = page.getByRole('status')
  const verdict = async (text: string) => expect(status).toContainText(text, { timeout: 15_000 })
  await verdict('Waiting for East')
  await expect(page.getByText('No result', { exact: true })).toBeVisible()
  await expect(status).not.toContainText('distinct keys')
  await page.getByRole('radio', { name: 'Uneven support' }).check()
  await verdict('East fell short')
  await page.getByRole('radio', { name: 'One shared signer' }).check()
  await verdict('Both chapters agreed')
  await expect(status).not.toContainText('distinct keys')
  await page.getByRole('radio', { name: 'Six distinct keys' }).check()
  await verdict('Only 5 distinct keys')
  await page.getByText('Check the evidence').click()
  const download = async (name: string) => {
    const pending = page.waitForEvent('download')
    await page.getByRole('link', { name }).click()
    return JSON.parse(await readFile(await (await pending).path(), 'utf8'))
  }
  const plan = await download('Download plan')
  const events = await download('Download events')
  expect(verifyWorkshop(plan, events, Math.floor(Date.now() / 1000))).toMatchObject({
    decision: 'too-few-keys', distinctKeys: 5,
  })
  await page.getByRole('radio', { name: 'Separate signers' }).check()
  await verdict('6 distinct keys confirmed')
  await page.setViewportSize({ width: 375, height: 812 })
  await page.getByRole('radio', { name: 'Swapped publishers' }).check()
  await verdict('Results rejected')
  expect(await page.locator('main').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await expect(page.getByText('Check the evidence')).toBeVisible()
  expect(contacts).toEqual([])
})

test('a superseded check cannot replace the current round and the deadline clears approval', async ({ page }) => {
  await page.clock.install()
  await page.goto('./?workshop')
  await page.getByRole('radio', { name: 'Swapped publishers' }).check()
  await page.getByRole('radio', { name: 'Separate signers' }).check()
  const status = page.getByRole('status')
  await expect(status).toContainText('Both chapters agreed', { timeout: 15_000 })
  await page.clock.fastForward(301_000)
  await expect(status).toContainText('Round closed')
  await page.getByRole('button', { name: 'New round' }).click()
  await expect(status).toContainText('Both chapters agreed', { timeout: 15_000 })
})

test('stops a stalled check and lets the reader start over', async ({ page }) => {
  await page.clock.install()
  await page.addInitScript(() => {
    const real = window.Worker
    Object.defineProperty(window, 'Worker', {
      configurable: true,
      value: class {
        postMessage() {}
        terminate() { Object.defineProperty(window, 'Worker', { value: real }) }
      },
    })
  })
  await page.goto('./?workshop')
  const status = page.getByRole('status')
  await expect(status).toContainText('Checking signatures')
  await page.clock.fastForward(31_000)
  await expect(status).toContainText('Check failed')
  await expect(page.getByText('Check the evidence')).toHaveCount(0)
  await page.getByRole('button', { name: 'New round' }).click()
  await expect(status).toContainText('Waiting for East', { timeout: 15_000 })
})
